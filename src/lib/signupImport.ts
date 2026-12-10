/**
 * ตัวช่วยแปลงข้อมูลผู้สมัครกิจกรรมรับน้อง / ฟอร์มสมัครงาน จาก CSV, TSV (วางจาก Excel/Sheets) หรือตาราง 2 มิติ
 * ฟังก์ชันบริสุทธิ์ — ใช้ร่วมกันได้ทั้งฝั่งหน้าจอและเซิร์ฟเวอร์
 */
import type { SurveyAnswerValue, SurveyQuestion } from './surveyModel.ts';

const STUDENT_ID_RE = /^\d{8,12}$/;

const TITLE_MAP: [RegExp, string][] = [
  [/^(นางสาว|น\.ส\.|นส\.?)\s*/, 'นางสาว'],
  [/^(นาย)\s*/, 'นาย'],
  [/^(นาง)\s*/, 'นาง'],
  [/^(เด็กชาย|ด\.ช\.)\s*/, 'เด็กชาย'],
  [/^(เด็กหญิง|ด\.ญ\.)\s*/, 'เด็กหญิง'],
];

function parseThaiName(raw: string): { title: string | null; firstName: string; lastName: string } {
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

export interface ParsedSignupImportRow {
  rowNumber: number;
  studentId: string;
  title: string;
  firstName: string;
  lastName: string;
  email: string;
  attending: boolean;
  checkedIn: boolean;
  status?: 'submitted' | 'approved' | 'rejected';
  adminNote: string;
  answers: Record<string, SurveyAnswerValue>;
  otherAnswers: Record<string, string>;
}

export interface SignupImportError {
  rowNumber: number;
  raw: string;
  reason: string;
}

/** แยก CSV/TSV อย่างถูกต้องตามมาตรฐาน RFC 4180 (รองรับเครื่องหมายคำพูดและลูกน้ำข้างใน) */
export function parseDelimitedTable(text: string): string[][] {
  const clean = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!clean.trim()) return [];

  // ตรวจจับตัวคั่นหลักจากบรรทัดแรกที่ไม่ว่าง (Tab vs Comma)
  const firstNonEmpty = clean.split('\n').find((l) => l.trim().length > 0) || '';
  const tabCount = (firstNonEmpty.match(/\t/g) || []).length;
  const commaCount = (firstNonEmpty.match(/,/g) || []).length;
  const delim = tabCount > 0 && tabCount >= commaCount ? '\t' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"' && cell.length === 0) {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c !== '')) rows.push(row);

  return rows;
}

const normHeader = (s: string) =>
  String(s || '')
    .toLowerCase()
    .replace(/[\s_\-.:/()]+/g, '')
    .trim();

type CoreColumn =
  | 'studentId'
  | 'title'
  | 'firstName'
  | 'lastName'
  | 'fullName'
  | 'email'
  | 'attending'
  | 'checkedIn'
  | 'status'
  | 'adminNote';

const HEADER_ALIASES: Record<CoreColumn, string[]> = {
  studentId: ['studentid', 'รหัสนักศึกษา', 'รหัสนศ', 'รหัส', 'id', 'sid'],
  title: ['title', 'nametitle', 'คำนำหน้า', 'คำนำหน้าชื่อ'],
  firstName: ['firstname', 'fname', 'ชื่อ', 'ชื่อจริง'],
  lastName: ['lastname', 'lname', 'นามสกุล', 'สกุล'],
  fullName: ['fullname', 'name', 'ชื่อนามสกุล', 'ชื่อสกุล', 'ชื่อเต็ม'],
  email: ['email', 'mail', 'อีเมล', 'เมล'],
  attending: ['attending', 'rsvp', 'เข้าร่วม', 'สถานะเข้าร่วม'],
  checkedIn: ['checkedin', 'checkin', 'เช็กอิน', 'เช็คอิน'],
  status: ['status', 'สถานะ', 'สถานะใบสมัคร'],
  adminNote: ['adminnote', 'note', 'remark', 'หมายเหตุ', 'หมายเหตุแอดมิน'],
};

function matchCoreColumn(header: string): CoreColumn | null {
  const n = normHeader(header);
  if (!n) return null;
  for (const [key, aliases] of Object.entries(HEADER_ALIASES) as Array<[CoreColumn, string[]]>) {
    if (aliases.some((a) => n === a)) return key;
  }
  return null;
}

