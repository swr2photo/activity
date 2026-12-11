import { after, NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyUserToken } from '@/lib/apiAuth';
import { DbNotConfiguredError, isDbConfigured } from '@/lib/db';
import {
  dispatchSurveyReminders,
  listUserNotifications,
  markAllNotificationsRead,
  shouldDispatchNow,
  userChannel,
} from '@/lib/userNotify';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const fail = (err: unknown) => {
  if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
  if (err instanceof DbNotConfiguredError) return NextResponse.json({ items: [], unread: 0 });
  console.error('[api/me/notifications]', err);
  return NextResponse.json({ error: 'เกิดข้อผิดพลาด' }, { status: 500 });
};

/** GET — การแจ้งเตือนของฉัน (ล่าสุด 30) + จำนวนยังไม่อ่าน + ช่องเรียลไทม์ */
export async function GET(req: NextRequest) {
  try {
    const { uid } = await verifyUserToken(req);
    if (!isDbConfigured()) return NextResponse.json({ items: [], unread: 0, channel: null });
    const data = await listUserNotifications(uid);
    // ส่งแจ้งเตือนแบบประเมินที่ถึงเวลา (ทำหลังตอบกลับ ไม่ทำให้ช้า)
    if (shouldDispatchNow()) after(() => dispatchSurveyReminders({ origin: req.nextUrl.origin }).catch(() => undefined));
    return NextResponse.json({ ...data, channel: userChannel(uid) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return fail(err);
  }
}

/** POST { action: 'read_all' } — ทำเครื่องหมายว่าอ่านแล้วทั้งหมด */
export async function POST(req: NextRequest) {
  try {
    const { uid } = await verifyUserToken(req);
    const body = (await req.json().catch(() => ({}))) as { action?: string };
    if (body.action === 'read_all') await markAllNotificationsRead(uid);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return fail(err);
  }
}
