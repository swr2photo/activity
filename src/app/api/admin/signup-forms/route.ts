import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError, getSql, isDbConfigured } from '@/lib/db';
import { computeStatus, mapForm } from '@/lib/signup';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const fail = (err: any) => {
  if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
  if (err instanceof DbNotConfiguredError) return NextResponse.json({ configured: false, forms: [] });
  if (err?.code === '23505') return NextResponse.json({ error: 'ลิงก์ (slug) นี้ถูกใช้แล้ว' }, { status: 409 });
  if (err?.code === '23514') return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง (slug ใช้ a-z, 0-9, - ยาว 3–40 ตัว)' }, { status: 422 });
  console.error('[api/admin/signup-forms]', err);
  return NextResponse.json({ error: 'เกิดข้อผิดพลาด' }, { status: 500 });
};

/** GET — รายการฟอร์มทั้งหมด + จำนวนผู้สมัคร */
export async function GET(req: NextRequest) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    if (!isDbConfigured()) return NextResponse.json({ configured: false, forms: [] });
    const rows = await getSql()`
      select f.*,
             (select count(*)::int from signup_applications a where a.form_id = f.id and a.status <> 'cancelled') as active
      from signup_forms f
      order by f.created_at desc
    `;
    return NextResponse.json({
      configured: true,
      forms: rows.map((r: any) => {
        const f = mapForm(r);
        return { ...f, activeCount: r.active, status: computeStatus(f, r.active) };
      }),
    });
  } catch (err) {
    return fail(err);
  }
}

/** POST — สร้างฟอร์มใหม่ (ค่าเริ่มต้น: ปิดอยู่, รับเฉพาะรายชื่อนักศึกษา) */
export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const title = String(body.title ?? '').trim().slice(0, 150);
    const slug = String(body.slug ?? '').trim().toLowerCase();
    if (!title) return NextResponse.json({ error: 'กรุณาตั้งชื่อฟอร์ม' }, { status: 422 });
    const cohort = Number.isInteger(body.cohort) ? (body.cohort as number) : null;
    const eligibility = ['roster', 'psu', 'anyone'].includes(String(body.eligibility)) ? String(body.eligibility) : 'roster';
    const rows = await getSql()`
      insert into signup_forms (slug, title, description, eligibility, cohort, created_by)
      values (${slug}, ${title}, ${String(body.description ?? '').slice(0, 2000) || null}, ${eligibility}, ${cohort}, ${admin.email ?? admin.uid})
      returning *
    `;
    return NextResponse.json({ form: mapForm(rows[0]) });
  } catch (err) {
    return fail(err);
  }
}
