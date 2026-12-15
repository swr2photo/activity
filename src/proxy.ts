import { NextResponse, type NextFetchEvent, type NextRequest } from 'next/server';
import {
  evaluateNetworkAccess,
  extractClientIpFromHeaders,
  PRIMARY_PUBLIC_ORIGIN,
} from '@/lib/psuNetworkAccess';
import { getPsuNetworkAccessFast } from '@/lib/psuNetworkServer';

const NOINDEX_VALUE = 'noindex, nofollow, noarchive, nosnippet';

/** ป้องกัน Cloudflare / Vercel CDN แคชผลลัพธ์ข้าม IP เมื่อเปิดโหมดจำกัดเครือข่าย (ไม่ปิด bfcache ของเบราว์เซอร์) */
function setNoSharedCdnCache(res: NextResponse) {
  res.headers.set('CDN-Cache-Control', 'no-store');
  res.headers.set('Cloudflare-CDN-Cache-Control', 'no-store');
}

/** สำหรับคำตอบ 403 — ปิดแคชทั้งเบราว์เซอร์และ CDN เพื่อให้ผู้ใช้ที่สลับมาต่อเน็ต ม.อ. รีเฟรชเข้าได้ทันที */
function setBlockedNoCache(res: NextResponse) {
  res.headers.set('Cache-Control', 'private, no-store');
  setNoSharedCdnCache(res);
}

/**
 * Next.js 16 Proxy — บังคับใช้ "โหมดเฉพาะเน็ต ม.อ. (AS9464)", บล็อกโดเมน *.vercel.app และส่ง X-Robots-Tag: noindex
 * ใช้ SWR + event.waitUntil เพื่อไม่ให้คำขอของผู้ใช้ต้องรอฐานข้อมูล
 */
export async function proxy(request: NextRequest, event: NextFetchEvent) {
  const { settings, backgroundRefresh } = await getPsuNetworkAccessFast();
  if (backgroundRefresh) {
    event.waitUntil(backgroundRefresh);
  }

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
      setBlockedNoCache(res);
      return res;
    }

    // หน้าเว็บปกติ: rewrite ไปยังหน้าแจ้งเตือนภาษาไทยพร้อมสถานะ HTTP 403
    const rewriteUrl = new URL('/psu-network-only', request.url);
    if (decision.reason === 'vercel_host_blocked') {
      rewriteUrl.searchParams.set('reason', 'vercel_host');
    }
    const res = NextResponse.rewrite(rewriteUrl, { status: 403 });
    res.headers.set('X-Robots-Tag', NOINDEX_VALUE);
    setBlockedNoCache(res);
    return res;
  }

  const res = NextResponse.next();
  if (decision.shouldNoIndex) {
    res.headers.set('X-Robots-Tag', NOINDEX_VALUE);
  }
  if (settings.enabled && pathname !== '/robots.txt') {
    setNoSharedCdnCache(res);
  }
  return res;
}

export const config = {
  matcher: [
    // ข้ามไฟล์ static ของ Next.js, รูปสาธารณะ, ไฟล์ WASM และสื่อที่มีเวอร์ชันแฮช (/api/media/*) เพื่อให้โหลดตรงจาก CDN ได้ทันที
    '/((?!_next/static|_next/image|api/media/|api/signup-cover/|api/card-art/|manifest\\.json|.*\\.(?:png|jpg|jpeg|webp|gif|svg|ico|woff|woff2|css|js|map|wasm)$).*)',
  ],
};
