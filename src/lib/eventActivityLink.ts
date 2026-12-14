/**
 * เชื่อมโยงระบบสมัครเข้าร่วมงาน (signup_forms / signup_applications)
 * กับระบบกิจกรรม (activities / activity_records / survey_responses) ฝั่งเซิร์ฟเวอร์
 */
import 'server-only';
import { revalidateTag } from 'next/cache';
import { getSql } from '@/lib/db';
import { publishRealtime, RealtimeChannel } from '@/lib/realtime';
import { triggerEventSheetAutoSync } from '@/lib/googleSheetsSync';
import { venueLabel } from '@/lib/eventDetails';
import {
  computeLinkedActivitySummary,
  normalizeLinkedActivityCode,
  type LinkedActivitySummary,
} from '@/lib/signupActivityLink';

type DbRow = Record<string, unknown>;

type ActivityDbRow = {
  id: string;
  activity_code: string;
  activity_name: string;
  custom_code: string | null;
  is_active: boolean;
  start_date_time: string | null;
  end_date_time: string | null;
  location: string | null;
  venue_room: string | null;
  department: string | null;
  sessions: unknown;
  survey_config: unknown;
};

/** หารหัสกิจกรรมที่เชื่อมกับฟอร์มนี้ (ถ้าฟอร์มนี้ไม่ได้ตั้งเอง แต่ฟอร์มพี่/น้องใน eventKey เดียวกันตั้งไว้ จะสืบทอดให้) */
export async function resolveEffectiveLinkedActivityCode(form: {
  linkedActivityCode?: string | null;
  eventKey?: string | null;
}): Promise<string | null> {
  const direct = normalizeLinkedActivityCode(form.linkedActivityCode);
  if (direct) return direct;
  if (!form.eventKey) return null;

  const rows = (await getSql()`
    select form->>'linkedActivityCode' as linked_code
    from signup_forms
    where event_key = ${form.eventKey}
      and nullif(trim(coalesce(form->>'linkedActivityCode', '')), '') is not null
    order by updated_at desc
    limit 1
  `) as Array<{ linked_code: string | null }>;
  return normalizeLinkedActivityCode(rows[0]?.linked_code);
}

/** หาฟอร์มสมัครทั้งหมดที่เชื่อมโยงกับรหัสกิจกรรมนี้ (ทั้งโดยตรงและผ่าน event_key เดียวกัน) */
async function findLinkedSignupForms(activityCode: string): Promise<Array<{ id: string; event_key: string | null }>> {
  const code = normalizeLinkedActivityCode(activityCode);
  if (!code) return [];
  const sql = getSql();
  const rows = (await sql`
    with direct as (
      select id, event_key
      from signup_forms
      where upper(coalesce(form->>'linkedActivityCode', '')) = ${code}
    )
    select id, event_key from direct
    union
    select f.id, f.event_key
    from signup_forms f
    where f.event_key is not null
      and f.event_key in (select event_key from direct where event_key is not null)
  `) as Array<{ id: string; event_key: string | null }>;
  return rows;
}

/**
 * โหลดสถานะกิจกรรมที่เชื่อมโยงสำหรับผู้ใช้คนหนึ่ง (ใช้ใน GET /api/signup/:slug)
 * หากไม่ได้ส่ง userCtx จะคืนสถานะระดับสาธารณะ (upcoming/open/ended)
 */
