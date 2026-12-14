export type HeroCoverType = 'default' | 'image' | 'video';
export type HeroCoverOverlay = 'light' | 'medium' | 'strong';
export type HeroCoverPosition = 'top' | 'center' | 'bottom';

export interface HeroCoverSettings {
  type: HeroCoverType;
  imageUrl?: string;
  videoUrl?: string;
  posterUrl?: string;
  overlay?: HeroCoverOverlay;
  position?: HeroCoverPosition;
}

export interface ResolvedHeroCover {
  mode: 'image' | 'video';
  imageUrl: string;
  videoUrl?: string;
  posterUrl: string;
  overlay: HeroCoverOverlay;
  position: HeroCoverPosition;
}

export const DEFAULT_HERO_IMAGE = '/hero-cover.jpg';
export const DEFAULT_HERO_COVER_SETTINGS: HeroCoverSettings = {
  type: 'default',
  imageUrl: '',
  videoUrl: '',
  posterUrl: '',
  overlay: 'medium',
  position: 'center',
};

const SAFE_DATA_IMAGE_RE = /^data:image\/(?:webp|jpeg|jpg|png|avif);base64,[A-Za-z0-9+/=]+$/;
/** จำกัดขนาด data URL ให้อยู่ใต้ลิมิต 1MB ของเอกสาร Firestore เสมอ */
const MAX_DATA_URL_LENGTH = 700_000;

const ALLOWED_NEXT_IMAGE_HOSTS = new Set([
  'firebasestorage.googleapis.com',
  'lh3.googleusercontent.com',
]);

export function sanitizeMediaUrl(
  raw: unknown,
  opts: { allowDataImage?: boolean } = {}
): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  // พาธภายในเว็บไซต์ เช่น /hero-cover.jpg (ห้ามขึ้นต้นด้วย //)
  if (trimmed.startsWith('/')) {
    return trimmed.startsWith('//') ? undefined : trimmed;
  }

  // data URL สำหรับรูปที่ย่อแล้ว (ไม่รับ SVG เพื่อป้องกันฝังสคริปต์)
  if (opts.allowDataImage && trimmed.startsWith('data:')) {
    if (trimmed.length > MAX_DATA_URL_LENGTH) return undefined;
    return SAFE_DATA_IMAGE_RE.test(trimmed) ? trimmed : undefined;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }

  return undefined;
}

export function normalizeHeroCoverOverlay(raw: unknown): HeroCoverOverlay {
  return raw === 'light' || raw === 'strong' ? raw : 'medium';
}

export function normalizeHeroCoverPosition(raw: unknown): HeroCoverPosition {
  return raw === 'top' || raw === 'bottom' ? raw : 'center';
}

export function normalizeHeroCoverType(raw: unknown): HeroCoverType {
  return raw === 'image' || raw === 'video' ? raw : 'default';
}

export function normalizeHeroCoverSettings(raw: unknown): HeroCoverSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_HERO_COVER_SETTINGS };
  }
  const src = raw as Record<string, unknown>;
  return {
    type: normalizeHeroCoverType(src.type),
    imageUrl: sanitizeMediaUrl(src.imageUrl, { allowDataImage: true }) ?? '',
    videoUrl: sanitizeMediaUrl(src.videoUrl, { allowDataImage: false }) ?? '',
    posterUrl: sanitizeMediaUrl(src.posterUrl, { allowDataImage: true }) ?? '',
    overlay: normalizeHeroCoverOverlay(src.overlay),
    position: normalizeHeroCoverPosition(src.position),
  };
}

export function resolveHeroCover(
  settings?: HeroCoverSettings | null,
  env?: { videoUrl?: string; posterUrl?: string }
): ResolvedHeroCover {
  const normalized = normalizeHeroCoverSettings(settings);
  const overlay = normalized.overlay ?? 'medium';
  const position = normalized.position ?? 'center';
  const envVideo = sanitizeMediaUrl(env?.videoUrl, { allowDataImage: false });
  const envPoster = sanitizeMediaUrl(env?.posterUrl, { allowDataImage: true });
  const fallbackPoster = envPoster || DEFAULT_HERO_IMAGE;

  if (normalized.type === 'video' && normalized.videoUrl) {
    const posterUrl = normalized.posterUrl || fallbackPoster;
    return {
      mode: 'video',
      videoUrl: normalized.videoUrl,
      posterUrl,
      imageUrl: posterUrl,
      overlay,
      position,
    };
  }

  if (normalized.type === 'image' && normalized.imageUrl) {
    return {
      mode: 'image',
      imageUrl: normalized.imageUrl,
      posterUrl: normalized.imageUrl,
      overlay,
      position,
    };
  }

  if (envVideo) {
    return {
      mode: 'video',
      videoUrl: envVideo,
      posterUrl: fallbackPoster,
      imageUrl: fallbackPoster,
      overlay,
      position,
    };
  }

  return {
    mode: 'image',
    imageUrl: fallbackPoster,
    posterUrl: fallbackPoster,
    overlay,
    position,
  };
}

/** ตรวจว่า URL ใช้กับ next/image optimizer ได้โดยไม่ติดข้อจำกัด remotePatterns */
export function isOptimizableNextImage(url: string): boolean {
  if (!url) return false;
  // /api/media/* เสิร์ฟไฟล์ที่บีบอัดแล้ว ไม่ต้องผ่านตัวย่อรูป
  if (url.startsWith('/api/media/')) return false;
  if (url.startsWith('/')) return !url.startsWith('//');
  if (url.startsWith('data:')) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && ALLOWED_NEXT_IMAGE_HOSTS.has(parsed.hostname);
  } catch {
    return false;
  }
}

export function heroObjectPositionClass(position: HeroCoverPosition): string {
  switch (position) {
    case 'top':
      return 'object-top';
    case 'bottom':
      return 'object-bottom';
    default:
      return 'object-center';
  }
}
