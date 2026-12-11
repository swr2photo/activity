/**
 * วาดลวดลายบัตรเข้างานด้วย Canvas 2D — ใช้ชุดเดียวกันทั้ง
 * 1) ภาพบัตรแบบเรียบ  2) ไฟล์ PNG ที่ดาวน์โหลด  3) texture ของบัตร 3 มิติ (Three.js)
 * จึงเหมือนกันทุกมุมมอง และใช้ฟอนต์ของเว็บ (Anuphan / IBM Plex Sans Thai) ได้ ไม่ตกไปใช้ฟอนต์ระบบ
 *
 * พิกัดทั้งหมดอิงขนาดบัตร 640 × 1000 (สัดส่วนบัตรแนวตั้ง ~ CR80) แล้วขยายด้วย scale
 */
import QRCode from 'qrcode';
import { CARD_THEMES, ROLE_LABEL, type CardDesign, type CardHolder } from '@/lib/eventCardDesign';
import { formatCsNo } from '@/lib/signupBuddy';

export const BADGE_W = 640;
export const BADGE_H = 1000;
export const BADGE_RADIUS = 44;
/** ช่องร้อยสายคล้อง (เจาะจริงในโมเดล 3 มิติ) */
export const BADGE_SLOT = { x: BADGE_W / 2 - 58, y: 30, w: 116, h: 24, r: 12 };

export type BadgeFonts = { display: string; body: string; mono: string };
export type BadgeAssets = { fonts: BadgeFonts; photo: HTMLImageElement | null; art?: HTMLImageElement | null };
type Ctx = CanvasRenderingContext2D;
type Theme = { from: string; via: string; to: string; ink: string; glow: string };

const PANEL = { x: 40, y: 226, w: 560, h: 612, r: 30 };
const PHOTO = { x: 72, y: 318, w: 176, h: 212, r: 18 };
const QR_SIZE = 196;
const QR_BOX = { x: 568 - QR_SIZE, y: 574 };

/**
 * ผังบัตรพิเศษแบบพรีเมียม (ใช้ร่วมกันทั้งการวาด แผนที่โฮโลแกรม 3 มิติ และตำแหน่งแตะ QR)
 * คำนวณจากค่าปรับละเอียด: ฝั่ง/ความกว้างแถบข้าง ขนาดป้าย รูป QR และฝั่ง QR
 */
export function premiumLayout(design: CardDesign) {
  const f = design.special?.fine;
  const stripSide = f?.stripSide ?? 'left';
  const stripW = stripSide === 'none' ? 0 : (f?.stripWidth ?? 64);
  const X = stripSide === 'left' ? stripW + 36 : 68;
  const R = stripSide === 'right' ? BADGE_W - stripW - 36 : BADGE_W - 68;
  const qrSize = Math.round(QR_SIZE * ((f?.qrScale ?? 100) / 100));
  const qrY = 900 - 14 - qrSize;
  const qrX = (f?.qrSide ?? 'right') === 'right' ? R - qrSize : X;
  return {
    stripSide,
    strip: stripSide === 'none' ? null : { x: stripSide === 'left' ? 0 : BADGE_W - stripW, w: stripW },
    X,
    R,
    labelSize: Math.round(132 * ((f?.labelScale ?? 100) / 100)),
    photoR: Math.round(80 * ((f?.photoScale ?? 100) / 100)),
    qr: { x: qrX, y: qrY, size: qrSize },
    dividerY: Math.min(646, qrY - 44),
    seal: { x: R - 24, y: 950, r: 30 },
  };
}

/** แตะโดน QR บนด้านหน้าบัตรไหม (พิกัดบัตร 640×1000, เผื่อขอบให้แตะง่าย) — ใช้ขยาย QR เต็มจอ */
export const isBadgeQrHit = (x: number, y: number, design?: CardDesign) => {
  const q = design?.special?.layout === 'premium' ? premiumLayout(design).qr : { ...QR_BOX, size: QR_SIZE };
  return x >= q.x - 24 && x <= q.x + q.size + 24 && y >= q.y - 24 && y <= q.y + q.size + 24;
};

/* ───────────────────────── assets ───────────────────────── */

/** ฟอนต์ของเว็บจาก CSS variables ของ next/font (อยู่บน <body>) + รอให้โหลดครบก่อนวาด */
export async function loadBadgeFonts(): Promise<BadgeFonts> {
  const cs = getComputedStyle(document.body);
  const v = (name: string) => cs.getPropertyValue(name).trim();
  const join = (...parts: string[]) => parts.filter(Boolean).join(', ');
  const fonts: BadgeFonts = {
    display: join(v('--font-latin'), v('--font-display-thai'), v('--font-body-thai'), "'Leelawadee UI'", 'Tahoma', 'sans-serif'),
    body: join(v('--font-latin'), v('--font-body-thai'), v('--font-display-thai'), "'Leelawadee UI'", 'Tahoma', 'sans-serif'),
    mono: join(v('--font-geist-mono'), 'ui-monospace', 'Menlo', 'Consolas', 'monospace'),
  };
  if (typeof document !== 'undefined' && document.fonts?.load) {
    await Promise.all([
      document.fonts.load(`800 40px ${fonts.display}`, 'SCI บัตรเข้างาน'),
      document.fonts.load(`700 26px ${fonts.body}`, 'ชื่อ Name'),
      document.fonts.load(`600 22px ${fonts.body}`, 'ชื่อ Name'),
      document.fonts.load(`400 22px ${fonts.body}`, 'ชื่อ Name'),
      document.fonts.load(`500 22px ${fonts.mono}`, '0123456789'),
    ]).catch(() => undefined);
  }
  return fonts;
}

export function loadImage(src: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img.naturalWidth > 0 ? img : null);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export async function loadBadgeAssets(holder: CardHolder, design: CardDesign): Promise<BadgeAssets> {
  const [fonts, photo, art] = await Promise.all([
    loadBadgeFonts(),
    design.showPhoto ? loadImage(holder.photoUrl) : null,
    design.special?.imageUrl ? loadImage(design.special.imageUrl) : null,
  ]);
  return { fonts, photo, art };
}

/* ───────────────────────── special (STAFF ฯลฯ) ───────────────────────── */

const FOIL: Record<NonNullable<CardDesign['special']>['foil'], string[]> = {
  gold: ['#8a6a1c', '#f7e39b', '#c9a03a', '#fff6d6', '#a8822a'],
  silver: ['#5f6b78', '#eef2f7', '#a3adb9', '#ffffff', '#727d8a'],
  rose: ['#8a4656', '#f9cfd8', '#c0808c', '#fff0f3', '#9a5664'],
  holo: ['#a5b4fc', '#67e8f9', '#86efac', '#fde68a', '#f9a8d4'],
};

function foilGradient(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, foil: keyof typeof FOIL) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  const c = FOIL[foil];
  c.forEach((col, i) => g.addColorStop(i / (c.length - 1), col));
  return g;
}

function mixHex(a: string, b: string, t: number) {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}

