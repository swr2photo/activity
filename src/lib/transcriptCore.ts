/**
 * แกนกลางระบบตรวจสอบความถูกต้อง (เช็กอิน ↔ แบบประเมิน) และจัดการทรานสคริปต์กิจกรรม ม.อ.
 * ฟังก์ชันบริสุทธิ์ทั้งหมด — ใช้ร่วมกันได้ทั้งฝั่งเซิร์ฟเวอร์ หน้าแอดมิน หน้าผู้ใช้งาน และ unit tests
 */

export const PSU_TRANSCRIPT_NOTIFICATIONS_URL = 'https://transcript.psu.ac.th/main/notifications';

export const TRANSCRIPT_CATEGORIES = [
  'ด้านวิชาการที่ส่งเสริมคุณลักษณะบัณฑิตที่พึงประสงค์',
  'ด้านกีฬาหรือการส่งเสริมสุขภาพ',
  'ด้านบำเพ็ญประโยชน์หรือรักษาสิ่งแวดล้อม',
  'ด้านเสริมสร้างคุณธรรมและจริยธรรม',
  'ด้านส่งเสริมศิลปะและวัฒนธรรม',
  'กิจกรรมมหาวิทยาลัย / กิจกรรมเสริมหลักสูตร',
] as const;

export type TranscriptFlagPolicy = 'review' | 'approve' | 'deny';
export type TranscriptAdminDecision = 'auto' | 'approved' | 'denied';
export type TranscriptEffectiveDecision = 'approved' | 'pending' | 'denied';
export type TranscriptUniStatus = 'not_submitted' | 'submitted' | 'recorded';
export type TranscriptBatchStatus = 'draft' | 'submitted' | 'recorded';
export type TranscriptStudentCheckStatus = 'unchecked' | 'confirmed' | 'missing';
export type TranscriptAuditFlag = 'complete' | 'checkin_no_survey' | 'survey_no_checkin';

export interface ActivityTranscriptConfig {
  activityCode: string;
  enabled: boolean;
  requireCheckin: boolean;
  requireSurvey: boolean;
  /** นโยบายอัตโนมัติสำหรับคนที่ "เช็กอินเข้างานแล้ว แต่ไม่ทำแบบประเมิน" */
  checkinNoSurveyPolicy: TranscriptFlagPolicy;
  /** นโยบายอัตโนมัติสำหรับคนที่ "ทำแบบประเมินแล้ว แต่ไม่มีประวัติเช็กอิน" */
  surveyNoCheckinPolicy: TranscriptFlagPolicy;
  transcriptTitle: string;
  transcriptCode: string;
  transcriptCategory: string;
  academicTerm: string;
  hours: number;
  batchStatus: TranscriptBatchStatus;
  submittedToUniAt: string | null;
  recordedByUniAt: string | null;
  note: string;
  updatedBy?: string | null;
  updatedAt?: string | null;
}

export interface TranscriptEntryRecord {
  activityCode: string;
  personKey: string;
  userId: string;
  studentId: string;
  email: string;
  fullName: string;
  department: string;
  adminDecision: TranscriptAdminDecision;
  adminReason: string;
  decidedBy: string | null;
  decidedAt: string | null;
  uniStatus: TranscriptUniStatus;
  uniRecordedAt: string | null;
  uniUpdatedBy: string | null;
  studentCheckStatus: TranscriptStudentCheckStatus;
  studentCheckedAt: string | null;
  studentCheckNote: string;
}

export interface TranscriptCheckinInput {
  userId?: string | null;
  studentId?: string | null;
  email?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  department?: string | null;
  registeredAt?: string | Date | null;
}

export interface TranscriptSurveyInput {
  userId?: string | null;
  studentId?: string | null;
  email?: string | null;
  userName?: string | null;
  department?: string | null;
  submittedAt?: string | Date | null;
  importedFromSheet?: boolean;
}

