import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyUserToken } from '@/lib/apiAuth';
import { getSql, isDbConfigured } from '@/lib/db';
import { mapActivityRecordRow, mapActivityRow } from '@/lib/activitiesDb';
import {
  isActivitySheetAutoSyncEnabled,
  maybeAutoSyncActivitySheet,
} from '@/lib/externalSheetAutoSync';
import { sanitizeSurveyConfigForPublic } from '@/lib/externalSurveyCore';
import { normalizePairKind } from '@/lib/signupBuddy';
import { normalizeLinkedActivityCode } from '@/lib/signupActivityLink';
import { getLinkedActivityMapForSignups } from '@/lib/eventActivityLink';
import { venueLabel } from '@/lib/eventDetails';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/my-history — ประวัติการลงทะเบียนกิจกรรม, สถานะแบบประเมิน และข้อมูลกิจกรรมของผู้ใช้จาก Neon */
export async function GET(req: NextRequest) {
  try {
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'ระบบฐานข้อมูลยังไม่พร้อมใช้งาน' }, { status: 503 });
    }
    const authUser = await verifyUserToken(req);
    const email = String(authUser.email || '').trim().toLowerCase();
    const psuId = /^\d{8,12}@psu\.ac\.th$/.test(email) ? email.split('@')[0] : '';

    const sql = getSql();
    const [recordRows, surveyRows, signupRows] = await Promise.all([
      psuId
        ? sql`
            select * from activity_records
            where user_id = ${authUser.uid} or student_id = ${psuId}
            order by registered_at desc
            limit 300
          `
        : sql`
            select * from activity_records
            where user_id = ${authUser.uid}
            order by registered_at desc
            limit 300
          `,
      sql`
        select activity_code from survey_responses
        where user_id = ${authUser.uid}
           or (${psuId} <> '' and student_id = ${psuId})
           or (${email} <> '' and lower(coalesce(email, '')) = ${email})
      `,
      sql`
        select
          a.id,
          a.form_id,
          a.student_id,
          a.email,
          a.title,
          a.first_name,
          a.last_name,
          a.status,
          a.attending,
          a.checked_in_at,
          a.created_at,
          a.updated_at,
          f.slug,
          f.title as form_title,
          f.role,
          f.form->>'pairKind' as pair_kind,
          f.form->>'linkedActivityCode' as linked_activity_code,
          f.event_key,
          f.rsvp_enabled,
          f.cover_version,
          f.event_location,
          f.event_room,
          f.event_starts_at,
          f.event_ends_at
        from signup_applications a
        join signup_forms f on f.id = a.form_id
        where a.status <> 'cancelled'
          and (
            a.firebase_uid = ${authUser.uid}
            or (${psuId} <> '' and a.student_id = ${psuId})
            or (${email} <> '' and lower(coalesce(a.email, '')) = ${email})
            or a.student_id in (
              select student_id from student_roster where firebase_uid = ${authUser.uid}
            )
          )
        order by coalesce(a.checked_in_at, a.created_at) desc
        limit 200
      `,
    ]);

    const records = (recordRows as Record<string, unknown>[]).map(mapActivityRecordRow);
    const rawSignups = (signupRows as Record<string, unknown>[]).map((r) => ({
      id: Number(r.id),
      formId: String(r.form_id),
      slug: String(r.slug),
      formTitle: String(r.form_title || ''),
      role: String(r.role || 'participant'),
      pairKind: normalizePairKind(r.pair_kind),
      linkedActivityCode: normalizeLinkedActivityCode(r.linked_activity_code),
      eventKey: r.event_key ? String(r.event_key) : null,
      rsvpEnabled: Boolean(r.rsvp_enabled),
      coverVersion: r.cover_version != null ? Number(r.cover_version) : null,
      eventLocation: venueLabel(r.event_room ? String(r.event_room) : null, r.event_location ? String(r.event_location) : null),
      eventStartsAt: r.event_starts_at ? new Date(String(r.event_starts_at)).toISOString() : null,
      eventEndsAt: r.event_ends_at ? new Date(String(r.event_ends_at)).toISOString() : null,
      studentId: r.student_id ? String(r.student_id) : '',
      email: r.email ? String(r.email) : '',
      title: r.title ? String(r.title) : '',
      firstName: r.first_name ? String(r.first_name) : '',
      lastName: r.last_name ? String(r.last_name) : '',
      status: String(r.status || 'submitted'),
      attending: r.attending !== false,
      checkedInAt: r.checked_in_at ? new Date(String(r.checked_in_at)).toISOString() : null,
      createdAt: r.created_at ? new Date(String(r.created_at)).toISOString() : new Date().toISOString(),
      updatedAt: r.updated_at ? new Date(String(r.updated_at)).toISOString() : null,
    }));
    const linkedActivityMap = await getLinkedActivityMapForSignups(
      rawSignups.map((s) => ({
        id: s.id,
        eventKey: s.eventKey,
        linkedActivityCode: s.linkedActivityCode,
        checkedInAt: s.attending ? s.checkedInAt : null,
      })),
      { uid: authUser.uid, studentId: psuId || rawSignups[0]?.studentId || null }
    );
    const signupRecords = rawSignups.map((s) => ({
      ...s,
      linkedActivity: s.attending ? (linkedActivityMap.get(s.id) ?? null) : null,
    }));
    const surveyCodeSet = new Set(
      (surveyRows as Array<{ activity_code: string }>)
        .map((r) => String(r.activity_code || '').trim().toUpperCase())
        .filter(Boolean)
    );

    const codes = Array.from(
      new Set(records.map((r) => r.activityCode.toUpperCase()).filter(Boolean))
    );

    const activitiesByCode: Record<string, ReturnType<typeof mapActivityRow>> = {};
    const autoSyncCandidates: string[] = [];
    if (codes.length > 0) {
      const actRows = (await sql`
        select * from activities where upper(activity_code) = any(${codes})
      `) as Record<string, unknown>[];
      for (const row of actRows) {
        const mapped = mapActivityRow(row);
        const upperCode = mapped.activityCode.toUpperCase();
        if (
          !surveyCodeSet.has(upperCode) &&
          autoSyncCandidates.length < 3 &&
          isActivitySheetAutoSyncEnabled(row.survey_config as Record<string, unknown> | null)
        ) {
          autoSyncCandidates.push(upperCode);
        }
        activitiesByCode[upperCode] = {
          ...mapped,
          surveyConfig: sanitizeSurveyConfigForPublic(mapped.surveyConfig),
        };
      }
    }

    if (autoSyncCandidates.length > 0) {
      const outcomes = await Promise.all(
        autoSyncCandidates.map((code) =>
          maybeAutoSyncActivitySheet(code, { actorEmail: 'student-history-sync' })
        )
      );
      if (outcomes.some((o) => o.changed)) {
        const freshRows = (await sql`
          select activity_code from survey_responses
          where upper(activity_code) = any(${autoSyncCandidates})
            and (
              user_id = ${authUser.uid}
              or (${psuId} <> '' and student_id = ${psuId})
              or (${email} <> '' and lower(coalesce(email, '')) = ${email})
            )
        `) as Array<{ activity_code: string }>;
        for (const r of freshRows) {
          const c = String(r.activity_code || '').trim().toUpperCase();
          if (c) surveyCodeSet.add(c);
        }
      }
    }

    const surveyActivityCodes = Array.from(surveyCodeSet);

    return NextResponse.json(
      { records, signupRecords, surveyActivityCodes, activitiesByCode },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[api/my-history] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถโหลดประวัติการลงทะเบียนได้' }, { status: 500 });
  }
}
