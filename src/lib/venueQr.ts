/**
 * อ่านลิงก์จาก QR หน้าจอจุดลงทะเบียน (Dynamic QR) — รูปแบบที่ระบบสร้าง:
 *   https://<โดเมน>/r/<รหัสสั้นหรือรหัสกิจกรรม>?dt=<token>
 *   https://<โดเมน>/register?activity=<รหัส>&dt=<token>
 * คืน { code (ตัวพิมพ์ใหญ่), dt } หรือ null ถ้าไม่ใช่ QR ลงทะเบียน / ไม่มีรหัสเวลา (dt)
 */
export type VenueQr = { code: string; dt: string };

export function parseVenueQr(text: string): VenueQr | null {
  let url: URL;
  try {
    url = new URL(String(text || '').trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const dt = (url.searchParams.get('dt') || '').trim();
  if (!dt || dt.length > 512) return null;
  const short = /^\/r\/([^/]+)\/?$/.exec(url.pathname);
  const code = short
    ? decodeURIComponent(short[1])
    : url.pathname.replace(/\/+$/, '') === '/register'
      ? url.searchParams.get('activity') || ''
      : '';
  const clean = code.trim().toUpperCase();
  return clean && clean.length <= 64 ? { code: clean, dt } : null;
}

/** QR นี้เป็นของกิจกรรมที่เปิดอยู่หรือไม่ (เทียบทั้งรหัสกิจกรรมและรหัสลิงก์สั้น) */
export function venueQrMatches(qr: VenueQr, activity: { activityCode: string; customCode?: string | null }): boolean {
  const codes = [activity.activityCode, activity.customCode].filter(Boolean).map((c) => String(c).trim().toUpperCase());
  return codes.includes(qr.code);
}
