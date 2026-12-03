import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError, getSql } from '@/lib/db';
import { mapApplication } from '@/lib/signup';
import { getEffectiveRosterCohorts, matchesFacultyCode, normalizeEligibilityRules } from '@/lib/signupEligibility';
import { publishRealtime, RealtimeChannel } from '@/lib/realtime';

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
