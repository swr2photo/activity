import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminToken } from '@/lib/apiAuth';
import { getSql } from '@/lib/db';
import { ANNOUNCEMENT_CHANNEL, cleanAnnouncementInput, failAnnouncement, mapAnnouncement } from '@/lib/announcements';
import { publishRealtime } from '@/lib/realtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };
const idOf = async (params: Ctx['params']) => {
  const { id } = await params;
  return /^\d{1,12}$/.test(id) ? Number(id) : null;
};

/** PUT — แก้ไขประกาศ (ส่งข้อมูลทั้งชุด) */
export async function PUT(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const id = await idOf(params);
    if (!id) return NextResponse.json({ error: 'ไม่พบประกาศ' }, { status: 404 });
    const c = cleanAnnouncementInput((await req.json().catch(() => ({}))) as Record<string, unknown>);
    if (!c.ok) return NextResponse.json({ error: c.error }, { status: 422 });
    const v = c.value;
    const [row] = await getSql()`
      update signup_announcements set
        title = ${v.title}, body = ${v.body}, audience = ${v.audience}, id_prefixes = ${v.idPrefixes},
        event_key = ${v.eventKey}, form_id = ${v.formId}, pinned = ${v.pinned}, published = ${v.published},
        updated_at = now()
      where id = ${id}
      returning *
    `;
    if (!row) return NextResponse.json({ error: 'ไม่พบประกาศ' }, { status: 404 });
    publishRealtime(ANNOUNCEMENT_CHANNEL);
    return NextResponse.json({ announcement: mapAnnouncement(row) });
  } catch (err) {
    return failAnnouncement(err);
  }
}

/** DELETE — ลบประกาศ */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const id = await idOf(params);
    if (!id) return NextResponse.json({ error: 'ไม่พบประกาศ' }, { status: 404 });
    const rows = await getSql()`delete from signup_announcements where id = ${id} returning id`;
    if (!rows[0]) return NextResponse.json({ error: 'ไม่พบประกาศ' }, { status: 404 });
    publishRealtime(ANNOUNCEMENT_CHANNEL);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return failAnnouncement(err);
  }
}
