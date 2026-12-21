import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { canAccessDepartment } from '@/types/admin';
import { getSql, isDbConfigured } from '@/lib/db';
import {
  getResponseSheetServiceAccountEmail,
  readExternalResponseSheetFull,
} from '@/lib/externalSheetVerify';
import {
  convertExternalFieldsToSurvey,
  heuristicMatchExternalFields,
  normalizeSheetCellToSurveyValue,
  parseSheetTimestamp,
  type ExternalFieldMapping,
  type ExternalFormConfig,
} from '@/lib/externalSurveyCore';
import type { SurveyAnswerValue, SurveyConfig, SurveyQuestion } from '@/lib/surveyModel';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const STUDENT_ID_SCAN_RE = /\b(\d{8,12})\b/;
const EMAIL_SCAN_RE = /([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/i;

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

/** GET /api/admin/surveys/verify-sheet — คืนค่าอีเมล Service Account เพื่อให้แอดมินคัดลอกไปแชร์ Viewer ใน Google Sheet */
export async function GET(req: NextRequest) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    return NextResponse.json(
      { serviceAccountEmail: getResponseSheetServiceAccountEmail() },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'เกิดข้อผิดพลาด' }, { status: 500 });
  }
}

/**
 * POST /api/admin/surveys/verify-sheet
 * อ่าน/แนบลิงก์ Google Sheet เก็บคำตอบของฟอร์มภายนอก (ใช้ได้ทั้งแบบ 2-Way และกรณีย้อนหลังเมื่อแบบฟอร์มปิดไปแล้ว)
 * - preview (importResponses = false): ตรวจหัวคำถาม จำนวนแถว จำนวนผู้เข้าร่วมที่จับคู่ได้ และรายการที่รอซิงก์
 * - import (importResponses = true):
 *   1) บันทึกลิงก์ responseSheetUrl ไว้บนกิจกรรม (แม้ยังไม่มีแบบประเมินหรือฟอร์มปิดไปแล้ว)
 *   2) สร้างคำถามอัตโนมัติจากหัวคอลัมน์ชีต (เมื่อยังไม่มีคำถาม หรือแอดมินสั่งสร้าง)
 *   3) นำเข้า "คำตอบจริงของทุกคนในชีต" ลง survey_responses แบบ idempotent (ไม่ทับคำตอบจากเว็บที่มีอยู่แล้ว)
 */