export interface ReconciledTranscriptRow {
  personKey: string;
  userId: string;
  studentId: string;
  email: string;
  fullName: string;
  department: string;
  hasCheckin: boolean;
  checkinAt: string | null;
  hasSurvey: boolean;
  surveyAt: string | null;
  surveyImportedFromSheet: boolean;
  auditFlag: TranscriptAuditFlag;
  /** แสดงเครื่องหมายเตือนเมื่อข้อมูลไม่ครบคู่ (เช็กอินไม่ประเมิน หรือ ประเมินไม่เช็กอิน) */
  flagged: boolean;
  autoRecommendation: TranscriptEffectiveDecision;
  adminDecision: TranscriptAdminDecision;
  effectiveDecision: TranscriptEffectiveDecision;
  adminReason: string;
  decidedBy: string | null;
  decidedAt: string | null;
  uniStatus: TranscriptUniStatus;
  uniRecordedAt: string | null;
  uniUpdatedBy: string | null;
  studentCheckStatus: TranscriptStudentCheckStatus;
  studentCheckedAt: string | null;
  studentCheckNote: string;
}

export interface TranscriptReconcileSummary {
  total: number;
  completeCount: number;
  checkinNoSurveyCount: number;
  surveyNoCheckinCount: number;
  flaggedCount: number;
  approvedCount: number;
  pendingCount: number;
  deniedCount: number;
  submittedUniCount: number;
  recordedUniCount: number;
  studentConfirmedCount: number;
  studentMissingCount: number;
}

export const AUDIT_FLAG_LABELS: Record<TranscriptAuditFlag, string> = {
  complete: 'ครบเงื่อนไข (เช็กอิน + แบบประเมิน)',
  checkin_no_survey: 'เช็กอินแล้ว · ไม่ทำแบบประเมิน',
  survey_no_checkin: 'ทำแบบประเมินแล้ว · ไม่พบเช็กอิน',
};

export const DECISION_LABELS: Record<TranscriptEffectiveDecision, string> = {
  approved: 'อนุญาตบันทึกทรานสคริปต์',
  pending: 'รอแอดมินพิจารณา',
  denied: 'ไม่อนุญาต',
};

export const UNI_STATUS_LABELS: Record<TranscriptUniStatus, string> = {
  not_submitted: 'ยังไม่ส่งมหาวิทยาลัย',
  submitted: 'ส่งรายชื่อให้ ม.อ. แล้ว',
  recorded: 'บันทึกในทรานสคริปต์ ม.อ. แล้ว',
};

export const STUDENT_CHECK_LABELS: Record<TranscriptStudentCheckStatus, string> = {
  unchecked: 'ยังไม่ตรวจสอบ',
  confirmed: 'นศ. ยืนยันว่าขึ้นใน ม.อ. แล้ว',
  missing: 'นศ. แจ้งยังไม่ขึ้นใน ม.อ.',
};

function cleanStr(v: unknown): string {
  return String(v ?? '').trim();
}

