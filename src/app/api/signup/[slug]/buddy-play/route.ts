import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyUserToken } from '@/lib/apiAuth';
import { DbNotConfiguredError, getSql } from '@/lib/db';
import { getFormBySlug, mapApplication } from '@/lib/signup';
import { getSeniorPlayState } from '@/lib/eventMatch';
import { setSeniorChoice } from '@/lib/buddyScanStore';
import { publishEventForms } from '@/lib/realtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ slug: string }> };

const LOCK_MESSAGE = {
  off: 'ทีมงานปิดเมนูนี้แล้ว',
  admin: 'ทีมงานตั้งให้คุณไม่ร่วมเล่นในรอบนี้',
  published: 'ประกาศผลจับคู่แล้ว — หากต้องการเปลี่ยน กรุณาติดต่อทีมงาน',
  deadline: 'เลยเวลายืนยันแล้ว — หากต้องการเปลี่ยน กรุณาติดต่อทีมงาน',
} as const;

/** POST /api/signup/:slug/buddy-play { playing } — พี่ยืนยันว่าจะเล่น / ไม่เล่นเกมจับคู่ */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    const { slug } = await params;
    const { uid } = await verifyUserToken(req);
    const body = (await req.json().catch(() => ({}))) as { playing?: unknown };
    if (typeof body.playing !== 'boolean') return NextResponse.json({ error: 'คำตอบไม่ถูกต้อง' }, { status: 400 });

    const form = await getFormBySlug(slug);
    if (!form || form.role !== 'senior' || !form.eventKey) return NextResponse.json({ error: 'ไม่พบฟอร์มนี้' }, { status: 404 });
    const [row] = await getSql()`select * from signup_applications where form_id = ${form.id} and firebase_uid = ${uid} limit 1`;
    const app = row ? mapApplication(row) : null;
    if (!app || !app.attending || app.status === 'cancelled' || app.status === 'rejected') {
      return NextResponse.json({ error: 'ต้องสมัครและยืนยันเข้าร่วมงานก่อน' }, { status: 403 });
    }

    const appRef = { id: app.id, studentId: app.studentId ?? null };
    const before = await getSeniorPlayState(form.eventKey, appRef);
    if (before.lock) return NextResponse.json({ error: LOCK_MESSAGE[before.lock], state: before }, { status: 409 });

    await setSeniorChoice(form.eventKey, app.id, body.playing);
    // หน้าแอดมินและหน้างานอัปเดตตามทันที
    await publishEventForms(form.eventKey).catch(() => undefined);
    return NextResponse.json({ state: await getSeniorPlayState(form.eventKey, appRef) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof DbNotConfiguredError) return NextResponse.json({ error: 'ระบบยังไม่พร้อมใช้งาน' }, { status: 503 });
    console.error('[api/signup/buddy-play]', err);
    return NextResponse.json({ error: 'บันทึกไม่สำเร็จ กรุณาลองใหม่' }, { status: 500 });
  }
}
