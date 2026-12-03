import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError, getSql } from '@/lib/db';
import { mapApplication } from '@/lib/signup';
import { getEffectiveRosterCohorts, matchesFacultyCode, normalizeEligibilityRules } from '@/lib/signupEligibility';
import { publishRealtime, RealtimeChannel } from '@/lib/realtime';
import type { SurveyAnswerValue } from '@/lib/surveyModel';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };
const UUID = /^[0-9a-f-]{36}$/i;

const fail = (err: any) => {
  if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
  if (err instanceof DbNotConfiguredError) return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูล' }, { status: 503 });
  console.error('[api/admin/signup-forms/:id/applications]', err);
  return NextResponse.json({ error: 'เกิดข้อผิดพลาด' }, { status: 500 });
};

/**
 * GET — ใบสมัครทั้งหมดของฟอร์ม
 * ฟอร์มแบบ "เฉพาะรายชื่อ" คืนรายชื่อนักศึกษาที่ยังไม่สมัครมาด้วย (ไว้ตามคนที่ยังไม่สมัคร)
 */
export async function GET(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    const { id } = await params;
    if (!UUID.test(id)) return NextResponse.json({ error: 'ไม่พบฟอร์ม' }, { status: 404 });
    const sql = getSql();
    const [form] = await sql`select id, eligibility, cohort, id_prefixes, form from signup_forms where id = ${id}`;
    if (!form) return NextResponse.json({ error: 'ไม่พบฟอร์ม' }, { status: 404 });

    const rules = normalizeEligibilityRules(form.form?.eligibilityRules);
    const cohorts = getEffectiveRosterCohorts(form.cohort, rules);
    const prefixes: string[] = Array.isArray(form.id_prefixes) ? form.id_prefixes : [];
    const denySet = new Set(rules.denyList ?? []);

    const [apps, rawNotApplied] = await Promise.all([
      sql`select * from signup_applications where form_id = ${id} order by created_at desc limit 5000`,
      form.eligibility === 'roster'
        ? sql`
            select r.student_id, r.title, r.first_name, r.last_name, r.cohort, (r.firebase_uid is not null) as linked
            from student_roster r
            where (${cohorts.length === 0} or r.cohort = any(${cohorts}::smallint[]))
              and not exists (
                select 1 from signup_applications a
                where a.form_id = ${id} and a.student_id = r.student_id and a.status <> 'cancelled'
              )
            order by r.student_id
          `
        : Promise.resolve([]),
    ]);

    const notApplied = (rawNotApplied as any[]).filter((r) => {
      const sid = String(r.student_id || '');
      if (denySet.has(sid)) return false;
      if (prefixes.length > 0 && !prefixes.some((p) => sid.startsWith(p))) return false;
      if (!matchesFacultyCode(sid, rules.facultyCodes)) return false;
      return true;
    });

    return NextResponse.json({ applications: apps.map(mapApplication), notApplied });
  } catch (err) {
    return fail(err);
  }
}

/** PATCH { ids: number[], status, note? } — เปลี่ยนสถานะใบสมัครทีละหลายรายการ */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    const { id } = await params;
    if (!UUID.test(id)) return NextResponse.json({ error: 'ไม่พบฟอร์ม' }, { status: 404 });
    const b = (await req.json().catch(() => ({}))) as { ids?: unknown; status?: unknown; note?: unknown };
    const ids = Array.isArray(b.ids) ? b.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 1000) : [];
    const status = ['submitted', 'approved', 'rejected', 'cancelled'].includes(String(b.status)) ? String(b.status) : null;
    if (!ids.length || !status) return NextResponse.json({ error: 'ข้อมูลไม่ครบ' }, { status: 422 });
    const note = b.note === undefined ? undefined : String(b.note ?? '').slice(0, 500) || null;

    const rows =
      note === undefined
        ? await getSql()`
            update signup_applications set status = ${status}, updated_at = now()
            where form_id = ${id} and id = any(${ids}::bigint[])
            returning *
          `
        : await getSql()`
            update signup_applications set status = ${status}, admin_note = ${note}, updated_at = now()
            where form_id = ${id} and id = any(${ids}::bigint[])
            returning *
          `;
    if (rows.length) publishRealtime(RealtimeChannel.signupForm(id), RealtimeChannel.signupForms);
    return NextResponse.json({ ok: true, applications: rows.map(mapApplication) });
  } catch (err) {
    return fail(err);
  }
}

const MAX_ANSWER_LEN = 2000;

