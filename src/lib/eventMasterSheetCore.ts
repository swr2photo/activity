/**
 * ตัวสร้างโครงสร้าง "ชีตรวม" (Master Workbook) สำหรับส่งออกและซิงก์ Google Sheets / Excel
 * ฟังก์ชันบริสุทธิ์ — ใช้ร่วมกันได้ทั้งฝั่งเซิร์ฟเวอร์ หน้าแอดมิน และ unit tests
 */
import { guessNicknameQuestionId, type CardContact } from './eventCardDesign.ts';
import {
  canStudentSubmitClues,
  extractPersonExtras,
  pairLabels,
  type ClueWindow,
  type PairKind,
} from './signupBuddy.ts';
import { formatAnswerForDisplay, type SurveyAnswerValue, type SurveyQuestion } from './surveyModel.ts';

export type MasterSheetTab = {
  /** ชื่อแท็บใน Google Sheets (<= 31 ตัวอักษร เพื่อให้รองรับ Excel ด้วย) */
  name: string;
  /** แถวหัวเรื่องบรรทัดที่ 1 (เช่น "รวมทุกชั้นปี · 214 คน") */
  banner: string;
  /** สีแถบหัวตาราง (HEX เช่น #156082) */
  accentHex: string;
  /** หัวคอลัมน์ (แถวที่ 2) */
  headers: string[];
  /** ข้อมูลแต่ละแถว (ตั้งแต่แถวที่ 3 เป็นต้นไป) */
  rows: string[][];
};

export type MasterWorkbook = {
  eventKey: string;
  title: string;
  generatedAt: string;
  pairKind: PairKind;
  summary: {
    forms: number;
    total: number;
    attending: number;
    declined: number;
    checkedIn: number;
    pairs: number;
    unmatchedJuniors: number;
    cluesFilled: number;
  };
  sheets: MasterSheetTab[];
};

export type MasterFormInput = {
  id: string;
  slug: string;
  title: string;
  role: 'participant' | 'junior' | 'senior';
  rsvpEnabled: boolean;
  clueQuestionIds: string[];
  clueWindow: ClueWindow;
  questions: SurveyQuestion[];
};

export type MasterAppInput = {
  id: number;
  formId: string;
  studentId: string | null;
  email: string | null;
  title: string | null;
  firstName: string | null;
  lastName: string | null;
  answers: Record<string, SurveyAnswerValue>;
  otherAnswers: Record<string, string>;
  status: 'submitted' | 'approved' | 'rejected' | 'cancelled';
  attending: boolean;
  checkedInAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type MasterPairInput = {
  juniorAppId: number;
  seniorAppId: number;
  published: boolean;
  strategy: string;
};

export type BuildMasterWorkbookInput = {
  eventKey: string;
  title?: string;
  pairKind: PairKind;
  forms: MasterFormInput[];
  applications: MasterAppInput[];
  pairs: MasterPairInput[];
  /** สาขาของพี่ (รหัสนักศึกษา → สาขา เช่น ICT) — มีค่า = เพิ่มคอลัมน์ "สาขา" ท้ายแท็บผลจับคู่และคำใบ้ */
  seniorTracks?: Record<string, string>;
  includeCancelled?: boolean;
  now?: Date;
  formatTime?: (iso: string | null) => string;
};

const STATUS_TH: Record<string, string> = {
  submitted: 'รอตรวจ',
  approved: 'อนุมัติ',
  rejected: 'ไม่ผ่าน',
  cancelled: 'ยกเลิก',
};

const ROLE_TH = (role: MasterFormInput['role'], pairKind: PairKind) => {
  const labels = pairLabels(pairKind);
  if (role === 'junior') return labels.junior;
  if (role === 'senior') return labels.senior;
  return 'ผู้เข้าร่วม';
};

/** ดึง Spreadsheet ID จาก URL เต็มของ Google Sheets หรือ ID ตรง ๆ */
export function extractSpreadsheetId(raw: string | null | undefined): string | null {
  const s = (raw ?? '').trim();
  if (!s) return null;
  const urlMatch = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]{20,80})/);
  if (urlMatch) return urlMatch[1];
  if (/^[a-zA-Z0-9-_]{20,80}$/.test(s)) return s;
  return null;
}

/** รุ่นปี 1 ของปีการศึกษาปัจจุบัน (2 หลักท้ายของ พ.ศ., เปลี่ยนรอบราวเดือนมิถุนายน) */
export function firstYearCohortAt(now = new Date()): number {
  const be = now.getFullYear() + 543;
  return (now.getMonth() >= 5 ? be : be - 1) % 100;
}

