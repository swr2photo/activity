/**
 * ปุ่ม "สแกน" ใน navbar: แปลงข้อความจาก QR เป็นหน้าปลายทางในเว็บนี้
 * - QR จอลงทะเบียน (มีรหัสเวลา) → /r/<รหัส>?dt=…(&s=กิจกรรมย่อย)
 * - ลิงก์ของเว็บนี้ (กิจกรรม / สมัครงาน / บัตร) → เปิดหน้านั้น
 * - รหัสกิจกรรมล้วน ๆ → /r/<รหัส>
 * ลิงก์ภายนอกไม่เปิดให้ (กัน QR หลอกพาไปเว็บอื่น)
 */
import { parseVenueQr, venueQrHref } from './venueQr.ts';

export const SITE_HOSTS = ['event.psuscc.club'];
const ALLOWED_PATHS = [/^\/r\/[^/]+\/?$/, /^\/register\/?$/, /^\/signup(\/[^/]+)?\/?$/, /^\/card\/[^/]+\/?$/, /^\/activities\/?$/, /^\/s\/[^/]+\/?$/];

export type ScanTarget = { href: string } | { error: string };

export function resolveScanTarget(raw: string, origin: string): ScanTarget {
  const text = String(raw || '').trim();
  if (!text) return { error: 'อ่าน QR ไม่ได้ — ลองใหม่อีกครั้ง' };
  const venue = parseVenueQr(text);
  if (venue) return { href: venueQrHref(venue, origin) };

  let url: URL | null = null;
  try {
    url = new URL(text);
  } catch {
    url = null;
  }
  if (url) {
    const own = new URL(origin);
    const sameSite = url.host === own.host || SITE_HOSTS.includes(url.host);
    if (!sameSite || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
      return { error: 'QR นี้พาไปเว็บไซต์อื่น — สแกนได้เฉพาะ QR ของกิจกรรมในระบบนี้' };
    }
    if (!ALLOWED_PATHS.some((re) => re.test(url.pathname))) {
      return { error: 'QR นี้ไม่ใช่ QR กิจกรรม — เล็งไปที่ QR ลงทะเบียนหรือบัตรเข้างาน' };
    }
    return { href: new URL(`${url.pathname}${url.search}`, origin).href };
  }
  // รหัสกิจกรรม/รหัสสั้นที่พิมพ์ไว้ใน QR
  if (/^[A-Za-z0-9_-]{3,40}$/.test(text)) return { href: new URL(`/r/${encodeURIComponent(text.toUpperCase())}`, origin).href };
  return { error: 'QR นี้ไม่ใช่ QR กิจกรรม — เล็งไปที่ QR ลงทะเบียนหรือบัตรเข้างาน' };
}
