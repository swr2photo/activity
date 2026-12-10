import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { getSql, isDbConfigured } from '@/lib/db';
import { mapShortLinkVisitRow } from '@/lib/activitiesDb';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await verifyAdminToken(req);
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'Database is not configured' }, { status: 503 });
    }

    const sql = getSql();
    const { searchParams } = new URL(req.url);
    const linkId = searchParams.get('linkId')?.trim() || '';
    const code = searchParams.get('code')?.trim() || '';
    const limit = Math.min(2000, Math.max(1, Number(searchParams.get('limit') || 500)));

    let rows: Array<Record<string, any>> = [];
    if (linkId) {
      rows = (await sql`
        select * from short_link_visits
        where link_id = ${linkId}
        order by visited_at desc
        limit ${limit}
      `) as Array<Record<string, any>>;
    } else if (code) {
      rows = (await sql`
        select * from short_link_visits
        where lower(code) = lower(${code})
        order by visited_at desc
        limit ${limit}
      `) as Array<Record<string, any>>;
    } else {
      rows = (await sql`
        select * from short_link_visits
        order by visited_at desc
        limit ${limit}
      `) as Array<Record<string, any>>;
    }

    return NextResponse.json({
      visits: rows.map(mapShortLinkVisitRow),
    });
  } catch (err: any) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[GET /api/admin/short-links/visits] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถโหลดสถิติการเข้าชมได้' }, { status: 500 });
  }
}
