import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyUserToken } from '@/lib/apiAuth';
import { getSql, isDbConfigured } from '@/lib/db';
import { getPublicSiteConfig } from '@/lib/siteConfigServer';
import {
  isActivitySheetAutoSyncEnabled,
  maybeAutoSyncActivitySheet,
} from '@/lib/externalSheetAutoSync';
import { hasExternalSurveyEnabled } from '@/lib/externalSurveyCore';
import { getSurveyWindowStatus } from '@/lib/surveyWindow';
import { venueLabel } from '@/lib/eventDetails';
import {
  activityHasSurveyConfigured,
  ensureTranscriptTables,
  mapTranscriptConfigRow,
  mapTranscriptEntryRow,
} from '@/lib/transcriptDb';
import {
  buildTranscriptPersonKey,
  evaluateTranscriptAutoRule,
  normalizeStudentCheckStatus,
  normalizeStudentId,
  type TranscriptAuditFlag,
  type TranscriptEffectiveDecision,
} from '@/lib/transcriptCore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function resolveStudentIdentity(uid: string, authEmail?: string | null) {
  const sql = getSql();
  const email = String(authEmail || '').trim().toLowerCase();
  const rosterRows = (await sql`
    select student_id, first_name, last_name, email, department
    from student_roster
    where firebase_uid = ${uid}
       or (${email} <> '' and lower(coalesce(email, '')) = ${email})
    limit 1
  `) as Array<Record<string, unknown>>;

  const roster = rosterRows[0];
  const studentId = normalizeStudentId(roster?.student_id, email);
  const fullName = roster
    ? [roster.first_name, roster.last_name].filter(Boolean).join(' ').trim()
    : '';
  const department = roster?.department ? String(roster.department) : '';
  return { uid, email, studentId, fullName, department };
}

/**
 * GET /api/transcript/me
 * คืนรายการกิจกรรมทั้งหมดของนักศึกษาคนนี้พร้อมสถานะเช็กอิน แบบประเมิน เกณฑ์อนุญาตทรานสคริปต์
 * สถานะบันทึกจากมหาวิทยาลัย และผลการตรวจสอบของนักศึกษาเองจาก https://transcript.psu.ac.th/main/notifications
 */