export async function getLinkedActivitySummaryForUser(
  form: { linkedActivityCode?: string | null; eventKey?: string | null },
  userCtx?: {
    uid: string;
    email?: string | null;
    studentId?: string | null;
    signupCheckedInAt?: string | null;
  } | null
): Promise<LinkedActivitySummary | null> {
  const code = await resolveEffectiveLinkedActivityCode(form);
  if (!code) return null;

  const sql = getSql();
  const [act] = (await sql`
    select id, activity_code, activity_name, custom_code, is_active,
           start_date_time, end_date_time, location, venue_room, department, sessions, survey_config
    from activities
    where upper(activity_code) = ${code}
    limit 1
  `) as ActivityDbRow[];
  if (!act) return null;

  let activityRegisteredAt: unknown = null;
  let surveySubmittedAt: unknown = null;

  if (userCtx?.uid) {
    const uid = userCtx.uid;
    const sid = (userCtx.studentId || '').trim();
    const [recRows, surveyRows] = await Promise.all([
      sid
        ? sql`
            select registered_at from activity_records
            where upper(activity_code) = ${code}
              and (user_id = ${uid} or student_id = ${sid})
            order by registered_at desc
            limit 1
          `
        : sql`
            select registered_at from activity_records
            where upper(activity_code) = ${code} and user_id = ${uid}
            order by registered_at desc
            limit 1
          `,
      sid
        ? sql`
            select submitted_at from survey_responses
            where upper(activity_code) = ${code}
              and (user_id = ${uid} or student_id = ${sid})
            order by submitted_at desc
            limit 1
          `
        : sql`
            select submitted_at from survey_responses
            where upper(activity_code) = ${code} and user_id = ${uid}
            order by submitted_at desc
            limit 1
          `,
    ]);
    activityRegisteredAt = (recRows as DbRow[])[0]?.registered_at ?? null;
    surveySubmittedAt = (surveyRows as DbRow[])[0]?.submitted_at ?? null;
  }

  return computeLinkedActivitySummary({
    activityCode: act.activity_code,
    activityName: act.activity_name,
    customCode: act.custom_code,
    isActive: act.is_active,
    startDateTime: act.start_date_time,
    endDateTime: act.end_date_time,
    location: venueLabel(act.venue_room as string | null, act.location as string | null) ?? act.location,
    sessions: Array.isArray(act.sessions) ? (act.sessions as Array<{ startDateTime?: unknown; endDateTime?: unknown }>) : [],
    surveyConfig:
      act.survey_config && typeof act.survey_config === 'object'
        ? (act.survey_config as Record<string, unknown>)
        : null,
    userId: userCtx?.uid ?? null,
    activityRegisteredAt,
    signupCheckedInAt: userCtx?.signupCheckedInAt ?? null,
    surveySubmittedAt,
  });
}

/**
 * โหลดสถานะกิจกรรมที่เชื่อมโยงแบบกลุ่มสำหรับหน้า /my-history (ลดจำนวน query)
 */
export async function getLinkedActivityMapForSignups(
  signups: Array<{
    id: number;
    eventKey: string | null;
    linkedActivityCode: string | null;
    checkedInAt: string | null;
  }>,
  userCtx: { uid: string; studentId?: string | null }
): Promise<Map<number, LinkedActivitySummary>> {
  const result = new Map<number, LinkedActivitySummary>();
  if (signups.length === 0) return result;

  const sql = getSql();
  // เติมรหัสกิจกรรมที่สืบทอดผ่าน event_key เดียวกันสำหรับฟอร์มที่ไม่ได้ตั้งเอง
  const eventKeysNeedLookup = Array.from(
    new Set(signups.filter((s) => !s.linkedActivityCode && s.eventKey).map((s) => s.eventKey!))
  );
  const codeByEventKey = new Map<string, string>();
  if (eventKeysNeedLookup.length > 0) {
    const siblingRows = (await sql`
      select event_key, form->>'linkedActivityCode' as linked_code
      from signup_forms
      where event_key = any(${eventKeysNeedLookup}::text[])
        and nullif(trim(coalesce(form->>'linkedActivityCode', '')), '') is not null
    `) as Array<{ event_key: string; linked_code: string | null }>;
    for (const r of siblingRows) {
      const c = normalizeLinkedActivityCode(r.linked_code);
      if (c && !codeByEventKey.has(r.event_key)) codeByEventKey.set(r.event_key, c);
    }
  }

  const signupCodeById = new Map<number, string>();
  for (const s of signups) {
    const c = normalizeLinkedActivityCode(s.linkedActivityCode) ?? (s.eventKey ? codeByEventKey.get(s.eventKey) ?? null : null);
    if (c) signupCodeById.set(s.id, c);
  }
  const codes = Array.from(new Set(signupCodeById.values()));
  if (codes.length === 0) return result;

  const uid = userCtx.uid;
  const sid = (userCtx.studentId || '').trim();
  const [rawActRows, rawRecRows, rawSurveyRows] = await Promise.all([
    sql`
      select id, activity_code, activity_name, custom_code, is_active,
             start_date_time, end_date_time, location, venue_room, department, sessions, survey_config
      from activities
      where upper(activity_code) = any(${codes}::text[])
    `,
    sid
      ? sql`
          select upper(activity_code) as code, max(registered_at) as registered_at
          from activity_records
          where upper(activity_code) = any(${codes}::text[])
            and (user_id = ${uid} or student_id = ${sid})
          group by upper(activity_code)
        `
      : sql`
          select upper(activity_code) as code, max(registered_at) as registered_at
          from activity_records
          where upper(activity_code) = any(${codes}::text[]) and user_id = ${uid}
          group by upper(activity_code)
        `,
    sid
      ? sql`
          select upper(activity_code) as code, max(submitted_at) as submitted_at
          from survey_responses
          where upper(activity_code) = any(${codes}::text[])
            and (user_id = ${uid} or student_id = ${sid})
          group by upper(activity_code)
        `
      : sql`
          select upper(activity_code) as code, max(submitted_at) as submitted_at
          from survey_responses
          where upper(activity_code) = any(${codes}::text[]) and user_id = ${uid}
          group by upper(activity_code)
        `,
  ]);

  const actRows = rawActRows as unknown as ActivityDbRow[];
  const recRows = rawRecRows as unknown as Array<{ code: string; registered_at: unknown }>;
  const surveyRows = rawSurveyRows as unknown as Array<{ code: string; submitted_at: unknown }>;

  const actByCode = new Map(actRows.map((a) => [a.activity_code.toUpperCase(), a]));
  const regByCode = new Map(recRows.map((r) => [r.code, r.registered_at]));
  const surveyByCode = new Map(surveyRows.map((r) => [r.code, r.submitted_at]));

  for (const s of signups) {
    const code = signupCodeById.get(s.id);
    if (!code) continue;
    const act = actByCode.get(code);
    if (!act) continue;
    result.set(
      s.id,
      computeLinkedActivitySummary({
        activityCode: act.activity_code,
        activityName: act.activity_name,
        customCode: act.custom_code,
        isActive: act.is_active,
        startDateTime: act.start_date_time,
        endDateTime: act.end_date_time,
        location: venueLabel(act.venue_room as string | null, act.location as string | null) ?? act.location,
        sessions: Array.isArray(act.sessions) ? (act.sessions as Array<{ startDateTime?: unknown; endDateTime?: unknown }>) : [],
        surveyConfig:
          act.survey_config && typeof act.survey_config === 'object'
            ? (act.survey_config as Record<string, unknown>)
            : null,
        userId: uid,
        activityRegisteredAt: regByCode.get(code) ?? null,
        signupCheckedInAt: s.checkedInAt,
        surveySubmittedAt: surveyByCode.get(code) ?? null,
      })
    );
  }
  return result;
}

