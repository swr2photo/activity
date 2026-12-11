/**
 * บัตรพิเศษของงาน (เช่น STAFF, VIP, MEDIA) — ส่วนที่ใช้ร่วมกันทั้งฝั่งเซิร์ฟเวอร์และหน้าแอดมิน
 * - "ประเภทบัตร" ตั้งได้เองต่องาน: ป้ายบนบัตร, ชื่อเต็ม, ธีมสี, แถบมุมบัตร, ตัวเลือกแสดงผล
 * - บัตรแต่ละใบ: ชื่อ ชื่อเล่น ตำแหน่ง/ฝ่าย (รหัสนักศึกษา/อีเมลใช้หารูปโปรไฟล์)
 */
import { CARD_THEMES, DEFAULT_SPECIAL_FINE, normalizeSpecialFine, type CardDesign, type CardHolder, type CardTheme, type SpecialFine } from './eventCardDesign.ts';

export { DEFAULT_SPECIAL_FINE, normalizeSpecialFine, type SpecialFine };

export const SPECIAL_BAND_COLORS = [
  '#dc2626',
  '#ea580c',
  '#ca8a04',
  '#16a34a',
  '#0d9488',
  '#2563eb',
  '#7c3aed',
  '#db2777',
  '#334155',
  '#0f172a',
] as const;

/** ลวดลายพื้นบัตรพิเศษ */
export const SPECIAL_PATTERNS = ['guilloche', 'hex', 'carbon', 'topo', 'rays', 'diamond', 'waves', 'none'] as const;
export type SpecialPattern = (typeof SPECIAL_PATTERNS)[number];
export const SPECIAL_PATTERN_LABEL: Record<SpecialPattern, string> = {
  guilloche: 'ลายนิรภัย',
  hex: 'รังผึ้ง',
  carbon: 'คาร์บอน',
  topo: 'เส้นภูมิประเทศ',
  rays: 'รัศมี',
  diamond: 'ข้าวหลามตัด',
  waves: 'คลื่น',
  none: 'เรียบ',
};

/** สีเคลือบโลหะของตัวอักษร/ขอบ */
export const SPECIAL_FOILS = ['gold', 'silver', 'rose', 'holo'] as const;
export type SpecialFoil = (typeof SPECIAL_FOILS)[number];
export const SPECIAL_FOIL_LABEL: Record<SpecialFoil, string> = { gold: 'ทอง', silver: 'เงิน', rose: 'โรสโกลด์', holo: 'โฮโลแกรม' };
export const FOIL_STOPS: Record<SpecialFoil, readonly string[]> = {
  gold: ['#8a6a1c', '#f7e39b', '#c9a03a', '#fff6d6', '#a8822a'],
  silver: ['#5f6b78', '#eef2f7', '#a3adb9', '#ffffff', '#727d8a'],
  rose: ['#8a4656', '#f9cfd8', '#c0808c', '#fff0f3', '#9a5664'],
  holo: ['#a5b4fc', '#67e8f9', '#86efac', '#fde68a', '#f9a8d4'],
};

/** หน้าตาบัตรพิเศษ (ตั้งได้ต่อประเภท) */
export type SpecialStyle = {
  /** premium = แบบใหม่ ป้ายใหญ่เคลือบโลหะ + แถบข้าง / classic = แบบบัตรผู้เข้าร่วม + แถบมุม */
  layout: 'premium' | 'classic';
  pattern: SpecialPattern;
  foil: SpecialFoil;
  /** สีไล่เฉดกำหนดเอง (ว่าง = ใช้สีบัตรที่เลือก) */
  colorFrom: string | null;
  colorTo: string | null;
  photoShape: 'circle' | 'rounded';
  /** รูปลายกำหนดเองที่อัปโหลด (เลขเวอร์ชัน — null = ไม่มี) */
  imageVersion: number | null;
  /** ความเข้มของรูปลายบนบัตร 0.1–1 */
  imageOpacity: number;
  /** ปรับละเอียด: ลาย + ตำแหน่ง/ขนาดองค์ประกอบ */
  fine: SpecialFine;
};

export const DEFAULT_SPECIAL_STYLE: SpecialStyle = {
  layout: 'premium',
  pattern: 'guilloche',
  foil: 'gold',
  colorFrom: null,
  colorTo: null,
  photoShape: 'circle',
  imageVersion: null,
  imageOpacity: 0.45,
  fine: DEFAULT_SPECIAL_FINE,
};

