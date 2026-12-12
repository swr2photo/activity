import { after, NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError } from '@/lib/db';
import { slugifyEventKey } from '@/lib/signup';
import { getBuddyGameSettings, getSeniorTracks, saveBuddyGameSettings, saveSeniorTracks } from '@/lib/buddyScanStore';
import { applySeniorTrack, countTracks, parseStudentIds } from '@/lib/buddyGameCore';
import { getEventTimes, getMatchSummary, listSeniorPlayStatus, rebalanceMatches } from '@/lib/eventMatch';
import { publishEventForms } from '@/lib/realtime';
import { triggerEventSheetAutoSync } from '@/lib/googleSheetsSync';
import { listMatchLog, trackMatchChange, undoMatchChange } from '@/lib/matchLog';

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
  const [settings, seniors, times, log, tracks] = await Promise.all([
    getBuddyGameSettings(key),
    listSeniorPlayStatus(key),
    getEventTimes(key),
    listMatchLog(key),
    getSeniorTracks(key),
  ]);
  return { settings, seniors, times, log, tracks: countTracks(tracks) };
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
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const key = await keyOf(params);
    if (!key) return NextResponse.json({ error: 'ไม่พบงาน' }, { status: 404 });
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    // ตั้งสาขาของพี่จากรายชื่อที่วางมา { track: { label, ids, replace } } (label ว่าง = ลบสาขาของรหัสที่ระบุ)
    if (b.track && typeof b.track === 'object') {
      const t = b.track as { label?: unknown; ids?: unknown; replace?: unknown };
      const ids = parseStudentIds(String(t.ids ?? ''));
      if (ids.length === 0) throw new Error('ไม่พบรหัสนักศึกษา 10 หลักในรายชื่อที่วาง');
      const next = applySeniorTrack(await getSeniorTracks(key), String(t.label ?? ''), ids, t.replace === true);
      await saveSeniorTracks(key, next);
      after(() => triggerEventSheetAutoSync(key));
      return NextResponse.json({ trackIds: ids.length, ...(await snapshot(key)) }, noStore);
    }

    // ย้อนกลับรายการในประวัติการเปลี่ยนคู่
    if (b.undo !== undefined) {
      const undone = await undoMatchChange(key, Number(b.undo), admin.email);
      await publishEventForms(key).catch(() => undefined);
      after(() => triggerEventSheetAutoSync(key));
      const [snap, summary] = await Promise.all([snapshot(key), getMatchSummary(key)]);
      return NextResponse.json({ undone, summary, ...snap }, noStore);
    }

    const moveFound = b.moveFound === true;
    const plan =
      b.apply === true
        ? await trackMatchChange(key, { action: 'rebalance', actor: admin.email, summary: 'ปรับสมดุลน้องต่อพี่' }, () =>
            rebalanceMatches(key, { dryRun: false, moveFound })
          )
        : await rebalanceMatches(key, { dryRun: true, moveFound });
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
