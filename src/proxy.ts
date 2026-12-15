import { NextResponse, type NextFetchEvent, type NextRequest } from 'next/server';
import {
  evaluateNetworkAccess,
  extractClientIpFromHeaders,
  PRIMARY_PUBLIC_ORIGIN,
} from '@/lib/psuNetworkAccess';
import { getSiteGuardFast } from '@/lib/psuNetworkServer';
import { evaluateSiteMaintenance } from '@/lib/siteMaintenance';

const NOINDEX_VALUE = 'noindex, nofollow, noarchive, nosnippet';

/** ป้องกัน Cloudflare / Vercel CDN แคชผลลัพธ์ข้าม IP เมื่อเปิดโหมดจำกัดเครือข่ายหรือโหมดปิดปรับปรุง (ไม่ปิด bfcache ของเบราว์เซอร์) */
function setNoSharedCdnCache(res: NextResponse) {
  res.headers.set('CDN-Cache-Control', 'no-store');
  res.headers.set('Cloudflare-CDN-Cache-Control', 'no-store');
}

/** สำหรับคำตอบ 403/503 — ปิดแคชทั้งเบราว์เซอร์และ CDN เพื่อให้ผู้ใช้รีเฟรชเข้าได้ทันทีหลังเปิดระบบหรือเปลี่ยนเครือข่าย */
function setBlockedNoCache(res: NextResponse) {
  res.headers.set('Cache-Control', 'private, no-store');
  setNoSharedCdnCache(res);
}

/**
 * Next.js 16 Proxy
 * 1) บังคับใช้ "โหมดเฉพาะเน็ต ม.อ. (AS9464)", บล็อกโดเมน *.vercel.app และส่ง X-Robots-Tag: noindex
 * 2) บังคับใช้ "ปิดเว็บไซต์ชั่วคราว (ทั้งเว็บ)" และ "ปิดปรับปรุงเฉพาะหน้ากิจกรรม"
 * ใช้ SWR + event.waitUntil ในคำสั่ง SQL เดียว เพื่อไม่ให้คำขอของผู้ใช้ต้องรอฐานข้อมูล
 */
export async function proxy(request: NextRequest, event: NextFetchEvent) {
  const { psuNetworkAccess, siteMaintenance, backgroundRefresh } = await getSiteGuardFast();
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

  // ── 1) โหมดเฉพาะเน็ต ม.อ. / บล็อก *.vercel.app ──
  const networkDecision = evaluateNetworkAccess({
    settings: psuNetworkAccess,
    clientIp,
    host,
    pathname,
  });

  if (!networkDecision.allowed) {
    if (pathname.startsWith('/api/')) {
      const errorMsg =
        networkDecision.reason === 'vercel_host_blocked'
          ? `ไม่อนุญาตให้เข้าถึงผ่านโดเมน *.vercel.app กรุณาใช้งานผ่าน ${PRIMARY_PUBLIC_ORIGIN}`
          : psuNetworkAccess.customMessage ||
            'ระบบนี้เปิดให้เข้าใช้งานเฉพาะเครือข่ายมหาวิทยาลัยสงขลานครินทร์ (PSU Wi-Fi / LAN / PSU VPN) เท่านั้น';
      const res = NextResponse.json(
        {
          ok: false,
          error: errorMsg,
          code: networkDecision.reason === 'vercel_host_blocked' ? 'VERCEL_HOST_BLOCKED' : 'PSU_NETWORK_ONLY',
          clientIp: networkDecision.clientIp || undefined,
        },
        { status: 403 }
      );
      res.headers.set('X-Robots-Tag', NOINDEX_VALUE);
      setBlockedNoCache(res);
      return res;
    }

    const rewriteUrl = new URL('/psu-network-only', request.url);
    if (networkDecision.reason === 'vercel_host_blocked') {
      rewriteUrl.searchParams.set('reason', 'vercel_host');
    }
    const res = NextResponse.rewrite(rewriteUrl, { status: 403 });
    res.headers.set('X-Robots-Tag', NOINDEX_VALUE);
    setBlockedNoCache(res);
    return res;
  }

  // ── 2) โหมดปิดเว็บไซต์ชั่วคราว / โหมดปิดปรับปรุงหน้ากิจกรรม ──
  const maintenanceDecision = evaluateSiteMaintenance({
    settings: siteMaintenance,
    clientIp,
    pathname,
  });

  if (maintenanceDecision.action === 'json_503') {
    const res = NextResponse.json(
      {
        ok: false,
        title: maintenanceDecision.title,
        error: maintenanceDecision.message,
        code: maintenanceDecision.scope === 'site' ? 'SITE_MAINTENANCE' : 'ACTIVITIES_MAINTENANCE',
        resumeAt: maintenanceDecision.resumeAt,
      },
      { status: 503 }
    );
    res.headers.set('X-Robots-Tag', NOINDEX_VALUE);
    if (maintenanceDecision.retryAfterSeconds !== null) {
      res.headers.set('Retry-After', String(maintenanceDecision.retryAfterSeconds));
    }
    setBlockedNoCache(res);
    return res;
  }

  if (maintenanceDecision.action === 'rewrite_site_maintenance') {
    const rewriteUrl = new URL('/maintenance', request.url);
    const res = NextResponse.rewrite(rewriteUrl, { status: 503 });
    res.headers.set('X-Robots-Tag', NOINDEX_VALUE);
    if (maintenanceDecision.retryAfterSeconds !== null) {
      res.headers.set('Retry-After', String(maintenanceDecision.retryAfterSeconds));
    }
    setBlockedNoCache(res);
    return res;
  }

  const res = NextResponse.next();
  if (networkDecision.shouldNoIndex || maintenanceDecision.shouldNoIndex) {
    res.headers.set('X-Robots-Tag', NOINDEX_VALUE);
  }
  if (maintenanceDecision.retryAfterSeconds !== null) {
    res.headers.set('Retry-After', String(maintenanceDecision.retryAfterSeconds));
  }
  if ((psuNetworkAccess.enabled && pathname !== '/robots.txt') || maintenanceDecision.disableCdnCache) {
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