export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'ระบบฐานข้อมูลยังไม่พร้อมใช้งาน' }, { status: 503 });
    }

    const body = (await req.json().catch(() => null)) as {
      activityCode?: string;
      sheetUrl?: string;
      importResponses?: boolean;
      saveSheetLink?: boolean;
      createQuestionsFromSheet?: boolean;
      importAllRespondents?: boolean;
    } | null;

    const activityCode = String(body?.activityCode || '').trim().toUpperCase();
    const overrideSheetUrl = String(body?.sheetUrl || '').trim();

    // กรณีทดสอบอ่านชีตจากหน้า Builder ก่อนบันทึกกิจกรรม (ส่งมาเฉพาะ sheetUrl)
    if (!activityCode && overrideSheetUrl) {
      const full = await readExternalResponseSheetFull(overrideSheetUrl);
      return NextResponse.json(
        {
          ok: true,
          sheetTitle: full.sheetTitle,
          firstTabTitle: full.firstTabTitle,
          serviceAccountEmail: full.serviceAccountEmail,
          rowCount: full.rowCount,
          questionColumnsCount: full.parsed.fields.length,
          uniqueStudentIds: full.studentIds.size,
          uniqueEmails: full.emails.size,
          detectedQuestions: full.parsed.fields.slice(0, 20).map((f) => ({
            fieldId: f.fieldId,
            label: f.label,
            type: f.inferredType,
          })),
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (!activityCode) {
      return NextResponse.json({ error: 'กรุณาระบุรหัสกิจกรรมหรือลิงก์ชีต' }, { status: 400 });
    }

    const sql = getSql();
    const actRows = (await sql`
      select id, activity_code, activity_name, department, survey_config
      from activities
      where upper(activity_code) = ${activityCode}
      limit 1
    `) as Array<Record<string, unknown>>;
    if (!actRows.length) {
      return NextResponse.json({ error: 'ไม่พบข้อมูลกิจกรรม' }, { status: 404 });
    }
    const act = actRows[0];
    if (!canAccessDepartment(admin, String(act.department || ''))) {
      return NextResponse.json({ error: 'ไม่มีสิทธิ์เข้าถึงกิจกรรมของสังกัดนี้' }, { status: 403 });
    }

    const cfg = (
      act.survey_config && typeof act.survey_config === 'object' ? act.survey_config : null
    ) as SurveyConfig | null;
    const sheetUrl = overrideSheetUrl || cfg?.externalForm?.responseSheetUrl?.trim() || '';
    if (!sheetUrl) {
      return NextResponse.json(
        { error: 'กรุณาวางลิงก์ Google Sheet เก็บคำตอบก่อนตรวจสอบหรือนำเข้า' },
        { status: 400 }
      );
    }

    const [full, recRows, respRows] = await Promise.all([
      readExternalResponseSheetFull(sheetUrl),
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
    ]);

    // โหลด student_roster เพื่อผูก firebase_uid จริงแม้คนที่ไม่ได้เช็กอินผ่านเว็บ
    const sidArr = Array.from(full.studentIds);
    const emailArr = Array.from(full.emails);
    const rosterRows =
      sidArr.length > 0 || emailArr.length > 0
        ? ((await sql`
            select student_id, firebase_uid, first_name, last_name, email, department
            from student_roster
            where student_id = any(${sidArr})
               or lower(coalesce(email, '')) = any(${emailArr})
          `) as Array<Record<string, unknown>>)
        : [];

    // ─── สร้างดัชนีจับคู่ตัวตนผู้ตอบ ───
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
      if (sid && !existingUidBySid.has(sid)) existingUidBySid.set(sid, uid);
      if (email && !existingUidByEmail.has(email)) existingUidByEmail.set(email, uid);
    }

    // ─── กำหนดชุดคำถามเป้าหมายและจับคู่คอลัมน์ชีต → คำถาม ───
    const existingQuestions: SurveyQuestion[] = Array.isArray(cfg?.questions) ? cfg.questions : [];
    const wantCreateQuestions =
      full.parsed.fields.length > 0 &&
      (body?.createQuestionsFromSheet === true ||
        (body?.createQuestionsFromSheet !== false && existingQuestions.length === 0));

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
      for (const m of cfg?.externalForm?.mappings || []) {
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

    // ─── แปลงทุกแถวในชีตเป็นเรกคอร์ดพร้อมนำเข้า (dedupe ต่อคน เก็บแถวล่าสุด) ───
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

    for (let idx = 0; idx < full.rows.length; idx++) {
      const row = full.rows[idx];
      const rowNumber = idx + 2; // แถว 1 คือหัวตาราง

      let email = emailCols.map((ci) => row[ci]).find(Boolean)?.toLowerCase() || '';
      let studentId = sidCols
        .map((ci) => row[ci]?.match(STUDENT_ID_SCAN_RE)?.[1] || '')
        .find(Boolean) || '';

      // สแกนทั้งแถวเผื่อคอลัมน์รหัส นศ./อีเมล ตั้งชื่อแปลก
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

      // จับคู่ตัวตน: activity_records → existing survey_responses → student_roster → synthetic ID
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

      let userId = matchedRec?.userId || existingUid || matchedRoster?.firebaseUid || '';
      if (!matchedRec && matchedRoster?.firebaseUid) {
        matchedBy = 'roster';
      }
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

      // ถ้าผู้ตอบส่งซ้ำหลายแถวในชีต เก็บแถวล่าสุด (หรือแถวที่ตอบครบกว่า)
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
    const importAllRespondents = body?.importAllRespondents !== false;
    const targetRows = importAllRespondents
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

    // ─── บันทึกลิงก์ชีต / สร้างคำถามจากชีต / นำเข้าคำตอบจริง ───
    const shouldSaveConfig =
      body?.importResponses === true || body?.saveSheetLink === true;

    if (shouldSaveConfig) {
      const prevExt = cfg?.externalForm;
      const hasLiveFormUrl = Boolean(prevExt?.formUrl?.trim());
      const nextExt: ExternalFormConfig = {
        enabled: hasLiveFormUrl ? Boolean(prevExt?.enabled) : false,
        provider: prevExt?.provider || 'google_forms',
        mode: prevExt?.mode || 'direct_gate',
        formUrl: prevExt?.formUrl || '',
        ...prevExt,
        responseSheetUrl: sheetUrl,
        ...(wantCreateQuestions && (!prevExt?.fields || prevExt.fields.length === 0)
          ? {
              fields: full.parsed.fields,
              mappings: generatedMappings,
              analyzedAt: new Date().toISOString(),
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

    if (body?.importResponses === true && targetRows.length > 0) {
      const nowIso = new Date().toISOString();
      const prevExt = updatedSurveyConfig?.externalForm || cfg?.externalForm;
      const CHUNK = 200;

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
            externalMode: prevExt?.mode || 'direct_gate',
            externalProvider: prevExt?.provider || 'google_forms',
            externalUrl: prevExt?.formUrl || '',
            sheetVerified: true,
            importedFromSheet: true,
            sheetRowNumber: row.rowNumber,
            sheetSpreadsheetId: full.spreadsheetId,
            sheetMatchedBy: row.matchedBy,
            importedByAdmin: admin.email,
            importedAt: nowIso,
            externalSync: {
              status: 'confirmed',
              provider: prevExt?.provider || 'google_forms',
              syncedAt: nowIso,
            },
          })
        );
        const submittedArr = chunk.map((r) => (r.submittedAt ? r.submittedAt.toISOString() : nowIso));

        const res = (await sql`
          insert into survey_responses (
            id, activity_id, activity_code, activity_name,
            user_id, email, student_id, user_name,
            answers, other_answers, meta, submitted_at
          )
          select
            t.id,
            ${String(act.id)},
            ${String(act.activity_code)},
            ${String(act.activity_name || activityCode)},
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
    }

    return NextResponse.json(
      {
        ok: true,
        sheetTitle: full.sheetTitle,
        firstTabTitle: full.firstTabTitle,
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
        matchedPending: matchedPending.slice(0, 50),
        detectedQuestions: full.parsed.fields.slice(0, 30).map((f) => ({
          fieldId: f.fieldId,
          label: f.label,
          type: f.inferredType,
          optionsCount: f.options?.length ?? 0,
        })),
        ...(updatedSurveyConfig ? { updatedSurveyConfig } : {}),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[api/admin/surveys/verify-sheet] error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'ตรวจสอบชีตปลายทางไม่สำเร็จ' },
      { status: 500 }
    );
  }
}
