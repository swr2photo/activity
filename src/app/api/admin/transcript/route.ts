import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { can, canAccessDepartment } from '@/types/admin';
import { getSql, isDbConfigured } from '@/lib/db';
import {
  revalidateSiteSettingsCache,
  upsertGlobalSiteSettingsDb,
} from '@/lib/activitiesDb';
import { getPublicSiteConfig } from '@/lib/siteConfigServer';
import {
  isActivitySheetAutoSyncEnabled,
  maybeAutoSyncActivitySheet,
  type AutoSyncOutcome,
} from '@/lib/externalSheetAutoSync';
import {
  activityHasSurveyConfigured,
  ensureTranscriptTables,
  loadActivityTranscriptData,
  mapTranscriptConfigRow,
} from '@/lib/transcriptDb';
import {
  normalizeAdminDecision,
  normalizeBatchStatus,
  normalizeFlagPolicy,
  normalizeUniStatus,
  parseBulkStudentIds,
  type ReconciledTranscriptRow,
  type TranscriptAdminDecision,
  type TranscriptUniStatus,
} from '@/lib/transcriptCore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const BULK_CHUNK_SIZE = 350;

async function bulkUpsertDecisions(
  canonicalCode: string,
  rows: readonly ReconciledTranscriptRow[],
  decision: TranscriptAdminDecision,
  reasonOverride: string | undefined,
  adminEmail: string
) {
  const sql = getSql();
  for (let i = 0; i < rows.length; i += BULK_CHUNK_SIZE) {
    const chunk = rows.slice(i, i + BULK_CHUNK_SIZE);
    const keys = chunk.map((r) => r.personKey);
    const uids = chunk.map((r) => r.userId);
    const sids = chunk.map((r) => r.studentId);
    const emails = chunk.map((r) => r.email);
    const names = chunk.map((r) => r.fullName);
    const depts = chunk.map((r) => r.department);
    const reasons = chunk.map((r) => (reasonOverride !== undefined ? reasonOverride : r.adminReason));

    await sql`
      insert into activity_transcript_entries (
        activity_code, person_key, user_id, student_id, email, full_name, department,
        admin_decision, admin_reason, decided_by, decided_at, updated_at
      )
      select
        ${canonicalCode}, t.person_key, t.user_id, t.student_id, t.email, t.full_name, t.department,
        ${decision}, t.admin_reason, ${adminEmail}, now(), now()
      from unnest(
        ${keys}::text[],
        ${uids}::text[],
        ${sids}::text[],
        ${emails}::text[],
        ${names}::text[],
        ${depts}::text[],
        ${reasons}::text[]
      ) as t(person_key, user_id, student_id, email, full_name, department, admin_reason)
      on conflict (activity_code, person_key) do update set
        user_id = coalesce(nullif(excluded.user_id, ''), activity_transcript_entries.user_id),
        student_id = coalesce(nullif(excluded.student_id, ''), activity_transcript_entries.student_id),
        email = coalesce(nullif(excluded.email, ''), activity_transcript_entries.email),
        full_name = coalesce(nullif(excluded.full_name, ''), activity_transcript_entries.full_name),
        department = coalesce(nullif(excluded.department, ''), activity_transcript_entries.department),
        admin_decision = excluded.admin_decision,
        admin_reason = excluded.admin_reason,
        decided_by = excluded.decided_by,
        decided_at = now(),
        updated_at = now()
    `;
  }
}

