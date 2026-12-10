/**
 * โหลดค่าตั้งค่า "โหมดเฉพาะเน็ต ม.อ." จาก Neon PostgreSQL พร้อมแคชในหน่วยความจำแบบสั้น (15 วินาที)
 * - ใช้ใน src/proxy.ts (Next.js 16 Node.js runtime), src/app/robots.ts และหน้า /psu-network-only
 * - หากฐานข้อมูลมีปัญหาจะ fail-open (ใช้ค่าล่าสุดหรือค่าเริ่มต้น) เพื่อไม่ให้เว็บล่มทั้งหมด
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
  expiresAt: number;
};

const CACHE_TTL_MS = 15_000;
let cached: CachedValue | null = null;
let inflight: Promise<PsuNetworkAccessSettings> | null = null;

export function invalidatePsuNetworkCache() {
  cached = null;
}

export async function getPsuNetworkAccessCached(): Promise<PsuNetworkAccessSettings> {
  const now = Date.now();
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }
  if (!isDbConfigured()) {
    return DEFAULT_PSU_NETWORK_ACCESS;
  }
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
      cached = { value: normalized, expiresAt: Date.now() + CACHE_TTL_MS };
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
