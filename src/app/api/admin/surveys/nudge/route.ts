import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { canAccessDepartment } from '@/types/admin';
import { getSql, isDbConfigured } from '@/lib/db';
import { notifyUser } from '@/lib/userNotify';
import { formatThai } from '@/lib/datetime';
import { getSurveyWindowStatus } from '@/lib/surveyWindow';
import { hasExternalSurveyEnabled } from '@/lib/externalSurveyCore';
import { PRIMARY_PUBLIC_ORIGIN } from '@/lib/psuNetworkAccess';
import { surveyOpenEmail } from '@/lib/emailTemplates';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/admin/surveys/nudge
 * ส่งการแจ้งเตือนบนเว็บ + อีเมลทวงแบบประเมินไปยังผู้ที่เช็กอินแล้วแต่ยังไม่ทำแบบประเมิน
 * กันส่งซ้ำในวันเดียวกันด้วย dedupeKey ต่อกิจกรรมต่อวัน (ส่งได้สูงสุด 100 คนต่อครั้ง)
 */
export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'ระบบฐานข้อมูลยังไม่พร้อมใช้งาน' }, { status: 503 });
    }

    const body = (await req.json().catch(() => null)) as {
      activityCode?: string;
      userIds?: string[];
      closingSoon?: boolean;
    } | null;

    const activityCode = String(body?.activityCode || '').trim().toUpperCase();
    if (!activityCode) {
      return NextResponse.json({ error: 'กรุณาระบุรหัสกิจกรรม' }, { status: 400 });
    }

    const sql = getSql();
    const actRows = (await sql`
      select id, activity_code, activity_name, department, end_date_time, sessions, survey_config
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

    const cfg = (act.survey_config && typeof act.survey_config === 'object' ? act.survey_config : {}) as Record<string, unknown>;
    const win = getSurveyWindowStatus({
      enabled: cfg.enabled === true,
      questionsLength: Array.isArray(cfg.questions) ? cfg.questions.length : 0,
      hasExternalForm: hasExternalSurveyEnabled(cfg),
      openAt: cfg.openAt,
      closeAt: cfg.closeAt,
      surveyOpenMinutes: typeof cfg.surveyOpenMinutes === 'number' ? cfg.surveyOpenMinutes : undefined,
      forceOpenUntil: cfg.forceOpenUntil,
      endDateTime: act.end_date_time,
      sessions: Array.isArray(act.sessions) ? (act.sessions as Array<{ endDateTime?: unknown }>) : [],
    });

    const [recRows, respRows] = await Promise.all([
      sql`
        select user_id, email, first_name, last_name
        from activity_records
        where upper(activity_code) = ${activityCode}
      ` as Promise<Array<Record<string, unknown>>>,
      sql`
        select user_id from survey_responses where upper(activity_code) = ${activityCode}
      ` as Promise<Array<Record<string, unknown>>>,
    ]);

    const doneSet = new Set(respRows.map((r) => String(r.user_id || '')).filter(Boolean));
    const filterSet = Array.isArray(body?.userIds) && body.userIds.length > 0
      ? new Set(body.userIds.map((u) => String(u).trim()).filter(Boolean))
      : null;

    const targets: Array<{ uid: string; email: string | null; name: string | null }> = [];
    const seen = new Set<string>();
    for (const r of recRows) {
      const uid = String(r.user_id || '').trim();
      if (!uid || uid.startsWith('manual:') || seen.has(uid) || doneSet.has(uid)) continue;
      if (filterSet && !filterSet.has(uid)) continue;
      seen.add(uid);
      targets.push({
        uid,
        email: r.email ? String(r.email).trim().toLowerCase() : null,
        name: [r.first_name, r.last_name].filter(Boolean).join(' ').trim() || null,
      });
      if (targets.length >= 100) break;
    }

    if (targets.length === 0) {
      return NextResponse.json({ ok: true, totalTargets: 0, sent: 0, skippedAlreadyNudged: 0 });
    }

    const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
    const origin = req.nextUrl.origin && /^https?:\/\//.test(req.nextUrl.origin)
      ? req.nextUrl.origin.replace(/\/$/, '')
      : PRIMARY_PUBLIC_ORIGIN;
    const pageUrl = `${origin}/register?activity=${encodeURIComponent(activityCode)}`;
    const closeAtLabel = win.closeTime
      ? formatThai(win.closeTime, { dateStyle: 'medium', timeStyle: 'short' }) + ' น.'
      : null;
    const activityName = String(act.activity_name || activityCode);
    const closingSoon = body?.closingSoon !== false;

    let sent = 0;
    let skipped = 0;
    for (const t of targets) {
      const created = await notifyUser({
        uid: t.uid,
        email: t.email,
        kind: 'survey_nudge',
        title: `อย่าลืมทำแบบประเมิน “${activityName}”`,
        body: closeAtLabel
          ? `แบบประเมินจะปิดรับคำตอบ ${closeAtLabel} กดเข้าทำได้เลย`
          : 'คุณเข้าร่วมกิจกรรมนี้แล้ว กดเข้าทำแบบประเมินเพื่อเสร็จสิ้นขั้นตอน',
        href: `/register?activity=${encodeURIComponent(activityCode)}`,
        dedupeKey: `surveynudge:${activityCode}:${dayKey}:${t.uid}`,
        mail: surveyOpenEmail({
          name: t.name,
          activityName,
          closeAt: closeAtLabel,
          closingSoon,
          pageUrl,
        }),
      });
      if (created) sent++;
      else skipped++;
    }

    return NextResponse.json({
      ok: true,
      totalTargets: targets.length,
      sent,
      skippedAlreadyNudged: skipped,
    });
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[api/admin/surveys/nudge] error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'ส่งแจ้งเตือนไม่สำเร็จ' },
      { status: 500 }
    );
  }
}