function toIsoOrNull(v: string | Date | null | undefined): string | null {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function normalizeStudentId(raw: unknown, email?: unknown): string {
  const s = cleanStr(raw).replace(/[^0-9]/g, '');
  if (/^\d{8,12}$/.test(s)) return s;
  const em = cleanStr(email).toLowerCase();
  const psu = em.match(/^(\d{8,12})@psu\.ac\.th$/);
  return psu ? psu[1] : '';
}

export function normalizeFlagPolicy(v: unknown, fallback: TranscriptFlagPolicy): TranscriptFlagPolicy {
  return v === 'approve' || v === 'deny' || v === 'review' ? v : fallback;
}

export function normalizeAdminDecision(v: unknown): TranscriptAdminDecision {
  return v === 'approved' || v === 'denied' || v === 'auto' ? v : 'auto';
}

export function normalizeUniStatus(v: unknown): TranscriptUniStatus {
  return v === 'submitted' || v === 'recorded' || v === 'not_submitted' ? v : 'not_submitted';
}

export function normalizeBatchStatus(v: unknown): TranscriptBatchStatus {
  return v === 'submitted' || v === 'recorded' || v === 'draft' ? v : 'draft';
}

export function normalizeStudentCheckStatus(v: unknown): TranscriptStudentCheckStatus {
  return v === 'confirmed' || v === 'missing' || v === 'unchecked' ? v : 'unchecked';
}

export function createDefaultTranscriptConfig(
  activityCode: string,
  opts: { activityName?: string; hasSurvey?: boolean } = {}
): ActivityTranscriptConfig {
  return {
    activityCode: activityCode.trim().toUpperCase(),
    enabled: true,
    requireCheckin: true,
    requireSurvey: opts.hasSurvey !== false,
    checkinNoSurveyPolicy: opts.hasSurvey === false ? 'approve' : 'review',
    surveyNoCheckinPolicy: 'deny',
    transcriptTitle: (opts.activityName || '').trim(),
    transcriptCode: '',
    transcriptCategory: '',
    academicTerm: '',
    hours: 0,
    batchStatus: 'draft',
    submittedToUniAt: null,
    recordedByUniAt: null,
    note: '',
    updatedBy: null,
    updatedAt: null,
  };
}

/** สร้างกุญแจประจำตัวผู้เข้าร่วมให้จับคู่ระหว่างเช็กอินกับแบบประเมินได้แม่นยำ (รองรับทั้งเว็บและชีตนำเข้า) */
export function buildTranscriptPersonKey(identity: {
  studentId?: string | null;
  email?: string | null;
  userId?: string | null;
}): string {
  const sid = normalizeStudentId(identity.studentId, identity.email);
  if (sid) return `sid:${sid}`;
  const em = cleanStr(identity.email).toLowerCase();
  if (em) return `email:${em}`;
  const uid = cleanStr(identity.userId);
  if (uid) return `uid:${uid}`;
  return '';
}

function mapPolicyToDecision(policy: TranscriptFlagPolicy): TranscriptEffectiveDecision {
  if (policy === 'approve') return 'approved';
  if (policy === 'deny') return 'denied';
  return 'pending';
}

/** คำนวณเกณฑ์อัตโนมัติของแต่ละคนตามนโยบายที่แอดมินตั้งไว้ */
export function evaluateTranscriptAutoRule(
  flag: TranscriptAuditFlag,
  config: Pick<
    ActivityTranscriptConfig,
    'requireCheckin' | 'requireSurvey' | 'checkinNoSurveyPolicy' | 'surveyNoCheckinPolicy'
  >
): TranscriptEffectiveDecision {
  if (flag === 'complete') return 'approved';
  if (flag === 'checkin_no_survey') {
    if (!config.requireSurvey) return 'approved';
    return mapPolicyToDecision(config.checkinNoSurveyPolicy);
  }
  // flag === 'survey_no_checkin'
  if (!config.requireCheckin) return 'approved';
  return mapPolicyToDecision(config.surveyNoCheckinPolicy);
}

/** เปรียบเทียบรายชื่อเช็กอินกับรายชื่อทำแบบประเมิน + รวมการตัดสินใจของแอดมินและสถานะเช็ก ม.อ. */
export function reconcileTranscriptParticipants(input: {
  config: ActivityTranscriptConfig;
  checkins: readonly TranscriptCheckinInput[];
  surveys: readonly TranscriptSurveyInput[];
  entries: readonly TranscriptEntryRecord[];
}): { rows: ReconciledTranscriptRow[]; summary: TranscriptReconcileSummary } {
  const { config, checkins, surveys, entries } = input;

  type MutablePerson = {
    personKey: string;
    userId: string;
    studentId: string;
    email: string;
    fullName: string;
    department: string;
    hasCheckin: boolean;
    checkinAt: string | null;
    hasSurvey: boolean;
    surveyAt: string | null;
    surveyImportedFromSheet: boolean;
  };

  const peopleByKey = new Map<string, MutablePerson>();
  const keyByUid = new Map<string, string>();
  const keyByEmail = new Map<string, string>();
  const keyBySid = new Map<string, string>();

  const registerAliases = (p: MutablePerson) => {
    if (p.studentId) keyBySid.set(p.studentId, p.personKey);
    if (p.email) keyByEmail.set(p.email, p.personKey);
    if (p.userId && !p.userId.startsWith('sheet_')) keyByUid.set(p.userId, p.personKey);
  };

  const findOrCreate = (raw: {
    userId?: string | null;
    studentId?: string | null;
    email?: string | null;
    fullName?: string | null;
    department?: string | null;
  }): MutablePerson | null => {
    const uid = cleanStr(raw.userId);
    const email = cleanStr(raw.email).toLowerCase();
    const sid = normalizeStudentId(raw.studentId, email);
    const existingKey =
      (sid ? keyBySid.get(sid) : undefined) ||
      (uid && !uid.startsWith('sheet_') ? keyByUid.get(uid) : undefined) ||
      (email ? keyByEmail.get(email) : undefined);

    if (existingKey) {
      const existing = peopleByKey.get(existingKey)!;
      if (!existing.userId || existing.userId.startsWith('sheet_')) {
        if (uid && !uid.startsWith('sheet_')) existing.userId = uid;
      }
      if (!existing.studentId && sid) existing.studentId = sid;
      if (!existing.email && email) existing.email = email;
      const incomingName = cleanStr(raw.fullName);
      if (incomingName && (!existing.fullName || existing.fullName.startsWith('ผู้ตอบ'))) {
        existing.fullName = incomingName;
      }
      const incomingDept = cleanStr(raw.department);
      if (incomingDept && !existing.department) existing.department = incomingDept;
      registerAliases(existing);
      return existing;
    }

    const personKey = buildTranscriptPersonKey({ studentId: sid, email, userId: uid });
    if (!personKey) return null;
    const created: MutablePerson = {
      personKey,
      userId: uid,
      studentId: sid,
      email,
      fullName: cleanStr(raw.fullName),
      department: cleanStr(raw.department),
      hasCheckin: false,
      checkinAt: null,
      hasSurvey: false,
      surveyAt: null,
      surveyImportedFromSheet: false,
    };
    peopleByKey.set(personKey, created);
    registerAliases(created);
    return created;
  };

  for (const c of checkins) {
    const fullName = [cleanStr(c.firstName), cleanStr(c.lastName)].filter(Boolean).join(' ').trim();
    const p = findOrCreate({
      userId: c.userId,
      studentId: c.studentId,
      email: c.email,
      fullName,
      department: c.department,
    });
    if (!p) continue;
    p.hasCheckin = true;
    const iso = toIsoOrNull(c.registeredAt);
    if (iso && (!p.checkinAt || iso < p.checkinAt)) {
      p.checkinAt = iso;
    }
  }

  for (const s of surveys) {
    const p = findOrCreate({
      userId: s.userId,
      studentId: s.studentId,
      email: s.email,
      fullName: s.userName,
      department: s.department,
    });
    if (!p) continue;
    p.hasSurvey = true;
    if (s.importedFromSheet) p.surveyImportedFromSheet = true;
    const iso = toIsoOrNull(s.submittedAt);
    if (iso && (!p.surveyAt || iso > p.surveyAt)) {
      p.surveyAt = iso;
    }
  }

  const entryByKey = new Map<string, TranscriptEntryRecord>();
  const entryBySid = new Map<string, TranscriptEntryRecord>();
  const entryByUid = new Map<string, TranscriptEntryRecord>();
  for (const e of entries) {
    entryByKey.set(e.personKey, e);
    if (e.studentId) entryBySid.set(e.studentId, e);
    if (e.userId && !e.userId.startsWith('sheet_')) entryByUid.set(e.userId, e);
  }

  const rows: ReconciledTranscriptRow[] = [];
  const summary: TranscriptReconcileSummary = {
    total: 0,
    completeCount: 0,
    checkinNoSurveyCount: 0,
    surveyNoCheckinCount: 0,
    flaggedCount: 0,
    approvedCount: 0,
    pendingCount: 0,
    deniedCount: 0,
    submittedUniCount: 0,
    recordedUniCount: 0,
    studentConfirmedCount: 0,
    studentMissingCount: 0,
  };

  for (const p of peopleByKey.values()) {
    const entry =
      entryByKey.get(p.personKey) ||
      (p.studentId ? entryBySid.get(p.studentId) : undefined) ||
      (p.userId && !p.userId.startsWith('sheet_') ? entryByUid.get(p.userId) : undefined);

    const auditFlag: TranscriptAuditFlag =
      p.hasCheckin && p.hasSurvey
        ? 'complete'
        : p.hasCheckin
          ? 'checkin_no_survey'
          : 'survey_no_checkin';

    const flagged = auditFlag !== 'complete';
    const autoRecommendation = evaluateTranscriptAutoRule(auditFlag, config);
    const adminDecision: TranscriptAdminDecision = entry?.adminDecision ?? 'auto';
    const effectiveDecision: TranscriptEffectiveDecision =
      adminDecision === 'approved'
        ? 'approved'
        : adminDecision === 'denied'
          ? 'denied'
          : autoRecommendation;

    const uniStatus: TranscriptUniStatus = entry?.uniStatus ?? 'not_submitted';
    const studentCheckStatus: TranscriptStudentCheckStatus = entry?.studentCheckStatus ?? 'unchecked';

    rows.push({
      personKey: p.personKey,
      userId: p.userId,
      studentId: p.studentId,
      email: p.email,
      fullName: p.fullName || p.studentId || p.email || p.personKey,
      department: p.department,
      hasCheckin: p.hasCheckin,
      checkinAt: p.checkinAt,
      hasSurvey: p.hasSurvey,
      surveyAt: p.surveyAt,
      surveyImportedFromSheet: p.surveyImportedFromSheet,
      auditFlag,
      flagged,
      autoRecommendation,
      adminDecision,
      effectiveDecision,
      adminReason: entry?.adminReason || '',
      decidedBy: entry?.decidedBy ?? null,
      decidedAt: entry?.decidedAt ?? null,
      uniStatus,
      uniRecordedAt: entry?.uniRecordedAt ?? null,
      uniUpdatedBy: entry?.uniUpdatedBy ?? null,
      studentCheckStatus,
      studentCheckedAt: entry?.studentCheckedAt ?? null,
      studentCheckNote: entry?.studentCheckNote || '',
    });

    summary.total++;
    if (auditFlag === 'complete') summary.completeCount++;
    else if (auditFlag === 'checkin_no_survey') {
      summary.checkinNoSurveyCount++;
      summary.flaggedCount++;
    } else {
      summary.surveyNoCheckinCount++;
      summary.flaggedCount++;
    }

    if (effectiveDecision === 'approved') summary.approvedCount++;
    else if (effectiveDecision === 'denied') summary.deniedCount++;
    else summary.pendingCount++;

    if (uniStatus === 'submitted') summary.submittedUniCount++;
    else if (uniStatus === 'recorded') summary.recordedUniCount++;

    if (studentCheckStatus === 'confirmed') summary.studentConfirmedCount++;
    else if (studentCheckStatus === 'missing') summary.studentMissingCount++;
  }

  // เรียงลำดับ: กลุ่มติดเครื่องหมายที่รอตรวจขึ้นก่อน หรือเรียงตามรหัสนักศึกษาให้ตรวจง่าย
  rows.sort((a, b) => {
    const sidA = a.studentId || '999999999999';
    const sidB = b.studentId || '999999999999';
    if (sidA !== sidB) return sidA.localeCompare(sidB);
    return a.fullName.localeCompare(b.fullName, 'th');
  });

  return { rows, summary };
}

/** ดึงรหัสนักศึกษา 8-12 หลักทั้งหมดจากข้อความที่แอดมินวาง (สำหรับอัปเดตสถานะบันทึกทรานสคริปต์ยกชุด) */
export function parseBulkStudentIds(rawText: string): string[] {
  const out = new Set<string>();
  const matches = String(rawText || '').matchAll(/\b(\d{8,12})\b/g);
  for (const m of matches) {
    out.add(m[1]);
  }
  return Array.from(out);
}

/* ───────────── ตัวช่วยจับคู่ข้อความแจ้งเตือนจาก https://transcript.psu.ac.th/main/notifications ───────────── */

function tokenizeForTranscriptMatch(text: string): Set<string> {
  const clean = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const tokens = new Set<string>();
  for (const w of clean.split(' ')) {
    if (!w || w.length < 2) continue;
    tokens.add(w);
    if (w.length >= 4) {
      for (let i = 0; i <= w.length - 3; i++) {
        tokens.add(w.slice(i, i + 3));
      }
    }
  }
  return tokens;
}

function diceSimilarity(a: string, b: string): number {
  const ta = tokenizeForTranscriptMatch(a);
  const tb = tokenizeForTranscriptMatch(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let inter = 0;
  for (const t of ta) {
    if (tb.has(t)) inter++;
  }
  return (2 * inter) / (ta.size + tb.size);
}

export interface TranscriptNotificationMatchTarget {
  activityCode: string;
  activityName: string;
  transcriptTitle?: string;
  transcriptCode?: string;
}

export interface TranscriptNotificationMatchResult {
  activityCode: string;
  matchedLine: string;
  matchedBy: 'transcript_code' | 'activity_code' | 'title_exact' | 'title_similar';
  confidence: number;
}

/**
 * จับคู่ข้อความที่นักศึกษาก๊อปมาจากหน้า https://transcript.psu.ac.th/main/notifications
 * กับรายการกิจกรรมในระบบของเรา (ไม่ต้องล็อกอินแทนหรือดักรหัสผ่าน PSU Passport)
 */
export function matchPsuTranscriptNotificationText(
  pastedText: string,
  targets: readonly TranscriptNotificationMatchTarget[]
): TranscriptNotificationMatchResult[] {
  const lines = String(pastedText || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length >= 3);
  if (lines.length === 0 || targets.length === 0) return [];

  const fullLower = lines.join('\n').toLowerCase();
  const results: TranscriptNotificationMatchResult[] = [];

  for (const t of targets) {
    const tCode = (t.transcriptCode || '').trim().toLowerCase();
    const aCode = (t.activityCode || '').trim().toLowerCase();
    const candidateNames = [t.transcriptTitle, t.activityName]
      .map((s) => (s || '').trim())
      .filter((s) => s.length >= 4);

    if (tCode && tCode.length >= 4 && fullLower.includes(tCode)) {
      const line = lines.find((l) => l.toLowerCase().includes(tCode)) || tCode;
      results.push({
        activityCode: t.activityCode,
        matchedLine: line.slice(0, 140),
        matchedBy: 'transcript_code',
        confidence: 1,
      });
      continue;
    }

    if (aCode && aCode.length >= 4 && fullLower.includes(aCode)) {
      const line = lines.find((l) => l.toLowerCase().includes(aCode)) || aCode;
      results.push({
        activityCode: t.activityCode,
        matchedLine: line.slice(0, 140),
        matchedBy: 'activity_code',
        confidence: 0.96,
      });
      continue;
    }

    let bestLine = '';
    let bestScore = 0;
    let exactHit = false;

    for (const name of candidateNames) {
      const nameNorm = name.toLowerCase().replace(/\s+/g, ' ').trim();
      for (const line of lines) {
        const lineNorm = line.toLowerCase().replace(/\s+/g, ' ').trim();
        if (lineNorm.includes(nameNorm)) {
          bestLine = line;
          bestScore = 0.95;
          exactHit = true;
          break;
        }
        const sc = diceSimilarity(nameNorm, lineNorm);
        if (sc > bestScore) {
          bestScore = sc;
          bestLine = line;
        }
      }
      if (exactHit) break;
    }

    if (exactHit || bestScore >= 0.48) {
      results.push({
        activityCode: t.activityCode,
        matchedLine: bestLine.slice(0, 140),
        matchedBy: exactHit ? 'title_exact' : 'title_similar',
        confidence: Number(bestScore.toFixed(2)),
      });
    }
  }

  return results;
}

/* ───────────── สร้างเอกสารรายชื่อทางการสำหรับส่งบันทึกทรานสคริปต์ ม.อ. (ขาว-ดำ A4 PDF/Word) ───────────── */

function esc(s: string | number | null | undefined): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildFormalTranscriptRosterHtml(
  input: {
    activityName: string;
    activityCode: string;
    department?: string;
    config: ActivityTranscriptConfig;
    rows: readonly ReconciledTranscriptRow[];
    generatedAt?: Date;
  },
  opts: { forWord?: boolean } = {}
): string {
  const approvedRows = input.rows.filter((r) => r.effectiveDecision === 'approved');
  const now = input.generatedAt ?? new Date();
  const dateLabel = new Intl.DateTimeFormat('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(now);

  const title = input.config.transcriptTitle?.trim() || input.activityName;
  const wordNs = opts.forWord
    ? ' xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"'
    : '';
  const wordXmlHead = opts.forWord
    ? `<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]-->`
    : '';
  const fontImport = opts.forWord
    ? ''
    : "@import url('https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700&display=swap');";

  return `<!DOCTYPE html>
<html lang="th"${wordNs}>
<head>
  <meta charset="utf-8" />
  <title>บัญชีรายชื่อผู้มีสิทธิ์บันทึกทรานสคริปต์กิจกรรม — ${esc(title)}</title>
  ${wordXmlHead}
  <style>
    ${fontImport}
    @page { size: A4 portrait; margin: 2.0cm 1.8cm 2.0cm 2.2cm; }
    @page WordSection1 { size: 21.0cm 29.7cm; margin: 2.0cm 1.8cm 2.0cm 2.2cm; }
    div.WordSection1 { page: WordSection1; }
    * { box-sizing: border-box; }
    body {
      font-family: 'TH Sarabun New', 'Sarabun', 'TH SarabunPSK', 'Cordia New', sans-serif;
      color: #000000;
      background: #ffffff;
      font-size: ${opts.forWord ? '15pt' : '14.5px'};
      line-height: 1.45;
      margin: 0;
      padding: ${opts.forWord ? '0' : '20px 16px'};
    }
    .page-sheet { max-width: ${opts.forWord ? '100%' : '210mm'}; margin: 0 auto; background: #ffffff; }
    .doc-header { text-align: center; border-bottom: 1.5pt solid #000000; padding-bottom: 8pt; margin-bottom: 12pt; }
    .doc-header h1 { margin: 0 0 2pt; font-size: ${opts.forWord ? '18pt' : '19px'}; font-weight: 700; }
    .doc-header p { margin: 2pt 0 0; font-size: ${opts.forWord ? '15.5pt' : '16px'}; font-weight: 700; }
    .meta-table { width: 100%; border-collapse: collapse; margin-bottom: 12pt; border: 0; }
    .meta-table td { border: 0; padding: 2pt 4pt; vertical-align: top; }
    .meta-table td.lbl { width: 25%; font-weight: 700; white-space: nowrap; }
    table.roster { width: 100%; border-collapse: collapse; border: 0.75pt solid #000000; }
    table.roster thead { display: table-header-group; }
    table.roster tr { page-break-inside: avoid; }
    table.roster th, table.roster td {
      border: 0.75pt solid #000000;
      padding: 3.5pt 5pt;
      background: #ffffff;
      color: #000000;
      vertical-align: top;
      font-size: ${opts.forWord ? '14pt' : '13.5px'};
    }
    table.roster th { font-weight: 700; text-align: center; border-bottom: 1.25pt solid #000000; }
    .signoff { margin-top: 24pt; page-break-inside: avoid; width: 100%; border-collapse: collapse; }
    .signoff td { border: 0; padding: 3pt 0; text-align: center; }
    .no-print { max-width: 210mm; margin: 0 auto 14px; padding-bottom: 10px; border-bottom: 1px solid #d4d4d8; display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    .print-btn { background: #111111; color: #ffffff; border: 1px solid #111111; border-radius: 6px; padding: 6px 14px; font-family: inherit; font-weight: 700; cursor: pointer; }
    @media print { .no-print { display: none !important; } body { padding: 0; } }
  </style>
</head>
<body>
  ${
    opts.forWord
      ? ''
      : `<div class="no-print">
    <span>บัญชีรายชื่อทางการ A4 (ขาว-ดำ) เฉพาะผู้ที่ได้รับอนุญาตบันทึกทรานสคริปต์ (${approvedRows.length} คน)</span>
    <button type="button" class="print-btn" onclick="window.print()">พิมพ์ / บันทึกเป็น PDF</button>
  </div>`
  }
  <div class="WordSection1 page-sheet">
    <header class="doc-header">
      <h1>บัญชีรายชื่อนักศึกษาผู้มีสิทธิ์บันทึกทรานสคริปต์กิจกรรม</h1>
      <p>${esc(title)}</p>
    </header>
    <table class="meta-table">
      <tbody>
        <tr><td class="lbl">รหัสกิจกรรม / รหัสโครงการ</td><td>: ${esc(input.config.transcriptCode || input.activityCode)}</td></tr>
        ${input.department ? `<tr><td class="lbl">หน่วยงาน/สังกัด</td><td>: ${esc(input.department)}</td></tr>` : ''}
        ${input.config.transcriptCategory ? `<tr><td class="lbl">หมวดกิจกรรม</td><td>: ${esc(input.config.transcriptCategory)}</td></tr>` : ''}
        ${input.config.academicTerm ? `<tr><td class="lbl">ภาคการศึกษา / ปีการศึกษา</td><td>: ${esc(input.config.academicTerm)}</td></tr>` : ''}
        <tr><td class="lbl">จำนวนชั่วโมงกิจกรรม</td><td>: ${input.config.hours > 0 ? `${input.config.hours} ชั่วโมง` : '—'}</td></tr>
        <tr><td class="lbl">จำนวนนักศึกษาที่ผ่านเกณฑ์</td><td>: ${approvedRows.length.toLocaleString('th-TH')} คน (ณ วันที่ ${esc(dateLabel)})</td></tr>
      </tbody>
    </table>

    <table class="roster">
      <thead>
        <tr>
          <th style="width:7%;">ที่</th>
          <th style="width:17%;">รหัสนักศึกษา</th>
          <th style="width:30%;">ชื่อ - นามสกุล</th>
          <th style="width:20%;">สาขา / สังกัด</th>
          <th style="width:8%;">เช็กอิน</th>
          <th style="width:8%;">ประเมิน</th>
          <th style="width:10%;">ชั่วโมง</th>
        </tr>
      </thead>
      <tbody>
        ${approvedRows
          .map(
            (r, idx) => `
        <tr>
          <td style="text-align:center;">${idx + 1}</td>
          <td style="text-align:center;">${esc(r.studentId || '—')}</td>
          <td>${esc(r.fullName)}</td>
          <td>${esc(r.department || '—')}</td>
          <td style="text-align:center;">${r.hasCheckin ? 'ผ่าน' : 'อนุโลม'}</td>
          <td style="text-align:center;">${r.hasSurvey ? 'ผ่าน' : 'อนุโลม'}</td>
          <td style="text-align:center;">${input.config.hours > 0 ? input.config.hours : '—'}</td>
        </tr>`
          )
          .join('')}
      </tbody>
    </table>

    <table class="signoff">
      <tbody>
        <tr>
          <td style="width:50%;">ลงชื่อ .................................................... ผู้จัดทำบัญชีรายชื่อ</td>
          <td style="width:50%;">ลงชื่อ .................................................... ผู้รับรอง / อาจารย์ที่ปรึกษา</td>
        </tr>
        <tr>
          <td>( .................................................... )</td>
          <td>( .................................................... )</td>
        </tr>
        <tr>
          <td>วันที่ ........ / .................... / ............</td>
          <td>วันที่ ........ / .................... / ............</td>
        </tr>
      </tbody>
    </table>
  </div>
</body>
</html>`;
}

export function buildFormalTranscriptRosterWordDoc(
  input: Parameters<typeof buildFormalTranscriptRosterHtml>[0]
): string {
  return `\uFEFF${buildFormalTranscriptRosterHtml(input, { forWord: true })}`;
}
