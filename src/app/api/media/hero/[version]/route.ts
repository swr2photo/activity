import { NextResponse } from 'next/server';
import { getGlobalSiteSettingsDb } from '@/lib/activitiesDb';
import { dataUrlVersion, isServableDataUrl } from '@/lib/inlineMediaCore';
import { dataUrlImageResponse } from '@/lib/inlineMediaServer';

export const runtime = 'nodejs';

type Ctx = { params: Promise<{ version: string }> };

/** GET /api/media/hero/:version — รูปปกหน้าแรก (หรือภาพโปสเตอร์ของวิดีโอ) ที่เก็บเป็น base64 */
export async function GET(_req: Request, { params }: Ctx) {
  const { version } = await params;
  if (!/^[a-z0-9]{1,16}$/.test(version)) return new NextResponse(null, { status: 404 });
  try {
    const hero = (await getGlobalSiteSettingsDb())?.heroCover;
    const candidates = [hero?.imageUrl, hero?.posterUrl].filter(isServableDataUrl);
    const url = candidates.find((u) => dataUrlVersion(u) === version) ?? candidates[0] ?? null;
    return dataUrlImageResponse(url, version);
  } catch (err) {
    console.error('[api/media/hero]', err);
    return new NextResponse(null, { status: 500 });
  }
}
