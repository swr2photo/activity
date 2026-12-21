import { after, NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { ApiAuthError, verifyUserToken } from '@/lib/apiAuth';
import { getSql, isDbConfigured } from '@/lib/db';
import { getSurveyWindowStatus } from '@/lib/surveyWindow';
import { findCheckedInLinkedSignupForActivity, notifyLinkedSignupsOnSurveySubmit } from '@/lib/eventActivityLink';
import { missingSessions, missingSessionsMessage, requiredSurveySessions } from '@/lib/surveyAccess';
import { notifySurveyDone } from '@/lib/userNotify';
import { getMaxFiles, isOwnSurveyFile, normalizeQuestionType, type SurveyAnswerValue, type SurveyConfig } from '@/lib/surveyModel';
import { hasExternalSurveyEnabled } from '@/lib/externalSurveyCore';
import { relaySubmissionToExternalForm, type ExternalRelayResult } from '@/lib/externalSurveyAi';
import { verifyExternalProofScreenshot } from '@/lib/externalProofVerifier';
import { verifyStudentInExternalResponseSheet } from '@/lib/externalSheetVerify';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type SurveySubmitBody = {
  activityId?: string;
  activityCode: string;
  activityName?: string;
  studentId?: string;
  userName?: string;
  answers: Record<string, unknown>;
  otherAnswers?: Record<string, string>;
  meta?: Record<string, unknown>;
};

/** POST /api/surveys — บันทึกแบบประเมินหลังจบกิจกรรมลง Neon PostgreSQL */
export async function POST(req: NextRequest) {
  try {
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'ระบบฐานข้อมูลยังไม่พร้อมใช้งาน' }, { status: 503 });
    }
    const authUser = await verifyUserToken(req);
    const body = (await req.json()) as SurveySubmitBody;

    const activityCode = String(body?.activityCode || '').trim().toUpperCase();
    if (!activityCode) {
      return NextResponse.json({ error: 'กรุณาระบุรหัสกิจกรรม' }, { status: 400 });
    }
    if (!body?.answers || typeof body.answers !== 'object') {
      return NextResponse.json({ error: 'ข้อมูลคำตอบไม่ถูกต้อง' }, { status: 400 });
    }

    const sql = getSql();
    const actRows = (await sql`
      select id, activity_code, activity_name, end_date_time, sessions, survey_config
      from activities
      where upper(activity_code) = ${activityCode}
      limit 1
    `) as Record<string, unknown>[];

    if (!actRows.length) {
      return NextResponse.json({ error: 'ไม่พบข้อมูลกิจกรรม' }, { status: 404 });
    }
    const act = actRows[0];

    const cfg = (act.survey_config && typeof act.survey_config === 'object' ? act.survey_config : null) as SurveyConfig | null;
    const extCfg = cfg?.externalForm?.enabled && cfg.externalForm.formUrl?.trim() ? cfg.externalForm : null;
    const isDirectExternal = extCfg?.mode === 'direct_gate';

    // ตรวจช่วงเวลาเปิดแบบประเมิน (ถ้ากิจกรรมมี surveyConfig)
    if (cfg) {
      const win = getSurveyWindowStatus({
        enabled: cfg.enabled,
        questionsLength: Array.isArray(cfg.questions) ? cfg.questions.length : 0,
        hasExternalForm: hasExternalSurveyEnabled(cfg),
        openAt: cfg.openAt,
        closeAt: cfg.closeAt,
        surveyOpenMinutes: cfg.surveyOpenMinutes,
        forceOpenUntil: cfg.forceOpenUntil,
        userForceOpenUntil: cfg.userForceOpenUntil,
        userId: authUser.uid,
        endDateTime: act.end_date_time,
        sessions: Array.isArray(act.sessions) ? act.sessions : [],
      });
      if (!win.open) {
        return NextResponse.json(
          { error: 'ขณะนี้ยังไม่เปิดให้ทำแบบประเมิน หรือหมดเวลาทำแบบประเมินแล้ว' },
          { status: 403 }
        );
      }
    }

    const email = String(authUser.email || '').trim().toLowerCase();
    const psuId = /^\d{8,12}@psu\.ac\.th$/.test(email) ? email.split('@')[0] : '';
    const studentId = psuId || String(body.studentId || '').trim();
    const id = randomUUID();

    // ตรวจเงื่อนไขเพิ่มเติมสำหรับโหมดเปิดฟอร์มภายนอกโดยตรง (direct_gate)
    const rawMeta = body.meta && typeof body.meta === 'object' ? { ...body.meta } : {};
    if (isDirectExternal && extCfg) {
      if (rawMeta.externalConfirmed !== true) {
        return NextResponse.json({ error: 'กรุณาเปิดทำแบบประเมินภายนอกและกดยืนยันก่อนส่ง' }, { status: 400 });
      }

      // 1) ตรวจสถานะ 2 ทางผ่าน Google Sheet เก็บคำตอบ (ถ้าแอดมินผูก responseSheetUrl ไว้)
      let sheetVerified = false;
      if (extCfg.responseSheetUrl?.trim()) {
        const sheetCheck = await verifyStudentInExternalResponseSheet(extCfg.responseSheetUrl, {
          studentId,
          email,
        });
        if (sheetCheck.found) {
          sheetVerified = true;
          rawMeta.sheetVerified = true;
          rawMeta.sheetMatchedBy = sheetCheck.matchedBy;
        } else if (sheetCheck.error) {
          rawMeta.sheetVerifyError = sheetCheck.error;
        } else if (!extCfg.requireProofScreenshot && !extCfg.completionCode?.trim()) {
          return NextResponse.json(
            {
              error:
                'ยังไม่พบคำตอบของคุณใน Google Sheet ปลายทาง — กรุณากดส่งแบบประเมินให้เรียบร้อยก่อน (หากเพิ่งส่ง รอประมาณ 5–10 วินาทีแล้วกดยืนยันอีกครั้ง)',
            },
            { status: 400 }
          );
        }
      }

      // 2) ตรวจภาพหลักฐาน (บังคับเฉพาะกรณีที่ยังไม่ได้ยืนยันผ่านชีต 2 ทาง)
      if (extCfg.requireProofScreenshot && !sheetVerified) {
        const proofPath = typeof rawMeta.externalProofPath === 'string' ? rawMeta.externalProofPath.trim() : '';
        if (!proofPath || !isOwnSurveyFile(proofPath, activityCode, authUser.uid)) {
          return NextResponse.json({ error: 'กรุณาอัปโหลดภาพหน้าจอยืนยันการส่งแบบประเมินก่อนกดยืนยัน' }, { status: 400 });
        }
        rawMeta.externalProofPath = proofPath;

        if (extCfg.aiVerifyProof !== false) {
          const verification = await verifyExternalProofScreenshot({
            proofPath,
            activityCode,
            expectedProvider: extCfg.provider,
            expectedTitle: extCfg.detectedTitle || cfg?.title,
          });
          rawMeta.externalProofVerification = verification;
          if (extCfg.strictAiProof && verification.verdict === 'suspicious') {
            return NextResponse.json(
              { error: `ภาพหลักฐานไม่ผ่านการตรวจสอบอัตโนมัติ: ${verification.reason}` },
              { status: 400 }
            );
          }
        }
      }

      // 3) ตรวจรหัสยืนยันท้ายฟอร์ม (บังคับเฉพาะกรณีที่ยังไม่ได้ยืนยันผ่านชีต 2 ทาง)
      if (extCfg.completionCode?.trim() && !sheetVerified) {
        const supplied = String(rawMeta.completionCode || '').trim().toLowerCase();
        if (supplied !== extCfg.completionCode.trim().toLowerCase()) {
          return NextResponse.json({ error: 'รหัสยืนยันท้ายแบบประเมินไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง' }, { status: 400 });
        }
        rawMeta.completionCodeVerified = true;
      }
      delete rawMeta.completionCode;
      rawMeta.externalMode = 'direct_gate';
      rawMeta.externalProvider = extCfg.provider;
      rawMeta.externalUrl = extCfg.formUrl;
      rawMeta.externalSync = {
        status: 'confirmed',
        provider: extCfg.provider,
        syncedAt: new Date().toISOString(),
        sheetVerified,
      };
    }

    // คำถามอัปโหลดไฟล์: ต้องเป็นไฟล์ที่ผู้ใช้คนนี้อัปโหลดให้กิจกรรมนี้เท่านั้น (กันอ้างไฟล์ของคนอื่น)
    const cfgQuestions = Array.isArray(cfg?.questions) ? cfg.questions : [];
    if (!isDirectExternal) {
      for (const q of cfgQuestions) {
        if (normalizeQuestionType(q.type) !== 'file_upload') continue;
        const v = (body.answers as Record<string, unknown>)[q.id];
        if (v === undefined || v === null || v === '') continue;
        const files = Array.isArray(v) ? v.map(String) : [String(v)];
        if (files.length > getMaxFiles(q) || files.some((f) => !isOwnSurveyFile(f, activityCode, authUser.uid))) {
          return NextResponse.json({ error: `ไฟล์ของคำถาม "${q.question}" ไม่ถูกต้อง — ลบแล้วอัปโหลดใหม่` }, { status: 400 });
        }
      }
    }

    // ต้องเข้าร่วมกิจกรรมก่อน — กิจกรรมหลายรอบต้องเช็กอินรอบที่แอดมินกำหนด (surveyConfig.sessionEligibility)
    const sessions = Array.isArray(act.sessions) ? (act.sessions as Array<{ id?: unknown; name?: unknown }>) : [];
    const [rec] = (await sql`
      select checked_in_sessions from activity_records
      where upper(activity_code) = ${activityCode}
        and (user_id = ${authUser.uid} or (${psuId} <> '' and student_id = ${psuId}))
      order by registered_at desc
      limit 1
    `) as Array<{ checked_in_sessions: unknown }>;
    if (!rec) {
      // เช็กอินผ่านบัตรเข้างานของงานที่เชื่อมไว้ นับเป็นการเข้าร่วม (เฉพาะกิจกรรมที่ไม่มีหลายรอบ)
      const linked = sessions.length
        ? null
        : await findCheckedInLinkedSignupForActivity(activityCode, { uid: authUser.uid, email, studentId: psuId });
      if (!linked) {
        return NextResponse.json({ error: 'ต้องลงทะเบียนเข้าร่วมกิจกรรมนี้ก่อนจึงจะทำแบบประเมินได้' }, { status: 403 });
      }
    } else if (sessions.length) {
      const missing = missingSessions(
        requiredSurveySessions(sessions, act.survey_config),
        Array.isArray(rec.checked_in_sessions) ? rec.checked_in_sessions : []
      );
      if (missing.length) {
        return NextResponse.json({ error: missingSessionsMessage(missing), code: 'SESSIONS_INCOMPLETE' }, { status: 403 });
      }
    }

    try {
      await sql`
        insert into survey_responses (
          id, activity_id, activity_code, activity_name,
          user_id, email, student_id, user_name,
          answers, other_answers, meta, submitted_at
        ) values (
          ${id}, ${act.id}, ${String(act.activity_code)}, ${String(body.activityName || act.activity_name || activityCode)},
          ${authUser.uid}, ${email}, ${studentId}, ${String(body.userName || '').trim()},
          ${JSON.stringify(body.answers)}::jsonb,
          ${JSON.stringify(body.otherAnswers || {})}::jsonb,
          ${JSON.stringify(rawMeta)}::jsonb,
          now()
        )
      `;
    } catch (insertErr: unknown) {
      const code = insertErr && typeof insertErr === 'object' && 'code' in insertErr ? String((insertErr as { code?: unknown }).code || '') : '';
      if (code === '23505') {
        return NextResponse.json({ error: 'คุณได้ส่งแบบประเมินสำหรับกิจกรรมนี้ไปแล้ว' }, { status: 409 });
      }
      throw insertErr;
    }

    // โหมด mirror: ส่งต่อคำตอบไปยัง Google Forms สาธารณะอัตโนมัติ หรือเตรียมลิงก์ Pre-fill / ผู้ช่วยคัดลอก
    let externalSync: ExternalRelayResult | undefined;
    if (extCfg && extCfg.mode === 'mirror') {
      externalSync = await relaySubmissionToExternalForm({
        externalForm: extCfg,
        questions: cfgQuestions,
        answers: body.answers as Record<string, SurveyAnswerValue>,
        otherAnswers: body.otherAnswers || {},
        profile: {
          studentId,
          firstName: typeof rawMeta.firstName === 'string' ? rawMeta.firstName : undefined,
          lastName: typeof rawMeta.lastName === 'string' ? rawMeta.lastName : undefined,
          fullName: String(body.userName || '').trim() || undefined,
          email: email || (typeof rawMeta.email === 'string' ? rawMeta.email : undefined),
          department: typeof rawMeta.department === 'string' ? rawMeta.department : undefined,
          activityCode,
          activityName: String(act.activity_name || activityCode),
        },
      });
      const syncMeta = {
        ...rawMeta,
        externalMode: 'mirror',
        externalProvider: extCfg.provider,
        externalUrl: extCfg.formUrl,
        externalSync: {
          status: externalSync.status,
          provider: externalSync.provider,
          syncedAt: externalSync.syncedAt,
          reason: externalSync.reason,
          supportsPrefill: externalSync.supportsPrefill,
        },
      };
      await sql`
        update survey_responses set meta = ${JSON.stringify(syncMeta)}::jsonb where id = ${id}
      `.catch(() => {});
    }

    after(() => notifyLinkedSignupsOnSurveySubmit(activityCode));
    after(() =>
      notifySurveyDone({
        uid: authUser.uid,
        email,
        name: String(body.userName || '').trim() || null,
        code: activityCode,
        activityName: String(act.activity_name || activityCode),
        origin: req.nextUrl.origin,
      }).catch((e) => console.warn('[api/surveys] notify failed', e instanceof Error ? e.message : e))
    );
    return NextResponse.json({ ok: true, id, ...(externalSync ? { externalSync } : {}) });
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[api/surveys] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถบันทึกแบบประเมินได้ กรุณาลองใหม่' }, { status: 500 });
  }
}
