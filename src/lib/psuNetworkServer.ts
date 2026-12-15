/**
 * โหลดค่าตั้งค่า "โหมดเฉพาะเน็ต ม.อ." และ "โหมดปิดปรับปรุง / ปิดเว็บไซต์ชั่วคราว"
 * จาก Neon PostgreSQL ในคำสั่ง SQL เดียว ด้วยกลยุทธ์ Stale-While-Revalidate (SWR)
 * - ช่วงสด (FRESH_TTL_MS = 10 วิ): คืนค่าจากหน่วยความจำทันที (0ms) ไม่แตะฐานข้อมูล
 * - ช่วง stale (สูงสุด STALE_TTL_MS = 10 นาที): คืนค่าล่าสุดทันที (0ms ไม่บล็อกคำขอ!) แล้วรีเฟรชเบื้องหลังผ่าน event.waitUntil
 * - เฉพาะ cold start ครั้งแรกของ instance เท่านั้นที่รอ DB (พร้อม timeout สั้น 2 วิ กันเว็บค้างเมื่อ DB ตื่นช้า)
 */
import 'server-only';
import { getSql, isDbConfigured } from '@/lib/db';
import {
  DEFAULT_PSU_NETWORK_ACCESS,
  normalizePsuNetworkAccess,
  type PsuNetworkAccessSettings,
} from '@/lib/psuNetworkAccess';
import {
  DEFAULT_SITE_MAINTENANCE,
  normalizeSiteMaintenance,
  type SiteMaintenanceSettings,
} from '@/lib/siteMaintenance';

export type SiteGuardSettings = {
  psuNetworkAccess: PsuNetworkAccessSettings;
  siteMaintenance: SiteMaintenanceSettings;
};

type CachedValue = {
  value: SiteGuardSettings;
  freshUntil: number;
  staleUntil: number;
};

const FRESH_TTL_MS = 10_000;
const STALE_TTL_MS = 10 * 60_000;
const COLD_START_TIMEOUT_MS = 2_000;

const DEFAULT_GUARD_SETTINGS: SiteGuardSettings = {
  psuNetworkAccess: DEFAULT_PSU_NETWORK_ACCESS,
  siteMaintenance: DEFAULT_SITE_MAINTENANCE,
};

let cached: CachedValue | null = null;
let inflight: Promise<SiteGuardSettings> | null = null;

export function invalidatePsuNetworkCache() {
  cached = null;
}

export function invalidateSiteGuardCache() {
  cached = null;
}

function triggerRefresh(): Promise<SiteGuardSettings> {
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const sql = getSql();
      const rows = (await sql`
        select
          value->'psuNetworkAccess' as psu_network_access,
          value->'siteMaintenance' as site_maintenance,
          value->'maintenanceEnabled' as legacy_maintenance_enabled,
          value->'maintenanceMessage' as legacy_maintenance_message
        from site_settings
        where key = 'global'
        limit 1
      `) as Array<{
        psu_network_access: unknown;
        site_maintenance: unknown;
        legacy_maintenance_enabled: unknown;
        legacy_maintenance_message: unknown;
      }>;
      const row = rows[0];
      const normalized: SiteGuardSettings = row
        ? {
            psuNetworkAccess: normalizePsuNetworkAccess(row.psu_network_access),
            siteMaintenance: normalizeSiteMaintenance(row.site_maintenance, {
              maintenanceEnabled: row.legacy_maintenance_enabled,
              maintenanceMessage: row.legacy_maintenance_message,
            }),
          }
        : {
            psuNetworkAccess: { ...DEFAULT_PSU_NETWORK_ACCESS },
            siteMaintenance: {
              siteClosed: { ...DEFAULT_SITE_MAINTENANCE.siteClosed, allowIps: [] },
              activitiesMaintenance: { ...DEFAULT_SITE_MAINTENANCE.activitiesMaintenance },
            },
          };
      const now = Date.now();
      cached = {
        value: normalized,
        freshUntil: now + FRESH_TTL_MS,
        staleUntil: now + STALE_TTL_MS,
      };
      return normalized;
    } catch (err) {
      console.warn('[siteGuardServer] failed to load settings:', err instanceof Error ? err.message : err);
      if (cached) return cached.value;
      return DEFAULT_GUARD_SETTINGS;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/**
 * สำหรับ Next.js Proxy (src/proxy.ts) — คืนทั้ง PSU Network Access + Site Maintenance และ backgroundRefresh
 * เพื่อให้ proxy ส่งต่อเข้า event.waitUntil(backgroundRefresh) โดยไม่หน่วงเวลาตอบผู้ใช้และไม่เพิ่มจำนวน query DB
 */
export async function getSiteGuardFast(): Promise<{
  psuNetworkAccess: PsuNetworkAccessSettings;
  siteMaintenance: SiteMaintenanceSettings;
  backgroundRefresh?: Promise<unknown>;
}> {
  if (!isDbConfigured()) {
    return {
      psuNetworkAccess: DEFAULT_PSU_NETWORK_ACCESS,
      siteMaintenance: DEFAULT_SITE_MAINTENANCE,
    };
  }
  const now = Date.now();
  if (cached) {
    if (now < cached.freshUntil) {
      return {
        psuNetworkAccess: cached.value.psuNetworkAccess,
        siteMaintenance: cached.value.siteMaintenance,
      };
    }
    if (now < cached.staleUntil) {
      return {
        psuNetworkAccess: cached.value.psuNetworkAccess,
        siteMaintenance: cached.value.siteMaintenance,
        backgroundRefresh: triggerRefresh(),
      };
    }
  }

  // Cold start หรือแคชเก่ากว่า 10 นาที: รอ DB สูงสุด COLD_START_TIMEOUT_MS
  const refresh = triggerRefresh();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const fallback = cached?.value ?? DEFAULT_GUARD_SETTINGS;
  const result = await Promise.race<SiteGuardSettings>([
    refresh,
    new Promise<SiteGuardSettings>((resolve) => {
      timer = setTimeout(() => resolve(fallback), COLD_START_TIMEOUT_MS);
    }),
  ]);
  if (timer) clearTimeout(timer);
  return {
    psuNetworkAccess: result.psuNetworkAccess,
    siteMaintenance: result.siteMaintenance,
    backgroundRefresh: cached ? undefined : refresh,
  };
}

export async function getPsuNetworkAccessFast(): Promise<{
  settings: PsuNetworkAccessSettings;
  backgroundRefresh?: Promise<unknown>;
}> {
  const { psuNetworkAccess, backgroundRefresh } = await getSiteGuardFast();
  return { settings: psuNetworkAccess, backgroundRefresh };
}

export async function getPsuNetworkAccessCached(): Promise<PsuNetworkAccessSettings> {
  const { psuNetworkAccess } = await getSiteGuardFast();
  return psuNetworkAccess;
}

export async function getSiteMaintenanceCached(): Promise<SiteMaintenanceSettings> {
  const { siteMaintenance } = await getSiteGuardFast();
  return siteMaintenance;
}
