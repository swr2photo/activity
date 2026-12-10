import type { MetadataRoute } from 'next';
import { getPsuNetworkAccessCached } from '@/lib/psuNetworkServer';

export const dynamic = 'force-dynamic';

/** robots.txt แบบไดนามิก — เมื่อเปิด "บล็อก Search Engine" หรือ "โหมดเฉพาะเน็ต ม.อ." จะ Disallow ทุกบอททันที */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const settings = await getPsuNetworkAccessCached();
  if (settings.blockSearchIndexing || settings.enabled) {
    return {
      rules: [
        {
          userAgent: '*',
          disallow: '/',
        },
      ],
    };
  }

  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: ['/admin', '/api', '/card', '/psu-network-only'],
      },
    ],
  };
}
