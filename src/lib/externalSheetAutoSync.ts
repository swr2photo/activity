/**
 * บริการกลางสำหรับซิงก์คำตอบแบบประเมินจาก Google Sheet อัตโนมัติ (Idempotent + SHA-256 Change Detection)
 * ใช้ร่วมกันทั้ง:
 * - POST /api/admin/surveys/verify-sheet (ตรวจสอบ/นำเข้า/ตั้งค่าโดยแอดมิน)
 * - GET  /api/admin/surveys (ดึงอัตโนมัติเมื่อแอดมินเปิด/รีเฟรชหน้าผลแบบประเมิน)
 * - GET  /api/admin/transcript (ดึงอัตโนมัติก่อนตรวจสิทธิ์ทรานสคริปต์)
 * - GET  /api/transcript/me และ GET /api/my-history (ดึงอัตโนมัติเมื่อนักศึกษาตรวจสถานะ)
 * - GET  /api/cron/notifications (ซิงก์เบื้องหลังอัตโนมัติทุกวัน)
 * - POST /api/webhooks/survey-sheet (ซิงก์ทันที Real-time เมื่อ Google Apps Script แจ้งว่าชีตอัปเดต)
 */
import 'server-only';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { getSql, isDbConfigured } from '@/lib/db';
import { readExternalResponseSheetFull } from '@/lib/externalSheetVerify';
import {
  convertExternalFieldsToSurvey,
  heuristicMatchExternalFields,
  normalizeSheetCellToSurveyValue,
  parseSheetTimestamp,
  type ExternalFieldMapping,
  type ExternalFormConfig,
} from '@/lib/externalSurveyCore';
import type { SurveyAnswerValue, SurveyConfig, SurveyQuestion } from '@/lib/surveyModel';

