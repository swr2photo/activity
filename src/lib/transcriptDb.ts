import 'server-only';
import { getSql } from '@/lib/db';
import { hasExternalSurveyEnabled } from '@/lib/externalSurveyCore';
import type { SurveyConfig } from '@/lib/surveyModel';
import {
  createDefaultTranscriptConfig,
  normalizeAdminDecision,
  normalizeBatchStatus,
  normalizeFlagPolicy,
  normalizeStudentCheckStatus,
  normalizeUniStatus,
  reconcileTranscriptParticipants,
  type ActivityTranscriptConfig,
  type ReconciledTranscriptRow,
  type TranscriptCheckinInput,
  type TranscriptEntryRecord,
  type TranscriptReconcileSummary,
  type TranscriptSurveyInput,
} from '@/lib/transcriptCore';

let ensurePromise: Promise<void> | null = null;

/** สร้างตารางระบบทรานสคริปต์อัตโนมัติครั้งแรกที่ใช้งาน (idempotent) */
export function ensureTranscriptTables(): Promise<void> {
  if (!ensurePromise) {
    ensurePromise = (async () => {
      const sql = getSql();
      await sql`
        create table if not exists activity_transcript_configs (
          activity_code            text primary key,
          enabled                  boolean not null default true,
          require_checkin          boolean not null default true,
          require_survey           boolean not null default true,
          checkin_no_survey_policy text not null default 'review'
                                   check (checkin_no_survey_policy in ('review', 'approve', 'deny')),
          survey_no_checkin_policy text not null default 'deny'
                                   check (survey_no_checkin_policy in ('review', 'approve', 'deny')),
          transcript_title         text not null default '',
          transcript_code          text not null default '',
          transcript_category      text not null default '',
          academic_term            text not null default '',
          hours                    double precision not null default 0,
          batch_status             text not null default 'draft'
                                   check (batch_status in ('draft', 'submitted', 'recorded')),
          submitted_to_uni_at      timestamptz,
          recorded_by_uni_at       timestamptz,
          note                     text not null default '',
          updated_by               text,
          updated_at               timestamptz not null default now()
        )
      `;
      await sql`
        create table if not exists activity_transcript_entries (
          activity_code        text not null,
          person_key           text not null,
          user_id              text not null default '',
          student_id           text not null default '',
          email                text not null default '',
          full_name            text not null default '',
          department           text not null default '',
          admin_decision       text not null default 'auto'
                               check (admin_decision in ('auto', 'approved', 'denied')),
          admin_reason         text not null default '',
          decided_by           text,
          decided_at           timestamptz,
          uni_status           text not null default 'not_submitted'
                               check (uni_status in ('not_submitted', 'submitted', 'recorded')),
          uni_recorded_at      timestamptz,
          uni_updated_by       text,
          student_check_status text not null default 'unchecked'
                               check (student_check_status in ('unchecked', 'confirmed', 'missing')),
          student_checked_at   timestamptz,
          student_check_note   text not null default '',
          updated_at           timestamptz not null default now(),
          primary key (activity_code, person_key)
        )
      `;
      await sql`
        create index if not exists activity_transcript_entries_sid_idx
          on activity_transcript_entries (student_id) where student_id <> ''
      `;
      await sql`
        create index if not exists activity_transcript_entries_uid_idx
          on activity_transcript_entries (user_id) where user_id <> ''
      `;
      await sql`
        create index if not exists activity_transcript_entries_act_uni_idx
          on activity_transcript_entries (activity_code, uni_status)
      `;
    })().catch((err) => {
      ensurePromise = null;
      throw err;
    });
  }
  return ensurePromise;
}

