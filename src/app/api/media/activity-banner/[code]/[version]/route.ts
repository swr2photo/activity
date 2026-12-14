import { NextResponse } from 'next/server';
import { getSql, isDbConfigured } from '@/lib/db';
import { dataUrlImageResponse } from '@/lib/inlineMediaServer';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ code: string; version: string }> };

/** GET /api/media/activity-banner/:code/:version — แบนเนอร์กิจกรรมที่เก็บเป็น base64 ในฐานข้อมูล */
export async function GET(_req: Request, { params }: Ctx) {
  const { code, version } = await params;
  const activityCode = decodeURIComponent(code || '').trim().toUpperCase();
  if (!isDbConfigured() || !/^[A-Z0-9_-]{1,64}$/.test(activityCode) || !/^[a-z0-9]{1,16}$/.test(version)) {
    return new NextResponse(null, { status: 404 });
  }
  try {
    const [row] = (await getSql()`
      select banner_url from activities where upper(activity_code) = ${activityCode} limit 1
    `) as Array<{ banner_url: string | null }>;
    return dataUrlImageResponse(row?.banner_url, version);
  } catch (err) {
    console.error('[api/media/activity-banner]', err);
    return new NextResponse(null, { status: 500 });
  }
}
