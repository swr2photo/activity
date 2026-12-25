/**
 * โหมดปิดปรับปรุงหน้ากิจกรรม และโหมดปิดเว็บไซต์ชั่วคราว (แอดมินกำหนดเอง)
 * - siteClosed: ปิดเว็บไซต์ชั่วคราวทั้งเว็บในระดับ Next.js Proxy (คืน HTTP 503 + หน้า /maintenance)
 *   โดยอนุญาตหน้า /admin และ IP ข้อยกเว้นของแอดมินเสมอเพื่อไม่ให้ล็อกตัวเอง
 * - activitiesMaintenance: ปิดปรับปรุงเฉพาะส่วนกิจกรรม (/, /activities และเลือกปิด /register ได้)
 *   ขณะที่ส่วนอื่น เช่น /signup (สมัครเข้าร่วมงาน), /card/*, /my-history ยังใช้งานได้ตามปกติ
 *
 * ฟังก์ชันบริสุทธิ์ — ใช้ร่วมกันได้ทั้งใน src/proxy.ts, Server Components, Admin UI และ unit tests
 */

import { ipMatchesEntry, normalizeIp, partitionIpEntries } from './psuNetworkAccess.ts';

export type MaintenanceBlockConfig = {
  /** เปิด/ปิดโหมด */
  enabled: boolean;
  /** หัวข้อบนหน้าปิดปรับปรุง */
  title: string;
  /** ข้อความรายละเอียด / เหตุผลแจ้งผู้ใช้ */
  message: string;
  /** เวลาที่คาดว่าจะกลับมาเปิด (ISO 8601 หรือ null) */
  resumeAt: string | null;
  /** ข้อความช่องทางติดต่อเพิ่มเติม (ไม่บังคับ) */
  contactNote: string;
};

export type SiteClosedConfig = MaintenanceBlockConfig & {
  /** IP / CIDR ข้อยกเว้นของแอดมินและทีมงาน (เข้าชมหน้าเว็บปกติได้ขณะปิดปรับปรุง) */
  allowIps: string[];
};

export type ActivitiesMaintenanceConfig = MaintenanceBlockConfig & {
  /** ปิดหน้าลงทะเบียนกิจกรรม (/register และ /api/register*) ด้วยหรือไม่ */
  blockRegistration: boolean;
  /** แสดงลิงก์ไปยังหน้าอื่นที่ยังเปิดใช้งาน (เช่น /signup, /my-history) */
  showAlternativeLinks: boolean;
};

export type SiteMaintenanceSettings = {
  /** ปิดเว็บไซต์ชั่วคราวทั้งเว็บ */
  siteClosed: SiteClosedConfig;
  /** ปิดปรับปรุงเฉพาะหน้ากิจกรรม */
  activitiesMaintenance: ActivitiesMaintenanceConfig;
};

export const DEFAULT_SITE_CLOSED_TITLE = 'เว็บไซต์ปิดให้บริการชั่วคราว';
export const DEFAULT_SITE_CLOSED_MESSAGE =
  'ทีมงานกำลังปิดปรับปรุงระบบชั่วคราวเพื่อพัฒนาและดูแลความเสถียร กรุณากลับมาใช้งานใหม่ในภายหลัง ขออภัยในความไม่สะดวก';

export const DEFAULT_ACTIVITIES_MAINTENANCE_TITLE = 'กำลังปิดปรับปรุงหน้ากิจกรรมชั่วคราว';
export const DEFAULT_ACTIVITIES_MAINTENANCE_MESSAGE =
  'ทีมงานกำลังอัปเดตข้อมูลและปรับปรุงหน้ากิจกรรมให้พร้อมใช้งานมากยิ่งขึ้น ขออภัยในความไม่สะดวก';

export const DEFAULT_SITE_MAINTENANCE: SiteMaintenanceSettings = {
  siteClosed: {
    enabled: false,
    title: DEFAULT_SITE_CLOSED_TITLE,
    message: DEFAULT_SITE_CLOSED_MESSAGE,
    resumeAt: null,
    contactNote: '',
    allowIps: [],
  },
  activitiesMaintenance: {
    enabled: false,
    title: DEFAULT_ACTIVITIES_MAINTENANCE_TITLE,
    message: DEFAULT_ACTIVITIES_MAINTENANCE_MESSAGE,
    resumeAt: null,
    contactNote: '',
    blockRegistration: true,
    showAlternativeLinks: true,
  },
};

