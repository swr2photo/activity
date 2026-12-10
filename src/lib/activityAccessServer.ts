/**
 * ตรวจสิทธิ์การลงทะเบียนเข้าร่วมกิจกรรมฝั่งเซิร์ฟเวอร์ (Neon PostgreSQL)
 * - ตรวจใบสมัครล่วงหน้า (signup_applications) ตามฟอร์มหรือรหัสงานที่ผูกไว้
 * - ตรวจรายชื่อทะเบียนนักศึกษา (student_roster)
 * - ตรวจกลุ่มผู้ใช้ ชั้นปี และ allowList / denyList
 */
import 'server-only';
import { getSql } from '@/lib/db';
import {
  describeActivityAccessRules,
  evaluateActivityAccess,
  normalizeActivityAccessRules,
  publicActivityAccessRules,
  type ActivityAccessRules,
  type ActivityAccessVerdict,
  type PreSignupState,
  type PublicActivityAccessRules,
} from '@/lib/activityEligibility';

export type OpenSignupFormLink = {
  id: string;
  slug: string;
  title: string;
  role: string;
  isOpenNow: boolean;
};

export type ActivityEligibilityCheckResult = ActivityAccessVerdict & {
  targetForms: OpenSignupFormLink[];
  openSignupForms: OpenSignupFormLink[];
};

type FormRow = {
  id: string;
  slug: string;
  title: string;
  role: string;
  is_open: boolean;
  opens_at: string | null;
  closes_at: string | null;
};

function isFormOpenNow(f: FormRow, nowMs = Date.now()): boolean {
  if (!f.is_open) return false;
  if (f.opens_at && nowMs < Date.parse(f.opens_at)) return false;
  if (f.closes_at && nowMs > Date.parse(f.closes_at)) return false;
  return true;
}

/** หาฟอร์มสมัครเป้าหมายที่กิจกรรมนี้ใช้ตรวจสิทธิ์ (เรียงลำดับ: formIds ที่เลือก -> eventKey ที่เลือก -> ฟอร์มที่เชื่อม linkedActivityCode กับกิจกรรมนี้) */
export async function resolvePreSignupTargetForms(
  activityCode: string,
  rules: ActivityAccessRules
): Promise<OpenSignupFormLink[]> {
  if (!rules.requirePreSignup) return [];
  const sql = getSql();
  const code = activityCode.trim().toUpperCase();

  let rawRows: unknown[];
  if (rules.preSignupFormIds.length > 0) {
    rawRows = await sql`
      select id, slug, title, role, is_open, opens_at, closes_at
      from signup_forms
      where id = any(${rules.preSignupFormIds}::uuid[])
      order by created_at asc
    `;
  } else if (rules.preSignupEventKey) {
    rawRows = await sql`
      select id, slug, title, role, is_open, opens_at, closes_at
      from signup_forms
      where event_key = ${rules.preSignupEventKey}
      order by created_at asc
    `;
  } else {
    rawRows = await sql`
      with direct as (
        select id, event_key
        from signup_forms
        where upper(coalesce(form->>'linkedActivityCode', '')) = ${code}
      )
      select f.id, f.slug, f.title, f.role, f.is_open, f.opens_at, f.closes_at
      from signup_forms f
      where f.id in (select id from direct)
         or (f.event_key is not null and f.event_key in (select event_key from direct where event_key is not null))
      order by f.created_at asc
    `;
  }

  const rows = rawRows as FormRow[];
  return rows.map((f) => ({
    id: String(f.id),
    slug: String(f.slug),
    title: String(f.title),
    role: String(f.role || 'participant'),
    isOpenNow: isFormOpenNow(f),
  }));
}

/** สรุปข้อมูลสิทธิ์แบบสาธารณะ (ซ่อน allowList/denyList) สำหรับแสดงบนหน้า /register ก่อนล็อกอิน */
export async function resolvePublicActivityAccess(activity: {
  activityCode: string;
  requiresUniversityLogin?: boolean;
  accessRules?: unknown;
}): Promise<{
  accessRules: PublicActivityAccessRules;
  accessSummary: string;
  targetForms: OpenSignupFormLink[];
}> {
  const rules = normalizeActivityAccessRules(activity.accessRules);
  const targetForms = await resolvePreSignupTargetForms(activity.activityCode, rules);
  return {
    accessRules: publicActivityAccessRules(rules),
    accessSummary: describeActivityAccessRules(rules, {
      requiresUniversityLogin: activity.requiresUniversityLogin,
      formTitles: targetForms.map((f) => f.title),
    }),
    targetForms,
  };
}

