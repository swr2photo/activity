/**
 * อัปเดตรายการกิจกรรมแบบเรียลไทม์บนหน้าสาธารณะ (หน้าแรก / /activities)
 *
 * ใช้ "delta listener": ฟังเฉพาะกิจกรรมที่ updatedAt ใหม่กว่าเวลาที่โหลดหน้า
 * → ตอนเริ่มแทบไม่อ่านเอกสารเลย (รายการแรกมาจาก API แบบ lean อยู่แล้ว)
 *   และหลังจากนั้นอ่านเฉพาะกิจกรรมที่เพิ่งเปลี่ยน (เปิด/ปิดรับ, ที่นั่ง, แก้ไขข้อมูล)
 *
 * ทุกจุดที่แก้กิจกรรมต้องอัปเดต updatedAt (ลงทะเบียน, เปิด/ปิด, แก้ไข) จึงจะส่งถึงหน้าจอทันที
 * Firebase SDK โหลดแบบ dynamic import หลังหน้าแรกพร้อมแล้ว — ไม่เพิ่ม JS ตอนโหลดครั้งแรก
 */
import { toActivityListItem, type ActivityListItem } from '@/lib/activitiesList';

export type LiveStatus = 'connecting' | 'live' | 'offline';

export function subscribeActivityChanges(
  sinceMs: number,
  onChange: (items: ActivityListItem[]) => void,
  onStatus: (s: LiveStatus) => void
): () => void {
  let unsub: (() => void) | null = null;
  let cancelled = false;
  onStatus('connecting');

  (async () => {
    try {
      const [{ collection, query, where, onSnapshot, Timestamp }, { db }] = await Promise.all([
        import('firebase/firestore'),
        import('@/lib/firebase'),
      ]);
      if (cancelled) return;
      // ย้อนเวลาเผื่อนาฬิกาเครื่องผู้ใช้ไม่ตรง / เหตุการณ์ระหว่างโหลดหน้า
      const since = Timestamp.fromMillis(Math.max(0, sinceMs - 60_000));
      const q = query(collection(db, 'activityQRCodes'), where('updatedAt', '>', since));
      unsub = onSnapshot(
        q,
        { includeMetadataChanges: false },
        (snap) => {
          onStatus('live');
          const changed: ActivityListItem[] = [];
          for (const ch of snap.docChanges()) {
            if (ch.type === 'removed') continue;
            const item = toActivityListItem(ch.doc.id, ch.doc.data() as Record<string, unknown>);
            if (item) changed.push(item);
          }
          if (changed.length) onChange(changed);
        },
        () => onStatus('offline')
      );
    } catch {
      onStatus('offline');
    }
  })();

  return () => {
    cancelled = true;
    unsub?.();
  };
}
