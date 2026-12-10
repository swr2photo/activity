// src/app/r/[code]/page.tsx — ระบบลิงก์ย่ออ่านและบันทึกสถิติผ่าน Neon PostgreSQL
import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { after } from 'next/server';
import { getSql, isDbConfigured } from '@/lib/db';
import FullPageError from '@/components/common/FullPageError';
import AdInterstitial from '@/components/shortlink/AdInterstitial';
import { formatThai } from '@/lib/datetime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function buildTargetUrl(baseUrl: string, queryString: string) {
  if (!queryString) return baseUrl;
  const separator = baseUrl.includes('?') ? '&' : '?';
  return `${baseUrl}${separator}${queryString}`;
}

function hasActiveAd(linkData: Record<string, unknown>): boolean {
  if (!linkData?.ad_enabled) return false;
  const title = typeof linkData.ad_title === 'string' ? linkData.ad_title.trim() : '';
  const message = typeof linkData.ad_message === 'string' ? linkData.ad_message.trim() : '';
  const imageUrl = typeof linkData.ad_image_url === 'string' ? linkData.ad_image_url.trim() : '';
  return Boolean(title || message || imageUrl);
}

async function logVisit(
  linkId: string,
  code: string,
  type: 'activity' | 'general',
  ip: string,
  userAgent: string,
  geo: { country: string; province: string; city: string }
) {
  try {
    if (!isDbConfigured()) return;
    const sql = getSql();
    const cleanIp = ip.split(',')[0].trim();

    let browser = 'Unknown';
    let os = 'Unknown';
    let device = 'Desktop';
    const ua = userAgent.toLowerCase();

    if (ua.includes('firefox')) browser = 'Firefox';
    else if (ua.includes('edg')) browser = 'Edge';
    else if (ua.includes('opr') || ua.includes('opera')) browser = 'Opera';
    else if (ua.includes('chrome') && !ua.includes('chromium')) browser = 'Chrome';
    else if (ua.includes('safari') && !ua.includes('chrome')) browser = 'Safari';

    if (ua.includes('windows')) os = 'Windows';
    else if (ua.includes('android')) {
      os = 'Android';
      device = 'Mobile';
    } else if (ua.includes('iphone') || ua.includes('ipad')) {
      os = 'iOS';
      device = 'Mobile';
    } else if (ua.includes('macintosh') || ua.includes('mac os')) os = 'MacOS';
    else if (ua.includes('linux')) os = 'Linux';

    await Promise.all([
      sql`
        insert into short_link_visits (link_id, code, type, ip, user_agent, browser, os, device, country, province, city, visited_at)
        values (${linkId}, ${code}, ${type}, ${cleanIp}, ${userAgent.slice(0, 300)}, ${browser}, ${os}, ${device}, ${geo.country}, ${geo.province}, ${geo.city}, now())
      `,
      type === 'general'
        ? sql`update custom_short_links set clicks_count = clicks_count + 1 where id = ${linkId}`
        : sql`update activities set clicks_count = clicks_count + 1 where id = ${linkId}`,
    ]);
  } catch (err) {
    console.error('[r/:code] logVisit failed:', err);
  }
}

function checkLinkAccess(row: Record<string, unknown>): {
  allowed: boolean;
  reason?: 'disabled' | 'not-started' | 'expired';
  details?: Date;
} {
  const now = new Date();
  if (row.link_enabled === false) {
    return { allowed: false, reason: 'disabled' };
  }
  if (row.link_start_at) {
    const start = new Date(String(row.link_start_at));
    if (!Number.isNaN(start.getTime()) && now < start) {
      return { allowed: false, reason: 'not-started', details: start };
    }
  }
  if (row.link_end_at) {
    const end = new Date(String(row.link_end_at));
    if (!Number.isNaN(end.getTime()) && now > end) {
      return { allowed: false, reason: 'expired', details: end };
    }
  }
  return { allowed: true };
}

function renderErrorPage(reason: 'disabled' | 'not-started' | 'expired', details?: Date) {
  const timeStr = details
    ? formatThai(details, { dateStyle: 'medium', timeStyle: 'short' })
    : '';

  if (reason === 'disabled') {
    return (
      <FullPageError
        variant="locked"
        code="LINK_DISABLED"
        title="ลิงก์ย่อนี้ถูกปิดใช้งาน"
        message="ผู้ดูแลระบบได้สั่งปิดการเข้าใช้งานลิงก์ย่อนี้ชั่วคราว กรุณาติดต่อผู้รับผิดชอบโครงการ"
        actions={[{ label: 'กลับหน้าหลัก', href: '/' }]}
      />
    );
  }

  if (reason === 'not-started') {
    return (
      <FullPageError
        variant="warning"
        code="LINK_NOT_STARTED"
        title="ยังไม่ถึงเวลาเปิดใช้งานลิงก์"
        message={`ลิงก์นี้มีกำหนดเปิดให้ใช้งานในวันที่ ${timeStr} กรุณารอจนกว่าจะถึงกำหนดเวลาดังกล่าว`}
        actions={[{ label: 'กลับหน้าหลัก', href: '/' }]}
      />
    );
  }

  return (
    <FullPageError
      variant="expired"
      code="LINK_EXPIRED"
      title="ลิงก์ย่อหมดอายุการใช้งานแล้ว"
      message={`ขออภัย ลิงก์ย่อนี้ได้สิ้นสุดช่วงเวลาเปิดรับสมัครหรือหมดอายุไปแล้วเมื่อวันที่ ${timeStr}`}
      actions={[{ label: 'กลับหน้าหลัก', href: '/' }]}
    />
  );
}

