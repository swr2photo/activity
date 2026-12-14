import 'server-only';
import { unstable_cache } from 'next/cache';
import { getGlobalSiteSettingsDb } from '@/lib/activitiesDb';
import { publicHeroUrl } from '@/lib/inlineMediaCore';
import {
  resolveHeroCover,
  type ResolvedHeroCover,
} from '@/lib/heroCover';

const getCachedHeroCover = unstable_cache(
  async (): Promise<ResolvedHeroCover> => {
    const dbSettings = await getGlobalSiteSettingsDb();
    const cover = resolveHeroCover(dbSettings?.heroCover ?? null, {
      videoUrl: process.env.NEXT_PUBLIC_HERO_VIDEO_URL || '',
      posterUrl: process.env.NEXT_PUBLIC_HERO_POSTER_URL || '',
    });
    // รูปปกที่อัปโหลดเก็บเป็น base64 → ลิงก์รูปแยกที่แคชได้ (ไม่ฝัง ~100 kB ลงทุกหน้า)
    return { ...cover, imageUrl: publicHeroUrl(cover.imageUrl) ?? '', posterUrl: publicHeroUrl(cover.posterUrl) ?? '' };
  },
  ['site-hero-cover-neon-v2'],
  { revalidate: 60, tags: ['hero-cover', 'site-config'] }
);

export async function getInitialHeroCover(): Promise<ResolvedHeroCover> {
  try {
    return await getCachedHeroCover();
  } catch (err) {
    console.error('[heroCoverServer] load failed:', err);
    return resolveHeroCover(null, {
      videoUrl: process.env.NEXT_PUBLIC_HERO_VIDEO_URL || '',
      posterUrl: process.env.NEXT_PUBLIC_HERO_POSTER_URL || '',
    });
  }
}
