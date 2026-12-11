import { after, NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError, getSql } from '@/lib/db';
import { verifyCardToken } from '@/lib/eventCard';
import { loadSpecialCard, verifySpecialCardToken } from '@/lib/specialCards';
import { publishRealtime, RealtimeChannel } from '@/lib/realtime';
import { triggerEventSheetAutoSyncByAppId } from '@/lib/googleSheetsSync';
import { syncSignupCheckinToLinkedActivity } from '@/lib/eventActivityLink';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ token: string }> };

const fail = (err: any) => {
  if (err instanceof ApiAuthError) return NextResponse.json({ error: 'เฉพาะทีมงาน (แอดมิน) เท่านั้น' }, { status: err.status });
  if (err instanceof DbNotConfiguredError) return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูล' }, { status: 503 });
  console.error('[api/event-card/checkin]', err);
  return NextResponse.json({ error: 'เกิดข้อผิดพลาด' }, { status: 500 });
};

/** POST — ทีมงานสแกน QR บนบัตรแล้วกดเช็กอิน (ครั้งแรกเท่านั้น — สแกนซ้ำจะได้เวลาเดิมกลับไป) */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'checkin_scan' });
    const token = (await params).token;
    const specialId = verifySpecialCardToken(token);
    if (specialId) {
      const sc = await loadSpecialCard(specialId);
      if (!sc || sc.card.revoked || !sc.type.allowCheckin) {
        return NextResponse.json({ error: 'บัตรนี้ใช้เช็กอินไม่ได้' }, { status: 409 });
      }
      const [r] = await getSql()`
        update event_special_cards set checked_in_at = coalesce(checked_in_at, now()), updated_at = now()
        where id = ${specialId} and not revoked returning checked_in_at
      `;
      return NextResponse.json({ checkedInAt: r?.checked_in_at ?? null });
    }
    const appId = verifyCardToken(token);
    if (!appId) return NextResponse.json({ error: 'บัตรไม่ถูกต้อง' }, { status: 404 });
    const sql = getSql();
    const [row] = await sql`
      update signup_applications
      set checked_in_at = coalesce(checked_in_at, now())
      where id = ${appId} and attending and status not in ('cancelled', 'rejected')
      returning checked_in_at, form_id
    `;
    if (!row) return NextResponse.json({ error: 'บัตรนี้ใช้เช็กอินไม่ได้ (ยกเลิก/ไม่เข้าร่วม)' }, { status: 409 });
    publishRealtime(RealtimeChannel.signupForm(row.form_id));
    after(async () => {
      await Promise.all([
        triggerEventSheetAutoSyncByAppId(appId),
        syncSignupCheckinToLinkedActivity(appId),
      ]);
    });
    return NextResponse.json({ checkedInAt: row.checked_in_at });
  } catch (err) {
    return fail(err);
  }
}

/** DELETE — ยกเลิกการเช็กอิน (กรณีกดผิดคน) */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'checkin_scan' });
    const token = (await params).token;
    const specialId = verifySpecialCardToken(token);
    if (specialId) {
      await getSql()`update event_special_cards set checked_in_at = null, updated_at = now() where id = ${specialId}`;
      return NextResponse.json({ checkedInAt: null });
    }
    const appId = verifyCardToken(token);
    if (!appId) return NextResponse.json({ error: 'บัตรไม่ถูกต้อง' }, { status: 404 });
    const [row] = await getSql()`update signup_applications set checked_in_at = null where id = ${appId} returning form_id`;
    if (row) {
      publishRealtime(RealtimeChannel.signupForm(row.form_id));
      after(() => triggerEventSheetAutoSyncByAppId(appId));
    }
    return NextResponse.json({ checkedInAt: null });
  } catch (err) {
    return fail(err);
  }
}
