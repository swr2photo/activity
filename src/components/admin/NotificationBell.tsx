import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AdminProfile } from '@/types/admin';
import { adminFetchJson } from '@/lib/adminApiClient';
import { useRealtimeSignal } from '@/lib/useRealtimeSignal';
import { RealtimeChannel } from '@/lib/realtimeChannels';
import { notify } from '@/lib/notify';
import NotificationCenter, { type FeedItem } from '@/components/notifications/NotificationCenter';

export type AdminNotif = {
  id: string;
  type: string;
  title: string;
  message: string;
  createdAt: unknown;
  departmentKey?: string;
  department?: string;
};

const toMillis = (v: unknown): number => {
  if (!v) return 0;
  if (v instanceof Date) return v.getTime();
  const obj = v as { toMillis?: () => number; seconds?: number };
  if (typeof obj.toMillis === 'function') return obj.toMillis();
  if (typeof obj.seconds === 'number') return obj.seconds * 1000;
  if (typeof v === 'string' || typeof v === 'number') {
    const t = Date.parse(String(v));
    return Number.isFinite(t) ? t : 0;
  }
  return 0;
};

function readLastSeen(key: string): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? Number(raw) || 0 : 0;
  } catch {
    return 0;
  }
}

/**
 * ศูนย์แจ้งเตือนของแอดมิน
 * - โหลดจาก /api/admin/notifications (Postgres) + ฟังสัญญาณเรียลไทม์ผ่าน SSE (/api/realtime)
 * - รายการใหม่ที่เข้ามาระหว่างใช้งาน → ขึ้นที่แถบสถานะด้วย (ไม่เด้ง popup)
 */
const NotificationBell: React.FC<{ currentAdmin: AdminProfile }> = ({ currentAdmin }) => {
  const [items, setItems] = useState<AdminNotif[]>([]);
  const LS_KEY = useMemo(() => `admin_last_seen_notif_${currentAdmin.uid}`, [currentAdmin.uid]);
  const [lastSeen, setLastSeen] = useState<number>(() => readLastSeen(LS_KEY));
  const seenIds = useRef<Set<string> | null>(null);

  const markSeenNow = () => {
    const now = Date.now();
    try {
      window.localStorage.setItem(LS_KEY, String(now));
    } catch {
      /* ignore storage errors */
    }
    setLastSeen(now);
  };

  const applyNotifications = useCallback((arr: AdminNotif[]) => {
    // ครั้งแรก = โหลดของเดิม (ไม่แจ้ง) / ครั้งต่อไป = ของใหม่จริง → ขึ้นแถบสถานะ
    if (seenIds.current) {
      arr
        .filter((n) => !seenIds.current!.has(n.id))
        .slice(0, 3)
        .reverse()
        .forEach((n) =>
          notify({ title: n.title, description: n.message, variant: 'info', source: 'admin' })
        );
    }
    seenIds.current = new Set(arr.map((n) => n.id));
    setItems(arr);
  }, []);

  const loadNotifications = useCallback(async () => {
    try {
      const res = await adminFetchJson<{ notifications: AdminNotif[] }>('/api/admin/notifications');
      applyNotifications(Array.isArray(res.notifications) ? res.notifications : []);
    } catch (err) {
      console.warn('NotificationBell: โหลดการแจ้งเตือนไม่สำเร็จ', err);
    }
  }, [applyNotifications]);

  useEffect(() => {
    let cancelled = false;
    seenIds.current = null;
    void (async () => {
      try {
        const res = await adminFetchJson<{ notifications: AdminNotif[] }>('/api/admin/notifications');
        if (!cancelled) {
          applyNotifications(Array.isArray(res.notifications) ? res.notifications : []);
        }
      } catch (err) {
        if (!cancelled) console.warn('NotificationBell: โหลดการแจ้งเตือนไม่สำเร็จ', err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [currentAdmin.uid, currentAdmin.role, currentAdmin.department, applyNotifications]);

  useRealtimeSignal(
    [RealtimeChannel.adminNotifications],
    () => {
      void loadNotifications();
    },
    { minGapMs: 1000, fallbackMs: 300_000, offlinePollMs: 60_000 }
  );

  const feed: FeedItem[] = useMemo(
    () =>
      items.map((n) => {
        const at = toMillis(n.createdAt);
        return { id: n.id, title: n.title, message: n.message, at, unread: at > lastSeen };
      }),
    [items, lastSeen]
  );
  const feedUnread = useMemo(() => feed.filter((f) => f.unread).length, [feed]);

  return <NotificationCenter feed={feed} feedUnread={feedUnread} onClose={markSeenNow} />;
};

export default NotificationBell;