function isoOrNull(v: unknown): string | null {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function activityHasSurveyConfigured(surveyConfig: unknown): boolean {
  if (!surveyConfig || typeof surveyConfig !== 'object') return false;
  const cfg = surveyConfig as Partial<SurveyConfig>;
  return (
    (Array.isArray(cfg.questions) && cfg.questions.length > 0) ||
    hasExternalSurveyEnabled(cfg) ||
    Boolean(cfg.externalForm?.responseSheetUrl?.trim())
  );
}

export function mapTranscriptConfigRow(
  row: Record<string, unknown> | undefined,
  activityCode: string,
  opts: { activityName?: string; hasSurvey?: boolean } = {}
): ActivityTranscriptConfig {
  const def = createDefaultTranscriptConfig(activityCode, opts);
  if (!row) return def;
  return {
    activityCode: String(row.activity_code || def.activityCode).toUpperCase(),
    enabled: row.enabled !== false,
    requireCheckin: row.require_checkin !== false,
    requireSurvey: row.require_survey !== false,
    checkinNoSurveyPolicy: normalizeFlagPolicy(row.checkin_no_survey_policy, def.checkinNoSurveyPolicy),
    surveyNoCheckinPolicy: normalizeFlagPolicy(row.survey_no_checkin_policy, def.surveyNoCheckinPolicy),
    transcriptTitle: String(row.transcript_title || '').trim() || def.transcriptTitle,
    transcriptCode: String(row.transcript_code || '').trim(),
    transcriptCategory: String(row.transcript_category || '').trim(),
    academicTerm: String(row.academic_term || '').trim(),
    hours: Number.isFinite(Number(row.hours)) ? Math.max(0, Number(row.hours)) : 0,
    batchStatus: normalizeBatchStatus(row.batch_status),
    submittedToUniAt: isoOrNull(row.submitted_to_uni_at),
    recordedByUniAt: isoOrNull(row.recorded_by_uni_at),
    note: String(row.note || ''),
    updatedBy: row.updated_by ? String(row.updated_by) : null,
    updatedAt: isoOrNull(row.updated_at),
  };
}

export function mapTranscriptEntryRow(row: Record<string, unknown>): TranscriptEntryRecord {
  return {
    activityCode: String(row.activity_code || '').toUpperCase(),
    personKey: String(row.person_key || ''),
    userId: String(row.user_id || ''),
    studentId: String(row.student_id || ''),
    email: String(row.email || ''),
    fullName: String(row.full_name || ''),
    department: String(row.department || ''),
    adminDecision: normalizeAdminDecision(row.admin_decision),
    adminReason: String(row.admin_reason || ''),
    decidedBy: row.decided_by ? String(row.decided_by) : null,
    decidedAt: isoOrNull(row.decided_at),
    uniStatus: normalizeUniStatus(row.uni_status),
    uniRecordedAt: isoOrNull(row.uni_recorded_at),
    uniUpdatedBy: row.uni_updated_by ? String(row.uni_updated_by) : null,
    studentCheckStatus: normalizeStudentCheckStatus(row.student_check_status),
    studentCheckedAt: isoOrNull(row.student_checked_at),
    studentCheckNote: String(row.student_check_note || ''),
  };
}

export interface LoadedActivityTranscript {
  activity: {
    id: string;
    activityCode: string;
    activityName: string;
    department: string;
    location: string;
    venueRoom: string;
    startDateTime: string | null;
    endDateTime: string | null;
    hasSurvey: boolean;
  };
  config: ActivityTranscriptConfig;
  rows: ReconciledTranscriptRow[];
  summary: TranscriptReconcileSummary;
}

export async function loadActivityTranscriptData(
  activityCodeRaw: string
): Promise<LoadedActivityTranscript | null> {
  await ensureTranscriptTables();
  const code = activityCodeRaw.trim().toUpperCase();
  const sql = getSql();

  const actRows = (await sql`
    select id, activity_code, activity_name, department, location, venue_room,
           start_date_time, end_date_time, survey_config
    from activities
    where upper(activity_code) = ${code}
    limit 1
  `) as Array<Record<string, unknown>>;

  if (!actRows.length) return null;
  const act = actRows[0];
  const canonicalCode = String(act.activity_code || code).toUpperCase();
  const hasSurvey = activityHasSurveyConfigured(act.survey_config);

  const [cfgRows, recRows, surveyRows, entryRows] = await Promise.all([
    sql`
      select * from activity_transcript_configs
      where upper(activity_code) = ${canonicalCode}
      limit 1
    ` as Promise<Array<Record<string, unknown>>>,
    sql`
      select user_id, student_id, email, first_name, last_name, department, registered_at
      from activity_records
      where upper(activity_code) = ${canonicalCode}
    ` as Promise<Array<Record<string, unknown>>>,
    sql`
      select user_id, student_id, email, user_name, meta, submitted_at
      from survey_responses
      where upper(activity_code) = ${canonicalCode}
    ` as Promise<Array<Record<string, unknown>>>,
    sql`
      select * from activity_transcript_entries
      where upper(activity_code) = ${canonicalCode}
    ` as Promise<Array<Record<string, unknown>>>,
  ]);

  const config = mapTranscriptConfigRow(cfgRows[0], canonicalCode, {
    activityName: String(act.activity_name || ''),
    hasSurvey: hasSurvey || surveyRows.length > 0,
  });

  const checkins: TranscriptCheckinInput[] = recRows.map((r) => ({
    userId: r.user_id ? String(r.user_id) : '',
    studentId: r.student_id ? String(r.student_id) : '',
    email: r.email ? String(r.email) : '',
    firstName: r.first_name ? String(r.first_name) : '',
    lastName: r.last_name ? String(r.last_name) : '',
    department: r.department ? String(r.department) : '',
    registeredAt: r.registered_at ? String(r.registered_at) : null,
  }));

  const surveys: TranscriptSurveyInput[] = surveyRows.map((r) => {
    const meta = r.meta && typeof r.meta === 'object' ? (r.meta as Record<string, unknown>) : {};
    return {
      userId: r.user_id ? String(r.user_id) : '',
      studentId: r.student_id ? String(r.student_id) : '',
      email: r.email ? String(r.email) : meta.email ? String(meta.email) : '',
      userName: r.user_name ? String(r.user_name) : '',
      department: meta.department ? String(meta.department) : '',
      submittedAt: r.submitted_at ? String(r.submitted_at) : null,
      importedFromSheet: meta.importedFromSheet === true || String(meta.importedFromSheet) === 'true',
    };
  });

  const entries = entryRows.map(mapTranscriptEntryRow);
  const { rows, summary } = reconcileTranscriptParticipants({
    config,
    checkins,
    surveys,
    entries,
  });

  return {
    activity: {
      id: String(act.id),
      activityCode: canonicalCode,
      activityName: String(act.activity_name || canonicalCode),
      department: String(act.department || ''),
      location: String(act.location || ''),
      venueRoom: String(act.venue_room || ''),
      startDateTime: isoOrNull(act.start_date_time),
      endDateTime: isoOrNull(act.end_date_time),
      hasSurvey: hasSurvey || surveyRows.length > 0,
    },
    config,
    rows,
    summary,
  };
}
