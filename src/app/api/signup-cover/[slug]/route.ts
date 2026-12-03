import { NextRequest, NextResponse } from 'next/server';
import { getSql, isDbConfigured } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ slug: string }> };

/**
 * GET /api/signup-cover/:slug?v=<version> — รูปหัวฟอร์ม
 * มี ?v= (เปลี่ยนทุกครั้งที่อัปโหลดใหม่) → cache ได้ยาวทั้งเบราว์เซอร์และ CDN
 */
export async function GET(req: NextRequest, { params }: Ctx) {
  const { slug } = await params;
  if (!isDbConfigured() || !/^[a-z0-9][a-z0-9-]{2,39}$/.test(slug)) return new NextResponse(null, { status: 404 });
  try {
    const [row] = await getSql()`
      select c.mime, c.data_b64 from signup_form_covers c
      join signup_forms f on f.id = c.form_id
      where f.slug = ${slug}
    `;
    if (!row) return new NextResponse(null, { status: 404 });
    const versioned = req.nextUrl.searchParams.has('v');
    return new NextResponse(new Uint8Array(Buffer.from(row.data_b64, 'base64')), {
      headers: {
        'Content-Type': row.mime,
        'Cache-Control': versioned ? 'public, max-age=31536000, immutable' : 'public, max-age=60, s-maxage=300',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    console.error('[api/signup-cover]', err);
    return new NextResponse(null, { status: 500 });
  }
}
