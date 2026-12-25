/**
 * In-process Pub/Sub สำหรับ SSE เรียลไทม์บนเซิร์ฟเวอร์ Node แบบ long-lived (เช่น ฐาน / local server)
 * - เก็บบน globalThis เพื่อให้ทุก route bundle และ Next.js HMR ใช้ bus เดียวกัน
 * - ไม่มี dependency กับ Next/Firebase เพื่อให้ทดสอบหน่วยได้โดยตรง
 */
import { isValidRealtimeChannel } from './realtimeChannels.ts';

type Listener = (version: number) => void;

type RealtimeBusState = {
  versions: Map<string, number>;
  listeners: Map<string, Set<Listener>>;
};

const MAX_TRACKED_CHANNELS = 5000;

const globalForBus = globalThis as typeof globalThis & {
  __activityRealtimeBus?: RealtimeBusState;
};

function getBus(): RealtimeBusState {
  if (!globalForBus.__activityRealtimeBus) {
    globalForBus.__activityRealtimeBus = {
      versions: new Map(),
      listeners: new Map(),
    };
  }
  return globalForBus.__activityRealtimeBus;
}

/**
 * เปิดใช้ SSE ภายในเซิร์ฟเวอร์เมื่อรันบน Node ปกติ (เช่น ฐาน / VM / local)
 * บน Vercel/Lambda ที่ฟังก์ชันแยก process และไม่มีหน่วยความจำร่วมกัน จะคืน false เพื่อให้ fallback ไป Firestore
 */
export function isLocalRealtimeEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  if (env.REALTIME_TRANSPORT === 'firestore') return false;
  if (env.REALTIME_TRANSPORT === 'sse') return true;
  if (env.VERCEL === '1' || env.AWS_LAMBDA_FUNCTION_NAME) return false;
  return true;
}

export function getLocalRealtimeVersion(channel: string): number {
  return getBus().versions.get(channel) ?? 0;
}

export function emitLocalRealtime(channel: string): number {
  if (!isValidRealtimeChannel(channel)) return 0;
  const bus = getBus();
  const next = (bus.versions.get(channel) ?? 0) + 1;
  bus.versions.set(channel, next);

  // กันแผนที่เวอร์ชันโตไม่จำกัดหากมีช่องชั่วคราวจำนวนมาก
  if (bus.versions.size > MAX_TRACKED_CHANNELS) {
    for (const key of bus.versions.keys()) {
      if (!bus.listeners.has(key)) {
        bus.versions.delete(key);
        if (bus.versions.size <= MAX_TRACKED_CHANNELS * 0.8) break;
      }
    }
  }

  const subs = bus.listeners.get(channel);
  if (subs && subs.size > 0) {
    for (const fn of Array.from(subs)) {
      try {
        fn(next);
      } catch {
        /* อย่าให้ subscriber หนึ่งตัวทำให้ตัวอื่นหลุด */
      }
    }
  }
  return next;
}

export function subscribeLocalRealtime(
  channels: readonly string[],
  onSignal: (channel: string, version: number) => void
): () => void {
  const bus = getBus();
  const unique = Array.from(new Set(channels.filter((c) => isValidRealtimeChannel(c))));
  const cleanups: Array<() => void> = [];

  for (const ch of unique) {
    let set = bus.listeners.get(ch);
    if (!set) {
      set = new Set();
      bus.listeners.set(ch, set);
    }
    const handler: Listener = (version) => onSignal(ch, version);
    set.add(handler);
    cleanups.push(() => {
      const cur = bus.listeners.get(ch);
      if (!cur) return;
      cur.delete(handler);
      if (cur.size === 0) bus.listeners.delete(ch);
    });
  }

  let done = false;
  return () => {
    if (done) return;
    done = true;
    for (const fn of cleanups) fn();
  };
}

export function getLocalRealtimeStats() {
  const bus = getBus();
  let listenerCount = 0;
  for (const set of bus.listeners.values()) listenerCount += set.size;
  return {
    trackedChannels: bus.versions.size,
    activeChannels: bus.listeners.size,
    listenerCount,
  };
}