/**
 * เมื่อนักศึกษาลงทะเบียนเข้าร่วมกิจกรรมผ่าน /api/register:
 * อัปเดต checked_in_at ในใบสมัครที่เชื่อมกับกิจกรรมนี้โดยอัตโนมัติ + ส่งสัญญาณเรียลไทม์ + ซิงก์ชีตรวม
 */
export async function syncActivityRegistrationToSignups(
  activityCode: string,
  userCtx: { uid: string; email?: string | null; studentId?: string | null }
): Promise<void> {
  try {
    const linkedForms = await findLinkedSignupForms(activityCode);
    if (linkedForms.length === 0) return;

    const formIds = linkedForms.map((f) => f.id);
    const uid = userCtx.uid;
    const emailLc = String(userCtx.email || '').trim().toLowerCase();
    const sid = String(userCtx.studentId || '').trim();
    const sql = getSql();

    const updated = (await sql`
      update signup_applications
         set checked_in_at = coalesce(checked_in_at, now()),
             updated_at = now()
       where form_id = any(${formIds}::uuid[])
         and attending = true
         and status not in ('cancelled', 'rejected')
         and (
           firebase_uid = ${uid}
           or (${sid} <> '' and student_id = ${sid})
           or (${emailLc} <> '' and lower(coalesce(email, '')) = ${emailLc})
         )
      returning form_id
    `) as Array<{ form_id: string }>;

    const channels = Array.from(new Set(formIds.map((fid) => RealtimeChannel.signupForm(fid))));
    publishRealtime(...channels, RealtimeChannel.signupForms);
    if (updated.length > 0) {
      await triggerEventSheetAutoSync(...linkedForms.map((f) => f.event_key));
    }
  } catch (err) {
    console.error('[eventActivityLink] syncActivityRegistrationToSignups:', err);
  }
}

/**
 * เมื่อทีมงานสแกนบัตรเข้างาน (QR) เช็กอินในระบบสมัคร:
 * หากฟอร์มเชื่อมกับกิจกรรมไว้ จะสร้างระเบียนลงทะเบียนใน activity_records ให้อัตโนมัติ (ถ้ายังไม่มี)
 * เพื่อให้นักศึกษาเปิดทำแบบประเมินหลังจบกิจกรรมได้ทันทีโดยไม่ต้องสแกนซ้ำ
 */
