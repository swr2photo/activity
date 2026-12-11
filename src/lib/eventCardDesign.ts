/** ดีไซน์บัตรเข้างาน — ใช้ร่วมกันทั้งหน้าออกแบบ (แอดมิน) และหน้าผู้เข้าร่วม */
import type { ContactPlatform } from './contactLinks.ts';

export const CARD_THEMES = {
  aurora: { label: 'ออโรรา', from: '#0a6bcf', via: '#06b6d4', to: '#10b981', ink: '#ffffff', glow: '#22d3ee' },
  sunset: { label: 'พระอาทิตย์ตก', from: '#f97316', via: '#ec4899', to: '#8b5cf6', ink: '#ffffff', glow: '#fb7185' },
  ocean: { label: 'มหาสมุทร', from: '#1e3a8a', via: '#2563eb', to: '#06b6d4', ink: '#ffffff', glow: '#60a5fa' },
  mint: { label: 'มิ้นต์', from: '#059669', via: '#14b8a6', to: '#a3e635', ink: '#ffffff', glow: '#34d399' },
  sakura: { label: 'ซากุระ', from: '#db2777', via: '#f472b6', to: '#fda4af', ink: '#ffffff', glow: '#f9a8d4' },
  midnight: { label: 'มิดไนท์', from: '#0f172a', via: '#312e81', to: '#7c3aed', ink: '#ffffff', glow: '#a78bfa' },
  gold: { label: 'ทองคำ', from: '#78350f', via: '#d97706', to: '#fbbf24', ink: '#ffffff', glow: '#fcd34d' },
} as const;
export type CardTheme = keyof typeof CARD_THEMES;

export type CardDesign = {
  theme: CardTheme;
  title: string;
  subtitle: string;
  dateText: string;
  location: string;
  emblem: 'atom' | 'flask' | 'star' | 'heart' | 'none';
  pattern: 'orbits' | 'waves' | 'grid' | 'none';
  showStudentId: boolean;
  showRole: boolean;
  showPair: boolean;
  nicknameQuestionId: string | null;
  /** รูปแบบชื่อบนบัตร: full = มีคำนำหน้า / noTitle = ชื่อ-นามสกุล / first = ชื่ออย่างเดียว / none = ไม่แสดง */
  nameStyle: NameStyle;
  /** คำถามช่องทางติดต่อที่แสดงบนบัตร (สูงสุด 2) */
  contactQuestionIds: string[];
  footerNote: string;
  requireApproved: boolean;
  /** แสดงรูปโปรไฟล์ของผู้ถือบัตร (ไม่มีรูป → ใช้อักษรย่อชื่อแทน) */
  showPhoto: boolean;
  /** แสดงบัตรแบบ 3 มิติ (Three.js) — ปิด = แสดงภาพบัตรแบบเรียบ */
  view3d: boolean;
  /** ผิวเคลือบบัตร: gloss = มันเงา / matte = ด้าน / holo = มันเงา + แถบโฮโลแกรม */
  finish: CardFinish;
  /** แสดงสายคล้องคอและตัวหนีบโลหะในมุมมอง 3 มิติ */
  lanyard: boolean;
  /** เฉพาะบัตรพิเศษ (STAFF ฯลฯ): หน้าตาที่ตั้งต่อประเภท — บัตรผู้เข้าร่วมไม่มีค่านี้ */
  special?: SpecialRender;
};

/** ปรับละเอียดบัตรพิเศษ: ลาย (ความเข้ม ขนาด มุม จุดศูนย์กลาง สี) + ตำแหน่ง/ขนาดองค์ประกอบ */
export type SpecialFine = {
  /** ความเข้มลาย % (100 = ปกติ, 0 = ไม่มีลาย) */
  patternOpacity: number;
  /** ขนาดลาย % */
  patternScale: number;
  /** มุมหมุนลาย (องศา) */
  patternAngle: number;
  /** จุดศูนย์กลางลาย (% ของกว้าง/สูงบัตร) */
  patternX: number;
  patternY: number;
  patternColor: 'white' | 'foil' | 'band';
  /** ขอบมืดรอบบัตร % */
  vignette: number;
  stripSide: 'left' | 'right' | 'none';
  stripWidth: number;
  /** ขนาดป้ายใหญ่ % */
  labelScale: number;
  /** ขนาดรูป % */
  photoScale: number;
  qrSide: 'right' | 'left';
  /** ขนาด QR % */
  qrScale: number;
  showEmblem: boolean;
  showSubtitle: boolean;
  showDate: boolean;
  showLocation: boolean;
  showSerial: boolean;
  showSeal: boolean;
};

export const DEFAULT_SPECIAL_FINE: SpecialFine = {
  patternOpacity: 100,
  patternScale: 100,
  patternAngle: 0,
  patternX: 64,
  patternY: 25,
  patternColor: 'white',
  vignette: 100,
  stripSide: 'left',
  stripWidth: 64,
  labelScale: 100,
  photoScale: 100,
  qrSide: 'right',
  qrScale: 100,
  showEmblem: true,
  showSubtitle: true,
  showDate: true,
  showLocation: true,
  showSerial: true,
  showSeal: true,
};

