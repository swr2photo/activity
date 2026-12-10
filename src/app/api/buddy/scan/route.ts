import { after, NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyUserToken } from '@/lib/apiAuth';
import { DbNotConfiguredError } from '@/lib/db';
import { scanBuddyBadge } from '@/lib/buddyScan';
import { publishRealtime, RealtimeChannel } from '@/lib/realtime';
import { triggerEventSheetAutoSyncByAppId } from '@/lib/googleSheetsSync';
import { syncSignupCheckinToLinkedActivity } from '@/lib/eventActivityLink';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/buddy/scan { text } — น้องสแกน QR บนบัตรเข้างานของพี่ที่หาเจอ
 * ตรวจว่าเป็นคู่จริง → บันทึก "เจอแล้ว" (+ เฉลยชื่อ + เช็กอินทั้งคู่ ตามค่าตั้งของงาน)
 * สแกนผิดถูกนับ และพักการสแกนเมื่อผิดครบกำหนด (กันไล่สแกนบัตรพี่ทุกคน)
 */
export async function POST(req: NextRequest) {
  try {
    const { uid } = await verifyUserToken(req);
    const body = (await req.json().catch(() => ({}))) as { text?: unknown };
    const text = typeof body.text === 'string' ? body.text.slice(0, 500) : '';
    const r = await scanBuddyBadge({ uid, text });
    if (!r.ok) {
      return NextResponse.json(
        { error: r.message, code: r.code, remaining: r.remaining ?? null, retryAt: r.retryAt ?? null },
        { status: r.status, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    if (!r.already) {
      publishRealtime(...r.touchedFormIds.map((id) => RealtimeChannel.signupForm(id)));
      if (r.checkedInAppIds.length) {
        after(async () => {
          await Promise.all(
            r.checkedInAppIds.flatMap((id) => [triggerEventSheetAutoSyncByAppId(id), syncSignupCheckinToLinkedActivity(id)])
          );
        });
      }
    }
    return NextResponse.json(
      { ok: true, already: r.already, foundAt: r.foundAt, revealed: r.revealed, checkedIn: r.checkedIn, slug: r.juniorFormSlug },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof DbNotConfiguredError) return NextResponse.json({ error: 'ระบบยังไม่พร้อมใช้งาน' }, { status: 503 });
    console.error('[api/buddy/scan]', err);
    return NextResponse.json({ error: 'เกิดข้อผิดพลาด กรุณาลองใหม่' }, { status: 500 });
  }
}