const PRE_SIGNUP_RANK: Record<PreSignupState, number> = {
  none: 0,
  rejected: 1,
  declined: 2,
  submitted: 3,
  approved: 4,
};

/** ตรวจสิทธิ์จริงของผู้ใช้สำหรับกิจกรรมนี้ (ใช้ทั้งใน GET /api/activities/:code และ POST /api/register) */
export async function checkActivityEligibilityForUser(
  activity: {
    activityCode: string;
    requiresUniversityLogin?: boolean;
    accessRules?: unknown;
  },
  userCtx: {
    uid: string;
    email?: string | null;
    studentId?: string | null;
  }
): Promise<ActivityEligibilityCheckResult> {
  const rules = normalizeActivityAccessRules(activity.accessRules);
  const targetForms = await resolvePreSignupTargetForms(activity.activityCode, rules);
  const openSignupForms = targetForms.filter((f) => f.isOpenNow);
  const targetFormTitles = targetForms.map((f) => f.title);

  const emailLc = String(userCtx.email || '').trim().toLowerCase();
  const psuId = /^\d{8,12}@psu\.ac\.th$/.test(emailLc) ? emailLc.split('@')[0] : '';
  const sid = String(userCtx.studentId || '').trim() || psuId;
  const uid = String(userCtx.uid || '').trim();
  const sql = getSql();

  let inRoster = false;
  if (rules.requireRoster && (uid || sid || emailLc)) {
    const rosterRows = (await sql`
      select student_id from student_roster
      where (${uid} <> '' and firebase_uid = ${uid})
         or (${sid} <> '' and student_id = ${sid})
         or (${emailLc} <> '' and lower(coalesce(email, '')) = ${emailLc})
      limit 1
    `) as Array<{ student_id: string }>;
    inRoster = rosterRows.length > 0;
  }

  let preSignupState: PreSignupState = 'none';
  if (rules.requirePreSignup && (uid || sid || emailLc)) {
    const formIds = targetForms.map((f) => f.id);
    const appRows = (
      formIds.length > 0
        ? await sql`
            select status, attending
            from signup_applications
            where form_id = any(${formIds}::uuid[])
              and status <> 'cancelled'
              and (
                (${uid} <> '' and firebase_uid = ${uid})
                or (${sid} <> '' and student_id = ${sid})
                or (${emailLc} <> '' and lower(coalesce(email, '')) = ${emailLc})
                or (${uid} <> '' and student_id in (select student_id from student_roster where firebase_uid = ${uid}))
              )
          `
        : await sql`
            select status, attending
            from signup_applications
            where status <> 'cancelled'
              and (
                (${uid} <> '' and firebase_uid = ${uid})
                or (${sid} <> '' and student_id = ${sid})
                or (${emailLc} <> '' and lower(coalesce(email, '')) = ${emailLc})
                or (${uid} <> '' and student_id in (select student_id from student_roster where firebase_uid = ${uid}))
              )
          `
    ) as Array<{ status: string; attending: boolean }>;

    for (const r of appRows) {
      let cand: PreSignupState = 'none';
      if (r.attending === false) cand = 'declined';
      else if (r.status === 'approved') cand = 'approved';
      else if (r.status === 'submitted') cand = 'submitted';
      else if (r.status === 'rejected') cand = 'rejected';
      if (PRE_SIGNUP_RANK[cand] > PRE_SIGNUP_RANK[preSignupState]) {
        preSignupState = cand;
      }
    }
  }

  const verdict = evaluateActivityAccess({
    rules,
    requiresUniversityLogin: activity.requiresUniversityLogin,
    email: emailLc,
    studentId: sid,
    inRoster,
    preSignupState,
    targetFormTitles,
  });

  return {
    ...verdict,
    targetForms,
    openSignupForms,
  };
}
