import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError } from '@/lib/db';
import { slugifyEventKey } from '@/lib/signup';
import { getBuddyScanSettings, getBuddyScanStats, saveBuddyScanSettings } from '@/lib/buddyScanStore';
import { publishEventForms } from '@/lib/realtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ eventKey: string }> };

const fail = (err: unknown) => {
  if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
  if (err instanceof DbNotConfiguredError) return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูล' }, { status: 503 });
  console.error('[api/admin/events/buddy-scan]', err);
  return NextResponse.json({ error: 'เกิดข้อผิดพลาด' }, { status: 500 });
};

/** GET — ค่าตั้งระบบสแกนตามหาพี่ + สถิติ (เจอกันแล้วกี่คู่ / สแกนผิดวันนี้) */
export async function GET(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const key = slugifyEventKey((await params).eventKey);
    if (!key) return NextResponse.json({ error: 'ไม่พบงาน' }, { status: 404 });
    const [settings, stats] = await Promise.all([getBuddyScanSettings(key), getBuddyScanStats(key)]);
    return NextResponse.json({ settings, stats }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return fail(err);
  }
}

/** PUT { settings } — บันทึกค่าตั้ง */
export async function PUT(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const key = slugifyEventKey((await params).eventKey);
    if (!key) return NextResponse.json({ error: 'ไม่พบงาน' }, { status: 404 });
    const body = (await req.json().catch(() => ({}))) as { settings?: unknown };
    const settings = await saveBuddyScanSettings(key, body.settings);
    // หน้าสมัครของน้อง/พี่อัปเดตปุ่มสแกนทันที
    await publishEventForms(key).catch(() => undefined);
    const stats = await getBuddyScanStats(key);
    return NextResponse.json({ settings, stats });
  } catch (err) {
    return fail(err);
  }
}
