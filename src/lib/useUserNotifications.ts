'use client';

/**
 * การแจ้งเตือนของผู้ใช้ที่เข้าสู่ระบบ (จาก /api/me/notifications) สำหรับกระดิ่งบน Navbar
 * - อัปเดตสดผ่านช่องเรียลไทม์ส่วนตัว (เซิร์ฟเวอร์บอกชื่อช่องมา) + โหลดใหม่เมื่อกลับมาที่แท็บ
 * - รายการใหม่ที่เข้ามาระหว่างใช้งานจะเด้งเป็นข้อความสั้นในแถบสถานะด้วย
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { auth } from '@/lib/firebase';
import { notify } from '@/lib/notify';
import { useRealtimeSignal } from '@/lib/useRealtimeSignal';
import type { FeedItem } from '@/components/notifications/NotificationCenter';

type Resp = { items: Array<FeedItem & { body?: string; kind?: string }>; unread: number; channel: string | null };

export function useUserNotifications(uid: string | null) {
  const [data, setData] = useState<{ uid: string | null; items: FeedItem[]; unread: number; channel: string | null }>({
    uid: null,
    items: [],
    unread: 0,
    channel: null,
  });
  const seen = useRef<Set<string> | null>(null);

  const load = useCallback(async () => {
    if (!uid) return;
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return;
      const res = await fetch('/api/me/notifications', { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
      if (!res.ok) return;
      const j = (await res.json()) as Resp;
      const items: FeedItem[] = (j.items ?? []).map((n) => ({ id: n.id, title: n.title, message: n.body || undefined, at: n.at, unread: n.unread, href: n.href }));
      // รายการใหม่ระหว่างใช้งาน → เด้งในแถบสถานะ (ไม่เด้งตอนโหลดครั้งแรก)
      if (seen.current) {
        for (const n of items) if (n.unread && !seen.current.has(n.id)) notify({ title: n.title, description: n.message, variant: 'info', dedupeKey: `user-notif:${n.id}` });
      }
      seen.current = new Set(items.map((n) => n.id));
      setData({ uid, items, unread: j.unread ?? 0, channel: j.channel ?? null });
    } catch {
      /* เครือข่ายขัดข้อง — ใช้ค่าเดิม */
    }
  }, [uid]);

  useEffect(() => {
    seen.current = null;
    if (!uid) return;
    const id = window.setTimeout(() => void load(), 1200); // หลังหน้าโหลดเสร็จ ไม่แย่งทรัพยากรตอนแรก
    return () => window.clearTimeout(id);
  }, [uid, load]);

  useRealtimeSignal(data.channel ? [data.channel] : [], () => void load(), {
    enabled: Boolean(uid && data.channel),
    fallbackMs: 180_000,
    offlinePollMs: 120_000,
  });

  const markRead = useCallback(async () => {
    if (!uid || !data.unread) return;
    setData((d) => ({ ...d, unread: 0, items: d.items.map((n) => ({ ...n, unread: false })) }));
    try {
      const token = await auth.currentUser?.getIdToken();
      await fetch('/api/me/notifications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ action: 'read_all' }),
      });
    } catch {
      /* ลองใหม่ครั้งหน้า */
    }
  }, [uid, data.unread]);

  const mine = data.uid === uid && uid !== null;
  return { items: mine ? data.items : [], unread: mine ? data.unread : 0, markRead, ready: mine };
}