const HEX_COLOR = /^#[0-9a-f]{6}$/i;
export function normalizeSpecialStyle(raw: unknown): SpecialStyle {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const color = (v: unknown) => (typeof v === 'string' && HEX_COLOR.test(v) ? v.toLowerCase() : null);
  const from = color(d.colorFrom);
  const to = color(d.colorTo);
  const op = Number(d.imageOpacity);
  const ver = Number(d.imageVersion);
  return {
    layout: d.layout === 'classic' ? 'classic' : 'premium',
    pattern: (SPECIAL_PATTERNS as readonly string[]).includes(String(d.pattern)) ? (d.pattern as SpecialPattern) : DEFAULT_SPECIAL_STYLE.pattern,
    foil: (SPECIAL_FOILS as readonly string[]).includes(String(d.foil)) ? (d.foil as SpecialFoil) : DEFAULT_SPECIAL_STYLE.foil,
    // ต้องมีครบทั้งสองสีจึงใช้สีกำหนดเอง
    colorFrom: from && to ? from : null,
    colorTo: from && to ? to : null,
    photoShape: d.photoShape === 'rounded' ? 'rounded' : 'circle',
    imageVersion: Number.isSafeInteger(ver) && ver > 0 ? ver : null,
    imageOpacity: Number.isFinite(op) ? Math.min(1, Math.max(0.1, Math.round(op * 100) / 100)) : DEFAULT_SPECIAL_STYLE.imageOpacity,
    fine: normalizeSpecialFine(d.fine),
  };
}

/** URL รูปลายกำหนดเองของประเภทบัตร (โดเมนเดียวกัน วาดลง canvas ได้) */
export const specialArtUrl = (typeId: string, version: number | null) => (version ? `/api/card-art/${typeId}?v=${version}` : null);

export type SpecialCardType = {
  id: string;
  eventKey: string;
  /** ป้ายสั้นบนบัตร เช่น STAFF */
  label: string;
  /** ชื่อเต็ม เช่น ทีมงาน */
  title: string;
  theme: CardTheme;
  bandColor: string;
  /** ข้อความท้ายบัตร เช่น "เข้าได้ทุกพื้นที่" (ว่าง = ใช้ของบัตรงาน) */
  footerNote: string;
  showPhoto: boolean;
  showStudentId: boolean;
  /** สแกนบัตรนี้ที่จุดลงทะเบียนแล้วบันทึกเวลาเข้างาน */
  allowCheckin: boolean;
  sort: number;
  style: SpecialStyle;
};

export type SpecialCard = {
  id: number;
  typeId: string;
  name: string;
  nickname: string;
  /** ตำแหน่ง/ฝ่าย เช่น ฝ่ายลงทะเบียน */
  position: string;
  studentId: string;
  email: string;
  note: string;
  revoked: boolean;
  checkedInAt: string | null;
  createdAt: string;
  /** ใบสมัครของคนเดียวกันในงานนี้ (ถ้ามี) — สแกนบัตรใดก็ได้ เช็กอินทั้งคู่ */
  appId: number | null;
};

export const SPECIAL_TYPE_PRESETS: Array<Pick<SpecialCardType, 'label' | 'title' | 'theme' | 'bandColor' | 'footerNote' | 'style'>> = [
  {
    label: 'STAFF',
    title: 'ทีมงาน',
    theme: 'midnight',
    bandColor: '#dc2626',
    footerNote: 'ALL ACCESS · เข้าได้ทุกพื้นที่',
    style: { ...DEFAULT_SPECIAL_STYLE, pattern: 'guilloche', foil: 'gold', colorFrom: '#0b1026', colorTo: '#312e81' },
  },
  {
    label: 'VIP',
    title: 'แขกรับเชิญ',
    theme: 'gold',
    bandColor: '#b8860b',
    footerNote: 'แขกรับเชิญพิเศษ',
    style: { ...DEFAULT_SPECIAL_STYLE, pattern: 'diamond', foil: 'gold', colorFrom: '#0a0a0a', colorTo: '#3f3f46' },
  },
  {
    label: 'MEDIA',
    title: 'ช่างภาพ / สื่อ',
    theme: 'ocean',
    bandColor: '#2563eb',
    footerNote: 'ถ่ายภาพและสื่อของงาน',
    style: { ...DEFAULT_SPECIAL_STYLE, pattern: 'topo', foil: 'silver', colorFrom: '#0c1a33', colorTo: '#1d4ed8' },
  },
  {
    label: 'JUDGE',
    title: 'กรรมการ',
    theme: 'sunset',
    bandColor: '#7c3aed',
    footerNote: 'กรรมการตัดสิน',
    style: { ...DEFAULT_SPECIAL_STYLE, pattern: 'hex', foil: 'rose', colorFrom: '#1e0b2b', colorTo: '#6d28d9' },
  },
];

const str = (v: unknown, max: number, fallback = '') => (typeof v === 'string' ? v.trim().slice(0, max) : fallback);
const HEX = /^#[0-9a-f]{6}$/i;