export default async function R({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { code } = await params;
  const sParams = await searchParams;
  const normalized = decodeURIComponent(code || '').trim().toUpperCase();
  if (!normalized) redirect('/');

  const headerList = await headers();
  const ip = headerList.get('x-forwarded-for') || headerList.get('x-real-ip') || '127.0.0.1';
  const userAgent = headerList.get('user-agent') || '';
  const geo = {
    country:
      headerList.get('x-vercel-ip-country') ||
      headerList.get('x-appengine-country') ||
      'Thailand',
    province:
      headerList.get('x-vercel-ip-country-region') ||
      headerList.get('x-appengine-region') ||
      'Unknown',
    city:
      headerList.get('x-vercel-ip-city') ||
      headerList.get('x-appengine-city') ||
      'Unknown',
  };

  const queryObj: Record<string, string> = {};
  for (const [key, val] of Object.entries(sParams)) {
    if (typeof val === 'string') queryObj[key] = val;
  }
  const queryString = new URLSearchParams(queryObj).toString();
  const suffix = queryString ? `&${queryString}` : '';

  let resolvedAd: {
    targetUrl: string;
    title: string;
    message: string;
    imageUrl: string;
    countdownSeconds: number;
    buttonText: string;
  } | null = null;
  let resolvedError: { reason: 'disabled' | 'not-started' | 'expired'; details?: Date } | null = null;
  let resolvedRedirect: string | null = null;

  try {
    if (isDbConfigured()) {
      const sql = getSql();
      const [customRows, actRows] = await Promise.all([
        sql`
          select * from custom_short_links
          where upper(custom_code) = ${normalized}
          limit 1
        `,
        sql`
          select id, activity_code, custom_code, link_enabled, link_start_at, link_end_at
          from activities
          where upper(custom_code) = ${normalized} or upper(activity_code) = ${normalized}
          order by case when upper(custom_code) = ${normalized} then 0 else 1 end
          limit 1
        `,
      ]);

      const customList = customRows as Array<Record<string, unknown>>;
      const actList = actRows as Array<Record<string, unknown>>;

      if (customList.length > 0) {
        const link = customList[0];
        const access = checkLinkAccess(link);
        if (!access.allowed) {
          resolvedError = { reason: access.reason!, details: access.details };
        } else if (link.target_url) {
          after(() => logVisit(String(link.id), normalized, 'general', ip, userAgent, geo));
          const extUrl = buildTargetUrl(String(link.target_url), queryString);
          if (hasActiveAd(link)) {
            const countdown = Number(link.ad_countdown_seconds);
            resolvedAd = {
              targetUrl: extUrl,
              title: String(link.ad_title || 'ประกาศ'),
              message: String(link.ad_message || ''),
              imageUrl: String(link.ad_image_url || ''),
              countdownSeconds: Number.isFinite(countdown) ? countdown : 5,
              buttonText: String(link.ad_button_text || 'ไปยังลิงก์ปลายทาง'),
            };
          } else {
            resolvedRedirect = extUrl;
          }
        }
      } else if (actList.length > 0) {
        const act = actList[0];
        const access = checkLinkAccess(act);
        if (!access.allowed) {
          resolvedError = { reason: access.reason!, details: access.details };
        } else {
          const targetCode = String(act.activity_code || normalized);
          after(() => logVisit(String(act.id), normalized, 'activity', ip, userAgent, geo));
          resolvedRedirect = `/register?activity=${encodeURIComponent(targetCode)}${suffix}`;
        }
      }
    }
  } catch (e: unknown) {
    console.error('[r/:code] Error resolving short link:', e);
  }

  if (resolvedError) {
    return renderErrorPage(resolvedError.reason, resolvedError.details);
  }
  if (resolvedAd) {
    return (
      <AdInterstitial
        targetUrl={resolvedAd.targetUrl}
        title={resolvedAd.title}
        message={resolvedAd.message}
        imageUrl={resolvedAd.imageUrl}
        countdownSeconds={resolvedAd.countdownSeconds}
        buttonText={resolvedAd.buttonText}
      />
    );
  }
  if (resolvedRedirect) {
    redirect(resolvedRedirect);
  }

  redirect(`/register?activity=${encodeURIComponent(normalized)}${suffix}`);
}
