/** ดีไซน์บัตรเข้างาน — ใช้ร่วมกันทั้งหน้าออกแบบ (แอดมิน) และหน้าผู้เข้าร่วม */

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
  footerNote: string;
  requireApproved: boolean;
};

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
  footerNote: 'แสดงบัตรนี้ที่จุดลงทะเบียนหน้างาน',
  requireApproved: false,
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
    footerNote: str(d.footerNote, 80, DEFAULT_CARD_DESIGN.footerNote),
    requireApproved: d.requireApproved === true,
  };
}

export type CardHolder = {
  name: string;
  nickname: string | null;
  studentId: string | null;
  role: 'participant' | 'junior' | 'senior';
  pairLabel: string | null;
  verifyUrl: string;
  serial: string;
};

export const ROLE_LABEL: Record<CardHolder['role'], string> = {
  participant: 'ผู้เข้าร่วม',
  junior: 'น้องใหม่',
  senior: 'รุ่นพี่',
};