/** ตรวจ/เติมค่าประเภทบัตรจากข้อมูลที่ส่งมา (ไม่ไว้ใจข้อมูลจากเบราว์เซอร์) */
export function normalizeSpecialType(raw: unknown): Omit<SpecialCardType, 'id' | 'eventKey'> | null {
  // หมายเหตุ: style.imageVersion ตั้งโดยเซิร์ฟเวอร์ตอนอัปโหลดรูปเท่านั้น (ที่ส่งมาจะถูกแทนด้วยค่าที่เก็บไว้)
  const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const label = str(d.label, 14).toUpperCase();
  if (!label) return null;
  const theme = (Object.keys(CARD_THEMES) as CardTheme[]).includes(d.theme as CardTheme) ? (d.theme as CardTheme) : 'midnight';
  const bandColor = typeof d.bandColor === 'string' && HEX.test(d.bandColor) ? d.bandColor.toLowerCase() : SPECIAL_BAND_COLORS[0];
  return {
    label,
    title: str(d.title, 40) || label,
    theme,
    bandColor,
    footerNote: str(d.footerNote, 80),
    showPhoto: d.showPhoto !== false,
    showStudentId: d.showStudentId === true,
    allowCheckin: d.allowCheckin !== false,
    sort: Number.isFinite(Number(d.sort)) ? Math.max(0, Math.min(999, Math.round(Number(d.sort)))) : 0,
    style: normalizeSpecialStyle(d.style),
  };
}

export type SpecialPersonInput = {
  name: string;
  nickname: string;
  position: string;
  studentId: string;
  email: string;
  note: string;
  /** เลือกจากผู้สมัครในระบบ (เซิร์ฟเวอร์ตรวจว่าอยู่ในงานนี้จริง) */
  appId?: number | null;
};

export function normalizeSpecialPerson(raw: unknown): SpecialPersonInput | null {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const name = str(d.name, 80);
  if (!name) return null;
  const sid = str(d.studentId, 12).replace(/\D/g, '');
  const email = str(d.email, 120).toLowerCase();
  const appId = Number(d.appId);
  return {
    name,
    nickname: str(d.nickname, 30),
    position: str(d.position, 60),
    studentId: /^\d{8,12}$/.test(sid) ? sid : '',
    email: /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email) ? email : '',
    note: str(d.note, 200),
    appId: Number.isSafeInteger(appId) && appId > 0 ? appId : null,
  };
}

/**
 * แปลงรายชื่อที่วางมา (บรรทัดละคน คั่นด้วย , หรือ Tab) → รายชื่อ
 * ลำดับคอลัมน์: ชื่อ-นามสกุล, ชื่อเล่น, ตำแหน่ง/ฝ่าย, รหัสนักศึกษา, อีเมล
 */
export function parseSpecialPeople(text: string): SpecialPersonInput[] {
  return String(text || '')
    .split(/\r?\n/)
    .map((line) => line.split(/\t|,/).map((x) => x.trim()))
    .filter((cols) => cols[0])
    .map(([name, nickname = '', position = '', studentId = '', email = '']) =>
      normalizeSpecialPerson({ name, nickname, position, studentId, email })
    )
    .filter((p): p is SpecialPersonInput => p !== null)
    .slice(0, 300);
}

/**
 * ดีไซน์ของบัตรพิเศษ: ใช้หัวบัตร/วันที่/สถานที่ของบัตรงาน แล้วเปลี่ยนสี ป้าย ลาย และตัวเลือกตามประเภท
 * artUrl = รูปลายที่ยังไม่บันทึก (data: URL ตอนแอดมินดูตัวอย่าง) — ไม่ส่ง = ใช้รูปที่อัปโหลดไว้
 */
export function specialCardDesign(
  base: CardDesign,
  type: Pick<SpecialCardType, 'theme' | 'footerNote' | 'showPhoto' | 'showStudentId'> &
    Partial<Pick<SpecialCardType, 'id' | 'label' | 'title' | 'style'>>,
  artUrl?: string | null
): CardDesign {
  const style = type.style ?? DEFAULT_SPECIAL_STYLE;
  return {
    ...base,
    theme: type.theme,
    footerNote: type.footerNote || base.footerNote,
    showPhoto: type.showPhoto,
    showStudentId: type.showStudentId,
    showRole: true,
    showPair: true,
    nameStyle: 'noTitle',
    nicknameQuestionId: null,
    contactQuestionIds: [],
    requireApproved: false,
    special: {
      ...style,
      label: type.label || 'STAFF',
      title: type.title ?? '',
      imageUrl: artUrl !== undefined ? artUrl : type.id ? specialArtUrl(type.id, style.imageVersion) : null,
    },
  };
}

export const specialSerial = (label: string, id: number) => `${label.replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'CARD'}-${String(id).padStart(4, '0')}`;

/** ข้อมูลบนบัตรพิเศษ (verifyUrl/photoUrl มาจากเซิร์ฟเวอร์ที่ลงลายเซ็นแล้ว) */
export function specialCardHolder(
  card: Pick<SpecialCard, 'id' | 'name' | 'nickname' | 'position' | 'studentId'>,
  type: Pick<SpecialCardType, 'label' | 'title' | 'bandColor'>,
  links: { verifyUrl: string; photoUrl?: string | null }
): CardHolder {
  return {
    name: card.name,
    nickname: card.nickname || null,
    contacts: [],
    studentId: card.studentId || null,
    role: 'participant',
    roleLabel: type.title && type.title !== type.label ? `${type.label} · ${type.title}` : type.label,
    pairLabel: card.position || null,
    verifyUrl: links.verifyUrl,
    serial: specialSerial(type.label, card.id),
    csIndex: null,
    photoUrl: links.photoUrl ?? null,
    band: { text: type.label, color: type.bandColor },
  };
}