/** แปลงรหัสนักศึกษา → รุ่น 2 หลัก เช่น "6810210001" → "68" */
export function cohortFromStudentId(studentId: string | null | undefined): string {
  const s = (studentId ?? '').trim();
  return /^\d{2}/.test(s) ? s.slice(0, 2) : '';
}

/** แปลงรุ่น 2 หลัก → เลขชั้นปี (1..8) หรือ null */
export function cohortToYearNumber(cohort: string, now = new Date()): number | null {
  if (!/^\d{2}$/.test(cohort)) return null;
  const y = firstYearCohortAt(now) - Number(cohort) + 1;
  return y >= 1 && y <= 8 ? y : null;
}

/** แปลงรุ่น → ข้อความชั้นปี เช่น "ปี 1", "ปี 2", "รุ่น 65" */
export function cohortToYearLabel(cohort: string, now = new Date()): string {
  if (!cohort) return 'ไม่ระบุ';
  const y = cohortToYearNumber(cohort, now);
  return y != null ? `ปี ${y}` : `รุ่น ${cohort}`;
}

/** ตรวจว่าชื่อแท็บเป็นแท็บที่ระบบชีตรวมสร้างขึ้นเองหรือไม่ (ใช้ลบแท็บเก่าที่ไม่มีข้อมูลแล้วโดยไม่แตะแท็บที่ทีมงานสร้างเพิ่มเอง) */
const MANAGED_TAB_RE =
  /^(สรุปภาพรวม|รวมทุกชั้นปี|ปี \d+ เข้าร่วม|รุ่น \d+ เข้าร่วม|เข้าร่วม \(ไม่ระบุชั้นปี\)|ไม่เข้าร่วม|สุ่มสาย(?:รหัส|ฉลาก)|รอสุ่มจับคู่|คำใบ้(?:พี่รหัส|พี่ฉลาก)|คำตอบ-.+)(?: \(\d+\))?$/;

export function isManagedMasterTabName(name: string): boolean {
  return MANAGED_TAB_RE.test(name.trim());
}

/** หาคำถามคำใบ้ที่มีผลจริงของฟอร์มรุ่นพี่ (หากยังไม่ได้ติ๊ก clueQuestionIds จะตรวจจาก section "clues" หรือชื่อคำถามที่มีคำว่า "คำใบ้") */
export function resolveEffectiveClueQuestionIds(form: Pick<MasterFormInput, 'role' | 'clueQuestionIds' | 'questions'>): string[] {
  if (form.clueQuestionIds.length > 0) return form.clueQuestionIds;
  if (form.role !== 'senior') return [];
  return form.questions
    .filter((q) => q.sectionId === 'clues' || /คำใบ้|\bclue\b/i.test(q.question))
    .map((q) => q.id);
}

/** ทำความสะอาดชื่อแท็บให้ใช้ได้ทั้ง Google Sheets และ Excel (<= 31 ตัวอักษร, ไม่มีอักขระต้องห้าม) */
export function sanitizeTabName(name: string, used: Set<string>): string {
  const cleaned = name
    .replace(/[\\/?*[\]:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 31) || 'Sheet';
  if (!used.has(cleaned)) {
    used.add(cleaned);
    return cleaned;
  }
  for (let i = 2; i < 100; i++) {
    const suffix = ` (${i})`;
    const cand = `${cleaned.slice(0, 31 - suffix.length)}${suffix}`;
    if (!used.has(cand)) {
      used.add(cand);
      return cand;
    }
  }
  return cleaned;
}

const fullName = (t: string | null, f: string | null, l: string | null) =>
  `${t ?? ''}${f ?? ''} ${l ?? ''}`.trim();

const formatContacts = (contacts: CardContact[]) =>
  contacts.map((c) => (c.label ? `${c.label}: ${c.value}` : c.value)).join(' | ');

const defaultFormatTime = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('th-TH', {
      timeZone: 'Asia/Bangkok',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d);
  } catch {
    return d.toISOString();
  }
};

/**
 * สร้างโครงสร้าง "ชีตรวม" ครบทุกแท็บของงาน:
 * 1) สรุปภาพรวม
 * 2) รวมทุกชั้นปี
 * 3) แยกแท็บตามชั้นปีที่เข้าร่วม (ปี 1 เข้าร่วม, ปี 2 เข้าร่วม, ...)
 * 4) ไม่เข้าร่วม (ถ้ามี)
 * 5) สุ่มสายรหัส / สุ่มสายฉลาก (ถ้ามีฟอร์มน้อง-พี่)
 * 6) รอสุ่มจับคู่ (น้องที่ยังไม่มีพี่ — ถ้ามี)
 * 7) คำใบ้รุ่นพี่ (ถ้าฟอร์มพี่มีคำถามคำใบ้)
 * 8) แท็บคำตอบละเอียดของฟอร์มที่มีคำถามพิเศษนอกเหนือจากชื่อเล่น/ติดต่อ/คำใบ้
 */
