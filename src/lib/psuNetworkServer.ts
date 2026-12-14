/**
 * โหลดค่าตั้งค่า "โหมดเฉพาะเน็ต ม.อ." จาก Neon PostgreSQL ด้วยกลยุทธ์ Stale-While-Revalidate (SWR)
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

type CachedValue = {
  value: PsuNetworkAccessSettings;
  freshUntil: number;
  staleUntil: number;
};

const FRESH_TTL_MS = 10_000;
const STALE_TTL_MS = 10 * 60_000;
const COLD_START_TIMEOUT_MS = 2_000;

let cached: CachedValue | null = null;
let inflight: Promise<PsuNetworkAccessSettings> | null = null;

export function invalidatePsuNetworkCache() {
  cached = null;
}

function triggerRefresh(): Promise<PsuNetworkAccessSettings> {
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const sql = getSql();
      const rows = (await sql`
        select value->'psuNetworkAccess' as psu_network_access
        from site_settings
        where key = 'global'
        limit 1
      `) as Array<{ psu_network_access: unknown }>;
      const normalized = rows.length
        ? normalizePsuNetworkAccess(rows[0].psu_network_access)
        : { ...DEFAULT_PSU_NETWORK_ACCESS };
      const now = Date.now();
      cached = {
        value: normalized,
        freshUntil: now + FRESH_TTL_MS,
        staleUntil: now + STALE_TTL_MS,
      };
      return normalized;
    } catch (err) {
      console.warn('[psuNetworkServer] failed to load settings:', err instanceof Error ? err.message : err);
      if (cached) return cached.value;
      return DEFAULT_PSU_NETWORK_ACCESS;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/**
 * สำหรับ Next.js Proxy (src/proxy.ts) — คืนทั้งค่าตั้งค่าและ backgroundRefresh (ถ้ามี)
 * เพื่อให้ proxy ส่งต่อเข้า event.waitUntil(backgroundRefresh) โดยไม่หน่วงเวลาตอบผู้ใช้เลย
 */
export async function getPsuNetworkAccessFast(): Promise<{
  settings: PsuNetworkAccessSettings;
  backgroundRefresh?: Promise<unknown>;
}> {
  if (!isDbConfigured()) {
    return { settings: DEFAULT_PSU_NETWORK_ACCESS };
  }
  const now = Date.now();
  if (cached) {
    if (now < cached.freshUntil) {
      return { settings: cached.value };
    }
    if (now < cached.staleUntil) {
      // คืนค่าเดิมทันที (0ms) แล้วอัปเดตแคชเบื้องหลัง
      return { settings: cached.value, backgroundRefresh: triggerRefresh() };
    }
  }

  // Cold start หรือแคชเก่ากว่า 10 นาที: รอ DB สูงสุด COLD_START_TIMEOUT_MS
  const refresh = triggerRefresh();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const fallback = cached?.value ?? DEFAULT_PSU_NETWORK_ACCESS;
  const settings = await Promise.race<PsuNetworkAccessSettings>([
    refresh,
    new Promise<PsuNetworkAccessSettings>((resolve) => {
      timer = setTimeout(() => resolve(fallback), COLD_START_TIMEOUT_MS);
    }),
  ]);
  if (timer) clearTimeout(timer);
  return {
    settings,
    backgroundRefresh: cached ? undefined : refresh,
  };
}

export async function getPsuNetworkAccessCached(): Promise<PsuNetworkAccessSettings> {
  const { settings } = await getPsuNetworkAccessFast();
  return settings;
}