/** สีบัตร: สีกำหนดเองของบัตรพิเศษ (ถ้าตั้งไว้) ไม่งั้นใช้ธีมที่เลือก */
function themeOf(design: CardDesign): Theme {
  const s = design.special;
  if (s?.colorFrom && s.colorTo) {
    return { from: s.colorFrom, via: mixHex(s.colorFrom, s.colorTo, 0.5), to: s.colorTo, ink: '#ffffff', glow: s.colorTo };
  }
  return CARD_THEMES[design.theme];
}

/** รูปลายกำหนดเองแบบ cover ทั้งบัตร + ม่านมืดให้ตัวหนังสืออ่านง่าย */
function drawArt(ctx: Ctx, img: HTMLImageElement, opacity: number) {
  const ir = img.naturalWidth / img.naturalHeight;
  const fr = BADGE_W / BADGE_H;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;
  let sx = 0;
  let sy = 0;
  if (ir > fr) {
    sw = sh * fr;
    sx = (img.naturalWidth - sw) / 2;
  } else {
    sh = sw / fr;
    sy = (img.naturalHeight - sh) / 2;
  }
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, BADGE_W, BADGE_H);
  ctx.restore();
  const veil = ctx.createLinearGradient(0, 0, 0, BADGE_H);
  veil.addColorStop(0, 'rgba(2,6,23,0.25)');
  veil.addColorStop(0.5, 'rgba(2,6,23,0.12)');
  veil.addColorStop(1, 'rgba(2,6,23,0.55)');
  ctx.fillStyle = veil;
  ctx.fillRect(0, 0, BADGE_W, BADGE_H);
}

let carbonTile: HTMLCanvasElement | null = null;
/** แผ่นลายคาร์บอน 28×28 (ใช้เป็น pattern ซ้ำ — เร็วกว่าวาดทีละช่อง) */
function carbonPattern(ctx: Ctx, color: string) {
  if (typeof document === 'undefined') return null;
  carbonTile ??= document.createElement('canvas');
  const c = carbonTile;
  c.width = 28;
  c.height = 28;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 28, 28);
  for (const [x, y, horiz] of [
    [0, 0, true],
    [14, 0, false],
    [0, 14, false],
    [14, 14, true],
  ] as const) {
    const lg = horiz ? g.createLinearGradient(x, y, x + 14, y) : g.createLinearGradient(x, y, x, y + 14);
    lg.addColorStop(0, 'rgba(0,0,0,0)');
    lg.addColorStop(0.5, color);
    lg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = lg;
    g.fillRect(x + 0.5, y + 0.5, 13, 13);
  }
  return ctx.createPattern(c, 'repeat');
}

/**
 * ลายพื้นบัตรพิเศษ — ปรับได้: ความเข้ม ขนาด มุมหมุน จุดศูนย์กลาง และสี
 * วาดในพิกัดรอบจุดศูนย์กลาง (0,0) แล้วเลื่อน/หมุน/ย่อขยายทั้งชุด
 */