const STUDENT_ID_SCAN_RE = /\b(\d{8,12})\b/;
const EMAIL_SCAN_RE = /([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/i;
const DEFAULT_COOLDOWN_MS = 45_000;
const STALE_TIMESTAMP_REFRESH_MS = 5 * 60_000;

const lastCheckedMsByCode = new Map<string, number>();
const inflightAutoSyncByCode = new Map<string, Promise<AutoSyncOutcome>>();

function normalizeThaiNameKey(raw: string): string {
  return raw
    .trim()
    .replace(/^(?:นาย|นางสาว|นาง|น\.ส\.|ด\.ช\.|ด\.ญ\.|mr\.?|mrs\.?|ms\.?)\s*/i, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function isNonEmptyAnswers(answers: unknown): boolean {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return false;
  return Object.keys(answers as Record<string, unknown>).length > 0;
}

export function generateSheetWebhookSecret(): string {
  return randomBytes(24).toString('hex');
}

export function verifySheetWebhookToken(
  expected: string | null | undefined,
  provided: string | null | undefined
): boolean {
  const a = String(expected || '').trim();
  const b = String(provided || '').trim();
  if (!a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function isActivitySheetAutoSyncEnabled(
  cfg: Partial<SurveyConfig> | Record<string, unknown> | null | undefined
): boolean {
  if (!cfg || typeof cfg !== 'object') return false;
  const ext = (cfg as { externalForm?: ExternalFormConfig | null }).externalForm;
  if (!ext || typeof ext !== 'object') return false;
  if (!ext.responseSheetUrl || !ext.responseSheetUrl.trim()) return false;
  return ext.autoSyncSheet !== false;
}

export interface SyncExternalSheetOptions {
  activityCode: string;
  sheetUrlOverride?: string;
  importResponses?: boolean;
  saveSheetLink?: boolean;
  createQuestionsFromSheet?: boolean;
  importAllRespondents?: boolean;
  autoSyncSheet?: boolean;
  regenerateWebhookSecret?: boolean;
  /** true = ข้ามการเขียนลงฐานข้อมูลหาก SHA-256 fingerprint ของชีตไม่เปลี่ยน */
  onlyIfChanged?: boolean;
  actorEmail?: string;
}

export interface SyncExternalSheetResult {
  ok: true;
  activityId: string;
  activityCode: string;
  activityDepartment: string;
  sheetTitle: string;
  firstTabTitle: string;
  selectedTabGid?: number;
  serviceAccountEmail: string;
  rowCount: number;
  uniqueRespondentCount: number;
  questionColumnsCount: number;
  mappedQuestionsCount: number;
  existingQuestionsCount: number;
  willCreateQuestions: boolean;
  questionsCreated: number;
  matchedRegisteredCount: number;
  additionalSheetOnlyCount: number;
  existingNativeProtected: number;
  matchedCount: number;
  imported: number;
  updated: number;
  skippedExistingNative: number;
  skippedUnchanged: boolean;
  changed: boolean;
  autoSyncSheet: boolean;
  lastSheetSyncedAt: string;
  sheetWebhookSecret?: string;
  matchedPending: Array<{
    userId: string;
    studentId: string;
    userName: string;
    email: string;
    department: string;
    matchedBy: 'studentId' | 'email';
  }>;
  detectedQuestions: Array<{
    fieldId: string;
    label: string;
    type: string;
    optionsCount: number;
  }>;
  updatedSurveyConfig?: SurveyConfig;
}

export interface AutoSyncOutcome {
  attempted: boolean;
  skippedCooldown?: boolean;
  skippedUnchanged?: boolean;
  changed: boolean;
  imported: number;
  updated: number;
  rowCount?: number;
  syncedAt?: string;
  error?: string;
}

/** ล้าง cooldown ของกิจกรรม (ใช้หลังแอดมินกดนำเข้าหรือเปลี่ยนลิงก์ชีตด้วยตนเอง) */
export function clearSheetAutoSyncCooldown(activityCode: string): void {
  const code = activityCode.trim().toUpperCase();
  if (code) lastCheckedMsByCode.delete(code);
}

/**
 * ตรวจสอบ / บันทึกลิงก์ / นำเข้าคำตอบจาก Google Sheet สำหรับ 1 กิจกรรม
 * ใช้ bulk SQL unnest (chunk 200 แถว) + ปกป้องคำตอบจากเว็บ + อัปเกรด synthetic sheet_* UID เมื่อจับคู่ผู้ใช้จริงได้
 */
export async function syncExternalResponseSheetForActivity(
  options: SyncExternalSheetOptions
): Promise<SyncExternalSheetResult> {
  if (!isDbConfigured()) {
    throw new Error('ระบบฐานข้อมูลยังไม่พร้อมใช้งาน');
  }
  const activityCode = options.activityCode.trim().toUpperCase();
  if (!activityCode) {
    throw new Error('กรุณาระบุรหัสกิจกรรม');
  }

  const sql = getSql();
  const actRows = (await sql`
    select id, activity_code, activity_name, department, survey_config
    from activities
    where upper(activity_code) = ${activityCode}
    limit 1
  `) as Array<Record<string, unknown>>;
  if (!actRows.length) {
    throw new Error('ไม่พบข้อมูลกิจกรรม');
  }
  const act = actRows[0];
  const canonicalCode = String(act.activity_code || activityCode);
  const cfg = (
    act.survey_config && typeof act.survey_config === 'object' ? act.survey_config : null
  ) as SurveyConfig | null;
  const prevExt = cfg?.externalForm;

  const sheetUrl = (options.sheetUrlOverride || prevExt?.responseSheetUrl || '').trim();
  if (!sheetUrl) {
    throw new Error('กรุณาวางลิงก์ Google Sheet เก็บคำตอบก่อนตรวจสอบหรือนำเข้า');
  }

  const full = await readExternalResponseSheetFull(sheetUrl);
  const existingQuestions: SurveyQuestion[] = Array.isArray(cfg?.questions) ? cfg.questions : [];
  const wantCreateQuestions =
    full.parsed.fields.length > 0 &&
    (options.createQuestionsFromSheet === true ||
      (options.createQuestionsFromSheet !== false && existingQuestions.length === 0));

  const nextAutoSync =
    typeof options.autoSyncSheet === 'boolean'
      ? options.autoSyncSheet
      : prevExt?.autoSyncSheet !== false;
  const nextImportAll =
    typeof options.importAllRespondents === 'boolean'
      ? options.importAllRespondents
      : prevExt?.sheetAutoSyncImportAll !== false;
  const existingSecret =
    typeof prevExt?.sheetWebhookSecret === 'string' && prevExt.sheetWebhookSecret.trim()
      ? prevExt.sheetWebhookSecret.trim()
      : '';
  const webhookSecret = options.regenerateWebhookSecret
    ? generateSheetWebhookSecret()
    : existingSecret || generateSheetWebhookSecret();

  const nowIso = new Date().toISOString();

  // Fast-path: ถ้าข้อมูลในชีตไม่เปลี่ยนเลย (SHA-256 fingerprint ตรงเดิม) และเป็นการ auto-sync
  const sameUrl = (prevExt?.responseSheetUrl || '').trim() === sheetUrl;
  const sameFingerprint = Boolean(prevExt?.lastSheetFingerprint && prevExt.lastSheetFingerprint === full.fingerprint);
  const needsConfigMutation =
    !sameUrl ||
    wantCreateQuestions ||
    options.regenerateWebhookSecret === true ||
    !existingSecret ||
    (typeof options.autoSyncSheet === 'boolean' && options.autoSyncSheet !== (prevExt?.autoSyncSheet !== false)) ||
    (typeof options.importAllRespondents === 'boolean' &&
      options.importAllRespondents !== (prevExt?.sheetAutoSyncImportAll !== false));

  if (options.onlyIfChanged === true && sameFingerprint && !needsConfigMutation) {
    const prevSyncedAt = prevExt?.lastSheetSyncedAt || nowIso;
    const prevSyncedMs = prevExt?.lastSheetSyncedAt ? new Date(prevExt.lastSheetSyncedAt).getTime() : 0;
    let updatedSurveyConfig: SurveyConfig | undefined;

    // อัปเดตเวลาตรวจเช็กล่าสุดอย่างเบามือ (ไม่เกิน 1 ครั้งทุก 5 นาที)
    if (!Number.isFinite(prevSyncedMs) || Date.now() - prevSyncedMs > STALE_TIMESTAMP_REFRESH_MS) {
      const nextCfg: SurveyConfig = {
        ...(cfg || { enabled: false, questions: [] }),
        externalForm: {
          enabled: Boolean(prevExt?.enabled),
          provider: prevExt?.provider || 'google_forms',
          mode: prevExt?.mode || 'direct_gate',
          formUrl: prevExt?.formUrl || '',
          ...prevExt,
          responseSheetUrl: sheetUrl,
          autoSyncSheet: nextAutoSync,
          sheetAutoSyncImportAll: nextImportAll,
          lastSheetSyncedAt: nowIso,
          lastSheetRowCount: full.rowCount,
          lastSheetFingerprint: full.fingerprint,
          sheetWebhookSecret: webhookSecret,
        },
      };
      await sql`
        update activities
        set survey_config = ${JSON.stringify(nextCfg)}::jsonb
        where id = ${String(act.id)}
      `;
      updatedSurveyConfig = nextCfg;
    }

    return {
      ok: true,
      activityId: String(act.id),
      activityCode: canonicalCode,
      activityDepartment: String(act.department || ''),
      sheetTitle: full.sheetTitle,
      firstTabTitle: full.firstTabTitle,
      selectedTabGid: full.selectedTabGid,
      serviceAccountEmail: full.serviceAccountEmail,
      rowCount: full.rowCount,
      uniqueRespondentCount: full.rowCount,
      questionColumnsCount: full.parsed.fields.length,
      mappedQuestionsCount: existingQuestions.length,
      existingQuestionsCount: existingQuestions.length,
      willCreateQuestions: false,
      questionsCreated: 0,
      matchedRegisteredCount: 0,
      additionalSheetOnlyCount: 0,
      existingNativeProtected: 0,
      matchedCount: 0,
      imported: 0,
      updated: 0,
      skippedExistingNative: 0,
      skippedUnchanged: true,
      changed: false,
      autoSyncSheet: nextAutoSync,
      lastSheetSyncedAt: updatedSurveyConfig ? nowIso : prevSyncedAt,
      sheetWebhookSecret: webhookSecret,
      matchedPending: [],
      detectedQuestions: full.parsed.fields.slice(0, 30).map((f) => ({
        fieldId: f.fieldId,
        label: f.label,
        type: f.inferredType,
        optionsCount: f.options?.length ?? 0,
      })),
      ...(updatedSurveyConfig ? { updatedSurveyConfig } : {}),
    };
  }

  // โหลดข้อมูลอ้างอิงเพื่อจับคู่ตัวตนผู้ตอบ
  const sidArr = Array.from(full.studentIds);
  const emailArr = Array.from(full.emails);
  const [recRows, respRows, rosterRows] = await Promise.all([
    sql`
      select user_id, student_id, first_name, last_name, email, department
      from activity_records
      where upper(activity_code) = ${activityCode}
    ` as Promise<Array<Record<string, unknown>>>,
    sql`
      select id, user_id, student_id, email, answers, meta
      from survey_responses
      where upper(activity_code) = ${activityCode}
    ` as Promise<Array<Record<string, unknown>>>,
    sidArr.length > 0 || emailArr.length > 0
      ? (sql`
          select student_id, firebase_uid, first_name, last_name, email, department
          from student_roster
          where student_id = any(${sidArr})
             or lower(coalesce(email, '')) = any(${emailArr})
        ` as Promise<Array<Record<string, unknown>>>)
      : Promise.resolve([] as Array<Record<string, unknown>>),
  ]);

  type IdentityRecord = {
    userId: string;
    studentId: string;
    userName: string;
    email: string;
    department: string;
  };
  const recordBySid = new Map<string, IdentityRecord>();
  const recordByEmail = new Map<string, IdentityRecord>();
  const recordByName = new Map<string, IdentityRecord>();
  for (const r of recRows) {
    const uid = String(r.user_id || '').trim();
    if (!uid) continue;
    const sid = String(r.student_id || '').trim();
    const email = String(r.email || '').trim().toLowerCase();
    const userName = [r.first_name, r.last_name].filter(Boolean).join(' ').trim();
    const info: IdentityRecord = {
      userId: uid,
      studentId: sid,
      userName,
      email,
      department: String(r.department || '').trim(),
    };
    if (sid && !recordBySid.has(sid)) recordBySid.set(sid, info);
    if (email && !recordByEmail.has(email)) recordByEmail.set(email, info);
    const nk = normalizeThaiNameKey(userName);
    if (nk && !recordByName.has(nk)) recordByName.set(nk, info);
  }

  type RosterIdentity = {
    firebaseUid: string;
    studentId: string;
    userName: string;
    email: string;
    department: string;
  };
  const rosterBySid = new Map<string, RosterIdentity>();
  const rosterByEmail = new Map<string, RosterIdentity>();
  for (const r of rosterRows) {
    const sid = String(r.student_id || '').trim();
    const email = String(r.email || '').trim().toLowerCase();
    const info: RosterIdentity = {
      firebaseUid: String(r.firebase_uid || '').trim(),
      studentId: sid,
      userName: [r.first_name, r.last_name].filter(Boolean).join(' ').trim(),
      email,
      department: String(r.department || '').trim(),
    };
    if (sid) rosterBySid.set(sid, info);
    if (email) rosterByEmail.set(email, info);
  }

  type ExistingResponseInfo = {
    userId: string;
    hasNativeAnswers: boolean;
    importedFromSheet: boolean;
  };
  const existingByUid = new Map<string, ExistingResponseInfo>();
  const existingUidBySid = new Map<string, string>();
  const existingUidByEmail = new Map<string, string>();
  for (const r of respRows) {
    const uid = String(r.user_id || '').trim();
    if (!uid) continue;
    const sid = String(r.student_id || '').trim();
    const email = String(r.email || '').trim().toLowerCase();
    const meta = r.meta && typeof r.meta === 'object' ? (r.meta as Record<string, unknown>) : {};
    const importedFromSheet = meta.importedFromSheet === true || String(meta.importedFromSheet) === 'true';
    const hasNativeAnswers = isNonEmptyAnswers(r.answers) && !importedFromSheet;
    existingByUid.set(uid, { userId: uid, hasNativeAnswers, importedFromSheet });
    if (sid && (!existingUidBySid.has(sid) || !uid.startsWith('sheet_'))) {
      existingUidBySid.set(sid, uid);
    }
    if (email && (!existingUidByEmail.has(email) || !uid.startsWith('sheet_'))) {
      existingUidByEmail.set(email, uid);
    }
  }

  // กำหนดชุดคำถามเป้าหมายและจับคู่คอลัมน์ชีต → คำถาม
  let targetQuestions: SurveyQuestion[] = existingQuestions;
  let generatedMappings: ExternalFieldMapping[] = [];
  const colToQuestion = new Map<number, SurveyQuestion>();

  if (wantCreateQuestions) {
    const conv = convertExternalFieldsToSurvey(full.parsed.fields, { autoMapProfileFields: false });
    targetQuestions = conv.questions;
    generatedMappings = conv.mappings;
    const qById = new Map(conv.questions.map((q) => [q.id, q]));
    for (const m of conv.mappings) {
      if (m.source === 'question' && m.questionId) {
        const q = qById.get(m.questionId);
        const colMatch = m.externalFieldId.match(/^sheet_col_(\d+)$/);
        if (q && colMatch) {
          colToQuestion.set(Number(colMatch[1]), q);
        }
      }
    }
  } else if (existingQuestions.length > 0 && full.parsed.fields.length > 0) {
    const qById = new Map(existingQuestions.map((q) => [q.id, q]));
    const savedMappingByLabel = new Map<string, string>();
    for (const m of prevExt?.mappings || []) {
      if (m.source === 'question' && m.questionId && m.externalLabel) {
        savedMappingByLabel.set(m.externalLabel.trim().toLowerCase(), m.questionId);
      }
    }
    const unmatchedFields = [];
    for (const col of full.parsed.columns) {
      if (col.role !== 'question' || !col.field) continue;
      const savedQid = savedMappingByLabel.get(col.header.trim().toLowerCase());
      const exactQ =
        (savedQid ? qById.get(savedQid) : undefined) ||
        existingQuestions.find((q) => q.question.trim().toLowerCase() === col.header.trim().toLowerCase());
      if (exactQ) {
        colToQuestion.set(col.colIndex, exactQ);
      } else {
        unmatchedFields.push(col.field);
      }
    }
    if (unmatchedFields.length > 0) {
      const usedIds = new Set([...colToQuestion.values()].map((q) => q.id));
      const remainingQs = existingQuestions.filter((q) => !usedIds.has(q.id));
      const autoMaps = heuristicMatchExternalFields(unmatchedFields, remainingQs);
      for (const m of autoMaps) {
        if (m.source === 'question' && m.questionId) {
          const q = qById.get(m.questionId);
          const colMatch = m.externalFieldId.match(/^sheet_col_(\d+)$/);
          if (q && colMatch) {
            colToQuestion.set(Number(colMatch[1]), q);
          }
        }
      }
    }
  }

  // แปลงทุกแถวในชีตเป็นเรกคอร์ดพร้อมนำเข้า (dedupe ต่อคน เก็บแถวล่าสุด)
  const tsCols = full.parsed.columns.filter((c) => c.role === 'timestamp').map((c) => c.colIndex);
  const emailCols = full.parsed.columns.filter((c) => c.role === 'email').map((c) => c.colIndex);
  const sidCols = full.parsed.columns.filter((c) => c.role === 'studentId').map((c) => c.colIndex);
  const fullNameCols = full.parsed.columns.filter((c) => c.role === 'fullName').map((c) => c.colIndex);
  const firstNameCols = full.parsed.columns.filter((c) => c.role === 'firstName').map((c) => c.colIndex);
  const lastNameCols = full.parsed.columns.filter((c) => c.role === 'lastName').map((c) => c.colIndex);
  const deptCols = full.parsed.columns.filter((c) => c.role === 'department').map((c) => c.colIndex);

  type PreparedSheetRow = {
    rowNumber: number;
    userId: string;
    studentId: string;
    email: string;
    userName: string;
    department: string;
    matchedRegistered: boolean;
    matchedBy: 'studentId' | 'email' | 'name' | 'roster' | 'sheet_only';
    submittedAt: Date | null;
    answers: Record<string, SurveyAnswerValue>;
  };

  const preparedByUid = new Map<string, PreparedSheetRow>();
  const obsoleteSyntheticUids = new Set<string>();

  for (let idx = 0; idx < full.rows.length; idx++) {
    const row = full.rows[idx];
    const rowNumber = idx + 2;

    let email = emailCols.map((ci) => row[ci]).find(Boolean)?.toLowerCase() || '';
    let studentId =
      sidCols.map((ci) => row[ci]?.match(STUDENT_ID_SCAN_RE)?.[1] || '').find(Boolean) || '';

    if (!email || !studentId) {
      for (const cell of row) {
        if (!cell) continue;
        if (!email) {
          const em = cell.match(EMAIL_SCAN_RE);
          if (em) email = em[1].toLowerCase();
        }
        if (!studentId) {
          const sidM = cell.match(STUDENT_ID_SCAN_RE);
          if (sidM) studentId = sidM[1];
        }
      }
    }
    if (!studentId && email) {
      const psu = email.match(/^(\d{8,12})@psu\.ac\.th$/);
      if (psu) studentId = psu[1];
    }

    const explicitFull = fullNameCols.map((ci) => row[ci]).find(Boolean) || '';
    const explicitFirst = firstNameCols.map((ci) => row[ci]).find(Boolean) || '';
    const explicitLast = lastNameCols.map((ci) => row[ci]).find(Boolean) || '';
    const rawName = explicitFull || [explicitFirst, explicitLast].filter(Boolean).join(' ').trim();
    const rawDept = deptCols.map((ci) => row[ci]).find(Boolean) || '';
    const rawTs = tsCols.map((ci) => row[ci]).find(Boolean) || '';
    const submittedAt = parseSheetTimestamp(rawTs);

    let matchedRec: IdentityRecord | undefined;
    let matchedBy: PreparedSheetRow['matchedBy'] = 'sheet_only';
    if (studentId && recordBySid.has(studentId)) {
      matchedRec = recordBySid.get(studentId);
      matchedBy = 'studentId';
    } else if (email && recordByEmail.has(email)) {
      matchedRec = recordByEmail.get(email);
      matchedBy = 'email';
    } else if (rawName) {
      const nk = normalizeThaiNameKey(rawName);
      if (nk && recordByName.has(nk)) {
        matchedRec = recordByName.get(nk);
        matchedBy = 'name';
      }
    }

    const matchedRoster =
      (studentId ? rosterBySid.get(studentId) : undefined) ||
      (email ? rosterByEmail.get(email) : undefined);

    const existingUid =
      (studentId ? existingUidBySid.get(studentId) : undefined) ||
      (email ? existingUidByEmail.get(email) : undefined);

    const realUid = matchedRec?.userId || matchedRoster?.firebaseUid || '';
    if (!matchedRec && matchedRoster?.firebaseUid) {
      matchedBy = 'roster';
    }

    // ถ้าเคยเก็บเป็นรหัสชั่วคราว sheet_* แต่ตอนนี้จับคู่บัญชีจริงได้แล้ว → อัปเกรดเป็น userId จริงและลบแถวซ้ำชั่วคราว
    if (realUid && existingUid && existingUid.startsWith('sheet_') && existingUid !== realUid) {
      obsoleteSyntheticUids.add(existingUid);
    }

    let userId = realUid || existingUid || '';
    if (!userId) {
      if (studentId) userId = `sheet_sid:${studentId}`;
      else if (email) userId = `sheet_email:${email}`;
      else userId = `sheet_row:${full.spreadsheetId.slice(0, 12)}_${rowNumber}`;
    }

    const finalStudentId = matchedRec?.studentId || studentId || matchedRoster?.studentId || '';
    const finalEmail = matchedRec?.email || email || matchedRoster?.email || '';
    const finalName =
      matchedRec?.userName ||
      rawName ||
      matchedRoster?.userName ||
      (finalStudentId ? `ผู้ตอบ ${finalStudentId}` : `ผู้ตอบจากชีต แถวที่ ${rowNumber}`);
    const finalDept = matchedRec?.department || rawDept || matchedRoster?.department || '';

    const answers: Record<string, SurveyAnswerValue> = {};
    for (const [colIndex, q] of colToQuestion.entries()) {
      const cellVal = row[colIndex] ?? '';
      const normalized = normalizeSheetCellToSurveyValue(cellVal, q);
      if (normalized !== null) {
        answers[q.id] = normalized;
      }
    }

    preparedByUid.set(userId, {
      rowNumber,
      userId,
      studentId: finalStudentId,
      email: finalEmail,
      userName: finalName,
      department: finalDept,
      matchedRegistered: Boolean(matchedRec),
      matchedBy,
      submittedAt,
      answers,
    });
  }

  const preparedRows = Array.from(preparedByUid.values());
  const targetRows = nextImportAll
    ? preparedRows
    : preparedRows.filter((r) => r.matchedRegistered);

  const matchedRegisteredCount = preparedRows.filter((r) => r.matchedRegistered).length;
  const additionalSheetOnlyCount = preparedRows.length - matchedRegisteredCount;
  const matchedPending = preparedRows
    .filter((r) => r.matchedRegistered && !existingByUid.has(r.userId))
    .map((r) => ({
      userId: r.userId,
      studentId: r.studentId,
      userName: r.userName,
      email: r.email,
      department: r.department,
      matchedBy: r.matchedBy === 'email' ? ('email' as const) : ('studentId' as const),
    }));

  const existingNativeProtected = targetRows.filter(
    (r) => existingByUid.get(r.userId)?.hasNativeAnswers
  ).length;

  let imported = 0;
  let updated = 0;
  let skippedExistingNative = 0;
  let questionsCreated = 0;
  let updatedSurveyConfig: SurveyConfig | undefined;

  const shouldSaveConfig =
    options.importResponses === true ||
    options.saveSheetLink === true ||
    options.regenerateWebhookSecret === true;

  if (shouldSaveConfig) {
    const hasLiveFormUrl = Boolean(prevExt?.formUrl?.trim());
    const nextExt: ExternalFormConfig = {
      enabled: hasLiveFormUrl ? Boolean(prevExt?.enabled) : false,
      provider: prevExt?.provider || 'google_forms',
      mode: prevExt?.mode || 'direct_gate',
      formUrl: prevExt?.formUrl || '',
      ...prevExt,
      responseSheetUrl: sheetUrl,
      autoSyncSheet: nextAutoSync,
      sheetAutoSyncImportAll: nextImportAll,
      lastSheetRowCount: full.rowCount,
      sheetWebhookSecret: webhookSecret,
      ...(options.importResponses === true
        ? {
            lastSheetSyncedAt: nowIso,
            lastSheetFingerprint: full.fingerprint,
          }
        : {}),
      ...(wantCreateQuestions && (!prevExt?.fields || prevExt.fields.length === 0)
        ? {
            fields: full.parsed.fields,
            mappings: generatedMappings,
            analyzedAt: nowIso,
          }
        : {}),
    };

    const nextCfg: SurveyConfig = {
      ...(cfg || { enabled: false, questions: [] }),
      enabled: cfg ? Boolean(cfg.enabled) : false,
      title: cfg?.title || full.sheetTitle,
      questions: wantCreateQuestions ? targetQuestions : existingQuestions,
      externalForm: nextExt,
    };
    if (wantCreateQuestions) {
      questionsCreated = targetQuestions.length;
    }

    await sql`
      update activities
      set survey_config = ${JSON.stringify(nextCfg)}::jsonb,
          updated_at = now()
      where id = ${String(act.id)}
    `;
    updatedSurveyConfig = nextCfg;
  }

  if (options.importResponses === true && targetRows.length > 0) {
    // ลบแถว synthetic เก่าที่อัปเกรดเป็น userId จริงแล้ว (ป้องกันซ้ำซ้อน)
    if (obsoleteSyntheticUids.size > 0) {
      const obsoleteArr = Array.from(obsoleteSyntheticUids);
      await sql`
        delete from survey_responses
        where upper(activity_code) = ${activityCode}
          and user_id = any(${obsoleteArr}::text[])
          and coalesce(meta->>'importedFromSheet', '') = 'true'
      `;
    }

    const activeExt = updatedSurveyConfig?.externalForm || prevExt;
    const CHUNK = 200;
    const actor = options.actorEmail || 'auto-sync';

    for (let i = 0; i < targetRows.length; i += CHUNK) {
      const chunk = targetRows.slice(i, i + CHUNK);
      const ids = chunk.map(() => randomUUID());
      const uids = chunk.map((r) => r.userId);
      const emails = chunk.map((r) => r.email);
      const sids = chunk.map((r) => r.studentId);
      const names = chunk.map((r) => r.userName);
      const answersArr = chunk.map((r) => JSON.stringify(r.answers));
      const metasArr = chunk.map((row) =>
        JSON.stringify({
          department: row.department,
          email: row.email,
          externalMode: activeExt?.mode || 'direct_gate',
          externalProvider: activeExt?.provider || 'google_forms',
          externalUrl: activeExt?.formUrl || '',
          sheetVerified: true,
          importedFromSheet: true,
          sheetRowNumber: row.rowNumber,
          sheetSpreadsheetId: full.spreadsheetId,
          sheetMatchedBy: row.matchedBy,
          importedByAdmin: actor,
          importedAt: nowIso,
          externalSync: {
            status: 'confirmed',
            provider: activeExt?.provider || 'google_forms',
            syncedAt: nowIso,
          },
        })
      );
      const submittedArr = chunk.map((r) =>
        r.submittedAt ? r.submittedAt.toISOString() : nowIso
      );

      const res = (await sql`
        insert into survey_responses (
          id, activity_id, activity_code, activity_name,
          user_id, email, student_id, user_name,
          answers, other_answers, meta, submitted_at
        )
        select
          t.id,
          ${String(act.id)},
          ${canonicalCode},
          ${String(act.activity_name || canonicalCode)},
          t.user_id,
          t.email,
          t.student_id,
          t.user_name,
          t.answers::jsonb,
          '{}'::jsonb,
          t.meta::jsonb,
          t.submitted_at::timestamptz
        from unnest(
          ${ids}::text[],
          ${uids}::text[],
          ${emails}::text[],
          ${sids}::text[],
          ${names}::text[],
          ${answersArr}::text[],
          ${metasArr}::text[],
          ${submittedArr}::text[]
        ) as t(id, user_id, email, student_id, user_name, answers, meta, submitted_at)
        on conflict (activity_code, user_id) do update set
          email = coalesce(nullif(excluded.email, ''), survey_responses.email),
          student_id = coalesce(nullif(excluded.student_id, ''), survey_responses.student_id),
          user_name = coalesce(nullif(excluded.user_name, ''), survey_responses.user_name),
          answers = excluded.answers,
          meta = coalesce(survey_responses.meta, '{}'::jsonb) || excluded.meta,
          submitted_at = coalesce(excluded.submitted_at, survey_responses.submitted_at)
        where survey_responses.answers = '{}'::jsonb
           or coalesce(survey_responses.meta->>'importedFromSheet', '') = 'true'
        returning (xmax = 0) as inserted
      `) as Array<{ inserted?: boolean }>;

      let chunkInserted = 0;
      let chunkUpdated = 0;
      for (const r of res) {
        if (r.inserted) chunkInserted++;
        else chunkUpdated++;
      }
      imported += chunkInserted;
      updated += chunkUpdated;
      skippedExistingNative += Math.max(0, chunk.length - res.length);
    }

    lastCheckedMsByCode.set(activityCode, Date.now());
  }

  return {
    ok: true,
    activityId: String(act.id),
    activityCode: canonicalCode,
    activityDepartment: String(act.department || ''),
    sheetTitle: full.sheetTitle,
    firstTabTitle: full.firstTabTitle,
    selectedTabGid: full.selectedTabGid,
    serviceAccountEmail: full.serviceAccountEmail,
    rowCount: full.rowCount,
    uniqueRespondentCount: preparedRows.length,
    questionColumnsCount: full.parsed.fields.length,
    mappedQuestionsCount: colToQuestion.size,
    existingQuestionsCount: existingQuestions.length,
    willCreateQuestions: wantCreateQuestions,
    questionsCreated,
    matchedRegisteredCount,
    additionalSheetOnlyCount,
    existingNativeProtected,
    matchedCount: matchedPending.length,
    imported,
    updated,
    skippedExistingNative,
    skippedUnchanged: false,
    changed: imported > 0 || updated > 0 || questionsCreated > 0,
    autoSyncSheet: nextAutoSync,
    lastSheetSyncedAt: options.importResponses === true ? nowIso : prevExt?.lastSheetSyncedAt || nowIso,
    sheetWebhookSecret: webhookSecret,
    matchedPending: matchedPending.slice(0, 50),
    detectedQuestions: full.parsed.fields.slice(0, 30).map((f) => ({
      fieldId: f.fieldId,
      label: f.label,
      type: f.inferredType,
      optionsCount: f.options?.length ?? 0,
    })),
    ...(updatedSurveyConfig ? { updatedSurveyConfig } : {}),
  };
}

/**
 * ตรวจและดึงข้อมูลชีตอัตโนมัติแบบปลอดภัย (ไม่โยน error ให้หน้าหลักพัง)
 * มี cooldown 45 วินาที + ป้องกันการเรียกซ้อนพร้อมกัน (in-flight dedupe) + ตรวจ SHA-256 fingerprint
 */
export async function maybeAutoSyncActivitySheet(
  activityCode: string,
  opts?: { force?: boolean; cooldownMs?: number; actorEmail?: string }
): Promise<AutoSyncOutcome> {
  if (!isDbConfigured()) {
    return { attempted: false, changed: false, imported: 0, updated: 0 };
  }
  const code = activityCode.trim().toUpperCase();
  if (!code) {
    return { attempted: false, changed: false, imported: 0, updated: 0 };
  }

  const cooldownMs = opts?.cooldownMs ?? DEFAULT_COOLDOWN_MS;
  if (!opts?.force) {
    const last = lastCheckedMsByCode.get(code) ?? 0;
    if (Date.now() - last < cooldownMs) {
      return { attempted: false, skippedCooldown: true, changed: false, imported: 0, updated: 0 };
    }
  }

  const inflight = inflightAutoSyncByCode.get(code);
  if (inflight) return inflight;

  const task = (async (): Promise<AutoSyncOutcome> => {
    try {
      const sql = getSql();
      const rows = (await sql`
        select survey_config
        from activities
        where upper(activity_code) = ${code}
        limit 1
      `) as Array<{ survey_config?: SurveyConfig | null }>;
      const cfg = rows[0]?.survey_config;
      if (!isActivitySheetAutoSyncEnabled(cfg)) {
        lastCheckedMsByCode.set(code, Date.now());
        return { attempted: false, changed: false, imported: 0, updated: 0 };
      }

      const result = await syncExternalResponseSheetForActivity({
        activityCode: code,
        importResponses: true,
        saveSheetLink: true,
        onlyIfChanged: true,
        actorEmail: opts?.actorEmail || 'auto-sync',
      });
      lastCheckedMsByCode.set(code, Date.now());
      return {
        attempted: true,
        skippedUnchanged: result.skippedUnchanged,
        changed: result.changed,
        imported: result.imported,
        updated: result.updated,
        rowCount: result.rowCount,
        syncedAt: result.lastSheetSyncedAt,
      };
    } catch (err) {
      lastCheckedMsByCode.set(code, Date.now());
      const msg = err instanceof Error ? err.message : 'ดึงข้อมูลชีตอัตโนมัติไม่สำเร็จ';
      console.warn(`[externalSheetAutoSync] ${code}: ${msg}`);
      return {
        attempted: true,
        changed: false,
        imported: 0,
        updated: 0,
        error: msg,
      };
    } finally {
      inflightAutoSyncByCode.delete(code);
    }
  })();

  inflightAutoSyncByCode.set(code, task);
  return task;
}

/** ซิงก์ชีตคำตอบอัตโนมัติทุกกิจกรรมที่ผูกชีตและเปิด autoSyncSheet ไว้ (สำหรับ Vercel Cron) */
export async function autoSyncAllLinkedResponseSheets(opts?: {
  limit?: number;
  actorEmail?: string;
}): Promise<{
  scanned: number;
  syncedChanged: number;
  skippedUnchanged: number;
  imported: number;
  updated: number;
  errors: Array<{ activityCode: string; error: string }>;
}> {
  if (!isDbConfigured()) {
    return { scanned: 0, syncedChanged: 0, skippedUnchanged: 0, imported: 0, updated: 0, errors: [] };
  }
  const limit = Math.max(1, Math.min(100, opts?.limit ?? 30));
  const sql = getSql();
  const rows = (await sql`
    select activity_code
    from activities
    where coalesce(survey_config->'externalForm'->>'responseSheetUrl', '') <> ''
      and coalesce(survey_config->'externalForm'->>'autoSyncSheet', 'true') <> 'false'
    order by updated_at desc
    limit ${limit}
  `) as Array<{ activity_code?: string }>;

  let syncedChanged = 0;
  let skippedUnchanged = 0;
  let imported = 0;
  let updated = 0;
  const errors: Array<{ activityCode: string; error: string }> = [];

  for (const row of rows) {
    const code = String(row.activity_code || '').trim().toUpperCase();
    if (!code) continue;
    const outcome = await maybeAutoSyncActivitySheet(code, {
      force: true,
      actorEmail: opts?.actorEmail || 'cron-auto-sync',
    });
    if (outcome.error) {
      errors.push({ activityCode: code, error: outcome.error });
    } else if (outcome.changed) {
      syncedChanged++;
      imported += outcome.imported;
      updated += outcome.updated;
    } else if (outcome.skippedUnchanged) {
      skippedUnchanged++;
    }
  }

  return {
    scanned: rows.length,
    syncedChanged,
    skippedUnchanged,
    imported,
    updated,
    errors,
  };
}
