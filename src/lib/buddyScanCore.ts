/**
 * ระบบ "สแกนตามหาพี่" (ใช้ได้ทั้งฝั่งเซิร์ฟเวอร์และหน้าเว็บ — ไม่มีโค้ดฝั่งเซิร์ฟเวอร์)
 * น้องเจอพี่ในวันงาน → สแกน QR บนบัตรเข้างานของพี่ → ระบบตรวจว่าเป็นคู่จริง
 * → บันทึกว่า "เจอแล้ว" + เฉลยชื่อพี่ทันที + เช็กอินทั้งคู่ (ตามที่แอดมินตั้งค่า)
 */

export type BuddyScanSettings = {
  /** เปิดให้น้องสแกนบัตรพี่ */
  enabled: boolean;
  /** สแกนถูก → เฉลยชื่อพี่ทันที (ไม่ต้องรอเวลาเฉลย) */
  revealOnScan: boolean;
  /** สแกนถูก → เช็กอินเข้างานให้ทั้งน้องและพี่ */
  checkInOnScan: boolean;
  /** สแกนได้เฉพาะช่วงวันงาน (3 ชม. ก่อนเริ่ม ถึง 6 ชม. หลังจบ) */
  onlyDuringEvent: boolean;
  /** สแกนผิดได้กี่ครั้งก่อนถูกพักการสแกน (0 = ไม่จำกัด) — กันการไล่สแกนบัตรพี่ทุกคน */
  maxWrongScans: number;
  /** พักการสแกนกี่นาทีเมื่อสแกนผิดครบ */
  lockMinutes: number;
};

export const DEFAULT_BUDDY_SCAN: BuddyScanSettings = {
  enabled: false,
  revealOnScan: true,
  checkInOnScan: true,
  onlyDuringEvent: true,
  maxWrongScans: 3,
  lockMinutes: 10,
};

const clampInt = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

export function normalizeBuddyScanSettings(raw: unknown): BuddyScanSettings {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    enabled: d.enabled === true,
    revealOnScan: d.revealOnScan !== false,
    checkInOnScan: d.checkInOnScan !== false,
    onlyDuringEvent: d.onlyDuringEvent !== false,
    maxWrongScans: clampInt(d.maxWrongScans, 0, 20, DEFAULT_BUDDY_SCAN.maxWrongScans),
    lockMinutes: clampInt(d.lockMinutes, 1, 120, DEFAULT_BUDDY_SCAN.lockMinutes),
  };
}

/** ดึง token บัตรจากข้อความที่สแกนได้ (URL .../card/<token> หรือ token ล้วน) */
export function extractCardToken(text: string): string | null {
  const m = /(?:^|\/card\/)(\d{1,12}\.[A-Za-z0-9_-]{22})(?=$|[/?#\s])/.exec(String(text || '').trim());
  return m ? m[1] : null;
}

const HOUR = 3_600_000;

/** อยู่ในช่วงวันงานหรือไม่ (ไม่มีวันงาน = ถือว่าสแกนได้) */
export function scanWindowOpen(startsAt: string | null, endsAt: string | null, now = Date.now()): boolean {
  if (!startsAt) return true;
  const s = Date.parse(startsAt);
  const e = endsAt ? Date.parse(endsAt) : s + 6 * HOUR;
  if (!Number.isFinite(s)) return true;
  return now >= s - 3 * HOUR && now <= e + 6 * HOUR;
}

/**
 * ตรวจการพักสแกนจากประวัติสแกนผิด (เวลาเป็น ms เรียงอย่างไรก็ได้)
 * คืน null = สแกนได้ / ตัวเลข = เวลาที่จะสแกนได้อีกครั้ง
 */
export function scanLockedUntil(wrongAt: number[], s: Pick<BuddyScanSettings, 'maxWrongScans' | 'lockMinutes'>, now = Date.now()): number | null {
  if (s.maxWrongScans <= 0) return null;
  const windowMs = s.lockMinutes * 60_000;
  const recent = wrongAt.filter((t) => now - t < windowMs).sort((a, b) => a - b);
  if (recent.length < s.maxWrongScans) return null;
  // ปลดล็อกเมื่อครั้งที่ผิดเก่าที่สุดในชุดที่ทำให้ครบโควตาหลุดออกจากหน้าต่างเวลา
  return recent[recent.length - s.maxWrongScans] + windowMs;
}

/** ผิดได้อีกกี่ครั้งก่อนถูกพัก (null = ไม่จำกัด) */
export function wrongScansLeft(wrongAt: number[], s: Pick<BuddyScanSettings, 'maxWrongScans' | 'lockMinutes'>, now = Date.now()): number | null {
  if (s.maxWrongScans <= 0) return null;
  const windowMs = s.lockMinutes * 60_000;
  return Math.max(0, s.maxWrongScans - wrongAt.filter((t) => now - t < windowMs).length);
}
