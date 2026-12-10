import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError, getSql } from '@/lib/db';
import { mapForm } from '@/lib/signup';
import { publishRealtime, RealtimeChannel } from '@/lib/realtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };
const UUID = /^[0-9a-f-]{36}$/i;
/** หลังย่อฝั่งเบราว์เซอร์แล้วควรเหลือไม่เกิน ~400KB — กันไว้ที่ 900KB */
const MAX_BYTES = 900 * 1024;

const fail = (err: any) => {
  if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
  if (err instanceof DbNotConfiguredError) return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูล' }, { status: 503 });
  console.error('[api/admin/signup-forms/:id/cover]', err);
  return NextResponse.json({ error: 'เกิดข้อผิดพลาด' }, { status: 500 });
};

/** POST { dataUrl } — อัปโหลด/เปลี่ยนรูปหัวฟอร์ม (data:image/webp|jpeg|png;base64,...) */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const { id } = await params;
    if (!UUID.test(id)) return NextResponse.json({ error: 'ไม่พบฟอร์ม' }, { status: 404 });
    const b = (await req.json().catch(() => ({}))) as { dataUrl?: unknown };
    const m = /^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(String(b.dataUrl || ''));
    if (!m) return NextResponse.json({ error: 'รองรับเฉพาะรูป WebP / JPEG / PNG' }, { status: 422 });
    const bytes = Buffer.from(m[2], 'base64');
    if (bytes.length === 0 || bytes.length > MAX_BYTES) {
      return NextResponse.json({ error: 'รูปใหญ่เกินไป (สูงสุด ~900KB หลังย่อ)' }, { status: 413 });
    }
    const sql = getSql();
    const [, rows] = await sql.transaction([
      sql`
        insert into signup_form_covers (form_id, mime, data_b64, updated_at)
        values (${id}, ${m[1]}, ${m[2]}, now())
        on conflict (form_id) do update set mime = excluded.mime, data_b64 = excluded.data_b64, updated_at = now()
      `,
      sql`
        update signup_forms set cover_version = (extract(epoch from clock_timestamp()) * 1000)::bigint, updated_at = now()
        where id = ${id} returning *
      `,
    ]);
    const row = (rows as any[])[0];
    if (!row) return NextResponse.json({ error: 'ไม่พบฟอร์ม' }, { status: 404 });
    publishRealtime(RealtimeChannel.signupForms, RealtimeChannel.signupForm(id));
    return NextResponse.json({ form: mapForm(row) });
  } catch (err) {
    return fail(err);
  }
}

/** DELETE — ลบรูปหัวฟอร์ม (กลับไปใช้กราฟิกตามโทนสี) */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const { id } = await params;
    if (!UUID.test(id)) return NextResponse.json({ error: 'ไม่พบฟอร์ม' }, { status: 404 });
    const sql = getSql();
    const [, rows] = await sql.transaction([
      sql`delete from signup_form_covers where form_id = ${id}`,
      sql`update signup_forms set cover_version = null, updated_at = now() where id = ${id} returning *`,
    ]);
    const row = (rows as any[])[0];
    if (!row) return NextResponse.json({ error: 'ไม่พบฟอร์ม' }, { status: 404 });
    publishRealtime(RealtimeChannel.signupForms, RealtimeChannel.signupForm(id));
    return NextResponse.json({ form: mapForm(row) });
  } catch (err) {
    return fail(err);
  }
}