function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, maxLen);
}

function normalizeIsoOrNull(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function normalizeAllowIps(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const entries = raw.map((v) => String(v ?? '').trim()).filter(Boolean);
  return partitionIpEntries(entries).valid.slice(0, 100);
}

/**
 * ปรับค่า SiteMaintenanceSettings ให้ปลอดภัยและครบทุกฟิลด์
 * รองรับ fallback จากฟิลด์เก่า (maintenanceEnabled / maintenanceMessage) กรณียังไม่เคยบันทึก siteMaintenance
 */
export function normalizeSiteMaintenance(
  raw: unknown,
  legacy?: { maintenanceEnabled?: unknown; maintenanceMessage?: unknown }
): SiteMaintenanceSettings {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const hasNewSiteClosed = Boolean(obj.siteClosed && typeof obj.siteClosed === 'object');
  const rawSite = hasNewSiteClosed ? (obj.siteClosed as Record<string, unknown>) : {};
  const rawAct =
    obj.activitiesMaintenance && typeof obj.activitiesMaintenance === 'object'
      ? (obj.activitiesMaintenance as Record<string, unknown>)
      : {};

  const legacyEnabled = Boolean(legacy?.maintenanceEnabled);
  const legacyMsg = cleanText(legacy?.maintenanceMessage, 600);

  const siteEnabled = hasNewSiteClosed ? Boolean(rawSite.enabled) : legacyEnabled;
  const siteTitle = cleanText(rawSite.title, 140) || DEFAULT_SITE_CLOSED_TITLE;
  const siteMessage =
    cleanText(rawSite.message, 600) ||
    (!hasNewSiteClosed && legacyMsg ? legacyMsg : DEFAULT_SITE_CLOSED_MESSAGE);

  const actTitle = cleanText(rawAct.title, 140) || DEFAULT_ACTIVITIES_MAINTENANCE_TITLE;
  const actMessage = cleanText(rawAct.message, 600) || DEFAULT_ACTIVITIES_MAINTENANCE_MESSAGE;

  return {
    siteClosed: {
      enabled: siteEnabled,
      title: siteTitle,
      message: siteMessage,
      resumeAt: normalizeIsoOrNull(rawSite.resumeAt),
      contactNote: cleanText(rawSite.contactNote, 300),
      allowIps: normalizeAllowIps(rawSite.allowIps),
    },
    activitiesMaintenance: {
      enabled: Boolean(rawAct.enabled),
      title: actTitle,
      message: actMessage,
      resumeAt: normalizeIsoOrNull(rawAct.resumeAt),
      contactNote: cleanText(rawAct.contactNote, 300),
      blockRegistration: rawAct.blockRegistration !== false,
      showAlternativeLinks: rawAct.showAlternativeLinks !== false,
    },
  };
}

/** ตรวจว่า IP นี้อยู่ในรายการข้อยกเว้นของแอดมินหรือไม่ */
export function isMaintenanceBypassIp(
  clientIp: string,
  settings: SiteMaintenanceSettings
): { bypassed: boolean; matchedRule: string | null } {
  const ip = normalizeIp(clientIp);
  if (!ip) return { bypassed: false, matchedRule: null };
  for (const rule of settings.siteClosed.allowIps) {
    if (ipMatchesEntry(ip, rule)) {
      return { bypassed: true, matchedRule: rule };
    }
  }
  return { bypassed: false, matchedRule: null };
}

/** พาธที่ต้องเปิดใช้งานได้เสมอแม้ปิดเว็บไซต์ชั่วคราว (เพื่อไม่ให้แอดมินล็อกตัวเองและไม่ให้หน้าแจ้งเตือนพัง) */
export function isAlwaysAllowedDuringMaintenance(pathname: string): boolean {
  return (
    pathname === '/maintenance' ||
    pathname === '/psu-network-only' ||
    pathname === '/robots.txt' ||
    pathname === '/manifest.json' ||
    pathname.startsWith('/_next/') ||
    pathname === '/admin' ||
    pathname.startsWith('/admin/') ||
    pathname.startsWith('/api/admin/') ||
    pathname.startsWith('/api/auth/') ||
    pathname.startsWith('/api/invites/') ||
    pathname.startsWith('/api/cron/') ||
    pathname.startsWith('/api/webhooks/') ||
    pathname === '/api/site-config' ||
    pathname === '/api/realtime' ||
    pathname === '/api/dynamic-qr/current' ||
    pathname === '/api/places/search' ||
    pathname === '/api/ai-image' ||
    pathname === '/api/images' ||
    pathname.startsWith('/api/media/') ||
    pathname.startsWith('/api/signup-cover/') ||
    pathname.startsWith('/api/card-art/') ||
    pathname.startsWith('/api/card-photo/')
  );
}

/** ตรวจว่าพาธเป็นหน้าสาธารณะของส่วนกิจกรรมหรือไม่ */
export function isActivitiesPagePath(pathname: string, blockRegistration: boolean): boolean {
  if (pathname === '/' || pathname === '/activities' || pathname.startsWith('/activities/')) {
    return true;
  }
  if (blockRegistration && (pathname === '/register' || pathname.startsWith('/register/'))) {
    return true;
  }
  return false;
}

/** ตรวจว่าพาธเป็น API สาธารณะของส่วนกิจกรรมหรือไม่ */
export function isActivitiesApiPath(pathname: string, blockRegistration: boolean): boolean {
  if (pathname === '/api/activities' || pathname.startsWith('/api/activities/')) {
    return true;
  }
  if (
    blockRegistration &&
    (pathname === '/api/register' ||
      pathname.startsWith('/api/register/') ||
      pathname === '/api/dynamic-qr/validate')
  ) {
    return true;
  }
  return false;
}

/** คำนวณค่า Retry-After (วินาที) จาก resumeAt (null หากไม่มีหรือเลยเวลาแล้ว) */
export function computeRetryAfterSeconds(resumeAt: string | null, nowMs = Date.now()): number | null {
  if (!resumeAt) return null;
  const target = Date.parse(resumeAt);
  if (!Number.isFinite(target)) return null;
  const diffSec = Math.ceil((target - nowMs) / 1000);
  if (diffSec <= 0) return null;
  // จำกัดสูงสุด 7 วันตามมาตรฐาน HTTP header ที่เหมาะสม
  return Math.min(diffSec, 7 * 24 * 60 * 60);
}

export type MaintenanceDecision = {
  /** บล็อกคำขอนี้หรือไม่ (สำหรับ proxy.ts) */
  blocked: boolean;
  /** ขอบเขตที่กำลังปิดปรับปรุง */
  scope: 'none' | 'site' | 'activities';
  /** หน้าเว็บควรถูก rewrite ไปที่ /maintenance (เฉพาะ site) หรือให้หน้า render เอง (activities) */
  action: 'allow' | 'rewrite_site_maintenance' | 'json_503' | 'render_activities_maintenance';
  /** ปิด CDN cache สำหรับคำตอบนี้หรือไม่ */
  disableCdnCache: boolean;
  /** ส่ง X-Robots-Tag: noindex หรือไม่ */
  shouldNoIndex: boolean;
  /** Retry-After (วินาที) หากกำหนด resumeAt ในอนาคต */
  retryAfterSeconds: number | null;
  /** ข้อความและหัวข้อที่จะใช้แสดง/ส่งคืนใน JSON */
  title: string;
  message: string;
  resumeAt: string | null;
  /** เหตุผลที่อนุญาตผ่าน (สำหรับดีบัก/ทดสอบ) */
  bypassedBy: 'always_allowed' | 'allow_ip' | 'open' | null;
};

/**
 * ตัดสินใจเรื่องโหมดปิดเว็บชั่วคราวและโหมดปิดปรับปรุงหน้ากิจกรรมสำหรับ 1 HTTP Request
 * ใช้ร่วมกันทั้งใน src/proxy.ts และ Server Components
 */
export function evaluateSiteMaintenance(input: {
  settings: SiteMaintenanceSettings;
  clientIp: string;
  pathname: string;
  nowMs?: number;
}): MaintenanceDecision {
  const { settings, clientIp, pathname, nowMs = Date.now() } = input;
  const site = settings.siteClosed;
  const act = settings.activitiesMaintenance;

  if (!site.enabled && !act.enabled) {
    return {
      blocked: false,
      scope: 'none',
      action: 'allow',
      disableCdnCache: false,
      shouldNoIndex: false,
      retryAfterSeconds: null,
      title: '',
      message: '',
      resumeAt: null,
      bypassedBy: 'open',
    };
  }

  if (isAlwaysAllowedDuringMaintenance(pathname)) {
    return {
      blocked: false,
      scope: 'none',
      action: 'allow',
      disableCdnCache: pathname === '/maintenance',
      shouldNoIndex: false,
      retryAfterSeconds: null,
      title: '',
      message: '',
      resumeAt: null,
      bypassedBy: 'always_allowed',
    };
  }

  const bypass = isMaintenanceBypassIp(clientIp, settings);
  if (bypass.bypassed) {
    return {
      blocked: false,
      scope: 'none',
      action: 'allow',
      disableCdnCache: true,
      shouldNoIndex: false,
      retryAfterSeconds: null,
      title: '',
      message: '',
      resumeAt: null,
      bypassedBy: 'allow_ip',
    };
  }

  // 1) ปิดเว็บไซต์ชั่วคราวทั้งเว็บ (มีความสำคัญสูงสุด ครอบคลุมทั้งเว็บ)
  if (site.enabled) {
    const isApi = pathname.startsWith('/api/');
    return {
      blocked: true,
      scope: 'site',
      action: isApi ? 'json_503' : 'rewrite_site_maintenance',
      disableCdnCache: true,
      shouldNoIndex: true,
      retryAfterSeconds: computeRetryAfterSeconds(site.resumeAt, nowMs),
      title: site.title || DEFAULT_SITE_CLOSED_TITLE,
      message: site.message || DEFAULT_SITE_CLOSED_MESSAGE,
      resumeAt: site.resumeAt,
      bypassedBy: null,
    };
  }

  // 2) ปิดปรับปรุงเฉพาะหน้ากิจกรรม (ส่วนอื่นเช่น /signup, /card/*, /my-history ยังเปิดใช้งานได้)
  if (act.enabled) {
    if (isActivitiesApiPath(pathname, act.blockRegistration)) {
      return {
        blocked: true,
        scope: 'activities',
        action: 'json_503',
        disableCdnCache: true,
        shouldNoIndex: true,
        retryAfterSeconds: computeRetryAfterSeconds(act.resumeAt, nowMs),
        title: act.title || DEFAULT_ACTIVITIES_MAINTENANCE_TITLE,
        message: act.message || DEFAULT_ACTIVITIES_MAINTENANCE_MESSAGE,
        resumeAt: act.resumeAt,
        bypassedBy: null,
      };
    }

    if (isActivitiesPagePath(pathname, act.blockRegistration)) {
      return {
        blocked: true,
        scope: 'activities',
        action: 'render_activities_maintenance',
        disableCdnCache: true,
        shouldNoIndex: true,
        retryAfterSeconds: computeRetryAfterSeconds(act.resumeAt, nowMs),
        title: act.title || DEFAULT_ACTIVITIES_MAINTENANCE_TITLE,
        message: act.message || DEFAULT_ACTIVITIES_MAINTENANCE_MESSAGE,
        resumeAt: act.resumeAt,
        bypassedBy: null,
      };
    }
  }

  return {
    blocked: false,
    scope: 'none',
    action: 'allow',
    disableCdnCache: false,
    shouldNoIndex: false,
    retryAfterSeconds: null,
    title: '',
    message: '',
    resumeAt: null,
    bypassedBy: 'open',
  };
}

/** ตัดข้อมูลละเอียดอ่อน (allowIps) ออกเมื่อต้องการส่งค่าสาธารณะให้ client */
export function publicSiteMaintenanceSummary(settings: SiteMaintenanceSettings) {
  return {
    siteClosed: {
      enabled: settings.siteClosed.enabled,
      title: settings.siteClosed.title,
      message: settings.siteClosed.message,
      resumeAt: settings.siteClosed.resumeAt,
      contactNote: settings.siteClosed.contactNote,
    },
    activitiesMaintenance: {
      enabled: settings.activitiesMaintenance.enabled,
      title: settings.activitiesMaintenance.title,
      message: settings.activitiesMaintenance.message,
      resumeAt: settings.activitiesMaintenance.resumeAt,
      contactNote: settings.activitiesMaintenance.contactNote,
      blockRegistration: settings.activitiesMaintenance.blockRegistration,
      showAlternativeLinks: settings.activitiesMaintenance.showAlternativeLinks,
    },
  };
}
