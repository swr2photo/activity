import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { canAccessDepartment } from '@/types/admin';
import { getSql, isDbConfigured } from '@/lib/db';
import { readExternalResponseSheetIdentities } from '@/lib/externalSheetVerify';
import type { SurveyConfig } from '@/lib/surveyModel';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/admin/surveys/verify-sheet
 * ตรวจสถานะการทำแบบประเมินแบบ 2 ทางกับ Google Sheet เก็บคำตอบของฟอร์มภายนอก
 * - importResponses = false: ตรวจสอบและรายงานว่าผู้ที่ยังไม่ส่งในระบบเรามีชื่ออยู่ในชีตปลายทางกี่คน
 * - importResponses = true: นำเข้าสถานะ "ทำแบบประเมินแล้ว" ให้คนที่พบชื่อในชีตปลายทางทันที
 */
export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'ระบบฐานข้อมูลยังไม่พร้อมใช้งาน' }, { status: 503 });
    }

    const body = (await req.json().catch(() => null)) as {
      activityCode?: string;
      sheetUrl?: string;
      importResponses?: boolean;
    } | null;

    const activityCode = String(body?.activityCode || '').trim().toUpperCase();
    const overrideSheetUrl = String(body?.sheetUrl || '').trim();

    // กรณีทดสอบอ่านชีตจากหน้า Builder ก่อนบันทึกกิจกรรม (ส่งมาเฉพาะ sheetUrl)
    if (!activityCode && overrideSheetUrl) {
      const idx = await readExternalResponseSheetIdentities(overrideSheetUrl);
      return NextResponse.json({
        ok: true,
        sheetTitle: idx.sheetTitle,
        rowCount: idx.rowCount,
        uniqueStudentIds: idx.studentIds.size,
        uniqueEmails: idx.emails.size,
      });
    }

    if (!activityCode) {
      return NextResponse.json({ error: 'กรุณาระบุรหัสกิจกรรมหรือลิงก์ชีต' }, { status: 400 });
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
      return NextResponse.json({ error: 'ไม่มีสิทธิ์เข้าถึงกิจกรรมของสังกัดนี้' }, { status: 403 });
    }

    const cfg = (act.survey_config && typeof act.survey_config === 'object' ? act.survey_config : null) as SurveyConfig | null;
    const sheetUrl = overrideSheetUrl || cfg?.externalForm?.responseSheetUrl?.trim() || '';
    if (!sheetUrl) {
      return NextResponse.json(
        { error: 'ยังไม่ได้ตั้งค่าลิงก์ Google Sheet เก็บคำตอบในตั้งค่าแบบประเมินภายนอก' },
        { status: 400 }
      );
    }

    const [idx, recRows, respRows] = await Promise.all([
      readExternalResponseSheetIdentities(sheetUrl),
      sql`
        select user_id, student_id, first_name, last_name, email, department
        from activity_records
        where upper(activity_code) = ${activityCode}
      ` as Promise<Array<Record<string, unknown>>>,
      sql`
        select user_id, student_id, email
        from survey_responses
        where upper(activity_code) = ${activityCode}
      ` as Promise<Array<Record<string, unknown>>>,
    ]);

    const doneUsers = new Set(respRows.map((r) => String(r.user_id || '')).filter(Boolean));
    const doneSids = new Set(respRows.map((r) => String(r.student_id || '').trim()).filter(Boolean));

    const matchedPending: Array<{
      userId: string;
      studentId: string;
      userName: string;
      email: string;
      department: string;
      matchedBy: 'studentId' | 'email';
    }> = [];
    const seen = new Set<string>();

    for (const r of recRows) {
      const uid = String(r.user_id || '');
      const sid = String(r.student_id || '').trim();
      const email = String(r.email || '').trim().toLowerCase();
      if (!uid || seen.has(uid) || doneUsers.has(uid) || (sid && doneSids.has(sid))) continue;
      seen.add(uid);

      const bySid = Boolean(sid && idx.studentIds.has(sid));
      const byEmail = !bySid && Boolean(email && idx.emails.has(email));
      if (bySid || byEmail) {
        matchedPending.push({
          userId: uid,
          studentId: sid,
          userName: [r.first_name, r.last_name].filter(Boolean).join(' ').trim(),
          email,
          department: String(r.department || ''),
          matchedBy: bySid ? 'studentId' : 'email',
        });
      }
    }

    let imported = 0;
    if (body?.importResponses === true && matchedPending.length > 0) {
      const nowIso = new Date().toISOString();
      for (const m of matchedPending) {
        try {
          await sql`
            insert into survey_responses (
              id, activity_id, activity_code, activity_name,
              user_id, email, student_id, user_name,
              answers, other_answers, meta, submitted_at
            ) values (
              ${randomUUID()}, ${String(act.id)}, ${String(act.activity_code)}, ${String(act.activity_name || activityCode)},
              ${m.userId}, ${m.email}, ${m.studentId}, ${m.userName},
              '{}'::jsonb, '{}'::jsonb,
              ${JSON.stringify({
                department: m.department,
                email: m.email,
                externalMode: 'direct_gate',
                externalProvider: cfg?.externalForm?.provider || 'google_forms',
                externalUrl: cfg?.externalForm?.formUrl || '',
                sheetVerified: true,
                sheetMatchedBy: m.matchedBy,
                importedByAdmin: admin.email,
                externalSync: {
                  status: 'confirmed',
                  provider: cfg?.externalForm?.provider || 'google_forms',
                  syncedAt: nowIso,
                },
              })}::jsonb,
              now()
            )
            on conflict do nothing
          `;
          imported++;
        } catch {
          /* skip duplicate */
        }
      }
    }

    return NextResponse.json(
      {
        ok: true,
        sheetTitle: idx.sheetTitle,
        rowCount: idx.rowCount,
        matchedCount: matchedPending.length,
        imported,
        matchedPending: matchedPending.slice(0, 50),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[api/admin/surveys/verify-sheet] error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'ตรวจสอบชีตปลายทางไม่สำเร็จ' },
      { status: 500 }
    );
  }
}
