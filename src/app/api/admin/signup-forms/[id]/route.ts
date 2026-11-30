import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError, getSql } from '@/lib/db';
import { mapForm, normalizeFormContent } from '@/lib/signup';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };
const UUID = /^[0-9a-f-]{36}$/i;

const fail = (err: any) => {
  if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
  if (err instanceof DbNotConfiguredError) return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูล' }, { status: 503 });
  if (err?.code === '23505') return NextResponse.json({ error: 'ลิงก์ (slug) นี้ถูกใช้แล้ว' }, { status: 409 });
  if (err?.code === '23514') return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง (slug ใช้ a-z, 0-9, - ยาว 3–40 ตัว / จำนวนรับต้องมากกว่า 0)' }, { status: 422 });
  console.error('[api/admin/signup-forms/:id]', err);
  return NextResponse.json({ error: 'เกิดข้อผิดพลาด' }, { status: 500 });
};

const toTs = (v: unknown) => {
  if (v === null || v === undefined || v === '') return null;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/** PUT — บันทึกการตั้งค่า + คำถามเพิ่มเติม */
export async function PUT(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    const { id } = await params;
    if (!UUID.test(id)) return NextResponse.json({ error: 'ไม่พบฟอร์ม' }, { status: 404 });
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    const title = String(b.title ?? '').trim().slice(0, 150);
    if (!title) return NextResponse.json({ error: 'กรุณาตั้งชื่อฟอร์ม' }, { status: 422 });
    const slug = String(b.slug ?? '').trim().toLowerCase();
    const eligibility = ['roster', 'psu', 'anyone'].includes(String(b.eligibility)) ? String(b.eligibility) : 'roster';
    const cohort = b.cohort === null || b.cohort === '' || b.cohort === undefined ? null : Number(b.cohort);
    const capacity = b.capacity === null || b.capacity === '' || b.capacity === undefined ? null : Math.floor(Number(b.capacity));
    const opensAt = toTs(b.opensAt);
    const closesAt = toTs(b.closesAt);
    if (opensAt && closesAt && opensAt >= closesAt) {
      return NextResponse.json({ error: 'เวลาปิดรับต้องอยู่หลังเวลาเปิดรับ' }, { status: 422 });
    }
    const content = JSON.stringify(normalizeFormContent(b.form));

    const rows = await getSql()`
      update signup_forms set
        slug = ${slug}, title = ${title}, description = ${String(b.description ?? '').slice(0, 4000) || null},
        is_open = ${b.isOpen === true}, opens_at = ${opensAt}, closes_at = ${closesAt},
        eligibility = ${eligibility}, cohort = ${Number.isFinite(cohort as number) ? cohort : null},
        capacity = ${Number.isFinite(capacity as number) ? capacity : null},
        allow_edit = ${b.allowEdit !== false}, form = ${content}::jsonb, updated_at = now()
      where id = ${id}
      returning *
    `;
    if (!rows[0]) return NextResponse.json({ error: 'ไม่พบฟอร์ม' }, { status: 404 });
    return NextResponse.json({ form: mapForm(rows[0]) });
  } catch (err) {
    return fail(err);
  }
}

/** DELETE — ลบฟอร์ม (ใบสมัครทั้งหมดของฟอร์มนี้ถูกลบตาม) */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    const { id } = await params;
    if (!UUID.test(id)) return NextResponse.json({ error: 'ไม่พบฟอร์ม' }, { status: 404 });
    const rows = await getSql()`delete from signup_forms where id = ${id} returning id`;
    if (!rows[0]) return NextResponse.json({ error: 'ไม่พบฟอร์ม' }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return fail(err);
  }
}
