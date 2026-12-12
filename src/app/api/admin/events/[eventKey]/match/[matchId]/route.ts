import { after, NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError } from '@/lib/db';
import { deletePair, getMatchSummary, listPairs, updatePairSenior } from '@/lib/eventMatch';
import { slugifyEventKey } from '@/lib/signup';
import { publishEventForms } from '@/lib/realtime';
import { triggerEventSheetAutoSync } from '@/lib/googleSheetsSync';
import { trackMatchChange } from '@/lib/matchLog';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ eventKey: string; matchId: string }> };

const fail = (err: any) => {
  if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
  if (err instanceof DbNotConfiguredError) return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูล' }, { status: 503 });
  if (err instanceof Error && !('code' in err)) return NextResponse.json({ error: err.message }, { status: 422 });
  console.error('[api/admin/events/match/pair]', err);
  return NextResponse.json({ error: 'เกิดข้อผิดพลาด' }, { status: 500 });
};

const idsOf = async (params: Ctx['params']) => {
  const p = await params;
  const matchId = Number(p.matchId);
  return { key: slugifyEventKey(p.eventKey), matchId: Number.isInteger(matchId) && matchId > 0 ? matchId : null };
};

/** PATCH { seniorAppId } — แก้ไขคู่: ย้ายน้องไปพี่อีกคน */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const { key, matchId } = await idsOf(params);
    if (!key || !matchId) return NextResponse.json({ error: 'ไม่พบงานหรือคู่จับคู่' }, { status: 404 });
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const seniorAppId = Number(b.seniorAppId);
    if (!Number.isInteger(seniorAppId) || seniorAppId <= 0) {
      return NextResponse.json({ error: 'กรุณาเลือกพี่คนใหม่' }, { status: 422 });
    }
    await trackMatchChange(key, { action: 'edit', actor: admin.email, summary: 'แก้ไขคู่ (ย้ายน้องไปพี่อีกคน)' }, () =>
      updatePairSenior(key, matchId, seniorAppId)
    );
    await publishEventForms(key);
    after(() => triggerEventSheetAutoSync(key));
    const [summary, pairs] = await Promise.all([getMatchSummary(key), listPairs(key)]);
    return NextResponse.json({ summary, pairs });
  } catch (err) {
    return fail(err);
  }
}

/** DELETE — ลบคู่รายคู่ (น้องกลับไปสถานะยังไม่มีพี่) */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const { key, matchId } = await idsOf(params);
    if (!key || !matchId) return NextResponse.json({ error: 'ไม่พบงานหรือคู่จับคู่' }, { status: 404 });
    await trackMatchChange(key, { action: 'delete', actor: admin.email, summary: 'ลบคู่' }, () => deletePair(key, matchId));
    await publishEventForms(key);
    after(() => triggerEventSheetAutoSync(key));
    const [summary, pairs] = await Promise.all([getMatchSummary(key), listPairs(key)]);
    return NextResponse.json({ summary, pairs });
  } catch (err) {
    return fail(err);
  }
}