function parseBoolLoose(val: string, defaultVal: boolean): boolean {
  const s = val.trim().toLowerCase();
  if (!s) return defaultVal;
  if (['0', 'false', 'no', 'n', 'ไม่', 'ไม่เข้าร่วม', 'ไม่มา', 'ปฏิเสธ', 'ยังไม่เช็กอิน'].includes(s)) {
    return false;
  }
  if (['1', 'true', 'yes', 'y', 'ใช่', 'เข้าร่วม', 'มา', 'เช็กอิน', 'เช็กอินแล้ว', 'เช็คอินแล้ว'].includes(s)) {
    return true;
  }
  return defaultVal;
}

function parseStatusLoose(val: string): 'submitted' | 'approved' | 'rejected' | undefined {
  const s = val.trim().toLowerCase();
  if (!s) return undefined;
  if (['approved', 'อนุมัติ', 'อนุมัติแล้ว', 'ผ่าน'].includes(s)) return 'approved';
  if (['rejected', 'ไม่ผ่าน', 'ปฏิเสธ'].includes(s)) return 'rejected';
  if (['submitted', 'รอตรวจ', 'ส่งแล้ว', 'ส่งใบสมัคร'].includes(s)) return 'submitted';
  return undefined;
}

/**
 * แปลงตาราง 2 มิติ (จาก Excel หรือ CSV/TSV) เป็นรายการผู้สมัครพร้อมคำตอบตามคำถามของฟอร์ม
 */
