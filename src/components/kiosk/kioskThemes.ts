/**
 * ธีมตกแต่งหน้าจอสาธารณะ (ตู้เช็กอินงาน + จอ QR ลงทะเบียนกิจกรรม)
 * - โทนสว่าง อ่านง่ายบนจอใหญ่/โปรเจกเตอร์ ลวดลายเป็น 2D เบา ๆ ไม่รก
 * - "อัตโนมัติ" เลือกตามเทศกาลจากวันที่ (คริสต์มาส, ปีใหม่, ตรุษจีน, วาเลนไทน์, สงกรานต์, ลอยกระทง)
 * - เก็บธีมที่เลือกไว้ในเครื่อง (ตู้แต่ละเครื่องตั้งต่างกันได้)
 */

export type KioskThemeId = 'classic' | 'christmas' | 'newyear' | 'cny' | 'valentine' | 'songkran' | 'loykrathong';
export type KioskThemeChoice = KioskThemeId | 'auto';

export type KioskTheme = {
  id: KioskThemeId;
  label: string;
  /** พื้นหลังทั้งจอ */
  bg: string;
  /** แสงสีจาง ๆ 2 จุด (rgba) */
  glowA: string;
  glowB: string;
  /** สีหลัก / สีรอง / สีตัวอักษร / สีรอง */
  accent: string;
  accent2: string;
  text: string;
  muted: string;
  /** การ์ด (กระจกขาวโปร่ง) */
  surface: string;
  border: string;
  /** อนุภาคที่ลอย/ตก */
  particle: 'dots' | 'snow' | 'confetti' | 'petals' | 'hearts' | 'drops' | 'lanterns';
  /** ข้อความทักทายเล็ก ๆ บนหัวจอ */
  greeting?: string;
};

export const KIOSK_THEMES: Record<KioskThemeId, KioskTheme> = {
  classic: {
    id: 'classic',
    label: 'มาตรฐาน',
    bg: 'linear-gradient(160deg,#eef3ff 0%,#f7f9fc 48%,#eaf6f3 100%)',
    glowA: 'rgba(99,102,241,0.16)',
    glowB: 'rgba(14,165,233,0.14)',
    accent: '#4f46e5',
    accent2: '#0ea5e9',
    text: '#0f172a',
    muted: '#64748b',
    surface: 'rgba(255,255,255,0.80)',
    border: 'rgba(15,23,42,0.08)',
    particle: 'dots',
  },
  christmas: {
    id: 'christmas',
    label: 'คริสต์มาส',
    bg: 'linear-gradient(180deg,#dde9f3 0%,#edf3f7 42%,#fbf7f0 100%)',
    glowA: 'rgba(192,38,45,0.12)',
    glowB: 'rgba(31,122,77,0.12)',
    accent: '#c0262d',
    accent2: '#1f7a4d',
    text: '#14202b',
    muted: '#5b6b78',
    surface: 'rgba(255,255,255,0.82)',
    border: 'rgba(20,32,43,0.08)',
    particle: 'snow',
    greeting: 'Merry Christmas',
  },
  newyear: {
    id: 'newyear',
    label: 'ปีใหม่',
    bg: 'linear-gradient(165deg,#fff7e6 0%,#fdf2f8 52%,#eef1ff 100%)',
    glowA: 'rgba(217,160,23,0.20)',
    glowB: 'rgba(124,58,237,0.12)',
    accent: '#b7791f',
    accent2: '#7c3aed',
    text: '#1c1917',
    muted: '#6b6259',
    surface: 'rgba(255,255,255,0.82)',
    border: 'rgba(28,25,23,0.08)',
    particle: 'confetti',
    greeting: 'สวัสดีปีใหม่',
  },
  cny: {
    id: 'cny',
    label: 'ตรุษจีน',
    bg: 'linear-gradient(170deg,#fff3ea 0%,#fffaf2 58%,#fdeceb 100%)',
    glowA: 'rgba(200,16,46,0.13)',
    glowB: 'rgba(212,160,23,0.16)',
    accent: '#c8102e',
    accent2: '#c9971c',
    text: '#2a1210',
    muted: '#7a5a52',
    surface: 'rgba(255,255,255,0.84)',
    border: 'rgba(42,18,16,0.08)',
    particle: 'petals',
    greeting: 'ซินเจียยู่อี่ ซินนี้ฮวดไช้',
  },
  valentine: {
    id: 'valentine',
    label: 'วาเลนไทน์',
    bg: 'linear-gradient(165deg,#fff0f4 0%,#fdf6fb 55%,#f4efff 100%)',
    glowA: 'rgba(225,29,72,0.13)',
    glowB: 'rgba(168,85,247,0.12)',
    accent: '#e11d48',
    accent2: '#a855f7',
    text: '#2b1020',
    muted: '#7b5a6b',
    surface: 'rgba(255,255,255,0.84)',
    border: 'rgba(43,16,32,0.08)',
    particle: 'hearts',
    greeting: 'Happy Valentine’s Day',
  },
  songkran: {
    id: 'songkran',
    label: 'สงกรานต์',
    bg: 'linear-gradient(170deg,#e3f6fb 0%,#f1fbff 50%,#fff8e8 100%)',
    glowA: 'rgba(2,132,199,0.15)',
    glowB: 'rgba(245,158,11,0.13)',
    accent: '#0284c7',
    accent2: '#f59e0b',
    text: '#0b2533',
    muted: '#557083',
    surface: 'rgba(255,255,255,0.82)',
    border: 'rgba(11,37,51,0.08)',
    particle: 'drops',
    greeting: 'สุขสันต์วันสงกรานต์',
  },
  loykrathong: {
    id: 'loykrathong',
    label: 'ลอยกระทง',
    bg: 'linear-gradient(180deg,#e7e5fa 0%,#f2eefb 46%,#e2f0f6 100%)',
    glowA: 'rgba(109,40,217,0.13)',
    glowB: 'rgba(245,158,11,0.16)',
    accent: '#6d28d9',
    accent2: '#d97706',
    text: '#1d1638',
    muted: '#655e80',
    surface: 'rgba(255,255,255,0.80)',
    border: 'rgba(29,22,56,0.08)',
    particle: 'lanterns',
    greeting: 'สุขสันต์วันลอยกระทง',
  },
};

