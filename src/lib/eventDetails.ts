/** รายละเอียดงาน (วันเวลา/สถานที่ ฯลฯ) — ฟังก์ชันล้วน ใช้ได้ทั้งฝั่งผู้ใช้ แอดมิน และเทสต์ */
import { formatThai } from './datetime.ts';

export type EventDetailsData = {
  title: string;
  eventStartsAt: string | null;
  eventEndsAt: string | null;
  /** ตำแหน่งบนแผนที่ */
  eventLocation: string | null;
  /** ห้อง / จุดจัดงานจริง */
  eventRoom?: string | null;
  eventMapUrl: string | null;
  eventDress: string | null;
  eventBring: string | null;
  description: string | null;
  /** กำหนดการย่อย (เก็บใน form jsonb → ไม่ต้องเพิ่มคอลัมน์) */
  eventSchedule?: ScheduleItem[] | null;
};

/** หนึ่งช่วงในกำหนดการ — เวลาเป็น "HH:MM" (เวลาไทย) */
export type ScheduleItem = { time: string; end?: string; title: string; note?: string };

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** ทำความสะอาดกำหนดการที่มาจากแอดมิน/ฐานข้อมูล (กันข้อมูลแปลก/ยาวเกิน) */
export function normalizeSchedule(raw: unknown): ScheduleItem[] {
  if (!Array.isArray(raw)) return [];
  const out: ScheduleItem[] = [];
  for (const r of raw.slice(0, 30)) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const time = String(o.time ?? '').trim();
    const title = String(o.title ?? '').trim().slice(0, 120);
    if (!title) continue;
    const end = String(o.end ?? '').trim();
    const note = String(o.note ?? '').trim().slice(0, 300);
    out.push({
      time: HHMM.test(time) ? time : '',
      ...(HHMM.test(end) ? { end } : {}),
      title,
      ...(note ? { note } : {}),
    });
  }
  return out;
}

export const dayKey = (d: Date) => formatThai(d, { year: 'numeric', month: '2-digit', day: '2-digit' });
export const fullDate = (d: Date) => formatThai(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const shortDate = (d: Date) => formatThai(d, { day: 'numeric', month: 'short', year: '2-digit' });
export const timeOf = (d: Date) => formatThai(d, { hour: '2-digit', minute: '2-digit' });

/** มีรายละเอียดอะไรให้แสดงไหม (ใช้ตัดสินว่าจะโชว์การ์ดหรือไม่) */
export const hasEventDetails = (e: Partial<EventDetailsData>) =>
  Boolean(
    e.eventStartsAt || e.eventLocation || e.eventRoom || e.eventDress || e.eventBring || e.description?.trim() || e.eventSchedule?.some((x) => x.title.trim())
  );

/** แยกรายการ “สิ่งที่ต้องเตรียม” เป็นข้อ ๆ (คั่นด้วยขึ้นบรรทัด / จุลภาค / •) */
export const splitList = (text: string | null | undefined): string[] =>
  (text ?? '')
    .split(/\r?\n|,|，|•/)
    .map((x) => x.replace(/^[-*\s]+/, '').trim())
    .filter(Boolean)
    .slice(0, 20);

/**
 * URL แผนที่สำหรับฝังใน iframe (ไม่ต้องใช้ API key)
 * ใช้พิกัดจากลิงก์แผนที่ถ้ามี (…query=lat,lng / @lat,lng) ไม่งั้นค้นจากชื่อสถานที่
 */
/**
 * ข้อความสถานที่ที่ผู้เข้าร่วมเห็น: ห้อง/จุดจัดงานก่อน แล้วตามด้วยตำแหน่งบนแผนที่
 * เช่น "ห้อง SC1102 ชั้น 1 · อาคารเรียนรวม" — ไม่มีห้อง = ชื่อตำแหน่ง, ไม่มีตำแหน่ง = ชื่อห้อง
 */
export function venueLabel(room?: string | null, place?: string | null): string | null {
  const r = room?.trim() || '';
  const p = place?.trim() || '';
  if (r && p) {
    if (r.includes(p)) return r;
    if (p.includes(r)) return p;
    return `${r} · ${p}`;
  }
  return r || p || null;
}

export function mapEmbedUrl(location: string | null | undefined, mapUrl: string | null | undefined): string | null {
  const m = mapUrl?.match(/(?:query=|q=|@)(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/);
  const q = m ? `${m[1]},${m[2]}` : location?.trim();
  if (!q) return null;
  return `https://www.google.com/maps?q=${encodeURIComponent(q)}&z=16&hl=th&output=embed`;
}

/** ลิงก์นำทาง: ใช้ลิงก์ที่แอดมินใส่ ไม่งั้นค้นจากชื่อสถานที่ */
export function mapLinkUrl(location: string | null | undefined, mapUrl: string | null | undefined): string | null {
  if (mapUrl?.trim()) return mapUrl.trim();
  if (!location?.trim()) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location.trim())}`;
}

/** ช่วงเวลาของงานเทียบกับตอนนี้ — ใช้ทำป้าย “อีก 3 วัน / กำลังจัดงาน / จบแล้ว” */
export function eventPhase(
  startsAt: string | null,
  endsAt: string | null,
  now = Date.now()
): { phase: 'upcoming' | 'live' | 'past'; label: string } | null {
  if (!startsAt) return null;
  const s = Date.parse(startsAt);
  const e = endsAt ? Date.parse(endsAt) : s + 2 * 3600_000;
  if (now >= e) return { phase: 'past', label: 'งานจบแล้ว' };
  if (now >= s) return { phase: 'live', label: 'กำลังจัดงาน' };
  const todayKey = dayKey(new Date(now));
  const startKey = dayKey(new Date(s));
  if (todayKey === startKey) return { phase: 'upcoming', label: 'วันนี้' };
  // นับเป็นวันปฏิทิน (เวลาไทย) ไม่ใช่ 24 ชม.
  const toUtcDay = (k: string) => {
    const [d, mo, y] = k.split('/').map(Number);
    return Date.UTC(y, mo - 1, d);
  };
  const days = Math.round((toUtcDay(startKey) - toUtcDay(todayKey)) / 86_400_000);
  if (days === 1) return { phase: 'upcoming', label: 'พรุ่งนี้' };
  return { phase: 'upcoming', label: `อีก ${days.toLocaleString('th-TH')} วัน` };
}

/** ส่วนของวันที่สำหรับปฏิทินกราฟิก */
export const dateParts = (d: Date) => ({
  weekday: formatThai(d, { weekday: 'short' }),
  day: formatThai(d, { day: 'numeric' }),
  month: formatThai(d, { month: 'short' }),
  year: formatThai(d, { year: 'numeric' }),
});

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
export function googleCalendarUrl(d: Pick<EventDetailsData, 'title' | 'eventStartsAt' | 'eventEndsAt' | 'eventLocation' | 'eventRoom'>): string | null {
  if (!d.eventStartsAt) return null;
  const fmt = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const end = d.eventEndsAt ?? new Date(Date.parse(d.eventStartsAt) + 2 * 3600_000).toISOString();
  const q = new URLSearchParams({
    action: 'TEMPLATE',
    text: d.title,
    dates: `${fmt(d.eventStartsAt)}/${fmt(end)}`,
    ...(venueLabel(d.eventRoom, d.eventLocation) ? { location: venueLabel(d.eventRoom, d.eventLocation)! } : {}),
  });
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}
