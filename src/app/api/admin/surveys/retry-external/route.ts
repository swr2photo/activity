import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { canAccessDepartment } from '@/types/admin';
import { getSql, isDbConfigured } from '@/lib/db';
import { relaySubmissionToExternalForm } from '@/lib/externalSurveyAi';
import type { SurveyAnswerValue, SurveyConfig, SurveyQuestion } from '@/lib/surveyModel';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/admin/surveys/retry-external
 * แอดมินกดส่งต่อซ้ำ (Retry Relay) สำหรับคำตอบที่ยังไม่ได้ซิงก์เข้า Google Forms ปลายทาง (สูงสุด 30 รายการต่อครั้ง)
 */
export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'ระบบฐานข้อมูลยังไม่พร้อมใช้งาน' }, { status: 503 });
    }

    const body = (await req.json().catch(() => null)) as {
      activityCode?: string;
      responseIds?: string[];
    } | null;
    const activityCode = String(body?.activityCode || '').trim().toUpperCase();
    if (!activityCode) {
      return NextResponse.json({ error: 'กรุณาระบุรหัสกิจกรรม' }, { status: 400 });
    }

    const sql = getSql();
    const actRows = (await sql`
      select id, activity_code, activity_name, department, survey_config
      from activities
      where upper(activity_code) = ${activityCode}
      limit 1
    `) as Array<Record<string, unknown>>;
    if (!actRows.length) {
      return NextResponse.json({ error: 'ไม่พบข้อมูลกิจกรรม' }, { status: 404 });
    }
    const act = actRows[0];
    if (!canAccessDepartment(admin, String(act.department || ''))) {
      return NextResponse.json({ error: 'ไม่มีสิทธิ์จัดการกิจกรรมของสังกัดนี้' }, { status: 403 });
    }

    const cfg = (act.survey_config && typeof act.survey_config === 'object' ? act.survey_config : null) as SurveyConfig | null;
    const ext = cfg?.externalForm;
    if (!ext?.enabled || ext.mode !== 'mirror' || ext.provider !== 'google_forms' || !ext.submitUrl) {
      return NextResponse.json(
        { error: 'กิจกรรมนี้ไม่ได้ตั้งค่าส่งต่ออัตโนมัติ (Mirror) เข้า Google Forms สาธารณะ' },
        { status: 400 }
      );
    }

    const wantedIds = Array.isArray(body?.responseIds)
      ? body.responseIds.map((s) => String(s).trim()).filter(Boolean).slice(0, 30)
      : [];

    const rows = (wantedIds.length > 0
      ? await sql`
          select id, student_id, user_name, email, answers, other_answers, meta
          from survey_responses
          where upper(activity_code) = ${activityCode} and id = any(${wantedIds}::text[])
          limit 30
        `
      : await sql`
          select id, student_id, user_name, email, answers, other_answers, meta
          from survey_responses
          where upper(activity_code) = ${activityCode}
            and coalesce(meta->'externalSync'->>'status', '') <> 'synced'
          order by submitted_at asc
          limit 30
        `) as Array<Record<string, unknown>>;

    if (rows.length === 0) {
      return NextResponse.json({ ok: true, attempted: 0, synced: 0, failed: 0 });
    }

    const questions: SurveyQuestion[] = Array.isArray(cfg?.questions) ? cfg.questions : [];
    let synced = 0;
    let failed = 0;
    let lastReason: string | undefined;

    for (const r of rows) {
      const id = String(r.id);
      const meta = (r.meta && typeof r.meta === 'object' ? r.meta : {}) as Record<string, unknown>;
      const relay = await relaySubmissionToExternalForm({
        externalForm: { ...ext, delivery: 'auto_relay' },
        questions,
        answers: (r.answers || {}) as Record<string, SurveyAnswerValue>,
        otherAnswers: (r.other_answers || {}) as Record<string, string>,
        profile: {
          studentId: String(r.student_id || ''),
          fullName: String(r.user_name || ''),
          firstName: typeof meta.firstName === 'string' ? meta.firstName : undefined,
          lastName: typeof meta.lastName === 'string' ? meta.lastName : undefined,
          email: String(r.email || (typeof meta.email === 'string' ? meta.email : '')),
          department: typeof meta.department === 'string' ? meta.department : undefined,
          activityCode,
          activityName: String(act.activity_name || activityCode),
        },
      });

      const nextMeta = {
        ...meta,
        externalMode: 'mirror',
        externalProvider: ext.provider,
        externalUrl: ext.formUrl,
        externalSync: {
          status: relay.status,
          provider: relay.provider,
          syncedAt: relay.syncedAt,
          reason: relay.reason,
          supportsPrefill: relay.supportsPrefill,
          retriedAt: new Date().toISOString(),
        },
      };
      await sql`update survey_responses set meta = ${JSON.stringify(nextMeta)}::jsonb where id = ${id}`;

      if (relay.status === 'synced') {
        synced++;
      } else {
        failed++;
        if (relay.reason) lastReason = relay.reason;
      }
    }

    return NextResponse.json({
      ok: true,
      attempted: rows.length,
      synced,
      failed,
      ...(lastReason ? { lastReason } : {}),
    });
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[api/admin/surveys/retry-external] error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'ส่งต่อซ้ำไม่สำเร็จ' },
      { status: 500 }
    );
  }
}
