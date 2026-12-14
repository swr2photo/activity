/**
 * Activity QR poster composer (canvas)
 * Layout: full-bleed hero + scan gate content zone
 */

import dayjs from 'dayjs';
import type { Activity } from '@/lib/adminFirebase';
import { DEPARTMENT_LABELS } from '@/types/admin';

export type PosterVariant = 'card' | 'square' | 'a4';

export type ActivityPosterInput = Pick<
  Activity,
  'activityCode' | 'activityName' | 'department' | 'startDateTime' | 'endDateTime' | 'location' | 'venueRoom'
> & {
  bannerUrl?: string;
  bannerColor?: string;
  bannerTintColor?: string;
  bannerTintOpacity?: number;
};

const POSTER_SIZE: Record<PosterVariant, { w: number; h: number }> = {
  card: { w: 1080, h: 1080 },
  square: { w: 1080, h: 1350 },
  a4: { w: 1240, h: 1754 },
};

/** สีตามธีมเว็บ (PSU sapphire / sky / teal) — ตรงกับ --brand-1..3 และ --primary */
const THEME = {
  ink: '#0B1B33',
  inkSoft: '#1E3A5F',
  primary: '#0B63CE',
  sky: '#0EA5E9',
  teal: '#14B8A6',
  paper: '#F5F8FD',
  white: '#FFFFFF',
  muted: '#5B6B82',
  line: 'rgba(11, 99, 206, 0.14)',
};

const FONT =
  'Geist, "Be Vietnam Pro", "Noto Sans Thai", Sarabun, "Segoe UI", system-ui, sans-serif';

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

const deptLabelOf = (dept: string | undefined | null) =>
  (DEPARTMENT_LABELS as Record<string, string>)[String(dept ?? '')] ?? String(dept ?? '');

const resolveSolidColor = (input?: string, fallback = THEME.inkSoft): string => {
  if (!input) return fallback;
  const s = String(input).trim();
  if (/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(s)) return s;
  if (/^rgba?\(/i.test(s)) return s;
  const hex = s.match(/#([0-9a-f]{3,8})\b/i);
  if (hex) return `#${hex[1]}`;
  const rgb = s.match(/rgba?\([^)]+\)/i);
  if (rgb) return rgb[0];
  return fallback;
};

const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const TH_DAYS = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
const thDate = (d: dayjs.Dayjs) => `${TH_DAYS[d.day()]} ${d.date()} ${TH_MONTHS[d.month()]} ${d.year() + 543}`;

/** "อา. 20 ธ.ค. 2569 · 17:00–20:00 น." (ปี พ.ศ.) */
const fmtRange = (start?: Date | null, end?: Date | null) => {
  const s = start ? dayjs(start) : null;
  const e = end ? dayjs(end) : null;
  const sOk = s?.isValid();
  const eOk = e?.isValid();
  if (sOk && eOk) {
    if (s!.isSame(e!, 'day')) return `${thDate(s!)} · ${s!.format('HH:mm')}–${e!.format('HH:mm')} น.`;
    return `${thDate(s!)} ${s!.format('HH:mm')} – ${thDate(e!)} ${e!.format('HH:mm')} น.`;
  }
  if (sOk) return `${thDate(s!)} · ${s!.format('HH:mm')} น.`;
  if (eOk) return `${thDate(e!)} · ${e!.format('HH:mm')} น.`;
  return '';
};

const loadImageSafe = async (src: string, timeoutMs = 12000): Promise<HTMLImageElement | null> =>
  new Promise((resolve) => {
    try {
      const img = new Image();
      if (/^https?:/i.test(src)) img.crossOrigin = 'anonymous';
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        resolve(ok && img.naturalWidth > 0 && img.naturalHeight > 0 ? img : null);
      };
      const t = setTimeout(() => finish(false), timeoutMs);
      img.onload = () => {
        clearTimeout(t);
        finish(true);
      };
      img.onerror = () => {
        clearTimeout(t);
        finish(false);
      };
      img.src = src;
    } catch {
      resolve(null);
    }
  });