export function buildMasterWorkbook(input: BuildMasterWorkbookInput): MasterWorkbook {
  const now = input.now ?? new Date();
  const fmtTime = input.formatTime ?? defaultFormatTime;
  const labels = pairLabels(input.pairKind);
  const formsById = new Map(input.forms.map((f) => [f.id, f]));
  const effectiveCluesByFormId = new Map(
    input.forms.map((f) => [f.id, resolveEffectiveClueQuestionIds(f)])
  );
  const usedTabs = new Set<string>();

  const activeApps = input.applications.filter(
    (a) => input.includeCancelled || a.status !== 'cancelled'
  );

  type EnrichedApp = {
    app: MasterAppInput;
    form: MasterFormInput;
    cohort: string;
    yearNum: number | null;
    yearText: string;
    name: string;
    nickname: string;
    contactsText: string;
    clues: { questionId: string; question: string; answer: string }[];
  };

  const enrichedById = new Map<number, EnrichedApp>();
  const enrichedList: EnrichedApp[] = [];

  for (const app of activeApps) {
    const form = formsById.get(app.formId);
    if (!form) continue;
    const cohort = cohortFromStudentId(app.studentId);
    const yearNum = cohortToYearNumber(cohort, now);
    const yearText = cohortToYearLabel(cohort, now);
    const clueIds = effectiveCluesByFormId.get(form.id) ?? [];
    const extras = extractPersonExtras(
      form.questions,
      app.answers || {},
      app.otherAnswers || {},
      clueIds
    );
    const clueQs = form.questions.filter((q) => clueIds.includes(q.id));
    const clues = clueQs.map((q) => ({
      questionId: q.id,
      question: q.question,
      answer: formatAnswerForDisplay(q, app.answers?.[q.id], app.otherAnswers?.[q.id]),
    }));

    const item: EnrichedApp = {
      app,
      form,
      cohort,
      yearNum,
      yearText,
      name: `${app.firstName ?? ''} ${app.lastName ?? ''}`.trim(),
      nickname: extras.nickname ?? '',
      contactsText: formatContacts(extras.contacts),
      clues,
    };
    enrichedById.set(app.id, item);
    enrichedList.push(item);
  }

  // เรียงตามชั้นปี (ปี 1 → ปี 2 → ปี 3 → ปี 4 → อื่น ๆ) แล้วเรียงตามรหัสนักศึกษา
  enrichedList.sort((a, b) => {
    const ya = a.yearNum ?? 99;
    const yb = b.yearNum ?? 99;
    if (ya !== yb) return ya - yb;
    const sa = a.app.studentId ?? '9999999999';
    const sb = b.app.studentId ?? '9999999999';
    if (sa !== sb) return sa.localeCompare(sb);
    return a.app.id - b.app.id;
  });

  // แผนที่ผลจับคู่สำหรับแสดงในคอลัมน์สายรหัส/คู่
  const pairTextByAppId = new Map<number, string[]>();
  const matchedJuniorIds = new Set<number>();
  for (const p of input.pairs) {
    const j = enrichedById.get(p.juniorAppId);
    const s = enrichedById.get(p.seniorAppId);
    if (!j || !s) continue;
    matchedJuniorIds.add(p.juniorAppId);
    const sLabel = `${s.name}${s.nickname ? ` (${s.nickname})` : ''}`.trim();
    const jLabel = `${j.name}${j.nickname ? ` (${j.nickname})` : ''}`.trim();
    pairTextByAppId.set(p.juniorAppId, [sLabel]);
    pairTextByAppId.set(p.seniorAppId, [...(pairTextByAppId.get(p.seniorAppId) ?? []), jLabel]);
  }

  const hasPairForms = input.forms.some((f) => f.role === 'junior' || f.role === 'senior');
  const attendingList = enrichedList.filter(
    (e) => e.app.attending && e.app.status !== 'rejected' && e.app.status !== 'cancelled'
  );
  const declinedList = enrichedList.filter(
    (e) => !e.app.attending && e.app.status !== 'cancelled'
  );
  const checkedInCount = attendingList.filter((e) => Boolean(e.app.checkedInAt)).length;

  const unmatchedJuniors = attendingList.filter(
    (e) => e.form.role === 'junior' && !matchedJuniorIds.has(e.app.id)
  );

  // เตรียมรายการคำใบ้รุ่นพี่
  const seniorFormsWithClues = input.forms.filter(
    (f) => f.role === 'senior' && (effectiveCluesByFormId.get(f.id)?.length ?? 0) > 0
  );
  const allClueQuestions: { id: string; question: string }[] = [];
  const seenClueQIds = new Set<string>();
  for (const sf of seniorFormsWithClues) {
    for (const qId of effectiveCluesByFormId.get(sf.id) ?? []) {
      if (seenClueQIds.has(qId)) continue;
      const q = sf.questions.find((x) => x.id === qId);
      if (q) {
        seenClueQIds.add(qId);
        allClueQuestions.push({ id: q.id, question: q.question });
      }
    }
  }
  const clueCandidates = attendingList.filter((e) => {
    const cIds = effectiveCluesByFormId.get(e.form.id) ?? [];
    if (e.form.role !== 'senior' || cIds.length === 0) return false;
    const hasAnswer = e.clues.some((c) => Boolean(c.answer));
    return hasAnswer || canStudentSubmitClues(e.form.clueWindow, e.app.studentId);
  });
  const cluesFilled = clueCandidates.filter((e) => e.clues.some((c) => Boolean(c.answer))).length;

  const sheets: MasterSheetTab[] = [];

  // ── 1) แท็บสรุปภาพรวม ─────────────────────────────────────────────
  const yearBuckets = new Map<string, { label: string; order: number; total: number; attending: number; declined: number; checkedIn: number }>();
  for (const e of enrichedList) {
    const key = e.yearText;
    let b = yearBuckets.get(key);
    if (!b) {
      b = { label: key, order: e.yearNum ?? 99, total: 0, attending: 0, declined: 0, checkedIn: 0 };
      yearBuckets.set(key, b);
    }
    b.total++;
    if (e.app.attending && e.app.status !== 'rejected' && e.app.status !== 'cancelled') {
      b.attending++;
      if (e.app.checkedInAt) b.checkedIn++;
    } else if (!e.app.attending) {
      b.declined++;
    }
  }
  const sortedBuckets = [...yearBuckets.values()].sort((a, b) => a.order - b.order);

  const summaryRows: string[][] = [
    ['งาน / รหัสงาน', input.title || input.eventKey, `รหัส: ${input.eventKey}`],
    ['อัปเดตข้อมูลล่าสุด', fmtTime(now.toISOString()), 'ซิงก์อัตโนมัติจากระบบ SCC Event'],
    ['จำนวนฟอร์มในงาน', String(input.forms.length), input.forms.map((f) => f.title).join(' / ')],
    ['ผู้ลงทะเบียนทั้งหมด', String(enrichedList.length), `เข้าร่วม ${attendingList.length} · ไม่เข้าร่วม ${declinedList.length}`],
    ['เช็กอินหน้างานแล้ว', String(checkedInCount), attendingList.length ? `${Math.round((checkedInCount / attendingList.length) * 100)}% ของผู้เข้าร่วม` : '-'],
    ...(hasPairForms
      ? [
          [`จับคู่${labels.pair}แล้ว`, String(input.pairs.length), `น้องที่รอสุ่ม ${unmatchedJuniors.length} คน`],
          [`${labels.senior}ที่กรอกคำใบ้แล้ว`, String(cluesFilled), `จาก ${clueCandidates.length} คนที่มีสิทธิ์กรอก`],
        ]
      : []),
    ['', '', ''],
    ['สรุปแยกตามชั้นปี', 'เข้าร่วม / ไม่เข้าร่วม / ทั้งหมด', 'เช็กอินหน้างาน'],
    ...sortedBuckets.map((b) => [
      b.label,
      `เข้าร่วม ${b.attending} · ไม่เข้าร่วม ${b.declined} · รวม ${b.total} คน`,
      `${b.checkedIn} คน`,
    ]),
  ];

  sheets.push({
    name: sanitizeTabName('สรุปภาพรวม', usedTabs),
    banner: `สรุปภาพรวม · ${input.title || input.eventKey} · อัปเดต ${fmtTime(now.toISOString())}`,
    accentHex: '#1E3A8A',
    headers: ['รายการ', 'จำนวน / ค่า', 'รายละเอียดเพิ่มเติม'],
    rows: summaryRows,
  });

  // ── 2) แท็บรวมทุกชั้นปี ───────────────────────────────────────────
  const allHeaders = [
    'ลำดับ',
    'รหัสนักศึกษา',
    'คำนำหน้า',
    'ชื่อ-นามสกุล',
    'ชื่อเล่น',
    'ชั้นปี',
    'บทบาท',
    'การเข้าร่วม',
    'สถานะ',
    'เช็กอินหน้างาน',
    'ช่องทางการติดต่อ',
    ...(hasPairForms ? [labels.pair] : []),
    'ชื่อฟอร์ม',
    'เวลาลงทะเบียน',
  ];
  sheets.push({
    name: sanitizeTabName('รวมทุกชั้นปี', usedTabs),
    banner: `รวมทุกชั้นปี · ${enrichedList.length} คน (เข้าร่วม ${attendingList.length} · ไม่เข้าร่วม ${declinedList.length})`,
    accentHex: '#156082',
    headers: allHeaders,
    rows: enrichedList.map((e, i) => [
      String(i + 1),
      e.app.studentId ?? '',
      e.app.title ?? '',
      e.name,
      e.nickname,
      e.yearText,
      ROLE_TH(e.form.role, input.pairKind),
      e.app.attending ? 'เข้าร่วม' : 'ไม่เข้าร่วม',
      STATUS_TH[e.app.status] ?? e.app.status,
      fmtTime(e.app.checkedInAt),
      e.contactsText,
      ...(hasPairForms ? [(pairTextByAppId.get(e.app.id) ?? []).join(', ')] : []),
      e.form.title,
      fmtTime(e.app.createdAt),
    ]),
  });

  // ── 3) แท็บแยกตามชั้นปีที่เข้าร่วม (ปี 1 เข้าร่วม, ปี 2 เข้าร่วม, ...) ──
  const attendingByYear = new Map<string, { order: number; list: EnrichedApp[] }>();
  for (const e of attendingList) {
    let g = attendingByYear.get(e.yearText);
    if (!g) {
      g = { order: e.yearNum ?? 99, list: [] };
      attendingByYear.set(e.yearText, g);
    }
    g.list.push(e);
  }
  const sortedAttendingGroups = [...attendingByYear.entries()].sort((a, b) => a[1].order - b[1].order);
  for (const [yearText, group] of sortedAttendingGroups) {
    const tabTitle = yearText === 'ไม่ระบุ' ? 'เข้าร่วม (ไม่ระบุชั้นปี)' : `${yearText} เข้าร่วม`;
    sheets.push({
      name: sanitizeTabName(tabTitle, usedTabs),
      banner: `${tabTitle} · ${group.list.length} คน`,
      accentHex: '#0F766E',
      headers: [
        'ลำดับ',
        'รหัสนักศึกษา',
        'คำนำหน้า',
        'ชื่อ-นามสกุล',
        'ชื่อเล่น',
        'ชั้นปี',
        'บทบาท',
        'เช็กอินหน้างาน',
        'ช่องทางการติดต่อ',
        ...(hasPairForms ? [labels.pair] : []),
        'เวลาลงทะเบียน',
      ],
      rows: group.list.map((e, i) => [
        String(i + 1),
        e.app.studentId ?? '',
        e.app.title ?? '',
        e.name,
        e.nickname,
        e.yearText,
        ROLE_TH(e.form.role, input.pairKind),
        fmtTime(e.app.checkedInAt),
        e.contactsText,
        ...(hasPairForms ? [(pairTextByAppId.get(e.app.id) ?? []).join(', ')] : []),
        fmtTime(e.app.createdAt),
      ]),
    });
  }

  // ── 4) แท็บไม่เข้าร่วม (รวมทุกชั้นปีที่แจ้งไม่เข้าร่วม) ─────────────────
  if (declinedList.length > 0) {
    sheets.push({
      name: sanitizeTabName('ไม่เข้าร่วม', usedTabs),
      banner: `รายชื่อผู้แจ้งไม่เข้าร่วม · ${declinedList.length} คน`,
      accentHex: '#475569',
      headers: [
        'ลำดับ',
        'รหัสนักศึกษา',
        'คำนำหน้า',
        'ชื่อ-นามสกุล',
        'ชื่อเล่น',
        'ชั้นปี',
        'บทบาท',
        'ช่องทางการติดต่อ',
        'เวลาลงทะเบียน',
      ],
      rows: declinedList.map((e, i) => [
        String(i + 1),
        e.app.studentId ?? '',
        e.app.title ?? '',
        e.name,
        e.nickname,
        e.yearText,
        ROLE_TH(e.form.role, input.pairKind),
        e.contactsText,
        fmtTime(e.app.createdAt),
      ]),
    });
  }

  const tracks = input.seniorTracks ?? {};
  const hasTracks = Object.keys(tracks).length > 0;
  const trackOf = (studentId: string | null | undefined) => (studentId ? (tracks[studentId] ?? '') : '');

  // ── 5) แท็บผลจับคู่สายรหัส / สายฉลาก ─────────────────────────────────
  if (hasPairForms) {
    const validPairs = input.pairs
      .map((p) => ({
        pair: p,
        junior: enrichedById.get(p.juniorAppId),
        senior: enrichedById.get(p.seniorAppId),
      }))
      .filter((x): x is { pair: MasterPairInput; junior: EnrichedApp; senior: EnrichedApp } =>
        Boolean(x.junior && x.senior)
      )
      .sort((a, b) =>
        (a.junior.app.studentId ?? '').localeCompare(b.junior.app.studentId ?? '') ||
        (a.senior.app.studentId ?? '').localeCompare(b.senior.app.studentId ?? '')
      );

    sheets.push({
      name: sanitizeTabName(`สุ่ม${labels.pair}`, usedTabs),
      banner: `ผลจับคู่${labels.pair} · ${validPairs.length} คู่ (รอสุ่มอีก ${unmatchedJuniors.length} คน)`,
      accentHex: '#6D28D9',
      headers: [
        'ลำดับ',
        `รหัส${labels.junior}`,
        `ชื่อ-นามสกุล${labels.junior}`,
        `ชื่อเล่น${labels.junior}`,
        `ติดต่อ${labels.junior}`,
        `รหัส${labels.senior}`,
        `ชื่อ-นามสกุล${labels.senior}`,
        `ชื่อเล่น${labels.senior}`,
        `ชั้นปี${labels.senior}`,
        `ติดต่อ${labels.senior}`,
        `คำใบ้${labels.senior}`,
        'สถานะประกาศ',
        ...(hasTracks ? [`สาขา${labels.senior}`] : []),
      ],
      rows: validPairs.map(({ pair, junior, senior }, i) => [
        String(i + 1),
        junior.app.studentId ?? '',
        fullName(junior.app.title, junior.app.firstName, junior.app.lastName),
        junior.nickname,
        junior.contactsText,
        senior.app.studentId ?? '',
        fullName(senior.app.title, senior.app.firstName, senior.app.lastName),
        senior.nickname,
        senior.yearText,
        senior.contactsText,
        senior.clues
          .filter((c) => c.answer)
          .map((c) => c.answer)
          .join(' | '),
        pair.published ? 'ประกาศแล้ว' : 'ยังไม่ประกาศ',
        ...(hasTracks ? [trackOf(senior.app.studentId)] : []),
      ]),
    });

    // ── 6) แท็บน้องที่รอสุ่มจับคู่ ────────────────────────────────────
    if (unmatchedJuniors.length > 0) {
      sheets.push({
        name: sanitizeTabName('รอสุ่มจับคู่', usedTabs),
        banner: `${labels.junior}ที่ยังไม่มี${labels.senior} (รอแอดมินกดสุ่มเติม) · ${unmatchedJuniors.length} คน`,
        accentHex: '#D97706',
        headers: [
          'ลำดับ',
          'รหัสนักศึกษา',
          'คำนำหน้า',
          'ชื่อ-นามสกุล',
          'ชื่อเล่น',
          'ช่องทางการติดต่อ',
          'เวลาลงทะเบียน',
        ],
        rows: unmatchedJuniors.map((e, i) => [
          String(i + 1),
          e.app.studentId ?? '',
          e.app.title ?? '',
          e.name,
          e.nickname,
          e.contactsText,
          fmtTime(e.app.createdAt),
        ]),
      });
    }
  }

  // ── 7) แท็บคำใบ้รุ่นพี่ ───────────────────────────────────────────
  if (allClueQuestions.length > 0) {
    sheets.push({
      name: sanitizeTabName(`คำใบ้${labels.senior}`, usedTabs),
      banner: `คำใบ้${labels.senior} · กรอกแล้ว ${cluesFilled}/${clueCandidates.length} คน`,
      accentHex: '#B45309',
      headers: [
        'ลำดับ',
        'รหัสนักศึกษา',
        'คำนำหน้า',
        'ชื่อ-นามสกุล',
        'ชื่อเล่น',
        'ชั้นปี',
        'สถานะกรอกคำใบ้',
        'ช่องทางการติดต่อ',
        ...allClueQuestions.map((q) => q.question),
        ...(hasTracks ? ['สาขา'] : []),
      ],
      rows: clueCandidates.map((e, i) => {
        const clueMap = new Map(e.clues.map((c) => [c.questionId, c.answer]));
        const hasAny = allClueQuestions.some((q) => Boolean(clueMap.get(q.id)));
        return [
          String(i + 1),
          e.app.studentId ?? '',
          e.app.title ?? '',
          e.name,
          e.nickname,
          e.yearText,
          hasAny ? 'กรอกแล้ว' : 'ยังไม่กรอก',
          e.contactsText,
          ...allClueQuestions.map((q) => clueMap.get(q.id) ?? ''),
          ...(hasTracks ? [trackOf(e.app.studentId)] : []),
        ];
      }),
    });
  }

  // ── 8) แท็บคำตอบละเอียด (เฉพาะฟอร์มที่มีคำถามพิเศษนอกเหนือจากชื่อเล่น/ติดต่อ/คำใบ้) ──
  const CONTACT_Q_RE = /ช่องทาง|ติดต่อ|instagram|\big\b|ไอจี|\bline\b|ไลน์|facebook|\bfb\b|เฟซ|เฟส|tiktok|ติ๊กต็อก|โทร|\bphone\b|\btel\b|contact/i;
  for (const form of input.forms) {
    const nickId = guessNicknameQuestionId(form.questions);
    const clueSet = new Set(effectiveCluesByFormId.get(form.id) ?? []);
    const extraQs = form.questions.filter(
      (q) => q.id !== nickId && !clueSet.has(q.id) && !CONTACT_Q_RE.test(q.question)
    );
    if (extraQs.length === 0) continue;
    const formApps = enrichedList.filter((e) => e.form.id === form.id);
    sheets.push({
      name: sanitizeTabName(`คำตอบ-${form.slug}`, usedTabs),
      banner: `คำตอบทั้งหมด: ${form.title} · ${formApps.length} คน`,
      accentHex: '#0369A1',
      headers: [
        'ลำดับ',
        'รหัสนักศึกษา',
        'ชื่อ-นามสกุล',
        'ชื่อเล่น',
        'การเข้าร่วม',
        ...form.questions.map((q) => q.question),
      ],
      rows: formApps.map((e, i) => [
        String(i + 1),
        e.app.studentId ?? '',
        e.name,
        e.nickname,
        e.app.attending ? 'เข้าร่วม' : 'ไม่เข้าร่วม',
        ...form.questions.map((q) =>
          formatAnswerForDisplay(q, e.app.answers?.[q.id], e.app.otherAnswers?.[q.id])
        ),
      ]),
    });
  }

  return {
    eventKey: input.eventKey,
    title: input.title || `ชีตรวม — ${input.eventKey}`,
    generatedAt: now.toISOString(),
    pairKind: input.pairKind,
    summary: {
      forms: input.forms.length,
      total: enrichedList.length,
      attending: attendingList.length,
      declined: declinedList.length,
      checkedIn: checkedInCount,
      pairs: input.pairs.length,
      unmatchedJuniors: unmatchedJuniors.length,
      cluesFilled,
    },
    sheets,
  };
}

