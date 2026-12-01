/** โทนสีของฟอร์มสมัคร (ใช้ได้ทั้งฝั่งผู้สมัครและแอดมิน — ไม่มีโค้ดฝั่งเซิร์ฟเวอร์) */
import type { CSSProperties } from 'react';

export const ACCENT_OPTIONS = ['blue', 'teal', 'violet', 'rose', 'amber', 'emerald'] as const;
export type AccentName = (typeof ACCENT_OPTIONS)[number];

export const ACCENT_PALETTE: Record<AccentName, { label: string; a: string; b: string; c: string }> = {
  blue: { label: 'ฟ้าวิทย์', a: '#0a6bcf', b: '#06b6d4', c: '#6366f1' },
  teal: { label: 'เขียวน้ำทะเล', a: '#0d9488', b: '#06b6d4', c: '#22c55e' },
  violet: { label: 'ม่วง', a: '#7c3aed', b: '#c026d3', c: '#6366f1' },
  rose: { label: 'ชมพูกุหลาบ', a: '#e11d48', b: '#f97316', c: '#db2777' },
  amber: { label: 'ส้มอำพัน', a: '#d97706', b: '#f59e0b', c: '#ef4444' },
  emerald: { label: 'มรกต', a: '#059669', b: '#10b981', c: '#84cc16' },
};

export const accentOf = (v: unknown): AccentName =>
  (ACCENT_OPTIONS as readonly string[]).includes(v as string) ? (v as AccentName) : 'blue';

/** ตัวแปร CSS ของโทนสี — ใช้คู่กับคลาส .signup-accent ใน globals.css (ปรับเองตามโหมดสว่าง/มืด) */
export const accentVars = (accent: unknown): CSSProperties => {
  const p = ACCENT_PALETTE[accentOf(accent)];
  return { '--acc-a': p.a, '--acc-b': p.b, '--acc-c': p.c } as CSSProperties;
};