function sanitizeAdminAnswers(raw: unknown): Record<string, SurveyAnswerValue> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, SurveyAnswerValue> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = String(k).trim().slice(0, 120);
    if (!key) continue;
    if (Array.isArray(v)) {
      const arr = v.map((x) => String(x ?? '').slice(0, MAX_ANSWER_LEN)).filter(Boolean).slice(0, 50);
      if (arr.length > 0) out[key] = arr;
    } else if (v !== undefined && v !== null) {
      const s = String(v).trim().slice(0, MAX_ANSWER_LEN);
      if (s !== '') out[key] = s;
    }
  }
  return out;
}

function sanitizeAdminOtherAnswers(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = String(k).trim().slice(0, 120);
    const val = String(v ?? '').trim().slice(0, MAX_ANSWER_LEN);
    if (key && val) out[key] = val;
  }
  return out;
}

/** PUT — แอดมินแก้ไขข้อมูลผู้สมัครและคำตอบของใบสมัครรายบุคคล */
export async function PUT(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    const { id } = await params;
    if (!UUID.test(id)) return NextResponse.json({ error: 'ไม่พบฟอร์ม' }, { status: 404 });

    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const applicationId = Number(b.applicationId);
    if (!Number.isInteger(applicationId) || applicationId <= 0) {
      return NextResponse.json({ error: 'ไม่พบรหัสใบสมัคร' }, { status: 422 });
    }

    const firstName = String(b.firstName ?? '').trim().slice(0, 100);
    const lastName = String(b.lastName ?? '').trim().slice(0, 100);
    if (!firstName) return NextResponse.json({ error: 'กรุณากรอกชื่อผู้สมัคร' }, { status: 422 });

    const title = String(b.title ?? '').trim().slice(0, 30) || null;
    const studentId = String(b.studentId ?? '').trim().slice(0, 30) || null;
    const email = String(b.email ?? '').trim().toLowerCase().slice(0, 160) || null;
    const status = ['submitted', 'approved', 'rejected', 'cancelled'].includes(String(b.status))
      ? String(b.status)
      : 'submitted';
    const attending = b.attending !== false;
    const adminNote = String(b.adminNote ?? '').trim().slice(0, 500) || null;
    const answers = sanitizeAdminAnswers(b.answers);
    const otherAnswers = sanitizeAdminOtherAnswers(b.otherAnswers);
    const checkedInMode =
      b.checkedIn === true ? 'set' : b.checkedIn === false ? 'clear' : 'keep';

    const rows = await getSql()`
      update signup_applications set
        title = ${title},
        first_name = ${firstName},
        last_name = ${lastName},
        student_id = ${studentId},
        email = ${email},
        status = ${status},
        attending = ${attending},
        admin_note = ${adminNote},
        answers = ${JSON.stringify(answers)}::jsonb,
        other_answers = ${JSON.stringify(otherAnswers)}::jsonb,
        checked_in_at = case
          when ${checkedInMode} = 'set' then coalesce(checked_in_at, now())
          when ${checkedInMode} = 'clear' then null
          else checked_in_at
        end,
        updated_at = now()
      where form_id = ${id} and id = ${applicationId}
      returning *
    `;

    if (!rows[0]) return NextResponse.json({ error: 'ไม่พบใบสมัครนี้' }, { status: 404 });
    publishRealtime(RealtimeChannel.signupForm(id), RealtimeChannel.signupForms);
    return NextResponse.json({ ok: true, application: mapApplication(rows[0]) });
  } catch (err) {
    return fail(err);
  }
}

/** DELETE { ids: number[] } — แอดมินลบใบสมัครถาวร (ทีละรายการหรือหลายรายการ) */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    const { id } = await params;
    if (!UUID.test(id)) return NextResponse.json({ error: 'ไม่พบฟอร์ม' }, { status: 404 });

    const b = (await req.json().catch(() => ({}))) as { ids?: unknown };
    const ids = Array.isArray(b.ids)
      ? b.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 1000)
      : [];
    if (!ids.length) return NextResponse.json({ error: 'กรุณาเลือกรายการที่ต้องการลบ' }, { status: 422 });

    const rows = await getSql()`
      delete from signup_applications
      where form_id = ${id} and id = any(${ids}::bigint[])
      returning id
    `;
    if (!rows.length) return NextResponse.json({ error: 'ไม่พบใบสมัครที่ต้องการลบ' }, { status: 404 });

    publishRealtime(RealtimeChannel.signupForm(id), RealtimeChannel.signupForms);
    return NextResponse.json({ ok: true, deletedCount: rows.length, deletedIds: rows.map((r: any) => Number(r.id)) });
  } catch (err) {
    return fail(err);
  }
}