const drawCover = (
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dWidth: number,
  dHeight: number
) => {
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  const ir = iw / ih;
  const tr = dWidth / dHeight;
  let sx = 0;
  let sy = 0;
  let sw = iw;
  let sh = ih;
  if (ir > tr) {
    const newW = ih * tr;
    sx = Math.round((iw - newW) / 2);
    sw = Math.round(newW);
  } else {
    const newH = iw / tr;
    sy = Math.round((ih - newH) / 2);
    sh = Math.round(newH);
  }
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dWidth, dHeight);
};

/** ตัดบรรทัดภาษาไทยตามคำ (Intl.Segmenter) — ไม่ตัดกลางคำ และใส่ … เฉพาะเมื่อข้อความยาวเกินจริง */
const measureLines = (
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 5
): string[] => {
  const raw = String(text || '').trim();
  if (!raw) return [];
  const Seg = (Intl as unknown as { Segmenter?: new (l: string, o: { granularity: 'word' }) => { segment: (t: string) => Iterable<{ segment: string }> } }).Segmenter;
  const tokens = Seg ? Array.from(new Seg('th', { granularity: 'word' }).segment(raw), (x) => x.segment) : raw.split(/(\s+)/);

  // คำเดียวยาวเกินบรรทัด → แบ่งเป็นตัวอักษร
  const pieces: string[] = [];
  for (const t of tokens) {
    if (!t) continue;
    if (ctx.measureText(t).width <= maxWidth) {
      pieces.push(t);
      continue;
    }
    let chunk = '';
    for (const ch of Array.from(t)) {
      if (chunk && ctx.measureText(chunk + ch).width > maxWidth) {
        pieces.push(chunk);
        chunk = ch;
      } else chunk += ch;
    }
    if (chunk) pieces.push(chunk);
  }

  const lines: string[] = [];
  let line = '';
  let used = 0;
  for (; used < pieces.length; used++) {
    const piece = pieces[used];
    const test = line + piece;
    if (line && ctx.measureText(test).width > maxWidth) {
      lines.push(line.trimEnd());
      if (lines.length >= maxLines) break;
      line = /^\s+$/.test(piece) ? '' : piece;
    } else {
      line = test;
    }
  }
  const overflow = used < pieces.length;
  if (!overflow && line.trim() && lines.length < maxLines) lines.push(line.trimEnd());
  if (overflow && lines.length) {
    let last = lines[lines.length - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
    lines[lines.length - 1] = `${last.trimEnd()}…`;
  }
  return lines.filter(Boolean);
};

const fillLines = (
  ctx: CanvasRenderingContext2D,
  lines: string[],
  x: number,
  y: number,
  lineHeight: number,
  align: CanvasTextAlign = 'left'
) => {
  ctx.textAlign = align;
  let yy = y;
  for (const line of lines) {
    ctx.fillText(line, x, yy);
    yy += lineHeight;
  }
  ctx.textAlign = 'left';
  return yy;
};

/** Viewfinder corner marks around QR */
const drawViewfinder = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  arm: number,
  stroke: number,
  color: string
) => {
  ctx.strokeStyle = color;
  ctx.lineWidth = stroke;
  ctx.lineCap = 'square';
  const ends = [
    [x, y, 1, 1],
    [x + size, y, -1, 1],
    [x, y + size, 1, -1],
    [x + size, y + size, -1, -1],
  ] as const;
  for (const [cx, cy, dx, dy] of ends) {
    ctx.beginPath();
    ctx.moveTo(cx, cy + dy * arm);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx + dx * arm, cy);
    ctx.stroke();
  }
};



const ensureFonts = async () => {
  try {
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 800))]);
    }
  } catch {
    /* ignore */
  }
};

const generateQrPng = async (text: string, size = 1024) => {
  const QR = await import('qrcode');
  return QR.toDataURL(text, {
    margin: 1,
    width: size,
    errorCorrectionLevel: 'M',
    color: { dark: THEME.ink, light: THEME.white },
  });
};

/** มุมโค้งของสี่เหลี่ยม (ใช้ทั้ง clip และ fill) */
const roundRect = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
};

