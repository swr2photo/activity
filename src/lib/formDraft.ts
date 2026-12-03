/**
 * ตัวช่วยบันทึกฉบับร่างอัตโนมัติใน localStorage
 * ป้องกันข้อมูลหายกรณีอินเทอร์เน็ตหลุด แบตหมด หรือเผลอรีเฟรชหน้าจอ
 */

const DEFAULT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // เก็บไว้ 7 วัน

export interface StoredDraft<T> {
  v: 1;
  savedAt: number;
  data: T;
}

/** ตัด data URL ขนาดใหญ่มาก (>200KB) ออกเมื่อพื้นที่ localStorage ไม่พอ เพื่อให้ข้อความและการตั้งค่ายังคงบันทึกได้ */
function stripHeavyDataUrls(value: unknown): unknown {
  if (typeof value === 'string') {
    if (value.startsWith('data:image/') && value.length > 200_000) return undefined;
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(stripHeavyDataUrls);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const cleaned = stripHeavyDataUrls(v);
      if (cleaned !== undefined) out[k] = cleaned;
    }
    return out;
  }
  return value;
}

export function saveLocalDraft<T>(key: string, data: T): { savedAt: number } | null {
  if (typeof window === 'undefined') return null;
  const savedAt = Date.now();
  const payload: StoredDraft<T> = { v: 1, savedAt, data };
  try {
    window.localStorage.setItem(key, JSON.stringify(payload));
    return { savedAt };
  } catch {
    // fallback: ตัดรูป base64 ขนาดใหญ่ออกแล้วลองบันทึกเฉพาะข้อความ/การตั้งค่าอีกครั้ง
    try {
      const slim: StoredDraft<unknown> = { v: 1, savedAt, data: stripHeavyDataUrls(data) };
      window.localStorage.setItem(key, JSON.stringify(slim));
      return { savedAt };
    } catch {
      return null;
    }
  }
}

export function loadLocalDraft<T>(
  key: string,
  maxAgeMs = DEFAULT_MAX_AGE_MS
): { data: T; savedAt: number } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredDraft<T>>;
    if (!parsed || typeof parsed.savedAt !== 'number' || parsed.data === undefined) {
      window.localStorage.removeItem(key);
      return null;
    }
    if (Date.now() - parsed.savedAt > maxAgeMs) {
      window.localStorage.removeItem(key);
      return null;
    }
    return { data: parsed.data, savedAt: parsed.savedAt };
  } catch {
    try {
      window.localStorage.removeItem(key);
    } catch {}
    return null;
  }
}

export function clearLocalDraft(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(key);
  } catch {}
}

export function formatDraftTime(ts: number | null | undefined): string {
  if (!ts) return '';
  try {
    const d = new Date(ts);
    return d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}
