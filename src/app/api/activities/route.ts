import { NextRequest, NextResponse } from 'next/server';
import { getCachedActivities, loadActivitiesUpdatedSince } from '@/lib/activitiesServer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CACHE_CONTROL = 'public, max-age=0, s-maxage=30, stale-while-revalidate=120';

export async function GET(req: NextRequest) {
  try {
    const sinceRaw = req.nextUrl.searchParams.get('since');
    if (sinceRaw) {
      const sinceMs = Number(sinceRaw);
      if (Number.isFinite(sinceMs) && sinceMs > 0) {
        const items = await loadActivitiesUpdatedSince(sinceMs);
        return NextResponse.json(
          { activities: items, syncedAt: Date.now() },
          { headers: { 'Cache-Control': 'no-store' } }
        );
      }
    }

    const { items, syncedAt } = await getCachedActivities();
    return NextResponse.json(
      { activities: items, syncedAt },
      { headers: { 'Cache-Control': CACHE_CONTROL } }
    );
  } catch (err) {
    console.error('[api/activities] error:', err);
    return NextResponse.json({ error: 'failed to load activities' }, { status: 500 });
  }
}