/** พื้นแบนเนอร์เมื่อไม่มีรูป: ไล่สีธีม + วงโคจรจาง ๆ (ลายเรียบ ไม่รก) */
const drawBrandBackdrop = (ctx: CanvasRenderingContext2D, w: number, h: number, accent?: string) => {
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, resolveSolidColor(accent, THEME.primary));
  g.addColorStop(0.6, THEME.sky);
  g.addColorStop(1, THEME.teal);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = Math.max(2, w * 0.003);
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.ellipse(w * 0.86, h * 0.2, w * (0.2 + i * 0.11), h * (0.3 + i * 0.12), -0.5, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  for (let y = 24; y < h; y += 36) for (let x = 24; x < w * 0.55; x += 36) ctx.fillRect(x, y, 3, 3);
  ctx.restore();
};

/** ไอคอนเส้นเล็ก (ไม่มีพื้นหลัง) */
const drawCalendarGlyph = (ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string) => {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, s * 0.1);
  ctx.lineJoin = 'round';
  roundRect(ctx, x, y + s * 0.12, s, s * 0.88, s * 0.18);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.42);
  ctx.lineTo(x + s, y + s * 0.42);
  ctx.moveTo(x + s * 0.3, y);
  ctx.lineTo(x + s * 0.3, y + s * 0.24);
  ctx.moveTo(x + s * 0.7, y);
  ctx.lineTo(x + s * 0.7, y + s * 0.24);
  ctx.stroke();
  ctx.restore();
};

const drawPinGlyph = (ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string) => {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, s * 0.1);
  const cx = x + s / 2;
  const r = s * 0.36;
  ctx.beginPath();
  ctx.arc(cx, y + r + s * 0.04, r, Math.PI * 0.85, Math.PI * 2.15);
  ctx.lineTo(cx, y + s);
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, y + r + s * 0.04, r * 0.36, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
};

export type BuildPosterOptions = {
  shortUrl: string;
  variant?: PosterVariant;
  brandHostLabel?: string;
};

/**
 * โปสเตอร์ / การ์ด QR ของกิจกรรม (โทนสีตามธีมเว็บ)
 * - card: สี่เหลี่ยมจัตุรัส เน้น QR ใหญ่ (แชร์ในแชต/ติดหน้างานขนาดเล็ก)
 * - square: แนวตั้ง 4:5 (โซเชียล)
 * - a4: พิมพ์ติดบอร์ด
 * โครง: แบนเนอร์ด้านบน → แผ่นขาวโค้งทับ → ชื่อ/วันเวลา/สถานที่ → QR ในกรอบมุมสีธีม → ลิงก์สั้น → แถบท้าย
 */
