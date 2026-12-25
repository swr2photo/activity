'use client';

/**
 * ตัวจัดการการฟังสัญญาณเรียลไทม์ฝั่งเบราว์เซอร์แบบรวมสตรีมต่อแท็บ (1 EventSource / แท็บ)
 *
 * - ลำดับแรกใช้ SSE (/api/realtime?channels=...) — เร็ว < 5 ms บนฐาน และไม่ต้องโหลด Firestore SDK เลย
 * - หากเซิร์ฟเวอร์ตอบ event: fallback (เช่น รันบน Vercel Serverless) จะสลับไปใช้ Firestore onSnapshot อัตโนมัติ
 * - รวมทุกช่องที่หลายคอมโพเนนต์ในแท็บเดียวกันฟังอยู่ไว้ใน EventSource เส้นเดียว เพื่อไม่ให้ชนลิมิต 6 connection ของ HTTP/1.1
 */
import { REALTIME_COLLECTION, isValidRealtimeChannel } from '@/lib/realtimeChannels';

export type RealtimeStatus = 'connecting' | 'live' | 'offline';

type ChannelHandler = (version: number, channel: string) => void;
type StatusHandler = (status: RealtimeStatus) => void;

type TransportMode = 'sse' | 'firestore';

let transport: TransportMode = 'sse';
let currentStatus: RealtimeStatus = 'connecting';
let es: EventSource | null = null;
let currentSseKey = '';
let syncTimer: number | null = null;
let reconnectTimer: number | null = null;

const channelListeners = new Map<string, Set<ChannelHandler>>();
const statusListeners = new Set<StatusHandler>();
const lastVersions = new Map<string, number>();

// สำหรับโหมด Firestore fallback (Vercel)
const firestoreUnsubs = new Map<string, () => void>();
const firestoreSeen = new Set<string>();
let firestoreSyncSeq = 0;

function setStatus(next: RealtimeStatus) {
  if (currentStatus === next) return;
  currentStatus = next;
  for (const fn of Array.from(statusListeners)) {
    try {
      fn(next);
    } catch {
      /* ignore */
    }
  }
}

function notifyChannel(channel: string, version: number) {
  const prev = lastVersions.get(channel) ?? 0;
  if (version > prev) lastVersions.set(channel, version);
  const subs = channelListeners.get(channel);
  if (!subs || subs.size === 0) return;
  for (const fn of Array.from(subs)) {
    try {
      fn(version, channel);
    } catch {
      /* ignore */
    }
  }
}

function closeSse() {
  if (reconnectTimer !== null) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (es) {
    try {
      es.close();
    } catch {
      /* ignore */
    }
    es = null;
  }
  currentSseKey = '';
}

function closeFirestore() {
  firestoreSyncSeq += 1;
  for (const unsub of firestoreUnsubs.values()) {
    try {
      unsub();
    } catch {
      /* ignore */
    }
  }
  firestoreUnsubs.clear();
  firestoreSeen.clear();
}

function activeChannelsSorted(): string[] {
  return Array.from(channelListeners.keys()).sort();
}

function syncSse() {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') {
    transport = 'firestore';
    syncFirestore();
    return;
  }

  const channels = activeChannelsSorted();
  if (channels.length === 0) {
    closeSse();
    setStatus('connecting');
    return;
  }

  const nextKey = channels.join(',');
  if (es && currentSseKey === nextKey && es.readyState !== EventSource.CLOSED) {
    return;
  }

  closeSse();
  currentSseKey = nextKey;
  if (currentStatus !== 'live') setStatus('connecting');

  const url = `/api/realtime?channels=${encodeURIComponent(nextKey)}`;
  const source = new EventSource(url);
  es = source;

  source.addEventListener('fallback', () => {
    if (es !== source) return;
    transport = 'firestore';
    closeSse();
    syncFirestore();
  });

  source.addEventListener('ready', (evt) => {
    if (es !== source) return;
    setStatus('live');
    try {
      const payload = JSON.parse((evt as MessageEvent).data || '{}') as {
        versions?: Record<string, number>;
      };
      const versions = payload.versions || {};
      for (const [ch, rawV] of Object.entries(versions)) {
        const v = Number(rawV) || 0;
        const prev = lastVersions.get(ch);
        if (prev !== undefined && v > prev) {
          // มีสัญญาณเปลี่ยนระหว่างเชื่อมต่อใหม่ → แจ้ง listener ของช่องนั้นทันที
          notifyChannel(ch, v);
        } else {
          lastVersions.set(ch, Math.max(prev ?? 0, v));
        }
      }
    } catch {
      /* ignore parse error */
    }
  });

  source.addEventListener('signal', (evt) => {
    if (es !== source) return;
    setStatus('live');
    try {
      const payload = JSON.parse((evt as MessageEvent).data || '{}') as {
        channel?: string;
        v?: number;
      };
      if (payload.channel) {
        notifyChannel(payload.channel, Number(payload.v) || 0);
      }
    } catch {
      /* ignore parse error */
    }
  });

  source.onerror = () => {
    if (es !== source) return;
    setStatus('offline');
    if (source.readyState === EventSource.CLOSED) {
      closeSse();
      if (channelListeners.size > 0 && transport === 'sse' && reconnectTimer === null) {
        reconnectTimer = window.setTimeout(() => {
          reconnectTimer = null;
          if (transport === 'sse') syncSse();
        }, 5000);
      }
    }
  };
}

