/**
 * รูปที่เก็บเป็น data: URL (base64) ในฐานข้อมูล — แปลงเป็นลิงก์รูปแยกก่อนส่งให้หน้าเว็บ
 * ถ้าฝังตรง ๆ รูปจะถูกส่งซ้ำในทุกหน้า (ทั้งใน HTML และข้อมูล React) และแคชไม่ได้ ทำให้มือถือโหลดช้า
 * ไม่พึ่ง DOM/Node API ที่เฉพาะเจาะจง — ทดสอบได้ใน Node
 */

/** ชนิดรูปที่เสิร์ฟเป็นไฟล์ได้ (ไม่รวม SVG ซึ่งรันสคริปต์ได้) */
const SERVABLE = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);

const DATA_URL = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+)(?:;[a-z0-9=.+-]+)*;base64,([a-z0-9+/=\s]+)$/i;

export function isServableDataUrl(url: unknown): url is string {
  if (typeof url !== 'string' || !url.startsWith('data:')) return false;
  const m = /^data:([^;,]+)/i.exec(url);
  return Boolean(m && SERVABLE.has(m[1].toLowerCase()));
}

/** แฮชสั้นของเนื้อรูป (FNV-1a 32 บิต ×2 รอบต่างค่าเริ่ม) — เปลี่ยนเมื่ออัปโหลดรูปใหม่ ใช้เป็นเวอร์ชันในลิงก์ */
export function dataUrlVersion(url: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ url.length;
  for (let i = 0; i < url.length; i++) {
    const c = url.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995);
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

/** data: URL → ชนิดไฟล์ + ข้อมูล (null = ไม่ใช่รูปที่เสิร์ฟได้) */
export function decodeDataUrl(url: string): { mime: string; base64: string } | null {
  if (!isServableDataUrl(url)) return null;
  const m = DATA_URL.exec(url);
  if (!m) return null;
  const mime = m[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : m[1].toLowerCase();
  return { mime, base64: m[2].replace(/\s+/g, '') };
}

/** ลิงก์รูปแบนเนอร์กิจกรรม (คงค่าเดิมถ้าไม่ใช่ data: URL) */
export function publicBannerUrl(activityCode: string, url: string | undefined): string | undefined {
  if (!isServableDataUrl(url)) return url;
  return `/api/media/activity-banner/${encodeURIComponent(activityCode)}/${dataUrlVersion(url)}`;
}

/** ลิงก์รูปปกหน้าแรก (คงค่าเดิมถ้าไม่ใช่ data: URL) */
export function publicHeroUrl(url: string | undefined): string | undefined {
  if (!isServableDataUrl(url)) return url;
  return `/api/media/hero/${dataUrlVersion(url)}`;
}

/** รูปที่เสิร์ฟจาก /api/media ไม่ต้องผ่านตัวย่อรูปของ Next (ไฟล์บีบอัดมาแล้ว + ไม่ติดโหมดเฉพาะเครือข่าย ม.อ.) */
export const isInlineMediaPath = (url: string | undefined | null) => typeof url === 'string' && url.startsWith('/api/media/');
