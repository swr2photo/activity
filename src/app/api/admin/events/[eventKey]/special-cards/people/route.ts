import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError } from '@/lib/db';
import { slugifyEventKey } from '@/lib/signup';
import { searchEventPeople } from '@/lib/specialCards';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ eventKey: string }> };

/** GET ?q= — ค้นหาคนในระบบเพื่อออกบัตรพิเศษ (ผู้สมัครของงานนี้ก่อน แล้วรายชื่อนักศึกษา) */
export async function GET(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const key = slugifyEventKey((await params).eventKey);
    if (!key) return NextResponse.json({ error: 'ไม่พบงาน' }, { status: 404 });
    const people = await searchEventPeople(key, req.nextUrl.searchParams.get('q') ?? '');
    return NextResponse.json({ people }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof DbNotConfiguredError) return NextResponse.json({ people: [] });
    console.error('[api/admin/events/special-cards/people]', err);
    return NextResponse.json({ error: 'เกิดข้อผิดพลาด' }, { status: 500 });
  }
}
