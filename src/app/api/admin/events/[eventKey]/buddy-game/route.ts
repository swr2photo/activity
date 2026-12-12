import { after, NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError } from '@/lib/db';
import { slugifyEventKey } from '@/lib/signup';
import { getBuddyGameSettings, saveBuddyGameSettings } from '@/lib/buddyScanStore';
import { getEventTimes, getMatchSummary, listSeniorPlayStatus, rebalanceMatches } from '@/lib/eventMatch';
import { publishEventForms } from '@/lib/realtime';
import { triggerEventSheetAutoSync } from '@/lib/googleSheetsSync';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ eventKey: string }> };

const fail = (err: unknown) => {
  if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
  if (err instanceof DbNotConfiguredError) return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูล' }, { status: 503 });
  if (err instanceof Error && !('code' in err)) return NextResponse.json({ error: err.message }, { status: 422 });
  console.error('[api/admin/events/buddy-game]', err);
  return NextResponse.json({ error: 'เกิดข้อผิดพลาด' }, { status: 500 });
};

const keyOf = async (params: Ctx['params']) => slugifyEventKey((await params).eventKey);
const noStore = { headers: { 'Cache-Control': 'no-store' } };

async function snapshot(key: string) {
  const [settings, seniors, times] = await Promise.all([getBuddyGameSettings(key), listSeniorPlayStatus(key), getEventTimes(key)]);
  return { settings, seniors, times };
}

/** GET — ค่าตั้งเกมพี่ฉลาก + สถานะพี่ทุกคน (น้องกี่คน / คำใบ้ / เช็กอิน / ร่วมเล่น) */
export async function GET(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const key = await keyOf(params);
    if (!key) return NextResponse.json({ error: 'ไม่พบงาน' }, { status: 404 });
    return NextResponse.json(await snapshot(key), noStore);
  } catch (err) {
    return fail(err);
  }
}

/** PUT { settings } — บันทึกค่าตั้ง (รวมรายชื่อพี่ที่ไม่ร่วมเล่น) */
export async function PUT(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const key = await keyOf(params);
    if (!key) return NextResponse.json({ error: 'ไม่พบงาน' }, { status: 404 });
    const body = (await req.json().catch(() => ({}))) as { settings?: unknown };
    await saveBuddyGameSettings(key, body.settings);
    // บัตร/หน้าจับคู่ของน้องและพี่อัปเดตตามค่าใหม่ทันที
    await publishEventForms(key).catch(() => undefined);
    return NextResponse.json(await snapshot(key), noStore);
  } catch (err) {
    return fail(err);
  }
}

/** POST { apply, moveFound } — ปรับสมดุลคู่ (apply=false ดูแผนก่อน ไม่บันทึก) */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const key = await keyOf(params);
    if (!key) return NextResponse.json({ error: 'ไม่พบงาน' }, { status: 404 });
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const plan = await rebalanceMatches(key, { dryRun: b.apply !== true, moveFound: b.moveFound === true });
    if (plan.applied) {
      await publishEventForms(key).catch(() => undefined);
      after(() => triggerEventSheetAutoSync(key));
    }
    const [snap, summary] = await Promise.all([snapshot(key), getMatchSummary(key)]);
    return NextResponse.json({ plan, summary, ...snap }, noStore);
  } catch (err) {
    return fail(err);
  }
}
