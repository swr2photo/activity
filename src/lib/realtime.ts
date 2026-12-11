/**
 * สัญญาณเรียลไทม์สำหรับข้อมูลที่อยู่ใน Neon (Postgres ไม่มี push ไปยังเบราว์เซอร์)
 *
 * หลังเขียนข้อมูลลง Neon สำเร็จ เซิร์ฟเวอร์จะ "เคาะ" เอกสาร realtimeSignals/{channel} ใน Firestore
 * (มีแค่ตัวนับ v + เวลา ไม่มีข้อมูลส่วนตัว) → หน้าที่เปิดอยู่ได้รับ push ทันทีผ่าน onSnapshot
 * แล้วดึงข้อมูลใหม่จาก API เอง (ดู src/lib/useRealtimeSignal.ts)
 *
 * - ทำงานหลังส่ง response แล้ว (after) จึงไม่ทำให้ API ช้าลง และไม่ทำให้คำขอล้มถ้า Firestore มีปัญหา
 * - รวมสัญญาณที่ถี่เกิน (เช่น มีคนสมัครพร้อมกันหลายร้อยคน) ให้เหลือไม่เกิน ~2 ครั้ง/วินาที/ช่อง/instance
 *   เพื่อไม่ชนข้อจำกัดการเขียนเอกสารเดียวของ Firestore
 */
import 'server-only';
import { after } from 'next/server';
import { FieldValue, getAdminDb } from '@/lib/firebaseAdmin';

export const REALTIME_COLLECTION = 'realtimeSignals';

/** ชื่อช่อง — ต้องตรงกับฝั่ง client */
export const RealtimeChannel = {
  /** รายการฟอร์มสมัคร (สร้าง/ลบ/เปิด-ปิด/จำนวนผู้สมัคร) — แบนเนอร์หน้าแรก + รายการฟอร์มของแอดมิน */
  signupForms: 'signup-forms',
  /** ฟอร์มเดียว: ใบสมัคร, ตั้งค่า, ผลจับคู่, บัตร/เช็กอิน */
  signupForm: (formId: string) => `signup-form-${formId}`,
  /** รายชื่อนักศึกษา (เพิ่ม/แก้/ลบ และการเข้าระบบครั้งแรก) */
  roster: 'roster',
  /** กิจกรรม (แอดมินสร้าง/แก้/ลบ) — หน้ากิจกรรมและหน้าลงทะเบียนโหลดใหม่ทันที */
  activities: 'activities',
  /** ผู้ลงทะเบียนของกิจกรรมเดียว — จอ QR หน้างานอัปเดตรายชื่อทันที */
  activityRecords: (code: string) => `activity-records-${code.toUpperCase().replace(/[^A-Z0-9_-]/g, '_')}`,
} as const;

const MIN_GAP_MS = 500;

type ChannelState = { last: number; trailing: boolean; inflight: Promise<void> | null };
const states = new Map<string, ChannelState>();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function signal(channel: string): Promise<void> {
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
  const run = async () => {
    await Promise.all(list.map(signal));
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