async function bulkUpsertUniStatus(
  canonicalCode: string,
  rows: readonly ReconciledTranscriptRow[],
  uniStatus: TranscriptUniStatus,
  adminEmail: string
) {
  const sql = getSql();
  const recordedAtVal = uniStatus === 'recorded' ? new Date().toISOString() : null;
  for (let i = 0; i < rows.length; i += BULK_CHUNK_SIZE) {
    const chunk = rows.slice(i, i + BULK_CHUNK_SIZE);
    const keys = chunk.map((r) => r.personKey);
    const uids = chunk.map((r) => r.userId);
    const sids = chunk.map((r) => r.studentId);
    const emails = chunk.map((r) => r.email);
    const names = chunk.map((r) => r.fullName);
    const depts = chunk.map((r) => r.department);

    await sql`
      insert into activity_transcript_entries (
        activity_code, person_key, user_id, student_id, email, full_name, department,
        uni_status, uni_recorded_at, uni_updated_by, updated_at
      )
      select
        ${canonicalCode}, t.person_key, t.user_id, t.student_id, t.email, t.full_name, t.department,
        ${uniStatus}, ${recordedAtVal}::timestamptz, ${adminEmail}, now()
      from unnest(
        ${keys}::text[],
        ${uids}::text[],
        ${sids}::text[],
        ${emails}::text[],
        ${names}::text[],
        ${depts}::text[]
      ) as t(person_key, user_id, student_id, email, full_name, department)
      on conflict (activity_code, person_key) do update set
        user_id = coalesce(nullif(excluded.user_id, ''), activity_transcript_entries.user_id),
        student_id = coalesce(nullif(excluded.student_id, ''), activity_transcript_entries.student_id),
        email = coalesce(nullif(excluded.email, ''), activity_transcript_entries.email),
        full_name = coalesce(nullif(excluded.full_name, ''), activity_transcript_entries.full_name),
        department = coalesce(nullif(excluded.department, ''), activity_transcript_entries.department),
        uni_status = excluded.uni_status,
        uni_recorded_at = case
          when excluded.uni_status = 'recorded' then coalesce(activity_transcript_entries.uni_recorded_at, now())
          else null
        end,
        uni_updated_by = excluded.uni_updated_by,
        updated_at = now()
    `;
  }
}

/**
 * GET /api/admin/transcript
 * - ไม่มี ?activityCode: คืนรายการกิจกรรมทั้งหมดที่แอดมินเข้าถึงได้ พร้อมสรุปสถานะทรานสคริปต์และสถานะเปิด-ปิดทั้งระบบ
 * - มี ?activityCode=XXX: คืนผลตรวจสอบความถูกต้องรายคน (เช็กอิน ↔ แบบประเมิน), กฎที่ตั้งค่า, สถานะอนุมัติ และสถานะบันทึกใน ม.อ.
 */
