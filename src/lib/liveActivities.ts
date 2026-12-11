/**
 * อัปเดตรายการกิจกรรมแบบเรียลไทม์บนหน้าสาธารณะจาก Neon PostgreSQL
 *
 * ใช้ delta polling ไปยัง GET /api/activities?since=<ms> ทุก 25 วินาทีเฉพาะเมื่อแท็บเปิดอยู่
 * - ดึงเฉพาะกิจกรรมที่มี updated_at ใหม่กว่าครั้งก่อน (payload เล็กมาก แทบเป็น 0 ถ้าไม่มีอะไรเปลี่ยน)
 * - ไม่โหลด Firebase SDK เข้าหน้าสาธารณะเลย
 */
import type { ActivityListItem } from '@/lib/activitiesList';

export type LiveStatus = 'connecting' | 'live' | 'offline';

const POLL_INTERVAL_MS = 25_000;

export function subscribeActivityChanges(
  sinceMs: number,
  onChange: (items: ActivityListItem[]) => void,
  onStatus: (s: LiveStatus) => void
): () => void {
  let cancelled = false;
  let cursor = sinceMs;
  let timer: number | null = null;
  let controller: AbortController | null = null;

  onStatus('connecting');

  const poll = async () => {
    if (cancelled || document.visibilityState !== 'visible') return;
    controller?.abort();
    controller = new AbortController();
    try {
      const res = await fetch(`/api/activities?since=${encodeURIComponent(String(cursor))}`, {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as {
        activities?: ActivityListItem[];
        syncedAt?: number;
      };
      if (cancelled) return;
      onStatus('live');
      if (typeof json.syncedAt === 'number') {
        cursor = json.syncedAt;
      }
      if (Array.isArray(json.activities) && json.activities.length > 0) {
        onChange(json.activities);
      }
    } catch {
      if (!cancelled) onStatus('offline');
    } finally {
      if (!cancelled) {
        timer = window.setTimeout(poll, POLL_INTERVAL_MS);
      }
    }
  };

  // สัญญาณเรียลไทม์ (แอดมินแก้กิจกรรม) → ดึง delta ทันที ไม่ต้องรอรอบ 25 วินาที
  const onPoke = () => {
    if (timer !== null) window.clearTimeout(timer);
    timer = null;
    void poll();
  };
  window.addEventListener(POKE_EVENT, onPoke);

  void poll();

  return () => {
    cancelled = true;
    controller?.abort();
    if (timer !== null) window.clearTimeout(timer);
    window.removeEventListener(POKE_EVENT, onPoke);
  };
}

const POKE_EVENT = 'scc:activities-changed';

/** ให้ทุก subscription ดึงการเปลี่ยนแปลงทันที (เรียกเมื่อได้สัญญาณเรียลไทม์ 'activities') */
export function pokeActivityChanges() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(POKE_EVENT));
}
