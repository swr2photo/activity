import { NextRequest, NextResponse } from 'next/server';
import {
  extractOgImageUrl,
  isAllowedAvatarImageUrl,
  normalizeDirectFacebookProfileUrl,
} from '@/lib/contactAvatar';
import { isValidInstagramHandle } from '@/lib/contactLinks';

export const runtime = 'nodejs';

const USER_AGENT = 'SCCEvent/1.0 (+https://event.psuscc.club)';
const MAX_IMAGE_BYTES = 1_500_000;

function notFound(maxAge = 300) {
  return new NextResponse(null, {
    status: 404,
    headers: {
      'Cache-Control': `public, max-age=${maxAge}, s-maxage=${maxAge}`,
    },
  });
}

/**
 * GET /api/contact-avatar?platform=ig&handle=... หรือ ?platform=fb&url=...
 * ดึงรูปโปรไฟล์สาธารณะ (og:image) จาก Instagram / Facebook มาส่งต่อผ่านเซิร์ฟเวอร์อย่างปลอดภัย
 * - จำกัดเฉพาะโดเมนทางการ + ตรวจ allowlist CDN กัน SSRF
 * - หากบัญชีปิดบังหรือไม่พบรูปจะคืน 404 เพื่อให้ฝั่งหน้าเว็บสลับแสดง Monogram สวยงามอัตโนมัติ
 */
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const platform = sp.get('platform');
    let profileUrl: string | null = null;

    if (platform === 'ig') {
      const rawHandle = (sp.get('handle') || '').trim().replace(/^@+/, '');
      if (!isValidInstagramHandle(rawHandle)) return notFound(3600);
      profileUrl = `https://www.instagram.com/${encodeURIComponent(rawHandle)}/`;
    } else if (platform === 'fb') {
      const rawUrl = (sp.get('url') || '').trim();
      profileUrl = normalizeDirectFacebookProfileUrl(rawUrl);
      if (!profileUrl) return notFound(3600);
    } else {
      return notFound(3600);
    }

    const pageRes = await fetch(profileUrl, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(4500),
    });
    if (!pageRes.ok) return notFound(600);

    // อ่านเฉพาะช่วงหัว HTML (og:image อยู่ใน <head> เสมอ)
    const html = (await pageRes.text()).slice(0, 120_000);
    const ogUrl = extractOgImageUrl(html);
    if (!ogUrl || !isAllowedAvatarImageUrl(ogUrl)) return notFound(900);

    const imgRes = await fetch(ogUrl, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'image/*',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(4500),
    });
    if (!imgRes.ok) return notFound(600);

    const ct = (imgRes.headers.get('content-type') || '').toLowerCase();
    if (!ct.startsWith('image/')) return notFound(900);

    const buf = await imgRes.arrayBuffer();
    if (buf.byteLength === 0 || buf.byteLength > MAX_IMAGE_BYTES) return notFound(900);

    return new NextResponse(buf, {
      status: 200,
      headers: {
        'Content-Type': ct.split(';')[0],
        'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return notFound(300);
  }
}