export async function GET(req: NextRequest) {
  try {
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'ระบบฐานข้อมูลยังไม่พร้อมใช้งาน' }, { status: 503 });
    }
    const pubCfg = await getPublicSiteConfig();
    if (!pubCfg.transcriptSystemEnabled) {
      return NextResponse.json(
        {
          disabled: true,
          studentId: '',
          email: '',
          summary: {
            totalActivities: 0,
            totalHoursApproved: 0,
            totalHoursRecorded: 0,
            flaggedCount: 0,
            recordedCount: 0,
            studentConfirmedCount: 0,
          },
          items: [],
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }
    const authUser = await verifyUserToken(req);
    await ensureTranscriptTables();
    const identity = await resolveStudentIdentity(authUser.uid, authUser.email);
    const sql = getSql();

    const [recRows, survRows] = await Promise.all([
      sql`
        select activity_code, user_id, student_id, email, first_name, last_name, department, registered_at
        from activity_records
        where user_id = ${identity.uid}
           or (${identity.studentId} <> '' and student_id = ${identity.studentId})
           or (${identity.email} <> '' and lower(coalesce(email, '')) = ${identity.email})
        order by registered_at desc
        limit 250
      ` as Promise<Array<Record<string, unknown>>>,
      sql`
        select activity_code, user_id, student_id, email, user_name, meta, submitted_at
        from survey_responses
        where user_id = ${identity.uid}
           or (${identity.studentId} <> '' and student_id = ${identity.studentId})
           or (${identity.email} <> '' and lower(coalesce(email, '')) = ${identity.email})
        order by submitted_at desc
        limit 250
      ` as Promise<Array<Record<string, unknown>>>,
    ]);

    const codesSet = new Set<string>();
    const checkinByCode = new Map<string, Record<string, unknown>>();
    const surveyByCode = new Map<string, Record<string, unknown>>();
    let resolvedSid = identity.studentId;

    for (const r of recRows) {
      const code = String(r.activity_code || '').trim().toUpperCase();
      if (!code) continue;
      codesSet.add(code);
      if (!checkinByCode.has(code)) checkinByCode.set(code, r);
      if (!resolvedSid) resolvedSid = normalizeStudentId(r.student_id, r.email);
    }
    for (const s of survRows) {
      const code = String(s.activity_code || '').trim().toUpperCase();
      if (!code) continue;
      codesSet.add(code);
      if (!surveyByCode.has(code)) surveyByCode.set(code, s);
      if (!resolvedSid) resolvedSid = normalizeStudentId(s.student_id, s.email);
    }

    const codes = Array.from(codesSet);
    if (codes.length === 0) {
      return NextResponse.json(
        {
          studentId: resolvedSid,
          email: identity.email,
          summary: {
            totalActivities: 0,
            totalHoursApproved: 0,
            totalHoursRecorded: 0,
            flaggedCount: 0,
            recordedCount: 0,
            studentConfirmedCount: 0,
          },
          items: [],
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const personKey = buildTranscriptPersonKey({
      studentId: resolvedSid,
      email: identity.email,
      userId: identity.uid,
    });

    const [actRows, cfgRows, entryRows] = await Promise.all([
      sql`
        select id, activity_code, activity_name, department, location, venue_room,
               start_date_time, end_date_time, sessions, survey_config
        from activities
        where upper(activity_code) = any(${codes})
      ` as Promise<Array<Record<string, unknown>>>,
      sql`
        select * from activity_transcript_configs
        where upper(activity_code) = any(${codes})
      ` as Promise<Array<Record<string, unknown>>>,
      sql`
        select * from activity_transcript_entries
        where upper(activity_code) = any(${codes})
          and (
            person_key = ${personKey}
            or user_id = ${identity.uid}
            or (${resolvedSid} <> '' and student_id = ${resolvedSid})
          )
      ` as Promise<Array<Record<string, unknown>>>,
    ]);

    const actByCode = new Map(actRows.map((a) => [String(a.activity_code || '').toUpperCase(), a]));
    const cfgByCode = new Map(cfgRows.map((c) => [String(c.activity_code || '').toUpperCase(), c]));

    // หากนักศึกษาเช็กอินแล้วแต่ยังไม่มีผลแบบประเมิน และกิจกรรมผูก Google Sheet แบบ auto-sync ไว้ → ดึงอัปเดตอัตโนมัติ (สูงสุด 3 กิจกรรมต่อคำขอ มี cooldown 45 วิ)
    const syncCandidates = codes
      .filter((code) => {
        if (surveyByCode.has(code)) return false;
        const act = actByCode.get(code);
        return isActivitySheetAutoSyncEnabled(act?.survey_config as Record<string, unknown> | null);
      })
      .slice(0, 3);

    if (syncCandidates.length > 0) {
      const syncResults = await Promise.all(
        syncCandidates.map((code) =>
          maybeAutoSyncActivitySheet(code, { actorEmail: 'student-transcript-sync' })
        )
      );
      if (syncResults.some((r) => r.changed)) {
        const freshSurvRows = (await sql`
          select activity_code, user_id, student_id, email, user_name, meta, submitted_at
          from survey_responses
          where upper(activity_code) = any(${syncCandidates})
            and (
              user_id = ${identity.uid}
              or (${resolvedSid} <> '' and student_id = ${resolvedSid})
              or (${identity.email} <> '' and lower(coalesce(email, '')) = ${identity.email})
            )
          order by submitted_at desc
        `) as Array<Record<string, unknown>>;
        for (const s of freshSurvRows) {
          const code = String(s.activity_code || '').trim().toUpperCase();
          if (code && !surveyByCode.has(code)) {
            surveyByCode.set(code, s);
          }
        }
      }
    }

    const entryByCode = new Map<string, ReturnType<typeof mapTranscriptEntryRow>>();
    for (const raw of entryRows) {
      const mapped = mapTranscriptEntryRow(raw);
      if (!entryByCode.has(mapped.activityCode) || mapped.personKey === personKey) {
        entryByCode.set(mapped.activityCode, mapped);
      }
    }

    let totalHoursApproved = 0;
    let totalHoursRecorded = 0;
    let flaggedCount = 0;
    let recordedCount = 0;
    let studentConfirmedCount = 0;

    const items = codes
      .map((code) => {
        const act = actByCode.get(code);
        const rec = checkinByCode.get(code);
        const surv = surveyByCode.get(code);
        const hasCheckin = Boolean(rec);
        const hasSurvey = Boolean(surv);
        const surveyConfig =
          act?.survey_config && typeof act.survey_config === 'object'
            ? (act.survey_config as Record<string, unknown>)
            : null;
        const hasSurveyDefined = activityHasSurveyConfigured(surveyConfig) || hasSurvey;

        const cfg = mapTranscriptConfigRow(cfgByCode.get(code), code, {
          activityName: act?.activity_name ? String(act.activity_name) : code,
          hasSurvey: hasSurveyDefined,
        });
        const entry = entryByCode.get(code);

        const auditFlag: TranscriptAuditFlag =
          hasCheckin && hasSurvey
            ? 'complete'
            : hasCheckin
              ? 'checkin_no_survey'
              : 'survey_no_checkin';
        const flagged = auditFlag !== 'complete';

        const autoRec = evaluateTranscriptAutoRule(auditFlag, cfg);
        const adminDecision = entry?.adminDecision ?? 'auto';
        const effectiveDecision: TranscriptEffectiveDecision =
          adminDecision === 'approved'
            ? 'approved'
            : adminDecision === 'denied'
              ? 'denied'
              : autoRec;
        const uniStatus = entry?.uniStatus ?? 'not_submitted';
        const studentCheckStatus = entry?.studentCheckStatus ?? 'unchecked';

        const surveyWindow = surveyConfig
          ? getSurveyWindowStatus({
              enabled: Boolean(surveyConfig.enabled),
              questionsLength: Array.isArray(surveyConfig.questions) ? surveyConfig.questions.length : 0,
              hasExternalForm: hasExternalSurveyEnabled(surveyConfig),
              openAt: surveyConfig.openAt,
              closeAt: surveyConfig.closeAt,
              surveyOpenMinutes: Number(surveyConfig.surveyOpenMinutes || 0) || undefined,
              forceOpenUntil: surveyConfig.forceOpenUntil,
              userForceOpenUntil:
                surveyConfig.userForceOpenUntil && typeof surveyConfig.userForceOpenUntil === 'object'
                  ? (surveyConfig.userForceOpenUntil as Record<string, unknown>)
                  : null,
              userId: identity.uid,
              endDateTime: act?.end_date_time,
              sessions: Array.isArray(act?.sessions)
                ? (act.sessions as Array<{ endDateTime?: unknown }>)
                : undefined,
            })
          : null;

        if (flagged) flaggedCount++;
        if (cfg.enabled && effectiveDecision === 'approved') {
          totalHoursApproved += cfg.hours;
        }
        if (uniStatus === 'recorded' || studentCheckStatus === 'confirmed') {
          if (cfg.enabled) totalHoursRecorded += cfg.hours;
        }
        if (uniStatus === 'recorded') recordedCount++;
        if (studentCheckStatus === 'confirmed') studentConfirmedCount++;

        const sortDate =
          (act?.start_date_time ? new Date(String(act.start_date_time)).getTime() : 0) ||
          (rec?.registered_at ? new Date(String(rec.registered_at)).getTime() : 0) ||
          (surv?.submitted_at ? new Date(String(surv.submitted_at)).getTime() : 0);

        return {
          activityCode: code,
          activityName: act?.activity_name ? String(act.activity_name) : code,
          department: act?.department ? String(act.department) : '',
          location: venueLabel(
            act?.venue_room ? String(act.venue_room) : null,
            act?.location ? String(act.location) : null
          ),
          startDateTime: act?.start_date_time ? new Date(String(act.start_date_time)).toISOString() : null,
          endDateTime: act?.end_date_time ? new Date(String(act.end_date_time)).toISOString() : null,
          hasCheckin,
          checkinAt: rec?.registered_at ? new Date(String(rec.registered_at)).toISOString() : null,
          hasSurvey,
          surveyAt: surv?.submitted_at ? new Date(String(surv.submitted_at)).toISOString() : null,
          auditFlag,
          flagged,
          config: cfg,
          adminDecision,
          effectiveDecision,
          adminReason: entry?.adminReason || '',
          uniStatus,
          uniRecordedAt: entry?.uniRecordedAt ?? null,
          studentCheckStatus,
          studentCheckedAt: entry?.studentCheckedAt ?? null,
          studentCheckNote: entry?.studentCheckNote || '',
          surveyCanFill: !hasSurvey && Boolean(surveyWindow?.open),
          sortDate,
        };
      })
      .sort((a, b) => b.sortDate - a.sortDate)
      .map((item) => {
        const { sortDate: _omit, ...rest } = item;
        void _omit;
        return rest;
      });

    return NextResponse.json(
      {
        studentId: resolvedSid,
        email: identity.email,
        summary: {
          totalActivities: items.length,
          totalHoursApproved: Number(totalHoursApproved.toFixed(2)),
          totalHoursRecorded: Number(totalHoursRecorded.toFixed(2)),
          flaggedCount,
          recordedCount,
          studentConfirmedCount,
        },
        items,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[api/transcript/me] GET error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'โหลดสถานะทรานสคริปต์ไม่สำเร็จ' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/transcript/me
 * ให้นักศึกษาบันทึกผลการตรวจสอบด้วยตัวเองจากหน้า https://transcript.psu.ac.th/main/notifications
 * (ยืนยันว่าขึ้นในระบบ ม.อ. แล้ว หรือแจ้งแอดมินว่ายังไม่ขึ้น)
 */
export async function POST(req: NextRequest) {
  try {
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'ระบบฐานข้อมูลยังไม่พร้อมใช้งาน' }, { status: 503 });
    }
    const pubCfg = await getPublicSiteConfig();
    if (!pubCfg.transcriptSystemEnabled) {
      return NextResponse.json(
        { error: 'ระบบตรวจสอบทรานสคริปต์ปิดให้บริการชั่วคราว' },
        { status: 403 }
      );
    }
    const authUser = await verifyUserToken(req);
    await ensureTranscriptTables();
    const identity = await resolveStudentIdentity(authUser.uid, authUser.email);

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'ข้อมูลคำขอไม่ถูกต้อง' }, { status: 400 });
    }

    const sql = getSql();
    const action = String(body.action || 'single');
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 300) : '';

    const targetCodes: string[] =
      action === 'confirm_matched' && Array.isArray(body.activityCodes)
        ? body.activityCodes.map((c) => String(c || '').trim().toUpperCase()).filter(Boolean)
        : [String(body.activityCode || '').trim().toUpperCase()].filter(Boolean);

    if (targetCodes.length === 0) {
      return NextResponse.json({ error: 'กรุณาระบุรหัสกิจกรรม' }, { status: 400 });
    }

    const nextStatus =
      action === 'confirm_matched'
        ? 'confirmed'
        : normalizeStudentCheckStatus(body.status);

    // ตรวจสอบสิทธิ์: นักศึกษาอัปเดตได้เฉพาะกิจกรรมที่ตัวเองมีประวัติเช็กอินหรือส่งแบบประเมินจริง
    const [recRows, survRows] = await Promise.all([
      sql`
        select activity_code, student_id, first_name, last_name, email, department
        from activity_records
        where upper(activity_code) = any(${targetCodes})
          and (
            user_id = ${identity.uid}
            or (${identity.studentId} <> '' and student_id = ${identity.studentId})
            or (${identity.email} <> '' and lower(coalesce(email, '')) = ${identity.email})
          )
      ` as Promise<Array<Record<string, unknown>>>,
      sql`
        select activity_code, student_id, user_name, email, meta
        from survey_responses
        where upper(activity_code) = any(${targetCodes})
          and (
            user_id = ${identity.uid}
            or (${identity.studentId} <> '' and student_id = ${identity.studentId})
            or (${identity.email} <> '' and lower(coalesce(email, '')) = ${identity.email})
          )
      ` as Promise<Array<Record<string, unknown>>>,
    ]);

    const allowedMap = new Map<
      string,
      { studentId: string; email: string; fullName: string; department: string }
    >();
    for (const r of recRows) {
      const code = String(r.activity_code || '').toUpperCase();
      const sid = normalizeStudentId(r.student_id, r.email) || identity.studentId;
      allowedMap.set(code, {
        studentId: sid,
        email: String(r.email || identity.email || '').toLowerCase(),
        fullName: [r.first_name, r.last_name].filter(Boolean).join(' ').trim() || identity.fullName,
        department: String(r.department || identity.department || ''),
      });
    }
    for (const s of survRows) {
      const code = String(s.activity_code || '').toUpperCase();
      if (allowedMap.has(code)) continue;
      const meta = s.meta && typeof s.meta === 'object' ? (s.meta as Record<string, unknown>) : {};
      const sid = normalizeStudentId(s.student_id, s.email) || identity.studentId;
      allowedMap.set(code, {
        studentId: sid,
        email: String(s.email || meta.email || identity.email || '').toLowerCase(),
        fullName: String(s.user_name || identity.fullName || ''),
        department: String(meta.department || identity.department || ''),
      });
    }

    const entriesToUpsert: Array<{
      code: string;
      personKey: string;
      studentId: string;
      email: string;
      fullName: string;
      department: string;
    }> = [];
    for (const [code, info] of allowedMap.entries()) {
      const personKey = buildTranscriptPersonKey({
        studentId: info.studentId,
        email: info.email,
        userId: identity.uid,
      });
      if (!personKey) continue;
      entriesToUpsert.push({ code, personKey, ...info });
    }

    if (entriesToUpsert.length === 0) {
      return NextResponse.json(
        { error: 'ไม่พบประวัติการเข้าร่วมกิจกรรมของคุณสำหรับรหัสที่ระบุ' },
        { status: 404 }
      );
    }

    const checkedAtVal = nextStatus === 'unchecked' ? null : new Date().toISOString();
    await sql`
      insert into activity_transcript_entries (
        activity_code, person_key, user_id, student_id, email, full_name, department,
        student_check_status, student_checked_at, student_check_note, updated_at
      )
      select
        t.code, t.person_key, ${identity.uid}, t.student_id, t.email, t.full_name, t.department,
        ${nextStatus}, ${checkedAtVal}::timestamptz, ${note}, now()
      from unnest(
        ${entriesToUpsert.map((e) => e.code)}::text[],
        ${entriesToUpsert.map((e) => e.personKey)}::text[],
        ${entriesToUpsert.map((e) => e.studentId)}::text[],
        ${entriesToUpsert.map((e) => e.email)}::text[],
        ${entriesToUpsert.map((e) => e.fullName)}::text[],
        ${entriesToUpsert.map((e) => e.department)}::text[]
      ) as t(code, person_key, student_id, email, full_name, department)
      on conflict (activity_code, person_key) do update set
        user_id = coalesce(nullif(excluded.user_id, ''), activity_transcript_entries.user_id),
        student_id = coalesce(nullif(excluded.student_id, ''), activity_transcript_entries.student_id),
        student_check_status = excluded.student_check_status,
        student_checked_at = excluded.student_checked_at,
        student_check_note = excluded.student_check_note,
        updated_at = now()
    `;

    return NextResponse.json(
      { ok: true, updated: entriesToUpsert.length },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[api/transcript/me] POST error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'บันทึกผลการตรวจสอบไม่สำเร็จ' },
      { status: 500 }
    );
  }
}