export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdminToken(req);
    if (!can(admin, 'manage_activities') && !can(admin, 'view_reports')) {
      return NextResponse.json({ error: 'ไม่มีสิทธิ์เข้าถึงระบบทรานสคริปต์กิจกรรม' }, { status: 403 });
    }
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'ระบบฐานข้อมูลยังไม่พร้อมใช้งาน' }, { status: 503 });
    }

    const [, pubCfg] = await Promise.all([ensureTranscriptTables(), getPublicSiteConfig()]);
    const activityCode = (req.nextUrl.searchParams.get('activityCode') || '').trim().toUpperCase();

    if (activityCode) {
      const sql = getSql();
      const preRows = (await sql`
        select department, survey_config
        from activities
        where upper(activity_code) = ${activityCode}
        limit 1
      `) as Array<Record<string, unknown>>;
      if (!preRows.length) {
        return NextResponse.json({ error: 'ไม่พบข้อมูลกิจกรรม' }, { status: 404 });
      }
      if (!canAccessDepartment(admin, String(preRows[0].department || ''))) {
        return NextResponse.json({ error: 'ไม่มีสิทธิ์เข้าถึงกิจกรรมของสังกัดนี้' }, { status: 403 });
      }

      let autoSync: AutoSyncOutcome | null = null;
      if (
        req.nextUrl.searchParams.get('skipAutoSync') !== '1' &&
        isActivitySheetAutoSyncEnabled(preRows[0].survey_config as Record<string, unknown> | null)
      ) {
        autoSync = await maybeAutoSyncActivitySheet(activityCode, {
          force: req.nextUrl.searchParams.get('forceSync') === '1',
          actorEmail: admin.email || admin.uid,
        });
      }

      const data = await loadActivityTranscriptData(activityCode);
      if (!data) {
        return NextResponse.json({ error: 'ไม่พบข้อมูลกิจกรรม' }, { status: 404 });
      }
      return NextResponse.json(
        {
          ...data,
          transcriptSystemEnabled: pubCfg.transcriptSystemEnabled,
          ...(autoSync ? { autoSync } : {}),
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const sql = getSql();
    const actRows = (await sql`
      select id, activity_code, activity_name, department, start_date_time, end_date_time, survey_config
      from activities
      order by coalesce(start_date_time, created_at) desc
      limit 250
    `) as Array<Record<string, unknown>>;

    const accessibleActs = actRows.filter((a) => canAccessDepartment(admin, String(a.department || '')));
    const codes = accessibleActs
      .map((a) => String(a.activity_code || '').toUpperCase())
      .filter(Boolean);

    if (codes.length === 0) {
      return NextResponse.json(
        { activities: [], transcriptSystemEnabled: pubCfg.transcriptSystemEnabled },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    // กรองด้วย any(codes) เพื่อใช้ index และไม่ต้องสแกนทั้งตาราง
    const [cfgRows, recCounts, surveyCounts, entryStats] = await Promise.all([
      sql`
        select * from activity_transcript_configs
        where upper(activity_code) = any(${codes})
      ` as Promise<Array<Record<string, unknown>>>,
      sql`
        select upper(activity_code) as code, count(distinct coalesce(nullif(student_id,''), user_id))::int as cnt
        from activity_records
        where upper(activity_code) = any(${codes})
        group by upper(activity_code)
      ` as Promise<Array<Record<string, unknown>>>,
      sql`
        select upper(activity_code) as code, count(distinct coalesce(nullif(student_id,''), user_id))::int as cnt
        from survey_responses
        where upper(activity_code) = any(${codes})
        group by upper(activity_code)
      ` as Promise<Array<Record<string, unknown>>>,
      sql`
        select
          upper(activity_code) as code,
          count(*) filter (where uni_status = 'recorded')::int as recorded_cnt,
          count(*) filter (where uni_status = 'submitted')::int as submitted_cnt,
          count(*) filter (where student_check_status = 'confirmed')::int as student_ok_cnt,
          count(*) filter (where student_check_status = 'missing')::int as student_missing_cnt
        from activity_transcript_entries
        where upper(activity_code) = any(${codes})
        group by upper(activity_code)
      ` as Promise<Array<Record<string, unknown>>>,
    ]);

    const cfgByCode = new Map(cfgRows.map((r) => [String(r.activity_code || '').toUpperCase(), r]));
    const recByCode = new Map(recCounts.map((r) => [String(r.code || ''), Number(r.cnt || 0)]));
    const survByCode = new Map(surveyCounts.map((r) => [String(r.code || ''), Number(r.cnt || 0)]));
    const entByCode = new Map(entryStats.map((r) => [String(r.code || ''), r]));

    const activities = accessibleActs.map((a) => {
      const code = String(a.activity_code || '').toUpperCase();
      const hasSurvey = activityHasSurveyConfigured(a.survey_config) || (survByCode.get(code) || 0) > 0;
      const cfg = mapTranscriptConfigRow(cfgByCode.get(code), code, {
        activityName: String(a.activity_name || ''),
        hasSurvey,
      });
      const ent = entByCode.get(code);
      return {
        id: String(a.id),
        activityCode: code,
        activityName: String(a.activity_name || code),
        department: String(a.department || ''),
        startDateTime: a.start_date_time ? new Date(String(a.start_date_time)).toISOString() : null,
        endDateTime: a.end_date_time ? new Date(String(a.end_date_time)).toISOString() : null,
        checkinCount: recByCode.get(code) || 0,
        surveyCount: survByCode.get(code) || 0,
        recordedCount: Number(ent?.recorded_cnt || 0),
        submittedCount: Number(ent?.submitted_cnt || 0),
        studentConfirmedCount: Number(ent?.student_ok_cnt || 0),
        studentMissingCount: Number(ent?.student_missing_cnt || 0),
        config: cfg,
      };
    });

    return NextResponse.json(
      { activities, transcriptSystemEnabled: pubCfg.transcriptSystemEnabled },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[api/admin/transcript] GET error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'โหลดข้อมูลทรานสคริปต์ไม่สำเร็จ' },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/admin/transcript
 * - action = 'toggle_system': เปิด-ปิดระบบทรานสคริปต์ทั้งเว็บ (/transcript และเมนูฝั่งนักศึกษา)
 * - action = 'save_config': บันทึกเกณฑ์ตรวจสอบและข้อมูลส่งทรานสคริปต์ ม.อ. ของกิจกรรม
 * - action = 'set_decisions': เลือกอนุญาต / ไม่อนุญาต / ตามเกณฑ์ รายคนหรือยกชุด (bulk SQL unnest)
 * - action = 'set_uni_status': แอดมินเลือกสถานะว่าส่งรายชื่อแล้ว / มหาวิทยาลัยบันทึกทรานสคริปต์แล้วหรือยัง (bulk SQL unnest)
 * - action = 'bulk_mark_recorded_ids': วางรหัสนักศึกษาที่บันทึกสำเร็จจากระบบ ม.อ. เพื่ออัปเดตสถานะบันทึกแล้วยกชุด (bulk SQL unnest)
 */
export async function PATCH(req: NextRequest) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'ระบบฐานข้อมูลยังไม่พร้อมใช้งาน' }, { status: 503 });
    }

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'ข้อมูลคำขอไม่ถูกต้อง' }, { status: 400 });
    }

    const action = String(body.action || '').trim();

    if (action === 'toggle_system') {
      const enabled = Boolean(body.enabled);
      await upsertGlobalSiteSettingsDb({ transcriptSystemEnabled: enabled }, admin.email || admin.uid);
      revalidateSiteSettingsCache();
      return NextResponse.json(
        { ok: true, transcriptSystemEnabled: enabled },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const activityCode = String(body.activityCode || '').trim().toUpperCase();
    if (!activityCode || !action) {
      return NextResponse.json({ error: 'กรุณาระบุ activityCode และ action' }, { status: 400 });
    }

    const current = await loadActivityTranscriptData(activityCode);
    if (!current) {
      return NextResponse.json({ error: 'ไม่พบข้อมูลกิจกรรม' }, { status: 404 });
    }
    if (!canAccessDepartment(admin, current.activity.department)) {
      return NextResponse.json({ error: 'ไม่มีสิทธิ์จัดการกิจกรรมของสังกัดนี้' }, { status: 403 });
    }

    const sql = getSql();
    const canonicalCode = current.activity.activityCode;

    if (action === 'save_config') {
      const prev = current.config;
      const enabled = typeof body.enabled === 'boolean' ? body.enabled : prev.enabled;
      const requireCheckin = typeof body.requireCheckin === 'boolean' ? body.requireCheckin : prev.requireCheckin;
      const requireSurvey = typeof body.requireSurvey === 'boolean' ? body.requireSurvey : prev.requireSurvey;
      const checkinNoSurveyPolicy = normalizeFlagPolicy(body.checkinNoSurveyPolicy, prev.checkinNoSurveyPolicy);
      const surveyNoCheckinPolicy = normalizeFlagPolicy(body.surveyNoCheckinPolicy, prev.surveyNoCheckinPolicy);
      const transcriptTitle =
        typeof body.transcriptTitle === 'string' ? body.transcriptTitle.trim().slice(0, 200) : prev.transcriptTitle;
      const transcriptCode =
        typeof body.transcriptCode === 'string' ? body.transcriptCode.trim().slice(0, 80) : prev.transcriptCode;
      const transcriptCategory =
        typeof body.transcriptCategory === 'string'
          ? body.transcriptCategory.trim().slice(0, 140)
          : prev.transcriptCategory;
      const academicTerm =
        typeof body.academicTerm === 'string' ? body.academicTerm.trim().slice(0, 40) : prev.academicTerm;
      const rawHours = body.hours !== undefined ? Number(body.hours) : prev.hours;
      const hours = Number.isFinite(rawHours) ? Math.max(0, Math.min(200, Number(rawHours.toFixed(2)))) : prev.hours;
      const batchStatus =
        body.batchStatus !== undefined ? normalizeBatchStatus(body.batchStatus) : prev.batchStatus;
      const note = typeof body.note === 'string' ? body.note.trim().slice(0, 600) : prev.note;

      const nowIso = new Date().toISOString();
      const submittedAt =
        batchStatus === 'submitted' || batchStatus === 'recorded'
          ? prev.submittedToUniAt || nowIso
          : null;
      const recordedAt = batchStatus === 'recorded' ? prev.recordedByUniAt || nowIso : null;

      await sql`
        insert into activity_transcript_configs (
          activity_code, enabled, require_checkin, require_survey,
          checkin_no_survey_policy, survey_no_checkin_policy,
          transcript_title, transcript_code, transcript_category, academic_term,
          hours, batch_status, submitted_to_uni_at, recorded_by_uni_at, note,
          updated_by, updated_at
        ) values (
          ${canonicalCode}, ${enabled}, ${requireCheckin}, ${requireSurvey},
          ${checkinNoSurveyPolicy}, ${surveyNoCheckinPolicy},
          ${transcriptTitle}, ${transcriptCode}, ${transcriptCategory}, ${academicTerm},
          ${hours}, ${batchStatus},
          ${submittedAt}::timestamptz,
          ${recordedAt}::timestamptz,
          ${note}, ${admin.email}, now()
        )
        on conflict (activity_code) do update set
          enabled = excluded.enabled,
          require_checkin = excluded.require_checkin,
          require_survey = excluded.require_survey,
          checkin_no_survey_policy = excluded.checkin_no_survey_policy,
          survey_no_checkin_policy = excluded.survey_no_checkin_policy,
          transcript_title = excluded.transcript_title,
          transcript_code = excluded.transcript_code,
          transcript_category = excluded.transcript_category,
          academic_term = excluded.academic_term,
          hours = excluded.hours,
          batch_status = excluded.batch_status,
          submitted_to_uni_at = excluded.submitted_to_uni_at,
          recorded_by_uni_at = excluded.recorded_by_uni_at,
          note = excluded.note,
          updated_by = excluded.updated_by,
          updated_at = now()
      `;

      const refreshed = await loadActivityTranscriptData(canonicalCode);
      return NextResponse.json({ ok: true, data: refreshed }, { headers: { 'Cache-Control': 'no-store' } });
    }

    if (action === 'set_decisions') {
      const decision = normalizeAdminDecision(body.decision);
      const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 300) : undefined;
      const scope = typeof body.scope === 'string' ? body.scope : '';
      const rawKeys = Array.isArray(body.personKeys)
        ? body.personKeys.map((k) => String(k || '').trim()).filter(Boolean)
        : [];

      let targetRows = current.rows;
      if (scope === 'all_complete') {
        targetRows = current.rows.filter((r) => r.auditFlag === 'complete');
      } else if (scope === 'all_checkin_no_survey') {
        targetRows = current.rows.filter((r) => r.auditFlag === 'checkin_no_survey');
      } else if (scope === 'all_survey_no_checkin') {
        targetRows = current.rows.filter((r) => r.auditFlag === 'survey_no_checkin');
      } else if (scope === 'reset_all') {
        targetRows = current.rows;
      } else {
        const keySet = new Set(rawKeys);
        targetRows = current.rows.filter((r) => keySet.has(r.personKey));
      }

      if (targetRows.length === 0) {
        return NextResponse.json({ error: 'ไม่พบรายชื่อเป้าหมายที่ต้องการอัปเดต' }, { status: 400 });
      }

      await bulkUpsertDecisions(canonicalCode, targetRows, decision, reason, admin.email || admin.uid);

      const refreshed = await loadActivityTranscriptData(canonicalCode);
      return NextResponse.json(
        { ok: true, updatedCount: targetRows.length, data: refreshed },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (action === 'set_uni_status') {
      const uniStatus = normalizeUniStatus(body.uniStatus);
      const scope = typeof body.scope === 'string' ? body.scope : '';
      const rawKeys = Array.isArray(body.personKeys)
        ? body.personKeys.map((k) => String(k || '').trim()).filter(Boolean)
        : [];

      const keySet = new Set(rawKeys);
      const targetRows =
        scope === 'all_approved'
          ? current.rows.filter((r) => r.effectiveDecision === 'approved')
          : current.rows.filter((r) => keySet.has(r.personKey));

      if (targetRows.length === 0) {
        return NextResponse.json(
          { error: 'ไม่พบรายชื่อผู้ที่ได้รับอนุญาตสำหรับอัปเดตสถานะมหาวิทยาลัย' },
          { status: 400 }
        );
      }

      await bulkUpsertUniStatus(canonicalCode, targetRows, uniStatus, admin.email || admin.uid);

      if (scope === 'all_approved') {
        const nextBatch =
          uniStatus === 'recorded' ? 'recorded' : uniStatus === 'submitted' ? 'submitted' : 'draft';
        const nowIso = new Date().toISOString();
        const cfg = current.config;
        await sql`
          insert into activity_transcript_configs (
            activity_code, enabled, require_checkin, require_survey,
            checkin_no_survey_policy, survey_no_checkin_policy,
            transcript_title, transcript_code, transcript_category, academic_term,
            hours, batch_status, submitted_to_uni_at, recorded_by_uni_at, note,
            updated_by, updated_at
          ) values (
            ${canonicalCode}, ${cfg.enabled}, ${cfg.requireCheckin}, ${cfg.requireSurvey},
            ${cfg.checkinNoSurveyPolicy}, ${cfg.surveyNoCheckinPolicy},
            ${cfg.transcriptTitle}, ${cfg.transcriptCode}, ${cfg.transcriptCategory}, ${cfg.academicTerm},
            ${cfg.hours}, ${nextBatch},
            ${nextBatch !== 'draft' ? cfg.submittedToUniAt || nowIso : null}::timestamptz,
            ${nextBatch === 'recorded' ? cfg.recordedByUniAt || nowIso : null}::timestamptz,
            ${cfg.note}, ${admin.email}, now()
          )
          on conflict (activity_code) do update set
            batch_status = excluded.batch_status,
            submitted_to_uni_at = excluded.submitted_to_uni_at,
            recorded_by_uni_at = excluded.recorded_by_uni_at,
            updated_by = excluded.updated_by,
            updated_at = now()
        `;
      }

      const refreshed = await loadActivityTranscriptData(canonicalCode);
      return NextResponse.json(
        { ok: true, updatedCount: targetRows.length, data: refreshed },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (action === 'bulk_mark_recorded_ids') {
      const rawText = String(body.rawText || '');
      const uniStatus = normalizeUniStatus(body.uniStatus || 'recorded');
      const ids = parseBulkStudentIds(rawText);
      if (ids.length === 0) {
        return NextResponse.json(
          { error: 'ไม่พบรหัสนักศึกษา (ตัวเลข 8-12 หลัก) ในข้อความที่วาง' },
          { status: 400 }
        );
      }

      const rowBySid = new Map(
        current.rows.filter((r) => r.studentId).map((r) => [r.studentId, r])
      );
      const matchedRows: ReconciledTranscriptRow[] = [];
      const unmatchedIds: string[] = [];
      for (const id of ids) {
        const hit = rowBySid.get(id);
        if (hit) matchedRows.push(hit);
        else unmatchedIds.push(id);
      }

      if (matchedRows.length > 0) {
        await bulkUpsertUniStatus(canonicalCode, matchedRows, uniStatus, admin.email || admin.uid);
      }

      const refreshed = await loadActivityTranscriptData(canonicalCode);
      return NextResponse.json(
        {
          ok: true,
          matchedCount: matchedRows.length,
          unmatchedIds: unmatchedIds.slice(0, 50),
          data: refreshed,
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return NextResponse.json({ error: `ไม่รองรับ action: ${action}` }, { status: 400 });
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[api/admin/transcript] PATCH error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'อัปเดตข้อมูลทรานสคริปต์ไม่สำเร็จ' },
      { status: 500 }
    );
  }
}
