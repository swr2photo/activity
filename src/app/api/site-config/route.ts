import { NextResponse } from 'next/server';
import { getPublicSiteConfig } from '@/lib/siteConfigServer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/site-config — ค่าตั้งค่าสาธารณะของเว็บ (ช่องทางเข้าสู่ระบบ + สถานะเปิด-ปิดระบบทรานสคริปต์) */
export async function GET() {
  const { loginProviders, transcriptSystemEnabled } = await getPublicSiteConfig();
  return NextResponse.json(
    { loginProviders, transcriptSystemEnabled },
    {
      headers: {
        'Cache-Control': 'public, max-age=10, s-maxage=60, stale-while-revalidate=120',
      },
    }
  );
}