export async function syncSignupCheckinToLinkedActivity(appId: number): Promise<void> {
  try {
    const sql = getSql();
    const [row] = (await sql`
      select a.id, a.firebase_uid, a.student_id, a.email, a.title, a.first_name, a.last_name,
             a.checked_in_at, f.event_key, f.form->>'linkedActivityCode' as linked_code
      from signup_applications a
      join signup_forms f on f.id = a.form_id
      where a.id = ${appId}
      limit 1
    `) as Array<Record<string, unknown>>;
    if (!row || !row.checked_in_at) return;

    const code = await resolveEffectiveLinkedActivityCode({
      linkedActivityCode: row.linked_code ? String(row.linked_code) : null,
      eventKey: row.event_key ? String(row.event_key) : null,
    });
    if (!code) return;

    const [act] = (await sql`
      select id, activity_code, activity_name, department
      from activities
      where upper(activity_code) = ${code}
      limit 1
    `) as Array<{ id: string; activity_code: string; activity_name: string; department: string | null }>;
    if (!act) return;

    const uid = String(row.firebase_uid || '').trim();
    const sid = String(row.student_id || '').trim();
    if (!uid && !sid) return;

    const existing = (await sql`
      select id from activity_records
      where upper(activity_code) = ${code}
        and (
          (${uid} <> '' and user_id = ${uid})
          or (${sid} <> '' and student_id = ${sid})
        )
      limit 1
    `) as Array<{ id: string }>;
    if (existing.length > 0) return;

    const recordId = `${act.activity_code.toUpperCase()}_${uid || `sid_${sid}`}`;
    const inserted = (await sql`
      insert into activity_records (
        id, activity_id, activity_code, activity_name, activity_department,
        user_id, email, microsoft_id, student_id,
        name_title, first_name, last_name, faculty, department, degree,
        user_type, institution_name,
        transcript_saved, checked_in_sessions, sessions_details,
        registered_at, updated_at
      ) values (
        ${recordId}, ${act.id}, ${act.activity_code}, ${act.activity_name || act.activity_code},
        ${act.department || 'science_faculty'},
        ${uid || `manual:${sid}`}, ${String(row.email || '')}, ${uid || ''}, ${sid},
        ${String(row.title || '')}, ${String(row.first_name || '')}, ${String(row.last_name || '')},
        'คณะวิทยาศาสตร์', 'วิทยาการคำนวณ', 'ปริญญาตรี',
        'university', 'มหาวิทยาลัยสงขลานครินทร์',
        true, '{}'::text[], '[]'::jsonb,
        ${new Date(String(row.checked_in_at)).toISOString()}::timestamptz, now()
      )
      on conflict (id) do nothing
      returning id
    `) as Array<{ id: string }>;

    if (inserted.length > 0) {
      await sql`
        update activities
           set current_participants = current_participants + 1,
               updated_at = now()
         where id = ${act.id}
      `;
      revalidateTag('activities', 'max');
    }
  } catch (err) {
    console.error('[eventActivityLink] syncSignupCheckinToLinkedActivity:', err);
  }
}

/** แจ้งหน้าฟอร์มสมัครที่เชื่อมกับกิจกรรมนี้ให้อัปเดตสถานะสดทันทีเมื่อนักศึกษาส่งแบบประเมิน */
export async function notifyLinkedSignupsOnSurveySubmit(activityCode: string): Promise<void> {
  try {
    const linkedForms = await findLinkedSignupForms(activityCode);
    if (linkedForms.length === 0) return;
    const channels = Array.from(new Set(linkedForms.map((f) => RealtimeChannel.signupForm(f.id))));
    publishRealtime(...channels, RealtimeChannel.signupForms);
  } catch {
    // non-fatal
  }
}

/** ตรวจว่านักศึกษาเช็กอินผ่านบัตรเข้างานของฟอร์มที่เชื่อมกับกิจกรรมนี้แล้วหรือไม่ (ใช้ปลดล็อกหน้า /register?activity=...) */
export async function findCheckedInLinkedSignupForActivity(
  activityCode: string,
  userCtx: { uid: string; email?: string | null; studentId?: string | null }
): Promise<{ checkedInAt: string } | null> {
  try {
    const linkedForms = await findLinkedSignupForms(activityCode);
    if (linkedForms.length === 0) return null;
    const formIds = linkedForms.map((f) => f.id);
    const uid = userCtx.uid;
    const emailLc = String(userCtx.email || '').trim().toLowerCase();
    const sid = String(userCtx.studentId || '').trim();
    const [row] = (await getSql()`
      select checked_in_at
      from signup_applications
      where form_id = any(${formIds}::uuid[])
        and checked_in_at is not null
        and attending = true
        and status not in ('cancelled', 'rejected')
        and (
          firebase_uid = ${uid}
          or (${sid} <> '' and student_id = ${sid})
          or (${emailLc} <> '' and lower(coalesce(email, '')) = ${emailLc})
        )
      order by checked_in_at desc
      limit 1
    `) as Array<{ checked_in_at: string }>;
    return row?.checked_in_at ? { checkedInAt: new Date(row.checked_in_at).toISOString() } : null;
  } catch {
    return null;
  }
}
