/**
 * ตัวช่วยแยก/ตรวจข้อมูลรายชื่อนักศึกษา (ใช้ได้ทั้งฝั่งหน้าจอและเซิร์ฟเวอร์)
 */
import { NAME_TITLE_OPTIONS } from '@/utils/validation';

export const STUDENT_ID_RE = /^\d{8,12}$/;

const TITLE_MAP: [RegExp, string][] = [
  [/^(นางสาว|น\.ส\.|นส\.?)\s*/, 'นางสาว'],
  [/^(นาย)\s*/, 'นาย'],
  [/^(นาง)\s*/, 'นาง'],
  [/^(เด็กชาย|ด\.ช\.)\s*/, 'เด็กชาย'],
  [/^(เด็กหญิง|ด\.ญ\.)\s*/, 'เด็กหญิง'],
];

/** "นาย กรภัทร์ รัตนแก้วมณี" / "น.ส.กวินทิพย์ ใจสบาย" → { title, firstName, lastName } */
export function parseThaiName(raw: string): { title: string | null; firstName: string; lastName: string } {
  let s = String(raw || '').replace(/\s+/g, ' ').trim();
  let title: string | null = null;
  for (const [re, t] of TITLE_MAP) {
    if (re.test(s)) {
      title = t;
      s = s.replace(re, '').trim();
      break;
    }
  }
  const [firstName = '', ...rest] = s.split(' ');
  return { title, firstName, lastName: rest.join(' ') };
}

export const normalizeTitle = (t: unknown): string | null => {
  const s = String(t ?? '').trim();
  if (!s) return null;
  const parsed = parseThaiName(`${s} x`).title;
  const v = parsed ?? s;
  return (NAME_TITLE_OPTIONS as readonly string[]).includes(v) ? v : null;
};

export const cohortOf = (studentId: string) => Number(studentId.slice(0, 2));

export type RosterInput = { studentId: string; title: string | null; firstName: string; lastName: string };

/**
 * แยกข้อความที่วางมาหลายบรรทัด เช่น คัดลอกจาก Excel:
 *   6910210999 นายสมชาย ใจดี
 *   6910210998<TAB>น.ส. สมหญิง<TAB>รักเรียน
 *   1  6910210997  นาย สมปอง ดีงาม      (มีลำดับนำหน้าได้)
 */
export function parseRosterLines(text: string): { rows: RosterInput[]; errors: { line: number; text: string; reason: string }[] } {
  const rows: RosterInput[] = [];
  const errors: { line: number; text: string; reason: string }[] = [];
  const seen = new Set<string>();
  String(text || '')
    .split(/\r?\n/)
    .forEach((raw, i) => {
      const line = raw.replace(/\t/g, ' ').replace(/\s+/g, ' ').trim();
      if (!line) return;
      const idMatch = line.match(/\b(\d{8,12})\b/);
      if (!idMatch) {
        errors.push({ line: i + 1, text: raw, reason: 'ไม่พบรหัสนักศึกษา (ตัวเลข 8–12 หลัก)' });
        return;
      }
      const studentId = idMatch[1];
      const namePart = line.slice((idMatch.index ?? 0) + studentId.length).trim();
      const { title, firstName, lastName } = parseThaiName(namePart);
      if (!firstName) {
        errors.push({ line: i + 1, text: raw, reason: 'ไม่มีชื่อ' });
        return;
      }
      if (seen.has(studentId)) {
        errors.push({ line: i + 1, text: raw, reason: 'รหัสซ้ำในข้อความที่วาง' });
        return;
      }
      seen.add(studentId);
      rows.push({ studentId, title, firstName, lastName });
    });
  return { rows, errors };
}
