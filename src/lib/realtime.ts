/**
 * สัญญาณเรียลไทม์สำหรับข้อมูลที่อยู่ใน Postgres
 *
 * - บนเซิร์ฟเวอร์แบบ long-lived (ฐาน / Node ปกติ): ส่งสัญญาณผ่าน in-process SSE bus (/api/realtime) ทันทีใน < 1 ms
 *   โดยไม่ต้องยิง Firestore เลย
 * - บน Vercel Serverless (VERCEL=1): เขียนเคาะ realtimeSignals/{channel} ใน Firestore ผ่าน after()
 *   เพื่อให้ทุก instance กระจายสัญญาณไปยังเบราว์เซอร์ได้
 */
import 'server-only';
import { after } from 'next/server';
import { FieldValue, getAdminDb, isFirebaseAdminConfigured } from '@/lib/firebaseAdmin';
import {
  emitLocalRealtime,
  getLocalRealtimeVersion,
  isLocalRealtimeEnabled,
  subscribeLocalRealtime,
} from '@/lib/realtimeBus';
import { REALTIME_COLLECTION, RealtimeChannel } from '@/lib/realtimeChannels';

export {
  REALTIME_COLLECTION,
  RealtimeChannel,
  getLocalRealtimeVersion,
  isLocalRealtimeEnabled,
  subscribeLocalRealtime,
};

const MIN_GAP_MS = 500;

type ChannelState = { last: number; trailing: boolean; inflight: Promise<void> | null };
const states = new Map<string, ChannelState>();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function signalFirestore(channel: string): Promise<void> {
  if (!isFirebaseAdminConfigured()) return Promise.resolve();
  let s = states.get(channel);
  if (!s) {
    s = { last: 0, trailing: false, inflight: null };
    states.set(channel, s);
  }
  const st = s;
  if (st.inflight) {
    // มีการเขียนค้างอยู่ → ขอเขียนตามอีกครั้งหลังจบ (รวมหลายเหตุการณ์เป็นครั้งเดียว)
    st.trailing = true;
    return st.inflight;
  }
  st.inflight = (async () => {
    do {
      st.trailing = false;
      const wait = st.last + MIN_GAP_MS - Date.now();
      if (wait > 0) await sleep(wait);
      st.last = Date.now();
      try {
        await getAdminDb()
          .collection(REALTIME_COLLECTION)
          .doc(channel)
          .set({ v: FieldValue.increment(1), at: FieldValue.serverTimestamp() }, { merge: true });
      } catch (err) {
        console.warn('[realtime] signal failed', channel, (err as Error)?.message || err);
      }
    } while (st.trailing);
  })().finally(() => {
    st.inflight = null;
  });
  return st.inflight;
}

/** แจ้งทุกหน้าที่ฟังช่องเหล่านี้ว่าข้อมูลเปลี่ยนแล้ว (เรียกหลังเขียน DB สำเร็จ) */
export function publishRealtime(...channels: Array<string | null | undefined | false>) {
  const list = Array.from(new Set(channels.filter((c): c is string => typeof c === 'string' && c.length > 0)));
  if (!list.length) return;

  // กระจายผ่าน SSE ภายในโปรเซสทันที (< 1 ms)
  for (const ch of list) {
    emitLocalRealtime(ch);
  }

  // บนฐาน/Node ปกติไม่จำเป็นต้องเขียน Firestore เลย (ประหยัด latency + quota)
  if (isLocalRealtimeEnabled()) return;

  const run = async () => {
    await Promise.all(list.map(signalFirestore));
  };
  try {
    after(run);
  } catch {
    // นอก request scope (เช่น สคริปต์) — ทำเลย
    void run();
  }
}

/** แจ้งทุกฟอร์มที่ผูกกับงาน (event_key) เดียวกัน — ใช้หลังจับคู่สายรหัส / แก้บัตรเข้างาน */
export async function publishEventForms(eventKey: string | null | undefined) {
  if (!eventKey) return;
  try {
    const { getSql } = await import('@/lib/db');
    const rows = (await getSql()`select id from signup_forms where event_key = ${eventKey}`) as { id: string }[];
    publishRealtime(RealtimeChannel.signupForms, ...rows.map((r) => RealtimeChannel.signupForm(r.id)));
  } catch (err) {
    console.warn('[realtime] publishEventForms failed', (err as Error)?.message || err);
  }
}