function premiumPattern(ctx: Ctx, design: CardDesign, bandColor: string) {
  const sp = design.special!;
  const f = sp.fine;
  const kind = sp.pattern;
  const k = f.patternOpacity / 100;
  if (kind === 'none' || k <= 0) return;
  const sc = f.patternScale / 100;
  const color = f.patternColor === 'foil' ? FOIL[sp.foil][1] : f.patternColor === 'band' ? bandColor : '#ffffff';
  const D = 1250 / sc; // ครึ่งความกว้างพื้นที่ที่ต้องวาดให้คลุมบัตรหลังหมุน
  ctx.save();
  ctx.translate((BADGE_W * f.patternX) / 100, (BADGE_H * f.patternY) / 100);
  ctx.rotate((f.patternAngle * Math.PI) / 180);
  ctx.scale(sc, sc);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1 / sc; // เส้นบางเท่าเดิมไม่ว่าย่อ/ขยาย
  const a = (base: number) => Math.min(1, base * k);
  if (kind === 'guilloche') {
    ctx.globalAlpha = a(0.05);
    for (let i = 0; i < 44; i++) {
      ctx.beginPath();
      ctx.ellipse(0, 0, 300, 104, (i * Math.PI) / 44, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = a(0.035);
    for (let i = 0; i < 28; i++) {
      ctx.beginPath();
      ctx.ellipse(0, 0, 170, 58, (i * Math.PI) / 28, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (kind === 'hex') {
    ctx.globalAlpha = a(0.06);
    const r = 26;
    const h = r * Math.sqrt(3);
    for (let row = Math.floor(-D / (h / 2)); row * (h / 2) < D; row++) {
      for (let col = Math.floor(-D / (r * 3)) - 1; col * r * 3 < D; col++) {
        const cx = col * r * 3 + (row % 2 ? r * 1.5 : 0);
        const cy = row * (h / 2);
        ctx.beginPath();
        for (let q = 0; q <= 6; q++) {
          const ang = (Math.PI / 3) * q;
          if (q === 0) ctx.moveTo(cx + r, cy);
          else ctx.lineTo(cx + r * Math.cos(ang), cy + r * Math.sin(ang));
        }
        ctx.stroke();
      }
    }
  } else if (kind === 'carbon') {
    const pat = carbonPattern(ctx, color);
    if (pat) {
      ctx.globalAlpha = a(0.09);
      ctx.fillStyle = pat;
      ctx.fillRect(-D, -D, D * 2, D * 2);
    }
  } else if (kind === 'topo') {
    ctx.globalAlpha = a(0.065);
    for (let r = 24; r < D * 1.2; r += 26) {
      ctx.beginPath();
      for (let q = 0; q <= 120; q++) {
        const ang = (q / 120) * Math.PI * 2;
        const rr2 = r + 14 * Math.sin(ang * 3 + r * 0.021) + 9 * Math.sin(ang * 5 - r * 0.013);
        const px = rr2 * Math.cos(ang);
        const py = rr2 * 0.82 * Math.sin(ang);
        if (q === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
  } else if (kind === 'rays') {
    const n = 64;
    ctx.globalAlpha = a(0.035);
    for (let i = 0; i < n; i += 2) {
      const a0 = (i / n) * Math.PI * 2;
      const a1 = ((i + 1) / n) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(D * 2 * Math.cos(a0), D * 2 * Math.sin(a0));
      ctx.lineTo(D * 2 * Math.cos(a1), D * 2 * Math.sin(a1));
      ctx.closePath();
      ctx.fill();
    }
  } else if (kind === 'diamond') {
    ctx.globalAlpha = a(0.06);
    const step = 46;
    const slope = 0.62;
    for (let d = -D * 2; d < D * 2; d += step) {
      ctx.beginPath();
      ctx.moveTo(d - D * slope, -D);
      ctx.lineTo(d + D * slope, D);
      ctx.moveTo(d + D * slope, -D);
      ctx.lineTo(d - D * slope, D);
      ctx.stroke();
    }
  } else if (kind === 'waves') {
    ctx.globalAlpha = a(0.1);
    ctx.lineWidth = 2 / sc;
    for (let y = -D; y < D; y += 90) {
      ctx.beginPath();
      ctx.moveTo(-D, y);
      for (let x = -D; x < D; x += 360) ctx.bezierCurveTo(x + 120, y - 60, x + 240, y + 70, x + 360, y);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** แถบสีด้านข้าง + ป้ายแนวตั้งคำเดียวตรงกลาง (เห็นชัดจากด้านข้าง แต่ไม่รก) */
function sideStrip(ctx: Ctx, x: number, w: number, color: string, label: string, display: string, foil: keyof typeof FOIL) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.fillRect(x, 0, w, BADGE_H);
  const sheen = ctx.createLinearGradient(x, 0, x + w, 0);
  sheen.addColorStop(0, 'rgba(255,255,255,0.14)');
  sheen.addColorStop(0.6, 'rgba(255,255,255,0)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.18)');
  ctx.fillStyle = sheen;
  ctx.fillRect(x, 0, w, BADGE_H);
  // เส้นเคลือบโลหะบาง ๆ ที่ขอบแถบ
  ctx.fillStyle = foilGradient(ctx, 0, 0, 0, BADGE_H, foil);
  ctx.fillRect(x === 0 ? x + w : x - 2, 0, 2, BADGE_H);
  ctx.translate(x + w / 2, BADGE_H / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.letterSpacing = '14px';
  const f = fitText(ctx, label, BADGE_H - 220, 900, 34, display, 20);
  ctx.font = `900 ${f.size}px ${display}`;
  ctx.globalAlpha = 0.96;
  ctx.fillText(f.text, 7, 2); // ชดเชยระยะห่างตัวอักษรตัวสุดท้าย
  ctx.letterSpacing = '0px';
  ctx.restore();
}

/** รูปผู้ถือบัตรแบบวงกลม/มุมมน พร้อมขอบเคลือบโลหะ */
function premiumPhoto(
  ctx: Ctx,
  photo: HTMLImageElement | null,
  holder: CardHolder,
  t: Theme,
  display: string,
  s: NonNullable<CardDesign['special']>,
  cx: number,
  cy: number,
  r: number
) {
  const path = (rad: number) => {
    if (s.photoShape === 'circle') {
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    } else rr(ctx, cx - rad, cy - rad * 1.18, rad * 2, rad * 2.36, 22);
  };
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  path(r + 7);
  ctx.fillStyle = foilGradient(ctx, cx - r, cy - r, cx + r, cy + r, s.foil);
  ctx.fill();
  ctx.restore();
  ctx.save();
  path(r);
  ctx.clip();
  const bw = r * 2;
  const bh = s.photoShape === 'circle' ? r * 2 : r * 2.36;
  const bx = cx - r;
  const by = cy - bh / 2;
  if (photo) {
    const ir = photo.naturalWidth / photo.naturalHeight;
    const fr = bw / bh;
    let sw = photo.naturalWidth;
    let sh = photo.naturalHeight;
    let sx = 0;
    let sy = 0;
    if (ir > fr) {
      sw = sh * fr;
      sx = (photo.naturalWidth - sw) / 2;
    } else {
      sh = sw / fr;
      sy = (photo.naturalHeight - sh) * 0.3;
    }
    ctx.drawImage(photo, sx, sy, sw, sh, bx, by, bw, bh);
  } else {
    const g = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
    g.addColorStop(0, t.from);
    g.addColorStop(1, t.to);
    ctx.fillStyle = g;
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = foilGradient(ctx, bx, by, bx + bw, by + bh, s.foil);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${Math.round(r * 0.95)}px ${display}`;
    ctx.fillText(firstGrapheme(holder.nickname || holder.name || 'S'), cx, cy + 4);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
  }
  ctx.restore();
}

/**
 * บัตรพิเศษแบบพรีเมียม — แบ่งโซนชัด ไม่รก (ตำแหน่ง/ขนาดปรับละเอียดได้ ดู premiumLayout):
 * หัวบัตร → ป้ายใหญ่เคลือบโลหะ → รูป + ชื่อ + ตำแหน่ง → สิทธิ์/วัน/สถานที่ คู่กับ QR → เลขบัตร + ตราประทับ
 */
function drawPremiumFront(ctx: Ctx, design: CardDesign, holder: CardHolder, assets: BadgeAssets, forTexture: boolean) {
  const s = design.special!;
  const f = s.fine;
  const t = themeOf(design);
  const { display, body, mono } = assets.fonts;
  const L = premiumLayout(design);
  const { X, R, qr } = L;
  const band = holder.band?.color ?? t.to;

  bgGradient(ctx, t, 0.22);
  if (assets.art) drawArt(ctx, assets.art, s.imageOpacity);
  premiumPattern(ctx, design, band);
  if (f.vignette > 0) {
    const vg = ctx.createRadialGradient(BADGE_W * 0.56, BADGE_H * 0.45, BADGE_W * 0.3, BADGE_W * 0.56, BADGE_H * 0.45, BADGE_H * 0.78);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, `rgba(0,0,0,${Math.min(0.6, 0.3 * (f.vignette / 100))})`);
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, BADGE_W, BADGE_H);
  }

  if (L.strip) sideStrip(ctx, L.strip.x, L.strip.w, band, s.label, display, s.foil);
  if (!forTexture) drawSlot(ctx);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  // ── หัวบัตร: ตรา + ชื่องาน
  const hasEmblem = f.showEmblem && design.emblem !== 'none';
  if (hasEmblem) drawEmblem(ctx, design.emblem, X, 76, 46);
  const hx = hasEmblem ? X + 60 : X;
  ctx.fillStyle = '#ffffff';
  const title = fitText(ctx, design.title, R - hx, 800, 27, display, 18);
  ctx.font = `800 ${title.size}px ${display}`;
  ctx.fillText(title.text, hx, f.showSubtitle && design.subtitle ? 100 : 110);
  if (f.showSubtitle && design.subtitle) {
    ctx.globalAlpha = 0.72;
    const sub = fitText(ctx, design.subtitle, R - hx, 600, 16, body, 12);
    ctx.font = `600 ${sub.size}px ${body}`;
    ctx.fillText(sub.text, hx, 126);
    ctx.globalAlpha = 1;
  }

  // ── ป้ายใหญ่เคลือบโลหะ + ชื่อเต็ม (ขนาดปรับได้ — ฐานตัวอักษรคงที่ ป้ายเล็กลงจะลอยขึ้นตาม)
  const big = fitText(ctx, s.label, R - X, 900, L.labelSize, display, 48);
  const labelBase = 180 + big.size * 0.9;
  ctx.save();
  ctx.font = `900 ${big.size}px ${display}`;
  ctx.shadowColor = 'rgba(0,0,0,0.4)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 5;
  ctx.fillStyle = foilGradient(ctx, X, labelBase - big.size * 0.85, R, labelBase, s.foil);
  ctx.fillText(big.text, X - 3, labelBase);
  ctx.restore();
  const titleY = labelBase + 37;
  if (s.title && s.title !== s.label) {
    ctx.fillStyle = foilGradient(ctx, X, 0, X + 30, 0, s.foil);
    ctx.fillRect(X, titleY - 9, 26, 3);
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.88;
    const tt = fitText(ctx, s.title, R - X - 40, 700, 20, body, 13);
    ctx.font = `700 ${tt.size}px ${body}`;
    ctx.letterSpacing = '2px';
    ctx.fillText(tt.text, X + 38, titleY);
    ctx.letterSpacing = '0px';
    ctx.globalAlpha = 1;
  }

  // ── รูป + ชื่อ + ตำแหน่ง (กึ่งกลางระหว่างชื่อเต็มกับเส้นคั่น)
  const zoneTop = titleY + 24;
  const zoneBottom = L.dividerY - 14;
  const withPhoto = design.showPhoto;
  const pr = Math.min(L.photoR, Math.floor((zoneBottom - zoneTop) / (s.photoShape === 'circle' ? 2 : 2.36)) - 8);
  const pcy = Math.round((zoneTop + zoneBottom) / 2);
  const pcx = X + pr + 6;
  if (withPhoto) premiumPhoto(ctx, assets.photo, holder, t, display, s, pcx, pcy, pr);
  const colX = withPhoto ? pcx + pr + 28 : X;
  const colW = R - colX;
  let blockH = 0;
  if (holder.nickname) blockH += 38;
  if (holder.name) blockH += holder.nickname ? 30 : 40;
  if (holder.pairLabel) blockH += 34;
  let y = pcy - blockH / 2 + 30;
  ctx.fillStyle = '#ffffff';
  if (holder.nickname) {
    const n = fitText(ctx, `“${holder.nickname}”`, colW, 800, 44, display, 22);
    ctx.font = `800 ${n.size}px ${display}`;
    ctx.fillText(n.text, colX, y);
    y += 38;
  }
  if (holder.name) {
    const isBig = !holder.nickname;
    const n = fitText(ctx, holder.name, colW, isBig ? 800 : 600, isBig ? 32 : 20, body, 13);
    ctx.font = `${isBig ? 800 : 600} ${n.size}px ${body}`;
    ctx.globalAlpha = isBig ? 1 : 0.85;
    ctx.fillText(n.text, colX, y);
    ctx.globalAlpha = 1;
    y += isBig ? 40 : 30;
  }
  if (holder.pairLabel) {
    const txt = fitText(ctx, holder.pairLabel, colW - 30, 700, 16, body, 12);
    ctx.font = `700 ${txt.size}px ${body}`;
    const w = Math.min(colW, ctx.measureText(txt.text).width + 30);
    rr(ctx, colX, y - 8, w, 32, 16);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fill();
    ctx.strokeStyle = foilGradient(ctx, colX, 0, colX + w, 0, s.foil);
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(txt.text, colX + 15, y + 13);
  }

  // ── เส้นคั่นบาง
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = foilGradient(ctx, X, 0, R, 0, s.foil);
  ctx.fillRect(X, L.dividerY, R - X, 1.5);
  ctx.globalAlpha = 1;

  // ── ข้าง QR: สิทธิ์ + วัน + สถานที่
  const tx = f.qrSide === 'right' ? X : qr.x + qr.size + 30;
  const lw = f.qrSide === 'right' ? qr.x - 30 - X : R - tx;
  let dy = qr.y + 16;
  ctx.font = `800 13px ${display}`;
  ctx.letterSpacing = '4px';
  ctx.fillStyle = foilGradient(ctx, tx, 0, tx + 110, 0, s.foil);
  ctx.fillText('ACCESS', tx, dy);
  ctx.letterSpacing = '0px';
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 23px ${body}`;
  const lines = wrapLines(ctx, design.footerNote || 'บัตรพิเศษของงาน', lw, 2);
  dy += 34;
  lines.forEach((raw, i) => {
    const l = raw.replace(/[\s·•|,–—-]+$/u, '');
    const ff = fitText(ctx, l, lw, 800, 23, body, 14);
    ctx.font = `800 ${ff.size}px ${body}`;
    ctx.fillText(ff.text, tx, dy + i * 30);
  });
  dy += lines.length * 30 + 24;
  if (f.showDate && design.dateText) {
    calendarIcon(ctx, tx - 2, dy - 18);
    const ff = fitText(ctx, design.dateText, lw - 32, 700, 17, body, 11);
    ctx.font = `700 ${ff.size}px ${body}`;
    ctx.fillText(ff.text, tx + 30, dy);
    dy += 30;
  }
  if (f.showLocation && design.location) {
    ctx.globalAlpha = 0.85;
    pinIcon(ctx, tx - 2, dy - 18);
    const ff = fitText(ctx, design.location, lw - 32, 600, 15, body, 10);
    ctx.font = `600 ${ff.size}px ${body}`;
    ctx.fillText(ff.text, tx + 30, dy);
    ctx.globalAlpha = 1;
  }

  // ── QR ในกรอบขาวขอบเคลือบโลหะ
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;
  rr(ctx, qr.x - 14, qr.y - 14, qr.size + 28, qr.size + 28, 20);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();
  rr(ctx, qr.x - 14, qr.y - 14, qr.size + 28, qr.size + 28, 20);
  ctx.strokeStyle = foilGradient(ctx, qr.x, qr.y, qr.x + qr.size, qr.y + qr.size, s.foil);
  ctx.lineWidth = 3;
  ctx.stroke();
  drawQr(ctx, holder.verifyUrl, qr.x, qr.y, qr.size);

  // ── ล่างสุด: เลขบัตร (+ รหัสนักศึกษา) + ตราประทับ
  if (f.showSerial) {
    ctx.font = `600 14px ${mono}`;
    ctx.letterSpacing = '2px';
    ctx.fillStyle = foilGradient(ctx, X, 0, X + 300, 0, s.foil);
    const serial = design.showStudentId && holder.studentId ? `${holder.serial}  ·  ${holder.studentId}` : holder.serial;
    ctx.fillText(fitText(ctx, serial, (f.showSeal ? L.seal.x - 44 : R) - X, 600, 14, mono, 10).text, X, 958);
    ctx.letterSpacing = '0px';
  }
  if (f.showSeal) holoSeal(ctx, L.seal.x, L.seal.y, L.seal.r, design);
}

/* ───────────────────────── helpers ───────────────────────── */

function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** ย่อขนาดตัวอักษรจนพอดีความกว้าง แล้วค่อยตัดท้ายด้วย … ถ้ายังยาวเกิน */
function fitText(ctx: Ctx, text: string, maxW: number, weight: number, size: number, family: string, minSize = size * 0.62) {
  let s = size;
  ctx.font = `${weight} ${s}px ${family}`;
  while (ctx.measureText(text).width > maxW && s > minSize) {
    s -= 1;
    ctx.font = `${weight} ${s}px ${family}`;
  }
  let out = text;
  if (ctx.measureText(out).width > maxW) {
    const chars = Array.from(text);
    while (chars.length > 1 && ctx.measureText(`${chars.join('')}…`).width > maxW) chars.pop();
    out = `${chars.join('')}…`;
  }
  return { text: out, size: s };
}

/** ตัดบรรทัดตามช่องว่าง (ชื่อ-นามสกุล) สูงสุด maxLines บรรทัด */
function wrapLines(ctx: Ctx, text: string, maxW: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(next).width <= maxW || !cur) cur = next;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = lines.slice(maxLines - 1).join(' ');
  return kept;
}

function firstGrapheme(s: string): string {
  // ข้ามสระหน้าภาษาไทย (เ แ โ ใ ไ) → "เกม" ได้ "ก" ไม่ใช่ "เ"
  const t = s.replace(/^[“"'\s]+/, '').replace(/^[เแโใไ]+/, '').trim();
  if (!t) return '?';
  const Seg = (Intl as unknown as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
  if (Seg) {
    for (const { segment } of new Seg('th', { granularity: 'grapheme' }).segment(t)) return segment.toUpperCase();
  }
  return Array.from(t)[0].toUpperCase();
}

/** ลายเส้นนิรภัย (guilloche) แบบบัตรจริง — เส้นคลื่นซ้อนกันบาง ๆ */
function guilloche(ctx: Ctx, x: number, y: number, w: number, h: number, color: string, alpha: number, lines = 16) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = 1;
  for (let i = 0; i < lines; i++) {
    ctx.beginPath();
    const base = y + (h / lines) * (i + 0.5);
    for (let px = x - 4; px <= x + w + 4; px += 4) {
      const yy = base + 9 * Math.sin(px / 34 + i * 0.55) + 5 * Math.sin(px / 13 + i * 1.7);
      if (px === x - 4) ctx.moveTo(px, yy);
      else ctx.lineTo(px, yy);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawPattern(ctx: Ctx, kind: CardDesign['pattern']) {
  if (kind === 'none') return;
  ctx.save();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2;
  if (kind === 'grid') {
    ctx.globalAlpha = 0.08;
    ctx.lineWidth = 1.5;
    for (let i = 0; i <= 15; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 44, 0);
      ctx.lineTo(i * 44, BADGE_H);
      ctx.stroke();
    }
    for (let i = 0; i <= 23; i++) {
      ctx.beginPath();
      ctx.moveTo(0, i * 44);
      ctx.lineTo(BADGE_W, i * 44);
      ctx.stroke();
    }
  } else if (kind === 'waves') {
    ctx.globalAlpha = 0.11;
    for (let i = 0; i < 10; i++) {
      const y = 120 + i * 90;
      ctx.beginPath();
      ctx.moveTo(-20, y);
      ctx.bezierCurveTo(140, y - 60, 320, y + 70, 660, y - 10);
      ctx.stroke();
    }
  } else {
    ctx.globalAlpha = 0.13;
    const cx = BADGE_W - 60;
    for (const r of [0, 36, 72, 108, 144]) {
      ctx.beginPath();
      ctx.ellipse(cx, 150, 300, 110, (r * Math.PI) / 180, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(70, BADGE_H - 120, 150, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([4, 12]);
    ctx.beginPath();
    ctx.arc(70, BADGE_H - 120, 210, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

const EMBLEM_PATHS: Partial<Record<CardDesign['emblem'], string>> = {
  flask: 'M38 8h24M42 8v28L18 82a8 8 0 0 0 7 12h50a8 8 0 0 0 7-12L58 36V8M28 66h44',
  star: 'M50 6l13 28 30 3-23 20 7 30-27-16-27 16 7-30L7 37l30-3z',
  heart: 'M50 88S10 62 10 34a20 20 0 0 1 40-6 20 20 0 0 1 40 6c0 28-40 54-40 54z',
};

function drawEmblem(ctx: Ctx, kind: CardDesign['emblem'], x: number, y: number, size: number, color = '#fff', alpha = 1) {
  if (kind === 'none') return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 100, size / 100);
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (kind === 'atom') {
    for (const deg of [0, 60, 120]) {
      ctx.beginPath();
      ctx.ellipse(50, 50, 46, 17, (deg * Math.PI) / 180, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(50, 50, 7, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.stroke(new Path2D(EMBLEM_PATHS[kind]!));
  }
  ctx.restore();
}

function drawQr(ctx: Ctx, text: string, x: number, y: number, size: number) {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const n = qr.modules.size;
  const cell = size / n;
  ctx.fillStyle = '#0f172a';
  for (let row = 0; row < n; row++) {
    let run = -1;
    for (let col = 0; col <= n; col++) {
      const on = col < n && qr.modules.get(col, row);
      if (on && run < 0) run = col;
      if (!on && run >= 0) {
        // ขยายเล็กน้อยกันเส้นขาวระหว่างช่องตอนย่อ/ขยาย
        ctx.fillRect(x + run * cell, y + row * cell, (col - run) * cell + 0.35, cell + 0.35);
        run = -1;
      }
    }
  }
}

function calendarIcon(ctx: Ctx, x: number, y: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.stroke(new Path2D('M8 2v4M16 2v4M3 10h18'));
  rr(ctx, 3, 4, 18, 18, 2);
  ctx.stroke();
  ctx.restore();
}

function pinIcon(ctx: Ctx, x: number, y: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(new Path2D('M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0'));
  ctx.beginPath();
  ctx.arc(12, 10, 3, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/** ตราโฮโลแกรม (ในภาพเรียบเป็นไล่สีรุ้ง — บนบัตร 3 มิติจะสะท้อนแสงรุ้งจริงตามมุมมอง) */
function holoSeal(ctx: Ctx, cx: number, cy: number, r: number, design: CardDesign) {
  ctx.save();
  const g = ctx.createConicGradient(0.6, cx, cy);
  ['#c7d2fe', '#a5f3fc', '#bbf7d0', '#fef08a', '#fbcfe8', '#c4b5fd', '#c7d2fe'].forEach((c, i, a) => g.addColorStop(i / (a.length - 1), c));
  ctx.shadowColor = 'rgba(15,23,42,0.25)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = g;
  ctx.beginPath();
  // ขอบหยักแบบตราประทับ
  const teeth = 24;
  for (let i = 0; i <= teeth * 2; i++) {
    const a = (i / (teeth * 2)) * Math.PI * 2;
    const rad = i % 2 ? r : r * 0.9;
    const px = cx + Math.cos(a) * rad;
    const py = cy + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.7, 0, Math.PI * 2);
  ctx.stroke();
  drawEmblem(ctx, design.emblem === 'none' ? 'star' : design.emblem, cx - r * 0.42, cy - r * 0.42, r * 0.84, '#4338ca', 0.75);
  ctx.restore();
}

function bgGradient(ctx: Ctx, t: Theme, darken = 0) {
  const g = ctx.createLinearGradient(0, 0, BADGE_W, BADGE_H);
  g.addColorStop(0, t.from);
  g.addColorStop(0.55, t.via);
  g.addColorStop(1, t.to);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, BADGE_W, BADGE_H);
  const glow = ctx.createRadialGradient(BADGE_W * 0.82, BADGE_H * 0.08, 0, BADGE_W * 0.82, BADGE_H * 0.08, BADGE_W * 0.9);
  glow.addColorStop(0, 'rgba(255,255,255,0.32)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, BADGE_W, BADGE_H);
  if (darken > 0) {
    ctx.fillStyle = `rgba(2,6,23,${darken})`;
    ctx.fillRect(0, 0, BADGE_W, BADGE_H);
  }
}

function clipCard(ctx: Ctx) {
  rr(ctx, 0, 0, BADGE_W, BADGE_H, BADGE_RADIUS);
  ctx.clip();
}

/** ช่องเจาะร้อยสาย (เฉพาะภาพเรียบ — ในโมเดล 3 มิติเจาะเป็นรูจริง) */
function drawSlot(ctx: Ctx) {
  const s = BADGE_SLOT;
  ctx.save();
  rr(ctx, s.x, s.y, s.w, s.h, s.r);
  ctx.fillStyle = 'rgba(2,6,23,0.38)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}

/* ───────────────────────── front ───────────────────────── */

export function drawBadgeFront(
  ctx: Ctx,
  design: CardDesign,
  holder: CardHolder,
  assets: BadgeAssets,
  { scale = 1, forTexture = false }: { scale?: number; forTexture?: boolean } = {}
) {
  const t = themeOf(design);
  const { display, body, mono } = assets.fonts;
  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, BADGE_W, BADGE_H);
  ctx.save();
  clipCard(ctx);

  if (design.special?.layout === 'premium') {
    drawPremiumFront(ctx, design, holder, assets, forTexture);
    ctx.restore();
    ctx.restore();
    return;
  }

  bgGradient(ctx, t);
  if (design.special && assets.art) drawArt(ctx, assets.art, design.special.imageOpacity);
  guilloche(ctx, 0, 40, BADGE_W, 190, '#ffffff', 0.09, 18);
  if (design.special) premiumPattern(ctx, design, holder.band?.color ?? t.to);
  else drawPattern(ctx, design.pattern);
  // แถบโฮโลแกรมเฉียงบาง ๆ บนหัวบัตร
  ctx.save();
  ctx.globalAlpha = 0.07;
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.moveTo(430, 0);
  ctx.lineTo(480, 0);
  ctx.lineTo(330, 226);
  ctx.lineTo(280, 226);
  ctx.fill();
  ctx.restore();
  if (!forTexture) drawSlot(ctx);

  // หัวบัตร
  const hx = design.emblem === 'none' ? 56 : 160;
  drawEmblem(ctx, design.emblem, 56, 90, 84);
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'alphabetic';
  // บัตรพิเศษมีแถบเฉียงมุมขวาบน → เว้นที่ให้หัวบัตร
  const bandPad = holder.band ? 96 : 0;
  const title = fitText(ctx, design.title, BADGE_W - hx - 48 - bandPad, 800, 40, display, 26);
  ctx.font = `800 ${title.size}px ${display}`;
  ctx.fillText(title.text, hx, 134);
  ctx.globalAlpha = 0.86;
  const sub = fitText(ctx, design.subtitle, BADGE_W - hx - 48 - bandPad, 600, 22, body, 16);
  ctx.font = `600 ${sub.size}px ${body}`;
  ctx.fillText(sub.text, hx, 170);
  ctx.globalAlpha = 1;

  // แผงข้อมูล (การ์ดขาวพิมพ์ทับ + เงาแบบงานพิมพ์ซ้อนชั้น)
  ctx.save();
  ctx.shadowColor = 'rgba(2,6,23,0.28)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  rr(ctx, PANEL.x, PANEL.y, PANEL.w, PANEL.h, PANEL.r);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();
  ctx.save();
  rr(ctx, PANEL.x, PANEL.y, PANEL.w, PANEL.h, PANEL.r);
  ctx.clip();
  const panelTint = ctx.createLinearGradient(0, PANEL.y, 0, PANEL.y + PANEL.h);
  panelTint.addColorStop(0, '#ffffff');
  panelTint.addColorStop(1, '#f1f5f9');
  ctx.fillStyle = panelTint;
  ctx.fillRect(PANEL.x, PANEL.y, PANEL.w, PANEL.h);
  guilloche(ctx, PANEL.x, PANEL.y + 10, PANEL.w, 330, t.from, 0.06, 22);
  // ไมโครเท็กซ์ขอบล่างแผง (ลายพิมพ์กันปลอมแบบบัตรจริง)
  ctx.font = `600 8px ${mono}`;
  ctx.fillStyle = t.from;
  ctx.globalAlpha = 0.45;
  const micro = `SCC EVENT • ${holder.serial} • `.repeat(14);
  ctx.fillText(micro, PANEL.x + 14, PANEL.y + PANEL.h - 14);
  ctx.restore();

  const ink = ctx.createLinearGradient(72, 0, 568, 0);
  ink.addColorStop(0, t.from);
  ink.addColorStop(1, t.to);

  // แถวบน: ป้ายบทบาท / CS / เลขบัตร
  if (design.showRole) {
    const label = holder.roleLabel || ROLE_LABEL[holder.role];
    ctx.font = `700 20px ${body}`;
    const w = Math.max(120, ctx.measureText(label).width + 40);
    rr(ctx, 72, 256, w, 40, 20);
    ctx.fillStyle = ink;
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.fillText(label, 72 + w / 2, 283);
    ctx.textAlign = 'left';
  }
  ctx.textAlign = 'right';
  if (holder.csIndex != null) {
    const cs = formatCsNo(holder.csIndex) ?? `CS${holder.csIndex}`;
    ctx.font = `800 20px ${display}`;
    const w = Math.max(70, ctx.measureText(cs).width + 32);
    rr(ctx, 568 - w, 256, w, 40, 20);
    ctx.fillStyle = ink;
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.fillText(cs, 568 - w / 2, 283);
    ctx.textAlign = 'right';
    ctx.font = `500 17px ${mono}`;
    ctx.fillStyle = '#475569';
    ctx.fillText(holder.serial, 568 - w - 14, 282);
  } else {
    ctx.font = `500 18px ${mono}`;
    ctx.fillStyle = '#475569';
    ctx.fillText(holder.serial, 568, 282);
  }
  ctx.textAlign = 'left';

  // รูป + ข้อมูลผู้ถือบัตร
  const withPhoto = design.showPhoto;
  const colX = withPhoto ? PHOTO.x + PHOTO.w + 24 : 72;
  const colW = 568 - colX;
  const align: CanvasTextAlign = withPhoto ? 'left' : 'center';
  const tx = withPhoto ? colX : BADGE_W / 2;
  if (withPhoto) drawPhoto(ctx, assets.photo, holder, t, display);

  const nick = holder.nickname ? `“${holder.nickname}”` : null;
  let y = withPhoto ? 384 : 392;
  ctx.textAlign = align;
  if (nick) {
    const f = fitText(ctx, nick, colW, 800, withPhoto ? 60 : 72, display, 30);
    ctx.font = `800 ${f.size}px ${display}`;
    ctx.fillStyle = ink;
    ctx.fillText(f.text, tx, y);
    y += 44;
  }
  if (holder.name) {
    const size = nick ? 25 : 34;
    ctx.font = `700 ${size}px ${body}`;
    ctx.fillStyle = '#0f172a';
    const lines = wrapLines(ctx, holder.name, colW, nick ? 2 : 2);
    if (!nick) y = withPhoto ? 380 : 402;
    for (const line of lines) {
      const f = fitText(ctx, line, colW, 700, size, body, size * 0.7);
      ctx.font = `700 ${f.size}px ${body}`;
      ctx.fillText(f.text, tx, y);
      y += size + 8;
    }
  }
  if (design.showStudentId && holder.studentId) {
    y += 4;
    ctx.font = `500 22px ${mono}`;
    ctx.fillStyle = '#334155';
    ctx.letterSpacing = '3px';
    ctx.fillText(holder.studentId, tx, y);
    ctx.letterSpacing = '0px';
    y += 34;
  }
  for (const c of (holder.contacts ?? []).slice(0, 2)) {
    ctx.font = `800 18px ${body}`;
    const lw = ctx.measureText(c.label).width;
    const valueW = colW - lw - 10;
    const v = fitText(ctx, c.value, valueW, 600, 18, body, 14);
    const total = lw + 10 + ctx.measureText(v.text).width;
    const startX = align === 'center' ? tx - total / 2 : tx;
    ctx.textAlign = 'left';
    ctx.font = `800 18px ${body}`;
    ctx.fillStyle = t.from;
    ctx.fillText(c.label, startX, y);
    ctx.font = `600 ${v.size}px ${body}`;
    ctx.fillStyle = '#334155';
    ctx.fillText(v.text, startX + lw + 10, y);
    ctx.textAlign = align;
    y += 28;
  }
  ctx.textAlign = 'left';

  // แถว QR: ข้อความ "ENTRY PASS" ด้านซ้าย + QR ด้านขวา
  ctx.font = `800 14px ${display}`;
  ctx.fillStyle = t.from;
  ctx.letterSpacing = '4px';
  ctx.fillText('ENTRY PASS', 72, 614);
  ctx.letterSpacing = '0px';
  ctx.font = `800 30px ${display}`;
  ctx.fillStyle = '#0f172a';
  ctx.fillText('บัตรเข้างาน', 72, 652);
  ctx.font = `500 16px ${body}`;
  ctx.fillStyle = '#64748b';
  ctx.fillText('สแกน QR เพื่อเช็กอินหน้างาน', 72, 682);
  if (holder.pairLabel) {
    ctx.font = `700 18px ${body}`;
    ctx.fillStyle = t.from;
    const lines = wrapLines(ctx, holder.pairLabel, QR_BOX.x - 72 - 20, 2);
    lines.forEach((l, i) => ctx.fillText(fitText(ctx, l, QR_BOX.x - 92, 700, 18, body, 13).text, 72, 724 + i * 24));
  }
  ctx.save();
  ctx.shadowColor = 'rgba(15,23,42,0.12)';
  ctx.shadowBlur = 10;
  rr(ctx, QR_BOX.x - 12, QR_BOX.y - 12, QR_SIZE + 24, QR_SIZE + 24, 18);
  ctx.fillStyle = '#fff';
  ctx.fill();
  ctx.restore();
  rr(ctx, QR_BOX.x - 12, QR_BOX.y - 12, QR_SIZE + 24, QR_SIZE + 24, 18);
  ctx.strokeStyle = t.from;
  ctx.globalAlpha = 0.22;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.globalAlpha = 1;
  drawQr(ctx, holder.verifyUrl, QR_BOX.x, QR_BOX.y, QR_SIZE);

  // ท้ายบัตร: วัน เวลา สถานที่ + ข้อความ
  ctx.fillStyle = '#fff';
  if (design.dateText) {
    calendarIcon(ctx, 54, 864);
    const f = fitText(ctx, design.dateText, 470, 700, 24, body, 16);
    ctx.font = `700 ${f.size}px ${body}`;
    ctx.fillText(f.text, 88, 884);
  }
  if (design.location) {
    ctx.globalAlpha = 0.92;
    pinIcon(ctx, 54, 902);
    const f = fitText(ctx, design.location, 470, 600, 21, body, 15);
    ctx.font = `600 ${f.size}px ${body}`;
    ctx.fillText(f.text, 88, 922);
    ctx.globalAlpha = 1;
  }
  ctx.globalAlpha = 0.78;
  const foot = fitText(ctx, design.footerNote, 440, 500, 17, body, 13);
  ctx.font = `500 ${foot.size}px ${body}`;
  ctx.fillText(foot.text, 56, 966);
  ctx.globalAlpha = 1;
  // ตราโฮโลแกรม: ทับมุมรูป (แบบบัตรประจำตัวจริง) หรือมุมขวาล่างเมื่อไม่มีรูป
  if (withPhoto) holoSeal(ctx, PHOTO.x + PHOTO.w - 6, PHOTO.y + PHOTO.h - 6, 30, design);
  else holoSeal(ctx, 560, 918, 40, design);
  if (holder.band) drawCornerBand(ctx, holder.band, display);

  ctx.restore();
  ctx.restore();
}

/** แถบเฉียงมุมขวาบนของบัตรพิเศษ (STAFF / VIP …) — เห็นชัดจากระยะไกล */
function drawCornerBand(ctx: Ctx, band: { text: string; color: string }, display: string) {
  ctx.save();
  ctx.translate(BADGE_W - 100, 100);
  ctx.rotate(Math.PI / 4);
  const w = 420;
  const h = 64;
  ctx.shadowColor = 'rgba(2,6,23,0.35)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = band.color;
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.shadowColor = 'transparent';
  // เส้นขอบบาง ๆ แบบริบบิ้น
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 5]);
  ctx.beginPath();
  ctx.moveTo(-w / 2, -h / 2 + 7);
  ctx.lineTo(w / 2, -h / 2 + 7);
  ctx.moveTo(-w / 2, h / 2 - 7);
  ctx.lineTo(w / 2, h / 2 - 7);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const f = fitText(ctx, band.text, 190, 900, 32, display, 18);
  ctx.font = `900 ${f.size}px ${display}`;
  ctx.fillText(f.text, 0, 2);
  ctx.restore();
}

function drawPhoto(ctx: Ctx, photo: HTMLImageElement | null, holder: CardHolder, t: Theme, display: string) {
  const p = PHOTO;
  ctx.save();
  ctx.shadowColor = 'rgba(15,23,42,0.22)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;
  rr(ctx, p.x, p.y, p.w, p.h, p.r);
  ctx.fillStyle = '#fff';
  ctx.fill();
  ctx.restore();

  ctx.save();
  rr(ctx, p.x + 5, p.y + 5, p.w - 10, p.h - 10, p.r - 4);
  ctx.clip();
  if (photo) {
    // object-fit: cover — เน้นช่วงบนของภาพ (ใบหน้า)
    const ir = photo.naturalWidth / photo.naturalHeight;
    const fr = (p.w - 10) / (p.h - 10);
    let sw = photo.naturalWidth;
    let sh = photo.naturalHeight;
    let sx = 0;
    let sy = 0;
    if (ir > fr) {
      sw = sh * fr;
      sx = (photo.naturalWidth - sw) / 2;
    } else {
      sh = sw / fr;
      sy = (photo.naturalHeight - sh) * 0.3;
    }
    ctx.drawImage(photo, sx, sy, sw, sh, p.x + 5, p.y + 5, p.w - 10, p.h - 10);
  } else {
    // ไม่มีรูป → อักษรตัวแรกบนพื้นไล่สีของธีม
    const g = ctx.createLinearGradient(p.x, p.y, p.x + p.w, p.y + p.h);
    g.addColorStop(0, t.from);
    g.addColorStop(1, t.to);
    ctx.fillStyle = g;
    ctx.fillRect(p.x, p.y, p.w, p.h);
    guilloche(ctx, p.x, p.y, p.w, p.h, '#ffffff', 0.14, 10);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 92px ${display}`;
    ctx.fillText(firstGrapheme(holder.nickname || holder.name || 'S'), p.x + p.w / 2, p.y + p.h / 2 + 4);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
  }
  ctx.restore();
  rr(ctx, p.x + 5, p.y + 5, p.w - 10, p.h - 10, p.r - 4);
  ctx.strokeStyle = 'rgba(15,23,42,0.12)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

/* ───────────────────────── back ───────────────────────── */

export function drawBadgeBack(ctx: Ctx, design: CardDesign, holder: CardHolder, assets: BadgeAssets, { scale = 1 } = {}) {
  const t = themeOf(design);
  const { display, body, mono } = assets.fonts;
  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, BADGE_W, BADGE_H);
  ctx.save();
  clipCard(ctx);
  bgGradient(ctx, t, 0.22);
  if (design.special && assets.art) drawArt(ctx, assets.art, design.special.imageOpacity * 0.7);
  guilloche(ctx, 0, 80, BADGE_W, BADGE_H - 160, '#ffffff', 0.06, 40);
  if (design.special) premiumPattern(ctx, design, holder.band?.color ?? t.to);
  else drawPattern(ctx, design.pattern);
  drawEmblem(ctx, design.emblem === 'none' ? 'atom' : design.emblem, BADGE_W / 2 - 190, 300, 380, '#ffffff', 0.08);
  if (design.special?.layout === 'premium') {
    // ด้านหลังบัตรพิเศษ: แถบข้างฝั่งตรงข้าม (ด้านหลังพลิกกระจก) + ป้ายใหญ่จาง ๆ
    const fs = design.special.fine;
    if (fs.stripSide !== 'none') {
      const w = fs.stripWidth;
      sideStrip(ctx, fs.stripSide === 'left' ? BADGE_W - w : 0, w, holder.band?.color ?? t.to, design.special.label, display, design.special.foil);
    }
    ctx.save();
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = foilGradient(ctx, 0, 380, BADGE_W, 520, design.special.foil);
    const big = fitText(ctx, design.special.label, BADGE_W - 160, 900, 170, display, 60);
    ctx.font = `900 ${big.size}px ${display}`;
    ctx.textAlign = 'center';
    ctx.fillText(big.text, (BADGE_W - 70) / 2, 500);
    ctx.restore();
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.font = `800 14px ${display}`;
  ctx.letterSpacing = '6px';
  ctx.globalAlpha = 0.8;
  ctx.fillText('ENTRY PASS', BADGE_W / 2, 150);
  ctx.letterSpacing = '0px';
  ctx.globalAlpha = 1;
  const title = fitText(ctx, design.title, 520, 800, 44, display, 26);
  ctx.font = `800 ${title.size}px ${display}`;
  ctx.fillText(title.text, BADGE_W / 2, 206);
  ctx.globalAlpha = 0.85;
  const sub = fitText(ctx, design.subtitle, 520, 600, 22, body, 15);
  ctx.font = `600 ${sub.size}px ${body}`;
  ctx.fillText(sub.text, BADGE_W / 2, 246);
  ctx.globalAlpha = 1;

  // กล่องรายละเอียดงาน (กระจกฝ้า)
  const box = { x: 64, y: 560, w: 512, h: 230 };
  rr(ctx, box.x, box.y, box.w, box.h, 26);
  ctx.fillStyle = 'rgba(2,6,23,0.32)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.3)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  let y = box.y + 58;
  if (design.dateText) {
    const f = fitText(ctx, design.dateText, box.w - 48, 700, 24, body, 16);
    ctx.font = `700 ${f.size}px ${body}`;
    ctx.fillText(f.text, BADGE_W / 2, y);
    y += 42;
  }
  if (design.location) {
    const f = fitText(ctx, design.location, box.w - 48, 600, 20, body, 14);
    ctx.font = `600 ${f.size}px ${body}`;
    ctx.globalAlpha = 0.9;
    ctx.fillText(f.text, BADGE_W / 2, y);
    ctx.globalAlpha = 1;
    y += 42;
  }
  ctx.globalAlpha = 0.8;
  for (const line of [design.footerNote, 'หากพบบัตรนี้ กรุณาส่งคืนที่จุดลงทะเบียน'].filter(Boolean)) {
    const f = fitText(ctx, line, box.w - 48, 500, 17, body, 12);
    ctx.font = `500 ${f.size}px ${body}`;
    ctx.fillText(f.text, BADGE_W / 2, Math.min(y, box.y + box.h - 26));
    y += 30;
  }
  ctx.globalAlpha = 1;

  // แถบท้าย: เลขบัตร + แบรนด์
  ctx.fillStyle = 'rgba(2,6,23,0.35)';
  ctx.fillRect(0, 880, BADGE_W, 120);
  ctx.fillStyle = '#fff';
  ctx.font = `500 20px ${mono}`;
  ctx.letterSpacing = '3px';
  ctx.fillText(holder.serial, BADGE_W / 2, 930);
  ctx.letterSpacing = '0px';
  ctx.font = `800 15px ${display}`;
  ctx.globalAlpha = 0.7;
  ctx.letterSpacing = '5px';
  ctx.fillText('SCC EVENT', BADGE_W / 2, 962);
  ctx.letterSpacing = '0px';
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left';
  ctx.restore();
  ctx.restore();
}

/**
 * แผนที่ความเข้มโฮโลแกรม (ขาว = รุ้งเต็มที่) ใช้เป็น iridescenceMap ของบัตร 3 มิติ
 * finish = holo → ตรา + แถบเฉียงบนหัวบัตรสะท้อนรุ้งชัด, ทั้งบัตรมีรุ้งจาง ๆ แบบแผ่นเคลือบ
 */
export function drawHoloMask(ctx: Ctx, design: CardDesign, { scale = 1 } = {}) {
  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.fillStyle = design.finish === 'holo' ? '#181818' : '#000';
  ctx.fillRect(0, 0, BADGE_W, BADGE_H);
  if (design.special?.layout === 'premium') {
    // บัตรพิเศษพื้นเข้ม: รุ้งเฉพาะตราประทับ (+ จาง ๆ บนป้ายเมื่อเลือกฟอยล์โฮโลแกรม) — ทั้งใบไม่ติดรุ้งเขียว/เทา
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, BADGE_W, BADGE_H);
    const L = premiumLayout(design);
    if (design.special.foil === 'holo') {
      ctx.fillStyle = '#3a3a3a';
      ctx.fillRect(L.X - 4, 180, L.R - L.X + 8, L.labelSize * 0.95);
    }
    if (design.special.fine.showSeal) {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(L.seal.x, L.seal.y, L.seal.r + 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }
  if (design.finish === 'holo') {
    ctx.fillStyle = '#fff';
    const seal = design.showPhoto ? { x: PHOTO.x + PHOTO.w - 6, y: PHOTO.y + PHOTO.h - 6, r: 32 } : { x: 560, y: 918, r: 42 };
    ctx.beginPath();
    ctx.arc(seal.x, seal.y, seal.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#bbb';
    ctx.beginPath();
    ctx.moveTo(430, 0);
    ctx.lineTo(480, 0);
    ctx.lineTo(330, 226);
    ctx.lineTo(280, 226);
    ctx.fill();
  }
  ctx.restore();
}
