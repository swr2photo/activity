import { after, NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError } from '@/lib/db';
import { getCsLockStatus, lockCsNumbers, unlockCsNumbers } from '@/lib/eventMatch';
import { slugifyEventKey } from '@/lib/signup';
import { publishEventForms } from '@/lib/realtime';
import { triggerEventSheetAutoSync } from '@/lib/googleSheetsSync';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ eventKey: string }> };

const fail = (err: unknown) => {
  if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
  if (err instanceof DbNotConfiguredError) return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูล' }, { status: 503 });
  console.error('[api/admin/events/cs-lock]', err);
  return NextResponse.json({ error: 'เกิดข้อผิดพลาด' }, { status: 500 });
};

/** GET — สถานะล็อกเลข CS ของงาน */
export async function GET(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const key = slugifyEventKey((await params).eventKey);
    if (!key) return NextResponse.json({ error: 'ไม่พบงาน' }, { status: 404 });
    return NextResponse.json(await getCsLockStatus(key), { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return fail(err);
  }
}

/** POST { lock: boolean } — ล็อกเลข CS ปัจจุบัน (เขียนลงป้ายชื่อแล้ว) / ปลดล็อกให้เรียงใหม่ตามรหัส */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const key = slugifyEventKey((await params).eventKey);
    if (!key) return NextResponse.json({ error: 'ไม่พบงาน' }, { status: 404 });
    const b = (await req.json().catch(() => ({}))) as { lock?: unknown };
    const status = b.lock === false ? await unlockCsNumbers(key) : await lockCsNumbers(key);
    await publishEventForms(key);
    after(() => triggerEventSheetAutoSync(key));
    return NextResponse.json(status);
  } catch (err) {
    return fail(err);
  }
}
