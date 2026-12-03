import { NextRequest, NextResponse } from 'next/server';
import { verifyUserToken } from '@/lib/apiAuth';
import { getSql, isDbConfigured } from '@/lib/db';
import { listAnnouncementsFor, studentIdFromEmail } from '@/lib/announcements';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/announcements[?form=<slug>] — ประกาศที่ผู้ชมคนนี้ควรเห็น
 * แนบ Authorization มาด้วย → รวมประกาศตามชั้นปี (รหัสนักศึกษา) และของงาน/ฟอร์มที่ผู้ใช้สมัครไว้
 */
export async function GET(req: NextRequest) {
  if (!isDbConfigured()) return NextResponse.json({ announcements: [] });
  try {
    let uid: string | null = null;
    let studentId: string | null = null;
    if (req.headers.get('authorization')) {
      try {
        const u = await verifyUserToken(req);
        uid = u.uid;
        studentId = studentIdFromEmail(u.email);
      } catch {
        // token หมดอายุ/ไม่ถูกต้อง → แสดงแบบผู้เยี่ยมชม
      }
    }

    let formId: string | null = null;
    let eventKey: string | null = null;
    const slug = req.nextUrl.searchParams.get('form');
    if (slug && /^[a-z0-9-]{3,40}$/.test(slug)) {
      const [f] = await getSql()`select id, event_key from signup_forms where slug = ${slug}`;
      formId = f?.id ?? null;
      eventKey = f?.event_key ?? null;
    }

    const announcements = await listAnnouncementsFor({ uid, studentId, formId, eventKey });
    return NextResponse.json({ announcements }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/announcements]', err);
    return NextResponse.json({ announcements: [] });
  }
}
