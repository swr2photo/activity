import { NextRequest, NextResponse } from 'next/server';
import { isDbConfigured } from '@/lib/db';
import { getSpecialArt } from '@/lib/specialCards';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ typeId: string }> };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/card-art/:typeId?v= — รูปลายกำหนดเองของประเภทบัตรพิเศษ
 * โดเมนเดียวกับหน้าเว็บ → วาดลง canvas / WebGL ได้ไม่ติด CORS; URL มี ?v= ตามเวอร์ชันจึงเก็บแคชได้นาน
 */
export async function GET(_req: NextRequest, { params }: Ctx) {
  const { typeId } = await params;
  if (!UUID_RE.test(typeId) || !isDbConfigured()) return new NextResponse(null, { status: 404 });
  const art = await getSpecialArt(typeId);
  if (!art) return new NextResponse(null, { status: 404, headers: { 'Cache-Control': 'public, max-age=60' } });
  return new NextResponse(art.bytes as BodyInit, {
    headers: {
      'Content-Type': art.mime,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
