/** รายละเอียดงาน (วันเวลา/สถานที่ ฯลฯ) — ฟังก์ชันล้วน ใช้ได้ทั้งฝั่งผู้ใช้ แอดมิน และเทสต์ */
import { formatThai } from '@/lib/datetime';

export type EventDetailsData = {
  title: string;
  eventStartsAt: string | null;
  eventEndsAt: string | null;
  eventLocation: string | null;
  eventMapUrl: string | null;
  eventDress: string | null;
  eventBring: string | null;
  description: string | null;
};

export const dayKey = (d: Date) => formatThai(d, { year: 'numeric', month: '2-digit', day: '2-digit' });
export const fullDate = (d: Date) => formatThai(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const shortDate = (d: Date) => formatThai(d, { day: 'numeric', month: 'short', year: '2-digit' });
export const timeOf = (d: Date) => formatThai(d, { hour: '2-digit', minute: '2-digit' });

/** มีรายละเอียดอะไรให้แสดงไหม (ใช้ตัดสินว่าจะโชว์การ์ดหรือไม่) */
export const hasEventDetails = (e: Partial<EventDetailsData>) =>
  Boolean(e.eventStartsAt || e.eventLocation || e.eventDress || e.eventBring || e.description?.trim());

/** วันเวลาแบบสั้นในบรรทัดเดียว เช่น “อา. 20 ธ.ค. 69 · 17:00–20:00 น.” — ใช้บนการ์ดรายการ */
export function eventWhenShort(startsAt: string | null, endsAt: string | null): string | null {
  if (!startsAt) return null;
  const s = new Date(startsAt);
  const e = endsAt ? new Date(endsAt) : null;
  const day = formatThai(s, { weekday: 'short', day: 'numeric', month: 'short', year: '2-digit' });
  if (!e) return `${day} · ${timeOf(s)} น.`;
  if (dayKey(s) === dayKey(e)) return `${day} · ${timeOf(s)}–${timeOf(e)} น.`;
  return `${day} ${timeOf(s)} – ${shortDate(e)} ${timeOf(e)}`;
}

/** ลิงก์ “เพิ่มลง Google Calendar” (ไม่มีเวลาสิ้นสุด → ถือว่า 2 ชั่วโมง) */
export function googleCalendarUrl(d: Pick<EventDetailsData, 'title' | 'eventStartsAt' | 'eventEndsAt' | 'eventLocation'>): string | null {
  if (!d.eventStartsAt) return null;
  const fmt = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const end = d.eventEndsAt ?? new Date(Date.parse(d.eventStartsAt) + 2 * 3600_000).toISOString();
  const q = new URLSearchParams({
    action: 'TEMPLATE',
    text: d.title,
    dates: `${fmt(d.eventStartsAt)}/${fmt(end)}`,
    ...(d.eventLocation ? { location: d.eventLocation } : {}),
  });
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}
