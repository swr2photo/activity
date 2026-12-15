/**
 * อัปเดตรายการกิจกรรมแบบเรียลไทม์บนหน้าสาธารณะจาก Neon PostgreSQL
 *
 * ดึง delta จาก GET /api/activities?since=<ms> เมื่อได้รับสัญญาณเรียลไทม์ 'activities' (ผ่าน pokeActivityChanges)
 * หรือรอบสำรองจาก useRealtimeSignal เฉพาะเมื่อแท็บเปิดอยู่ — ไม่ยิง poll ซ้ำทันทีหลัง SSR และไม่วนทุก 25 วินาทีโดยไม่จำเป็น
 */
import type { ActivityListItem } from '@/lib/activitiesList';

export type LiveStatus = 'connecting' | 'live' | 'offline';

export function subscribeActivityChanges(
  sinceMs: number,
  onChange: (items: ActivityListItem[]) => void,
  onStatus: (s: LiveStatus) => void,
  { pollIntervalMs = 0, immediate = false }: { pollIntervalMs?: number; immediate?: boolean } = {}
): () => void {
  let cancelled = false;
  let cursor = sinceMs;
  let timer: number | null = null;
  let controller: AbortController | null = null;

  const scheduleNext = () => {
    if (cancelled || pollIntervalMs <= 0) return;
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = null;
      void poll();
    }, pollIntervalMs);
  };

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
      scheduleNext();
    }
  };

  // สัญญาณเรียลไทม์ (แอดมินแก้กิจกรรม) หรือรอบสำรอง → ดึง delta ทันที
  const onPoke = () => {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
    void poll();
  };
  window.addEventListener(POKE_EVENT, onPoke);

  if (immediate) {
    onStatus('connecting');
    void poll();
  } else {
    scheduleNext();
  }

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
