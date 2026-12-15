'use client';

/**
 * ฟังสัญญาณเรียลไทม์จาก realtimeSignals/{channel} (ดู src/lib/realtime.ts)
 * เมื่อข้อมูลฝั่งเซิร์ฟเวอร์เปลี่ยน → เรียก onSignal ทันที (ภายใน ~1 วินาที) แทนการ poll ทุก 15–30 วินาที
 *
 * - รวมสัญญาณที่มาถี่ ๆ ให้ดึงข้อมูลไม่เกิน 1 ครั้งต่อ minGapMs + หน่วงสุ่มเล็กน้อย กันทุกเครื่องยิง API พร้อมกัน
 * - แท็บที่ซ่อนอยู่จะไม่ดึงข้อมูล แต่จำไว้แล้วดึงทันทีเมื่อกลับมาเปิด
 * - ยังมี poll สำรองช้า ๆ (fallbackMs) เผื่อเชื่อมต่อ Firestore ไม่ได้ (เช่น เครือข่ายบล็อก WebSocket)
 * - Firebase SDK โหลดแบบ dynamic import — ไม่เพิ่ม JS ตอนโหลดหน้าแรก
 */
import { useEffect, useRef, useState } from 'react';

export type RealtimeStatus = 'connecting' | 'live' | 'offline';

type Options = {
  /** ปิดการฟังชั่วคราว (เช่น ยังไม่รู้ชื่อช่อง) */
  enabled?: boolean;
  /** ระยะห่างขั้นต่ำระหว่างการเรียก onSignal (ms) */
  minGapMs?: number;
  /** poll สำรองขณะเชื่อมต่อสดได้ (ms, 0 = ปิด) */
  fallbackMs?: number;
  /** poll ขณะเชื่อมต่อสดไม่ได้ (ms) */
  offlinePollMs?: number;
};

/**
 * @param onSignal รับ version ล่าสุดของช่อง (ใช้ต่อท้าย URL เพื่อข้าม CDN cache ได้ เช่น `?v=${version}`)
 *                 version = -1 เมื่อเป็นการ poll สำรอง (ไม่ได้มาจากสัญญาณ)
 */
export function useRealtimeSignal(
  channels: Array<string | null | undefined>,
  onSignal: (version: number) => void,
  { enabled = true, minGapMs = 1000, fallbackMs = 300_000, offlinePollMs = 45_000 }: Options = {}
): RealtimeStatus {
  const [status, setStatus] = useState<RealtimeStatus>('connecting');
  const cbRef = useRef(onSignal);
  useEffect(() => {
    cbRef.current = onSignal;
  });

  const key = channels.filter(Boolean).join('|');

  useEffect(() => {
    const list = key ? key.split('|') : [];
    if (!enabled || list.length === 0) return;

    let cancelled = false;
    let version = 0;
    let lastRun = 0;
    let timer: number | null = null;
    let dirty = false;
    const unsubs: Array<() => void> = [];
    const seen = new Set<string>();

    const fire = () => {
      timer = null;
      if (cancelled) return;
      if (document.visibilityState !== 'visible') {
        dirty = true;
        return;
      }
      dirty = false;
      lastRun = Date.now();
      cbRef.current(version);
    };
    const schedule = () => {
      if (cancelled || timer !== null) return;
      const wait = Math.max(0, lastRun + minGapMs - Date.now()) + Math.floor(Math.random() * 250);
      timer = window.setTimeout(fire, wait);
    };

    (async () => {
      try {
        const [{ doc, onSnapshot }, { db }] = await Promise.all([
          import('firebase/firestore'),
          import('@/lib/firebase'),
        ]);
        if (cancelled) return;
        for (const ch of list) {
          unsubs.push(
            onSnapshot(
              doc(db, 'realtimeSignals', ch),
              (snap) => {
                const v = Number(snap.get('v') ?? 0) || 0;
                version = Math.max(version, v);
                if (snap.metadata.fromCache) return;
                setStatus('live');
                // snapshot แรกจากเซิร์ฟเวอร์ = สถานะปัจจุบัน (ข้อมูลเพิ่งโหลดมาแล้ว) ไม่ต้องดึงซ้ำ
                if (!seen.has(ch)) {
                  seen.add(ch);
                  return;
                }
                schedule();
              },
              () => setStatus('offline')
            )
          );
        }
      } catch {
        setStatus('offline');
      }
    })();

    const onVisible = () => {
      if (document.visibilityState === 'visible' && dirty) schedule();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      unsubs.forEach((u) => u());
      setStatus('connecting');
    };
  }, [key, enabled, minGapMs]);

  // poll สำรอง: ช้าเมื่อเชื่อมต่อสดได้ เร็วขึ้นเมื่อหลุด
  useEffect(() => {
    if (!enabled || !key) return;
    const ms = status === 'live' ? fallbackMs : offlinePollMs;
    if (!ms) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') cbRef.current(-1);
    }, ms);
    return () => window.clearInterval(id);
  }, [enabled, key, status, fallbackMs, offlinePollMs]);

  return status;
}
