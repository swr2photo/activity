import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError } from '@/lib/db';
import { clearMatches, getMatchSummary, listPairs, runMatch, setPublished } from '@/lib/eventMatch';
import { slugifyEventKey } from '@/lib/signup';
import { publishEventForms } from '@/lib/realtime';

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
    await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    const key = await keyOf(params);
    if (!key) return NextResponse.json({ error: 'ไม่พบงาน' }, { status: 404 });
    const [summary, pairs] = await Promise.all([getMatchSummary(key), listPairs(key)]);
    return NextResponse.json({ summary, pairs });
  } catch (err) {
    return fail(err);
  }
}

/** POST { strategy, suffixDigits, mode } — สุ่มจับคู่ (all = ใหม่ทั้งหมด / unmatched = เติมเฉพาะน้องที่ยังไม่มีพี่) */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    const key = await keyOf(params);
    if (!key) return NextResponse.json({ error: 'ไม่พบงาน' }, { status: 404 });
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const strategy = b.strategy === 'code-line' ? 'code-line' : 'random';
    const digits = Math.min(6, Math.max(1, Math.floor(Number(b.suffixDigits) || 2)));
    const mode = b.mode === 'unmatched' ? 'unmatched' : 'all';
    const result = await runMatch(key, strategy, digits, mode);
    await publishEventForms(key);
    const [summary, pairs] = await Promise.all([getMatchSummary(key), listPairs(key)]);
    return NextResponse.json({ result, summary, pairs });
  } catch (err) {
    return fail(err);
  }
}

/** PATCH { published, revealNameAt } — ประกาศ/ซ่อนผล และตั้งเวลาเฉลยชื่อพี่ */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    const key = await keyOf(params);
    if (!key) return NextResponse.json({ error: 'ไม่พบงาน' }, { status: 404 });
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const reveal = b.revealNameAt ? new Date(String(b.revealNameAt)) : null;
    await setPublished(key, b.published === true, reveal && !Number.isNaN(reveal.getTime()) ? reveal.toISOString() : null);
    await publishEventForms(key);
    return NextResponse.json({ summary: await getMatchSummary(key) });
  } catch (err) {
    return fail(err);
  }
}

/** DELETE — ล้างผลจับคู่ทั้งหมดของงาน */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    const key = await keyOf(params);
    if (!key) return NextResponse.json({ error: 'ไม่พบงาน' }, { status: 404 });
    await clearMatches(key);
    await publishEventForms(key);
    return NextResponse.json({ summary: await getMatchSummary(key) });
  } catch (err) {
    return fail(err);
  }
}