export const KIOSK_THEME_ORDER: KioskThemeId[] = ['classic', 'christmas', 'newyear', 'cny', 'valentine', 'songkran', 'loykrathong'];

/** วันตรุษจีน / ลอยกระทง (ปฏิทินจันทรคติ — ใส่ล่วงหน้าไว้) */
const CNY: Record<number, string> = { 2026: '02-17', 2027: '02-06', 2028: '01-26', 2029: '02-13', 2030: '02-03', 2031: '01-23' };
const LOY: Record<number, string> = { 2026: '11-24', 2027: '11-13', 2028: '11-01', 2029: '11-20', 2030: '11-09', 2031: '10-29' };

const dayDiff = (a: Date, b: Date) => Math.round((a.getTime() - b.getTime()) / 86_400_000);
const at = (y: number, md: string) => new Date(`${y}-${md}T00:00:00+07:00`);

/** ธีมตามเทศกาลของวันที่ (เวลาไทย) */
export function seasonalTheme(now: Date = new Date()): KioskThemeId {
  const th = new Date(now.getTime() + 7 * 3600_000);
  const y = th.getUTCFullYear();
  const m = th.getUTCMonth() + 1;
  const d = th.getUTCDate();
  const today = at(y, `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`);

  if ((m === 12 && d >= 27) || (m === 1 && d <= 10)) return 'newyear';
  if (m === 12 && d <= 26) return 'christmas';
  if (m === 2 && d >= 12 && d <= 14) return 'valentine';
  if (CNY[y]) {
    const diff = dayDiff(today, at(y, CNY[y]));
    if (diff >= -7 && diff <= 7) return 'cny';
  }
  if (m === 4 && d <= 20) return 'songkran';
  if (LOY[y]) {
    const diff = dayDiff(today, at(y, LOY[y]));
    if (diff >= -10 && diff <= 3) return 'loykrathong';
  }
  return 'classic';
}

export function resolveKioskTheme(choice: KioskThemeChoice, now?: Date): KioskTheme {
  return KIOSK_THEMES[choice === 'auto' ? seasonalTheme(now) : choice] ?? KIOSK_THEMES.classic;
}

const STORE_KEY = 'scc:kiosk-theme';

export function readThemeChoice(): KioskThemeChoice {
  try {
    const v = localStorage.getItem(STORE_KEY);
    if (v === 'auto' || (v && v in KIOSK_THEMES)) return v as KioskThemeChoice;
  } catch {
    /* โหมดส่วนตัว */
  }
  return 'auto';
}

export function saveThemeChoice(v: KioskThemeChoice) {
  try {
    localStorage.setItem(STORE_KEY, v);
  } catch {
    /* ไม่เป็นไร */
  }
}