const clampNum = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};

/** ตรวจ/เติมค่าปรับละเอียด (ช่วงค่าที่ยังวาดได้สวย ไม่ล้นบัตร) */
export function normalizeSpecialFine(raw: unknown): SpecialFine {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const D = DEFAULT_SPECIAL_FINE;
  const bool = (v: unknown, fb: boolean) => (typeof v === 'boolean' ? v : fb);
  return {
    patternOpacity: clampNum(d.patternOpacity, 0, 250, D.patternOpacity),
    patternScale: clampNum(d.patternScale, 40, 250, D.patternScale),
    patternAngle: clampNum(d.patternAngle, -180, 180, D.patternAngle),
    patternX: clampNum(d.patternX, 0, 100, D.patternX),
    patternY: clampNum(d.patternY, 0, 100, D.patternY),
    patternColor: d.patternColor === 'foil' || d.patternColor === 'band' ? d.patternColor : 'white',
    vignette: clampNum(d.vignette, 0, 200, D.vignette),
    stripSide: d.stripSide === 'right' || d.stripSide === 'none' ? d.stripSide : 'left',
    stripWidth: clampNum(d.stripWidth, 36, 110, D.stripWidth),
    labelScale: clampNum(d.labelScale, 55, 115, D.labelScale),
    photoScale: clampNum(d.photoScale, 70, 125, D.photoScale),
    qrSide: d.qrSide === 'left' ? 'left' : 'right',
    qrScale: clampNum(d.qrScale, 85, 115, D.qrScale),
    showEmblem: bool(d.showEmblem, D.showEmblem),
    showSubtitle: bool(d.showSubtitle, D.showSubtitle),
    showDate: bool(d.showDate, D.showDate),
    showLocation: bool(d.showLocation, D.showLocation),
    showSerial: bool(d.showSerial, D.showSerial),
    showSeal: bool(d.showSeal, D.showSeal),
  };
}

/** ค่าที่ใช้วาดบัตรพิเศษ (สร้างจาก specialCardDesign) */
export type SpecialRender = {
  layout: 'premium' | 'classic';
  pattern: 'guilloche' | 'hex' | 'carbon' | 'topo' | 'rays' | 'diamond' | 'waves' | 'none';
  foil: 'gold' | 'silver' | 'rose' | 'holo';
  colorFrom: string | null;
  colorTo: string | null;
  photoShape: 'circle' | 'rounded';
  imageVersion: number | null;
  imageOpacity: number;
  fine: SpecialFine;
  label: string;
  title: string;
  /** รูปลายกำหนดเอง (โดเมนเดียวกัน หรือ data: URL) */
  imageUrl: string | null;
};

export type CardFinish = 'gloss' | 'matte' | 'holo';
export const CARD_FINISHES: CardFinish[] = ['gloss', 'matte', 'holo'];

export type NameStyle = 'full' | 'noTitle' | 'first' | 'none';
export const NAME_STYLES: NameStyle[] = ['full', 'noTitle', 'first', 'none'];
export const MAX_CARD_CONTACTS = 2;

export const DEFAULT_CARD_DESIGN: CardDesign = {
  theme: 'aurora',
  title: 'SCI WELCOME DAY',
  subtitle: 'งานรับน้องคณะวิทยาศาสตร์',
  dateText: '',
  location: '',
  emblem: 'atom',
  pattern: 'orbits',
  showStudentId: true,
  showRole: true,
  showPair: false,
  nicknameQuestionId: null,
  nameStyle: 'full',
  contactQuestionIds: [],
  footerNote: 'แสดงบัตรนี้ที่จุดลงทะเบียนหน้างาน',
  requireApproved: false,
  showPhoto: true,
  view3d: true,
  finish: 'holo',
  lanyard: true,
};

const str = (v: unknown, max: number, fallback = '') => (typeof v === 'string' ? v.slice(0, max) : fallback);