export function parseSignupRowsFromMatrix(
  matrix: unknown[][],
  questions: Pick<SurveyQuestion, 'id' | 'question' | 'type'>[] = []
): { rows: ParsedSignupImportRow[]; errors: SignupImportError[]; hasHeader: boolean } {
  const cleanMatrix = (matrix || [])
    .map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? '').trim()) : []))
    .filter((r) => r.some((c) => c !== ''));

  if (cleanMatrix.length === 0) {
    return { rows: [], errors: [], hasHeader: false };
  }

  // สร้างแผนที่หัวคอลัมน์ → CoreColumn หรือ questionId
  const firstRow = cleanMatrix[0];
  const qByNorm = new Map<string, Pick<SurveyQuestion, 'id' | 'question' | 'type'>>();
  for (const q of questions) {
    qByNorm.set(normHeader(q.id), q);
    qByNorm.set(normHeader(q.question), q);
  }

  const colMap: Array<{ kind: 'core'; field: CoreColumn } | { kind: 'question'; q: Pick<SurveyQuestion, 'id' | 'question' | 'type'> } | null> =
    firstRow.map((h) => {
      const core = matchCoreColumn(h);
      if (core) return { kind: 'core', field: core };
      const q = qByNorm.get(normHeader(h));
      if (q) return { kind: 'question', q };
      return null;
    });

  const matchedHeaderCount = colMap.filter(Boolean).length;
  const hasHeader = matchedHeaderCount > 0;
  const dataRows = hasHeader ? cleanMatrix.slice(1) : cleanMatrix;
  const startRowNum = hasHeader ? 2 : 1;

  const rows: ParsedSignupImportRow[] = [];
  const errors: SignupImportError[] = [];
  const seenKeys = new Set<string>();

  dataRows.forEach((cells, idx) => {
    const rowNumber = startRowNum + idx;
    const rawLine = cells.join(' | ');

    let studentId = '';
    let title = '';
    let firstName = '';
    let lastName = '';
    let fullName = '';
    let email = '';
    let attending = true;
    let checkedIn = false;
    let status: 'submitted' | 'approved' | 'rejected' | undefined;
    let adminNote = '';
    const answers: Record<string, SurveyAnswerValue> = {};
    const otherAnswers: Record<string, string> = {};

    if (hasHeader) {
      cells.forEach((val, ci) => {
        const target = colMap[ci];
        if (!target || !val) return;
        if (target.kind === 'core') {
          switch (target.field) {
            case 'studentId':
              studentId = val.replace(/\s+/g, '');
              break;
            case 'title':
              title = val;
              break;
            case 'firstName':
              firstName = val;
              break;
            case 'lastName':
              lastName = val;
              break;
            case 'fullName':
              fullName = val;
              break;
            case 'email':
              email = val.toLowerCase();
              break;
            case 'attending':
              attending = parseBoolLoose(val, true);
              break;
            case 'checkedIn':
              checkedIn = parseBoolLoose(val, false);
              break;
            case 'status':
              status = parseStatusLoose(val);
              break;
            case 'adminNote':
              adminNote = val;
              break;
          }
        } else {
          if (target.q.type === 'multiple_select') {
            const parts = val
              .split(/[,;|]/)
              .map((x) => x.trim())
              .filter(Boolean);
            if (parts.length > 0) answers[target.q.id] = parts;
          } else {
            answers[target.q.id] = val;
          }
        }
      });

      if (!firstName && fullName) {
        const parsed = parseThaiName(fullName);
        if (!title && parsed.title) title = parsed.title;
        firstName = parsed.firstName;
        if (!lastName) lastName = parsed.lastName;
      } else if (firstName && !lastName && !title) {
        // กรณีกรอก "นายสมชาย ใจดี" ลงในช่อง "ชื่อ"
        const parsed = parseThaiName(firstName);
        if (parsed.title || parsed.lastName) {
          title = parsed.title || '';
          firstName = parsed.firstName;
          lastName = parsed.lastName;
        }
      }
    } else {
      // โหมดไม่มีหัวคอลัมน์: รองรับข้อความวางจาก Excel เช่น "6910210001 | นายสมชาย ใจดี" หรือ "6910210001 นายสมชาย ใจดี"
      const joined = cells.join(' ').replace(/\s+/g, ' ').trim();
      const idMatch = joined.match(/\b(\d{8,12})\b/);
      if (idMatch) {
        studentId = idMatch[1];
        const afterId = joined.slice((idMatch.index ?? 0) + studentId.length).trim();
        // แยกอีเมลถ้ามีอยู่ในบรรทัด
        const mailMatch = afterId.match(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i);
        if (mailMatch) {
          email = mailMatch[0].toLowerCase();
        }
        const nameOnly = afterId.replace(mailMatch?.[0] ?? '', '').trim();
        const parsed = parseThaiName(nameOnly);
        title = parsed.title || '';
        firstName = parsed.firstName;
        lastName = parsed.lastName;
      } else if (cells.length >= 2) {
        const parsed = parseThaiName(cells[0]);
        title = parsed.title || '';
        firstName = parsed.firstName;
        lastName = parsed.lastName || cells[1];
      } else {
        const parsed = parseThaiName(joined);
        title = parsed.title || '';
        firstName = parsed.firstName;
        lastName = parsed.lastName;
      }
    }

    // เติมอีเมล PSU อัตโนมัติถ้ามีรหัสนักศึกษา 8-12 หลักแต่ไม่ได้กรอกอีเมล
    if (!email && STUDENT_ID_RE.test(studentId)) {
      email = `${studentId}@psu.ac.th`;
    }

    if (!firstName && !studentId) {
      errors.push({ rowNumber, raw: rawLine, reason: 'ไม่พบชื่อหรือรหัสนักศึกษา' });
      return;
    }
    if (!firstName) {
      errors.push({ rowNumber, raw: rawLine, reason: 'กรุณาระบุชื่อผู้สมัคร' });
      return;
    }

    const dedupeKey = studentId
      ? `sid:${studentId}`
      : email
        ? `mail:${email}`
        : `name:${firstName.toLowerCase()}|${lastName.toLowerCase()}`;
    if (seenKeys.has(dedupeKey)) {
      errors.push({ rowNumber, raw: rawLine, reason: 'ข้อมูลซ้ำกับแถวก่อนหน้าในไฟล์' });
      return;
    }
    seenKeys.add(dedupeKey);

    rows.push({
      rowNumber,
      studentId,
      title,
      firstName,
      lastName,
      email,
      attending,
      checkedIn,
      status,
      adminNote,
      answers,
      otherAnswers,
    });
  });

  return { rows, errors, hasHeader };
}

export function parseSignupText(
  text: string,
  questions: Pick<SurveyQuestion, 'id' | 'question' | 'type'>[] = []
) {
  const matrix = parseDelimitedTable(text);
  return parseSignupRowsFromMatrix(matrix, questions);
}

export function buildSignupImportTemplateHeaders(
  questions: Pick<SurveyQuestion, 'id' | 'question'>[] = []
): string[] {
  return [
    'รหัสนักศึกษา',
    'คำนำหน้า',
    'ชื่อ',
    'นามสกุล',
    'อีเมล',
    ...questions.map((q) => q.question.trim() || q.id),
    'หมายเหตุ',
  ];
}
