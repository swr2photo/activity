import { NextResponse, type NextRequest } from 'next/server';
import {
  evaluateNetworkAccess,
  extractClientIpFromHeaders,
  PRIMARY_PUBLIC_ORIGIN,
} from '@/lib/psuNetworkAccess';
import { getPsuNetworkAccessCached } from '@/lib/psuNetworkServer';

const NOINDEX_VALUE = 'noindex, nofollow, noarchive, nosnippet';

/** ป้องกัน Cloudflare / Vercel CDN แคชผลลัพธ์ข้าม IP เมื่อเปิดโหมดจำกัดเครือข่าย */
function setNoCdnCache(res: NextResponse) {
  res.headers.set('Cache-Control', 'private, no-store');
  res.headers.set('CDN-Cache-Control', 'no-store');
  res.headers.set('Cloudflare-CDN-Cache-Control', 'no-store');
}

/**
 * Next.js 16 Proxy — บังคับใช้ "โหมดเฉพาะเน็ต ม.อ. (AS9464)", บล็อกโดเมน *.vercel.app และส่ง X-Robots-Tag: noindex
 * (ทำงานบน Node.js runtime ตามมาตรฐาน Next.js 16)
 */
export async function proxy(request: NextRequest) {
  const settings = await getPsuNetworkAccessCached();
  const host =
    request.headers.get('x-forwarded-host') ||
    request.headers.get('host') ||
    request.nextUrl.host ||
    '';
  const clientIp = extractClientIpFromHeaders((name) => request.headers.get(name));
  const pathname = request.nextUrl.pathname;

  const decision = evaluateNetworkAccess({
    settings,
    clientIp,
    host,
    pathname,
  });

  if (!decision.allowed) {
    // กลุ่ม API คืน JSON 403 ชัดเจน
    if (pathname.startsWith('/api/')) {
      const errorMsg =
        decision.reason === 'vercel_host_blocked'
          ? `ไม่อนุญาตให้เข้าถึงผ่านโดเมน *.vercel.app กรุณาใช้งานผ่าน ${PRIMARY_PUBLIC_ORIGIN}`
          : settings.customMessage ||
            'ระบบนี้เปิดให้เข้าใช้งานเฉพาะเครือข่ายมหาวิทยาลัยสงขลานครินทร์ (PSU Wi-Fi / LAN / PSU VPN) เท่านั้น';
      const res = NextResponse.json(
        {
          ok: false,
          error: errorMsg,
          code: decision.reason === 'vercel_host_blocked' ? 'VERCEL_HOST_BLOCKED' : 'PSU_NETWORK_ONLY',
          clientIp: decision.clientIp || undefined,
        },
        { status: 403 }
      );
      res.headers.set('X-Robots-Tag', NOINDEX_VALUE);
      setNoCdnCache(res);
      return res;
    }

    // หน้าเว็บปกติ: rewrite ไปยังหน้าแจ้งเตือนภาษาไทยพร้อมสถานะ HTTP 403
    const rewriteUrl = new URL('/psu-network-only', request.url);
    if (decision.reason === 'vercel_host_blocked') {
      rewriteUrl.searchParams.set('reason', 'vercel_host');
    }
    const res = NextResponse.rewrite(rewriteUrl, { status: 403 });
    res.headers.set('X-Robots-Tag', NOINDEX_VALUE);
    setNoCdnCache(res);
    return res;
  }

  const res = NextResponse.next();
  if (decision.shouldNoIndex) {
    res.headers.set('X-Robots-Tag', NOINDEX_VALUE);
  }
  if (settings.enabled && pathname !== '/robots.txt') {
    setNoCdnCache(res);
  }
  return res;
}

export const config = {
  matcher: [
    // ข้ามไฟล์ static ของ Next.js และไอคอนสาธารณะเพื่อให้หน้าแจ้งเตือนโหลดรูป/สไตล์ได้ครบ
    '/((?!_next/static|_next/image|favicon\\.ico|favicon\\.png|icon-.*\\.png|apple-icon.*\\.png|logo\\.png|manifest\\.json).*)',
  ],
};