export function normalizeCardDesign(raw: unknown): CardDesign {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const theme = (Object.keys(CARD_THEMES) as CardTheme[]).includes(d.theme as CardTheme) ? (d.theme as CardTheme) : DEFAULT_CARD_DESIGN.theme;
  const emblem = ['atom', 'flask', 'star', 'heart', 'none'].includes(String(d.emblem)) ? (d.emblem as CardDesign['emblem']) : 'atom';
  const pattern = ['orbits', 'waves', 'grid', 'none'].includes(String(d.pattern)) ? (d.pattern as CardDesign['pattern']) : 'orbits';
  return {
    theme,
    title: str(d.title, 40, DEFAULT_CARD_DESIGN.title),
    subtitle: str(d.subtitle, 60, DEFAULT_CARD_DESIGN.subtitle),
    dateText: str(d.dateText, 60),
    location: str(d.location, 80),
    emblem,
    pattern,
    showStudentId: d.showStudentId !== false,
    showRole: d.showRole !== false,
    showPair: d.showPair === true,
    nicknameQuestionId: typeof d.nicknameQuestionId === 'string' ? d.nicknameQuestionId.slice(0, 80) : null,
    nameStyle: NAME_STYLES.includes(d.nameStyle as NameStyle) ? (d.nameStyle as NameStyle) : 'full',
    contactQuestionIds: Array.isArray(d.contactQuestionIds)
      ? Array.from(new Set(d.contactQuestionIds.filter((x): x is string => typeof x === 'string' && !!x).map((x) => x.slice(0, 80)))).slice(0, MAX_CARD_CONTACTS)
      : [],
    footerNote: str(d.footerNote, 80, DEFAULT_CARD_DESIGN.footerNote),
    requireApproved: d.requireApproved === true,
    // ดีไซน์ที่บันทึกก่อนมีตัวเลือกเหล่านี้ → ใช้ค่าเริ่มต้น (เปิด)
    showPhoto: d.showPhoto !== false,
    view3d: d.view3d !== false,
    finish: CARD_FINISHES.includes(d.finish as CardFinish) ? (d.finish as CardFinish) : DEFAULT_CARD_DESIGN.finish,
    lanyard: d.lanyard !== false,
  };
}

export type CardContact = {
  label: string;
  value: string;
  platform?: ContactPlatform;
  href?: string | null;
  copyValue?: string;
};

export type CardHolder = {
  name: string;
  nickname: string | null;
  contacts?: CardContact[];
  studentId: string | null;
  role: 'participant' | 'junior' | 'senior';
  /** ป้ายบทบาทที่กำหนดเอง (เช่น พี่ฉลาก / น้องฉลาก) */
  roleLabel?: string;
  pairLabel: string | null;
  verifyUrl: string;
  serial: string;
  /** ลำดับป้ายชื่อน้องในลิสต์ของพี่ (แสดงเป็น CS<เลข> มุมขวาบนบัตร เฉพาะน้องที่จับคู่เผยแพร่แล้ว) */
  csIndex?: number | null;
  /** รูปโปรไฟล์ผ่าน /api/card-photo/<token> (โดเมนเดียวกัน วาดลง canvas ได้) — null = ไม่มีรูป */
  photoUrl?: string | null;
  /** แถบเฉียงมุมบัตรของบัตรพิเศษ (เช่น STAFF สีแดง) — ไม่มี = บัตรผู้เข้าร่วมปกติ */
  band?: { text: string; color: string } | null;
};

export const ROLE_LABEL: Record<CardHolder['role'], string> = {
  participant: 'ผู้เข้าร่วม',
  junior: 'น้องรหัส',
  senior: 'พี่รหัส',
};

/** ประกอบชื่อตามรูปแบบที่เลือก */
export function formatCardName(style: NameStyle, title: string | null, first: string | null, last: string | null) {
  const f = (first ?? '').trim();
  const l = (last ?? '').trim();
  if (style === 'none') return '';
  if (style === 'first') return f;
  if (style === 'noTitle') return `${f} ${l}`.trim();
  return `${(title ?? '').trim()}${f} ${l}`.trim();
}

/** ป้ายสั้น ๆ ของช่องทางติดต่อ — ดูจากคำตอบก่อน แล้วค่อยดูข้อความคำถาม (ถ้าคำถามรวมหลายช่องทาง → "ติดต่อ") */
const CONTACT_KINDS: Array<[string, RegExp]> = [
  ['IG', /instagram|\big\b|ไอจี/i],
  ['LINE', /\bline\b|ไลน์/i],
  ['FB', /facebook|\bfb\b|เฟซ|เฟส/i],
  ['TikTok', /tiktok|ติ๊กต็อก/i],
  ['โทร', /โทร|\bphone\b|\btel\b/i],
];
export function contactLabelOf(question: string, value = '') {
  const hit = (t: string) => CONTACT_KINDS.filter(([, re]) => re.test(t)).map(([k]) => k);
  const fromValue = hit(value);
  if (fromValue.length === 1) return fromValue[0];
  const fromQuestion = hit(question);
  return fromQuestion.length === 1 ? fromQuestion[0] : 'ติดต่อ';
}

/** หาคำถามชื่อเล่นของฟอร์ม (ใช้เมื่อดีไซน์ชี้ไปคำถามที่ไม่มีในฟอร์มนี้) */
export function guessNicknameQuestionId(questions: { id: string; type: string; question: string }[]) {
  const text = questions.filter((q) => q.type === 'text');
  return (
    text.find((q) => q.id === 'nickname')?.id ??
    text.find((q) => /ชื่อเล่น|nickname/i.test(q.question))?.id ??
    null
  );
}
