/**
 * บัตรพิเศษของงาน (เช่น STAFF, VIP, MEDIA) — ส่วนที่ใช้ร่วมกันทั้งฝั่งเซิร์ฟเวอร์และหน้าแอดมิน
 * - "ประเภทบัตร" ตั้งได้เองต่องาน: ป้ายบนบัตร, ชื่อเต็ม, ธีมสี, แถบมุมบัตร, ตัวเลือกแสดงผล
 * - บัตรแต่ละใบ: ชื่อ ชื่อเล่น ตำแหน่ง/ฝ่าย (รหัสนักศึกษา/อีเมลใช้หารูปโปรไฟล์)
 */
import { CARD_THEMES, type CardDesign, type CardHolder, type CardTheme } from './eventCardDesign.ts';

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

export const SPECIAL_TYPE_PRESETS: Array<Pick<SpecialCardType, 'label' | 'title' | 'theme' | 'bandColor' | 'footerNote'>> = [
  { label: 'STAFF', title: 'ทีมงาน', theme: 'midnight', bandColor: '#dc2626', footerNote: 'ทีมงานผู้จัดกิจกรรม' },
  { label: 'VIP', title: 'แขกรับเชิญ', theme: 'gold', bandColor: '#0f172a', footerNote: 'แขกรับเชิญพิเศษ' },
  { label: 'MEDIA', title: 'ช่างภาพ / สื่อ', theme: 'ocean', bandColor: '#2563eb', footerNote: 'ถ่ายภาพและสื่อของงาน' },
  { label: 'JUDGE', title: 'กรรมการ', theme: 'sunset', bandColor: '#7c3aed', footerNote: 'กรรมการตัดสิน' },
];

const str = (v: unknown, max: number, fallback = '') => (typeof v === 'string' ? v.trim().slice(0, max) : fallback);
const HEX = /^#[0-9a-f]{6}$/i;

/** ตรวจ/เติมค่าประเภทบัตรจากข้อมูลที่ส่งมา (ไม่ไว้ใจข้อมูลจากเบราว์เซอร์) */
export function normalizeSpecialType(raw: unknown): Omit<SpecialCardType, 'id' | 'eventKey'> | null {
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

/** ดีไซน์ของบัตรพิเศษ: ใช้หัวบัตร/วันที่/สถานที่ของบัตรงาน แล้วเปลี่ยนสี ป้าย และตัวเลือกตามประเภท */
export function specialCardDesign(base: CardDesign, type: Pick<SpecialCardType, 'theme' | 'footerNote' | 'showPhoto' | 'showStudentId'>): CardDesign {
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
