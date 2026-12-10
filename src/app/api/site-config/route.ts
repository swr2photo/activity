import { NextResponse } from 'next/server';
import { getInitialLoginProviders } from '@/lib/siteConfigServer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/site-config — ค่าตั้งค่าสาธารณะของเว็บ (ช่องทางเข้าสู่ระบบที่แอดมินเปิดใช้งาน) */
export async function GET() {
  const loginProviders = await getInitialLoginProviders();
  return NextResponse.json(
    { loginProviders },
    {
      headers: {
        'Cache-Control': 'public, max-age=10, s-maxage=60, stale-while-revalidate=120',
      },
    }
  );
}