export async function buildActivityPosterCanvas(
  activity: ActivityPosterInput,
  options: BuildPosterOptions
): Promise<HTMLCanvasElement> {
  await ensureFonts();

  const variant = options.variant || 'square';
  const size = POSTER_SIZE[variant];
  const W = size.w;
  const H = size.h;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const u = W / 1080; // หน่วยอ้างอิงตามความกว้าง

  const isCard = variant === 'card';
  const pad = Math.round(64 * u);
  const host = options.brandHostLabel || (() => {
    try {
      return new URL(options.shortUrl).host;
    } catch {
      return 'event.psuscc.club';
    }
  })();
  const shortLabel = options.shortUrl.replace(/^https?:\/\//, '');
  const accent = activity.bannerColor;

  // ── พื้น ──
  ctx.fillStyle = THEME.paper;
  ctx.fillRect(0, 0, W, H);

  // ── แบนเนอร์ด้านบน ──
  const heroH = Math.round(H * (isCard ? 0.3 : variant === 'a4' ? 0.34 : 0.36));
  const banner = activity.bannerUrl ? await loadImageSafe(activity.bannerUrl) : null;
  if (banner) {
    drawCover(ctx, banner, 0, 0, W, heroH);
    const tint = activity.bannerTintColor ? resolveSolidColor(activity.bannerTintColor, '') : '';
    if (tint && (activity.bannerTintOpacity ?? 0) > 0) {
      ctx.save();
      ctx.globalAlpha = clamp(Number(activity.bannerTintOpacity) / 100, 0, 0.8);
      ctx.fillStyle = tint;
      ctx.fillRect(0, 0, W, heroH);
      ctx.restore();
    }
  } else {
    drawBrandBackdrop(ctx, W, heroH, accent);
  }
  // เงาด้านบนให้ป้ายอ่านง่าย
  const topShade = ctx.createLinearGradient(0, 0, 0, heroH * 0.45);
  topShade.addColorStop(0, 'rgba(11,27,51,0.45)');
  topShade.addColorStop(1, 'rgba(11,27,51,0)');
  ctx.fillStyle = topShade;
  ctx.fillRect(0, 0, W, heroH * 0.45);

  // ป้ายสังกัด (ซ้ายบน) + ชื่อระบบ (ขวาบน)
  ctx.textBaseline = 'middle';
  const dept = deptLabelOf(activity.department);
  if (dept && dept !== 'all') {
    ctx.font = `700 ${Math.round(24 * u)}px ${FONT}`;
    const tw = ctx.measureText(dept).width;
    const chipH = Math.round(48 * u);
    roundRect(ctx, pad, pad * 0.7, tw + 36 * u, chipH, chipH / 2);
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fill();
    ctx.fillStyle = THEME.primary;
    ctx.fillText(dept, pad + 18 * u, pad * 0.7 + chipH / 2 + 1);
  }
  ctx.font = `800 ${Math.round(26 * u)}px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.fillStyle = THEME.white;
  ctx.fillText('SCC EVENT', W - pad, pad * 0.7 + 24 * u);
  ctx.textAlign = 'left';

  // ── แผ่นเนื้อหาสีขาว โค้งทับแบนเนอร์ ──
  const sheetTop = heroH - Math.round(56 * u);
  const footH = Math.round(84 * u);
  ctx.save();
  ctx.shadowColor = 'rgba(11,27,51,0.16)';
  ctx.shadowBlur = 40 * u;
  ctx.shadowOffsetY = -6 * u;
  roundRect(ctx, 0, sheetTop, W, H - sheetTop - footH + 40 * u, 52 * u);
  ctx.fillStyle = THEME.white;
  ctx.fill();
  ctx.restore();

  const innerW = W - pad * 2;
  let y = sheetTop + Math.round(64 * u);

  // ชื่อกิจกรรม
  const titleSize = Math.round((isCard ? 44 : variant === 'a4' ? 60 : 56) * u);
  ctx.font = `800 ${titleSize}px ${FONT}`;
  ctx.fillStyle = THEME.ink;
  ctx.textBaseline = 'top';
  const titleLines = measureLines(ctx, activity.activityName || activity.activityCode, innerW, isCard ? 2 : 3);
  y = fillLines(ctx, titleLines, pad, y, Math.round(titleSize * 1.28));

  // วันเวลา + สถานที่ (ไอคอนเส้น ไม่มีพื้นหลัง)
  const metaSize = Math.round((isCard ? 28 : 32) * u);
  const glyph = Math.round(metaSize * 0.95);
  ctx.font = `600 ${metaSize}px ${FONT}`;
  const when = fmtRange(activity.startDateTime ?? null, activity.endDateTime ?? null);
  y += Math.round(14 * u);
  if (when) {
    drawCalendarGlyph(ctx, pad, y + metaSize * 0.08, glyph, THEME.primary);
    ctx.fillStyle = THEME.inkSoft;
    ctx.fillText(when, pad + glyph + 18 * u, y);
    y += Math.round(metaSize * 1.6);
  }
  // ห้อง/จุดจัดกิจกรรมจริง (เด่น) แยกจากตำแหน่งบนแผนที่ (บรรทัดรองมีป้ายกำกับ)
  const room = activity.venueRoom?.trim() || '';
  const mapPlace = activity.location?.trim() || '';
  if (room || mapPlace) {
    const textX = pad + glyph + 18 * u;
    const textMaxW = innerW - glyph - 18 * u;
    drawPinGlyph(ctx, pad, y + metaSize * 0.05, glyph, THEME.primary);
    if (room && mapPlace && room !== mapPlace) {
      ctx.font = `700 ${metaSize}px ${FONT}`;
      ctx.fillStyle = THEME.ink;
      const roomLines = measureLines(ctx, room, textMaxW, 1);
      ctx.fillText(roomLines[0] ?? '', textX, y);
      y += Math.round(metaSize * 1.32);

      const subSize = Math.round(metaSize * 0.78);
      ctx.font = `500 ${subSize}px ${FONT}`;
      ctx.fillStyle = THEME.muted;
      const mapLines = measureLines(ctx, `ตำแหน่งบนแผนที่: ${mapPlace}`, textMaxW, 1);
      ctx.fillText(mapLines[0] ?? '', textX, y);
      y += Math.round(subSize * 1.55);
      ctx.font = `600 ${metaSize}px ${FONT}`;
    } else {
      ctx.fillStyle = THEME.inkSoft;
      const locLines = measureLines(ctx, room || mapPlace, textMaxW, 1);
      ctx.fillText(locLines[0] ?? '', textX, y);
      y += Math.round(metaSize * 1.6);
    }
  }

  // ── QR ──
  const footerTextH = Math.round((isCard ? 120 : 170) * u);
  const available = H - footH - y - footerTextH - Math.round(40 * u);
  const qrSize = Math.round(clamp(available, 260 * u, (isCard ? 430 : 560) * u));
  const qrX = Math.round((W - qrSize) / 2);
  const qrY = Math.round(y + Math.max(20 * u, (available - qrSize) / 2));
  const frame = Math.round(30 * u);
  // กรอบเส้นบางสีธีม + มุมเล็งสแกน
  roundRect(ctx, qrX - frame, qrY - frame, qrSize + frame * 2, qrSize + frame * 2, 36 * u);
  ctx.fillStyle = THEME.white;
  ctx.fill();
  ctx.lineWidth = Math.max(2, 3 * u);
  ctx.strokeStyle = THEME.line;
  ctx.stroke();
  drawViewfinder(ctx, qrX - frame, qrY - frame, qrSize + frame * 2, Math.round(54 * u), Math.max(5, 8 * u), THEME.primary);
  const qrImg = await loadImageSafe(await generateQrPng(options.shortUrl, 1024));
  if (qrImg) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);
    ctx.imageSmoothingEnabled = true;
  }

  // ข้อความใต้ QR
  let ty = qrY + qrSize + frame + Math.round(34 * u);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = THEME.ink;
  ctx.font = `800 ${Math.round((isCard ? 34 : 40) * u)}px ${FONT}`;
  ctx.fillText('สแกนเพื่อลงทะเบียน', W / 2, ty);
  ty += Math.round((isCard ? 50 : 60) * u);
  ctx.fillStyle = THEME.primary;
  ctx.font = `700 ${Math.round((isCard ? 26 : 30) * u)}px ${FONT}`;
  ctx.fillText(shortLabel, W / 2, ty);
  ctx.textAlign = 'left';

  // ── แถบท้าย ──
  const fy = H - footH;
  const fg = ctx.createLinearGradient(0, 0, W, 0);
  fg.addColorStop(0, THEME.primary);
  fg.addColorStop(0.6, THEME.sky);
  fg.addColorStop(1, THEME.teal);
  ctx.fillStyle = fg;
  ctx.fillRect(0, fy, W, footH);
  ctx.textBaseline = 'middle';
  ctx.fillStyle = THEME.white;
  ctx.font = `700 ${Math.round(24 * u)}px ${FONT}`;
  ctx.fillText('ชุมนุมคอมพิวเตอร์ ม.อ.', pad, fy + footH / 2);
  ctx.textAlign = 'right';
  ctx.font = `600 ${Math.round(22 * u)}px ${FONT}`;
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.fillText(host, W - pad, fy + footH / 2);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  return canvas;
}

export function downloadCanvasPng(canvas: HTMLCanvasElement, filename: string) {
  const url = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
