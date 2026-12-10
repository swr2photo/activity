import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminToken } from '@/lib/apiAuth';
import { getSql } from '@/lib/db';
import { ANNOUNCEMENT_CHANNEL, cleanAnnouncementInput, failAnnouncement, listAllAnnouncements, mapAnnouncement } from '@/lib/announcements';
import { publishRealtime } from '@/lib/realtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET — ประกาศทั้งหมด (รวมฉบับร่าง) */
export async function GET(req: NextRequest) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    return NextResponse.json({ announcements: await listAllAnnouncements() });
  } catch (err) {
    return failAnnouncement(err);
  }
}

/** POST — สร้างประกาศ */
export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const c = cleanAnnouncementInput((await req.json().catch(() => ({}))) as Record<string, unknown>);
    if (!c.ok) return NextResponse.json({ error: c.error }, { status: 422 });
    const v = c.value;
    const [row] = await getSql()`
      insert into signup_announcements (title, body, audience, id_prefixes, event_key, form_id, pinned, published, created_by)
      values (${v.title}, ${v.body}, ${v.audience}, ${v.idPrefixes}, ${v.eventKey}, ${v.formId}, ${v.pinned}, ${v.published},
              ${admin.email ?? admin.uid})
      returning *
    `;
    publishRealtime(ANNOUNCEMENT_CHANNEL);
    return NextResponse.json({ announcement: mapAnnouncement(row) });
  } catch (err) {
    return failAnnouncement(err);
  }
}
