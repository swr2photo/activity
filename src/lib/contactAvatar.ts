/**
 * ตัวช่วยเลือกช่องทางติดต่อที่ดึงรูปโปรไฟล์ได้ (Instagram / Facebook URL) และตรวจความปลอดภัยของ URL รูปภาพ
 * ฟังก์ชันบริสุทธิ์ — ใช้ได้ทั้งฝั่งเซิร์ฟเวอร์ หน้าเว็บ และ unit tests
 */
import type { CardContact } from './eventCardDesign.ts';
import { isValidInstagramHandle, resolveContactLink, type ContactPlatform } from './contactLinks.ts';

export type AvatarSource = {
  platform: 'ig' | 'fb';
  /** URL ภายในเว็บ `/api/contact-avatar?...` สำหรับใส่ใน <img src> */
  apiUrl: string;
  /** ป้ายแหล่งที่มา เช่น IG หรือ FB */
  label: string;
};

/** ตรวจว่า URL เป็นลิงก์โปรไฟล์ Facebook โดยตรง (ไม่ใช่หน้า search) */
export function normalizeDirectFacebookProfileUrl(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    const host = u.hostname.toLowerCase().replace(/^www\.|^m\./, '');
    if (host !== 'facebook.com' && host !== 'fb.com') return null;
    const path = u.pathname.replace(/\/+$/, '');
    if (!path || path === '/' || path.startsWith('/search')) return null;
    if (path === '/profile.php') {
      const id = u.searchParams.get('id');
      if (!id || !/^\d{4,25}$/.test(id)) return null;
      return `https://www.facebook.com/profile.php?id=${id}`;
    }
    const segs = path.split('/').filter(Boolean);
    if (segs.length === 0 || ['groups', 'events', 'watch', 'marketplace', 'reel', 'reels', 'share', 'sharer'].includes(segs[0].toLowerCase())) {
      return null;
    }
    const slug = segs[0];
    if (!/^[A-Za-z0-9._-]{2,80}$/.test(slug)) return null;
    return `https://www.facebook.com/${encodeURIComponent(slug)}`;
  } catch {
    return null;
  }
}

/** ดึงรายการช่องทางทั้งหมดที่ลองดึงรูปโปรไฟล์ได้ตามลำดับความน่าเชื่อถือ (IG ก่อน ตามด้วยลิงก์โปรไฟล์ FB โดยตรง) */
export function pickAvatarSourcesFromContacts(contacts: readonly CardContact[] | null | undefined): AvatarSource[] {
  if (!contacts || contacts.length === 0) return [];

  const resolved = contacts.flatMap((c) => resolveContactLink(c));
  const out: AvatarSource[] = [];
  const seen = new Set<string>();

  for (const item of resolved) {
    if (item.platform === 'ig' && item.copyValue && isValidInstagramHandle(item.copyValue)) {
      const handle = item.copyValue.replace(/^@+/, '').trim();
      const apiUrl = `/api/contact-avatar?platform=ig&handle=${encodeURIComponent(handle)}`;
      if (!seen.has(apiUrl)) {
        seen.add(apiUrl);
        out.push({ platform: 'ig', apiUrl, label: 'IG' });
      }
    }
  }

  for (const item of resolved) {
    if (item.platform === 'fb' && item.href) {
      const direct = normalizeDirectFacebookProfileUrl(item.href);
      if (direct) {
        const apiUrl = `/api/contact-avatar?platform=fb&url=${encodeURIComponent(direct)}`;
        if (!seen.has(apiUrl)) {
          seen.add(apiUrl);
          out.push({ platform: 'fb', apiUrl, label: 'FB' });
        }
      }
    }
  }

  return out;
}

/** เลือกช่องทางที่ดีที่สุดสำหรับดึงรูปโปรไฟล์จากรายการ contacts (ให้สิทธิ์ IG ก่อน ตามด้วยลิงก์โปรไฟล์ FB โดยตรง) */
export function pickAvatarSourceFromContacts(contacts: readonly CardContact[] | null | undefined): AvatarSource | null {
  return pickAvatarSourcesFromContacts(contacts)[0] ?? null;
}

/** ดึงค่า og:image จาก HTML (รองรับลำดับ attribute ทั้ง 2 แบบ + decode &amp;) */
export function extractOgImageUrl(html: string): string | null {
  if (!html) return null;
  const m =
    html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ??
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
  if (!m?.[1]) return null;
  return m[1].replace(/&amp;/g, '&').trim() || null;
}

/** ตรวจว่า URL รูปภาพมาจาก CDN รูปโปรไฟล์จริงของ Instagram / Facebook เท่านั้น (กัน SSRF และกันโลโก้เว็บทั่วไป) */
export function isAllowedAvatarImageUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    // ปฏิเสธ static asset / โลโก้มาตรฐานของแพลตฟอร์ม
    if (host === 'static.cdninstagram.com' || host.startsWith('static.')) return false;
    if (/\/rsrc\.php\b/i.test(u.pathname)) return false;
    if (/instagram.*logo|fb_icon|default_profile/i.test(u.pathname)) return false;

    const okHost =
      host === 'cdninstagram.com' ||
      host.endsWith('.cdninstagram.com') ||
      host === 'fbcdn.net' ||
      host.endsWith('.fbcdn.net') ||
      host === 'fbsbx.com' ||
      host.endsWith('.fbsbx.com');
    return okHost;
  } catch {
    return false;
  }
}

/** สร้างอักษรย่อสวยงามสำหรับ fallback avatar (ใช้ชื่อเล่นสั้น ๆ หรือตัวอักษรแรกของชื่อจริง) */
export function avatarMonogram(nickname: string | null | undefined, fullName: string | null | undefined): string {
  const nick = (nickname || '').trim();
  if (nick && nick.length <= 4) return nick;
  if (nick) return Array.from(nick).slice(0, 2).join('');
  const cleanName = (fullName || '')
    .trim()
    .replace(/^(นาย|นางสาว|นาง|ด\.ช\.|ด\.ญ\.|น\.ส\.|Mr\.?|Ms\.?|Mrs\.?)\s*/i, '');
  if (!cleanName) return '?';
  return Array.from(cleanName).slice(0, 2).join('').toUpperCase();
}

export type AvatarPlatformHint = ContactPlatform;