/** แปลงแท็บเดียวเป็น CSV (ป้องกัน CSV Injection สำหรับ Excel / Google Sheets) */
export function sheetToCsv(sheet: MasterSheetTab): string {
  const esc = (v: unknown) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  return [
    sheet.headers.map(esc).join(','),
    ...sheet.rows.map((r) => r.map(esc).join(',')),
  ].join('\n');
}

/**
 * สร้างโค้ด Google Apps Script สำหรับ "ชีตรวม" แบบตั้งค่าครั้งเดียว:
 * - สร้างและอัปเดตทุกแท็บให้อัตโนมัติ (รวมทุกชั้นปี, แยกปี 1/2/3, ไม่เข้าร่วม, สุ่มสายรหัส, รอสุ่ม, คำใบ้)
 * - ไม่ต้องกดสร้างชีตใหม่หรือแก้สูตรเมื่อมีคนสมัครเพิ่ม / จับคู่เพิ่ม / เพิ่มฟอร์มใหม่ในงาน
 */
export function buildMasterAppsScript(exportJsonUrl: string, workbookTitle: string): string {
  const safeTitle = workbookTitle.replace(/'/g, "\\'");
  return `// ตั้งค่าครั้งเดียวในชีตรวม: ส่วนขยาย › Apps Script → วางโค้ดนี้ → บันทึก → เลือกฟังก์ชัน setup แล้วกด Run
// หลังจากนั้นระบบจะสร้างแท็บและอัปเดตข้อมูลทุกแท็บให้อัตโนมัติทุก 1 นาที ไม่ต้องสร้างชีตใหม่ทุกครั้ง
const MASTER_URL = '${exportJsonUrl}';
const WORKBOOK_TITLE = '${safeTitle}';

function syncMasterSheet() {
  const res = UrlFetchApp.fetch(MASTER_URL, { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) {
    throw new Error('ดึงข้อมูลชีตรวมไม่สำเร็จ (HTTP ' + res.getResponseCode() + ')');
  }
  const payload = JSON.parse(res.getContentText('UTF-8'));
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (WORKBOOK_TITLE && ss.getName().indexOf('ไม่มีชื่อ') !== -1) {
    ss.rename(WORKBOOK_TITLE);
  }
  const tabs = payload.sheets || [];
  const managedNames = {};

  for (var i = 0; i < tabs.length; i++) {
    var tab = tabs[i];
    managedNames[tab.name] = true;
    var sheet = ss.getSheetByName(tab.name);
    if (!sheet) sheet = ss.insertSheet(tab.name);

    var headers = tab.headers || [];
    var rows = tab.rows || [];
    var width = Math.max(headers.length, 1);
    var totalRows = rows.length + 2;

    // เตรียมขนาดตารางและล้างข้อมูลเก่า
    sheet.clearContents();
    if (sheet.getMaxRows() < totalRows) {
      sheet.insertRowsAfter(sheet.getMaxRows(), totalRows - sheet.getMaxRows());
    }
    if (sheet.getMaxColumns() < width) {
      sheet.insertColumnsAfter(sheet.getMaxColumns(), width - sheet.getMaxColumns());
    }

    // แถวที่ 1: แถบหัวเรื่อง
    var bannerRange = sheet.getRange(1, 1, 1, width);
    bannerRange.breakApart();
    if (width > 1) bannerRange.merge();
    sheet.getRange(1, 1).setValue(tab.banner || tab.name);
    bannerRange
      .setBackground(tab.accentHex || '#156082')
      .setFontColor('#FFFFFF')
      .setFontWeight('bold')
      .setFontSize(11)
      .setVerticalAlignment('middle');
    sheet.setRowHeight(1, 30);

    // แถวที่ 2: หัวคอลัมน์
    var headerRange = sheet.getRange(2, 1, 1, width);
    headerRange
      .setValues([headers])
      .setBackground('#F1F5F9')
      .setFontColor('#0F172A')
      .setFontWeight('bold')
      .setHorizontalAlignment('center')
      .setVerticalAlignment('middle');
    sheet.setRowHeight(2, 26);

    // แถวที่ 3+: ข้อมูลทั้งหมดเป็นข้อความ (@ เพื่อไม่ให้รหัสนักศึกษา/เบอร์โทรหาย 0)
    if (rows.length > 0) {
      var normalized = rows.map(function (r) {
        var copy = r.slice(0, width);
        while (copy.length < width) copy.push('');
        return copy;
      });
      var dataRange = sheet.getRange(3, 1, normalized.length, width);
      dataRange.setNumberFormat('@');
      dataRange.setValues(normalized);
    }

    sheet.setFrozenRows(2);
    try { sheet.autoResizeColumns(1, Math.min(width, 14)); } catch (e) {}
  }

  // ลบแท็บเปล่าเริ่มต้น ("ชีต1" / "Sheet1") และแท็บของระบบที่ไม่มีข้อมูลแล้ว (ไม่ลบแท็บที่ทีมงานสร้างเพิ่มเอง)
  if (tabs.length > 0) {
    var managedPattern = /^(สรุปภาพรวม|รวมทุกชั้นปี|ปี \\d+ เข้าร่วม|รุ่น \\d+ เข้าร่วม|เข้าร่วม \\(ไม่ระบุชั้นปี\\)|ไม่เข้าร่วม|สุ่มสาย(?:รหัส|ฉลาก)|รอสุ่มจับคู่|คำใบ้(?:พี่รหัส|พี่ฉลาก)|คำตอบ-.+)(?: \\(\\d+\\))?$/;
    ss.getSheets().forEach(function (s) {
      var nm = s.getName();
      if (managedNames[nm] || ss.getSheets().length <= 1) return;
      if ((nm === 'Sheet1' || nm === 'ชีต1') && s.getLastRow() === 0) {
        ss.deleteSheet(s);
      } else if (managedPattern.test(nm)) {
        ss.deleteSheet(s);
      }
    });
  }
}

function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('syncMasterSheet').timeBased().everyMinutes(1).create();
  syncMasterSheet();
}

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('ชีตรวม SCC')
    .addItem('ซิงก์ข้อมูลตอนนี้', 'syncMasterSheet')
    .addToUi();
}
`;
}
