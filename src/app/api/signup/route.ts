import { NextResponse } from 'next/server';
import { getSql, isDbConfigured } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/signup — ฟอร์มที่กำลังเปิดรับสมัคร (ใช้แสดงแบนเนอร์บนหน้าแรก) */
export async function GET() {
  if (!isDbConfigured()) return NextResponse.json({ forms: [] });
  try {
    const rows = await getSql()`
      select f.slug, f.title, f.closes_at, f.capacity, f.eligibility, f.cohort,
             (select count(*)::int from signup_applications a where a.form_id = f.id and a.status <> 'cancelled') as active
      from signup_forms f
      where f.is_open
        and (f.opens_at is null or f.opens_at <= now())
        and (f.closes_at is null or f.closes_at > now())
      order by f.closes_at nulls last, f.created_at desc
      limit 5
    `;
    return NextResponse.json(
      {
        forms: rows.map((r: any) => ({
          slug: r.slug,
          title: r.title,
          closesAt: r.closes_at ? new Date(r.closes_at).toISOString() : null,
          capacity: r.capacity,
          active: r.active,
          eligibility: r.eligibility,
          cohort: r.cohort,
        })),
      },
      { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=30, stale-while-revalidate=60' } }
    );
  } catch (err) {
    console.error('[api/signup]', err);
    return NextResponse.json({ forms: [] });
  }
}
