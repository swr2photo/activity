import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyUserToken } from '@/lib/apiAuth';
import { issueGeoChallenge } from '@/lib/geoGuard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/register/geo-challenge?code=ACT01 — รหัสรอบตรวจตำแหน่ง (ใช้ได้ 5 นาที)
 * พิกัดที่ส่งมาลงทะเบียนต้องเก็บหลังเวลานี้ → กันการส่งพิกัดชุดเก่า/ที่บันทึกไว้ซ้ำ
 */
export async function GET(req: NextRequest) {
  try {
    const { uid } = await verifyUserToken(req);
    const code = String(req.nextUrl.searchParams.get('code') || '').trim().toUpperCase();
    if (!/^\S{1,64}$/.test(code)) return NextResponse.json({ error: 'รหัสกิจกรรมไม่ถูกต้อง' }, { status: 400 });
    const serverNow = Date.now();
    return NextResponse.json(
      { challenge: issueGeoChallenge(uid, code, serverNow), serverNow },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: 'เกิดข้อผิดพลาด' }, { status: 500 });
  }
}
