import { after, NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError } from '@/lib/db';
import { clearMatches, getMatchSummary, listPairs, listSeniorOptions, runMatch, setPublished } from '@/lib/eventMatch';
import { slugifyEventKey } from '@/lib/signup';
import { publishEventForms } from '@/lib/realtime';
import { triggerEventSheetAutoSync } from '@/lib/googleSheetsSync';
import { trackMatchChange } from '@/lib/matchLog';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ eventKey: string }> };

const fail = (err: any) => {
  if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
  if (err instanceof DbNotConfiguredError) return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูล' }, { status: 503 });
  if (err instanceof Error && !('code' in err)) return NextResponse.json({ error: err.message }, { status: 422 });
  console.error('[api/admin/events/match]', err);
  return NextResponse.json({ error: 'เกิดข้อผิดพลาด' }, { status: 500 });
};

const keyOf = async (params: Ctx['params']) => slugifyEventKey((await params).eventKey);

/** GET — สรุปผลจับคู่ + รายการคู่ทั้งหมด */
export async function GET(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const key = await keyOf(params);
    if (!key) return NextResponse.json({ error: 'ไม่พบงาน' }, { status: 404 });
    const [summary, pairs, seniors] = await Promise.all([getMatchSummary(key), listPairs(key), listSeniorOptions(key)]);
    return NextResponse.json({ summary, pairs, seniors });
  } catch (err) {
    return fail(err);
  }
}

/** POST { strategy, suffixDigits, mode } — สุ่มจับคู่ (all = ใหม่ทั้งหมด / unmatched = เติมเฉพาะน้องที่ยังไม่มีพี่) */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const key = await keyOf(params);
    if (!key) return NextResponse.json({ error: 'ไม่พบงาน' }, { status: 404 });
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const strategy = b.strategy === 'code-line' ? 'code-line' : 'random';
    const digits = Math.min(6, Math.max(1, Math.floor(Number(b.suffixDigits) || 2)));
    const mode = b.mode === 'unmatched' ? 'unmatched' : 'all';
    // รุ่นที่นำไปสุ่ม (ไม่ส่ง = ทุกรุ่น) เช่น seniorCohorts: ['68'] = จับเฉพาะพี่ปี 2
    const cohortList = (v: unknown) =>
      Array.isArray(v) ? Array.from(new Set(v.map(String).filter((x) => /^(\d{2})?$/.test(x)))).slice(0, 20) : null;
    const seniorCohorts = cohortList(b.seniorCohorts);
    // สุ่มใหม่ทั้งหมด: ค่าเริ่มต้นไม่ให้น้องได้พี่คนเดิม (ส่ง avoidPrevious: false เพื่อปิด)
    const avoidPrevious = mode === 'all' && b.avoidPrevious !== false;
    const result = await trackMatchChange(
      key,
      {
        action: mode === 'all' ? 'run_all' : 'run_unmatched',
        actor: admin.email,
        summary: `${mode === 'all' ? 'สุ่มใหม่ทั้งหมด' : 'สุ่มเติมน้องที่ยังไม่มีพี่'}${seniorCohorts?.length ? ` · พี่ชั้นปี ${seniorCohorts.join(', ')}` : ''}${
          avoidPrevious ? ' · ไม่ให้น้องได้พี่คนเดิม' : ''
        }`,
      },
      () =>
        runMatch(
          key,
          strategy,
          digits,
          mode,
          {
            juniorCohorts: cohortList(b.juniorCohorts),
            seniorCohorts,
          },
          { avoidPrevious }
        )
    );
    await publishEventForms(key);
    after(() => triggerEventSheetAutoSync(key));
    const [summary, pairs] = await Promise.all([getMatchSummary(key), listPairs(key)]);
    return NextResponse.json({ result, summary, pairs });
  } catch (err) {
    return fail(err);
  }
}

/** PATCH { published, revealNameAt } — ประกาศ/ซ่อนผล และตั้งเวลาเฉลยชื่อพี่ */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const key = await keyOf(params);
    if (!key) return NextResponse.json({ error: 'ไม่พบงาน' }, { status: 404 });
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const reveal = b.revealNameAt ? new Date(String(b.revealNameAt)) : null;
    await setPublished(key, b.published === true, reveal && !Number.isNaN(reveal.getTime()) ? reveal.toISOString() : null);
    await publishEventForms(key);
    after(() => triggerEventSheetAutoSync(key));
    return NextResponse.json({ summary: await getMatchSummary(key) });
  } catch (err) {
    return fail(err);
  }
}

/** DELETE — ล้างผลจับคู่ทั้งหมดของงาน (ย้อนกลับได้จากประวัติ) */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const key = await keyOf(params);
    if (!key) return NextResponse.json({ error: 'ไม่พบงาน' }, { status: 404 });
    await trackMatchChange(key, { action: 'clear', actor: admin.email, summary: 'ล้างผลจับคู่ทั้งหมด' }, () => clearMatches(key));
    await publishEventForms(key);
    after(() => triggerEventSheetAutoSync(key));
    return NextResponse.json({ summary: await getMatchSummary(key) });
  } catch (err) {
    return fail(err);
  }
}