function syncFirestore() {
  const channels = activeChannelsSorted();
  if (channels.length === 0) {
    closeFirestore();
    setStatus('connecting');
    return;
  }

  const wanted = new Set(channels);
  for (const [ch, unsub] of Array.from(firestoreUnsubs.entries())) {
    if (!wanted.has(ch)) {
      try {
        unsub();
      } catch {
        /* ignore */
      }
      firestoreUnsubs.delete(ch);
      firestoreSeen.delete(ch);
    }
  }

  const missing = channels.filter((ch) => !firestoreUnsubs.has(ch));
  if (missing.length === 0) return;

  const seq = ++firestoreSyncSeq;
  void (async () => {
    try {
      const [{ doc, onSnapshot }, { db }] = await Promise.all([
        import('firebase/firestore'),
        import('@/lib/firebase'),
      ]);
      if (seq !== firestoreSyncSeq || transport !== 'firestore') return;

      for (const ch of missing) {
        if (!channelListeners.has(ch) || firestoreUnsubs.has(ch)) continue;
        const unsub = onSnapshot(
          doc(db, REALTIME_COLLECTION, ch),
          (snap) => {
            const v = Number(snap.get('v') ?? 0) || 0;
            if (snap.metadata.fromCache) return;
            setStatus('live');
            if (!firestoreSeen.has(ch)) {
              firestoreSeen.add(ch);
              lastVersions.set(ch, Math.max(lastVersions.get(ch) ?? 0, v));
              return;
            }
            notifyChannel(ch, v);
          },
          () => setStatus('offline')
        );
        firestoreUnsubs.set(ch, unsub);
      }
    } catch {
      setStatus('offline');
    }
  })();
}

function scheduleSync() {
  if (typeof window === 'undefined') return;
  if (syncTimer !== null) return;
  syncTimer = window.setTimeout(() => {
    syncTimer = null;
    if (transport === 'sse') syncSse();
    else syncFirestore();
  }, 30);
}

/**
 * สมัครฟังช่องสัญญาณเรียลไทม์ (ใช้ได้ทั้งใน React hook และนอก React เช่น adminFirebase.ts)
 */
export function subscribeRealtimeChannels(
  channels: ReadonlyArray<string | null | undefined>,
  onSignal: ChannelHandler,
  onStatus?: StatusHandler
): () => void {
  if (typeof window === 'undefined') return () => {};
  const list = Array.from(
    new Set(
      channels.filter((c): c is string => typeof c === 'string' && isValidRealtimeChannel(c))
    )
  );
  if (list.length === 0) return () => {};

  for (const ch of list) {
    let set = channelListeners.get(ch);
    if (!set) {
      set = new Set();
      channelListeners.set(ch, set);
    }
    set.add(onSignal);
  }
  if (onStatus) {
    statusListeners.add(onStatus);
    onStatus(currentStatus);
  }

  scheduleSync();

  let cleaned = false;
  return () => {
    if (cleaned) return;
    cleaned = true;
    for (const ch of list) {
      const set = channelListeners.get(ch);
      if (!set) continue;
      set.delete(onSignal);
      if (set.size === 0) {
        channelListeners.delete(ch);
        lastVersions.delete(ch);
      }
    }
    if (onStatus) {
      statusListeners.delete(onStatus);
    }
    scheduleSync();
  };
}
