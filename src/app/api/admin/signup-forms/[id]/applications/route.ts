import { after, NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError, getSql } from '@/lib/db';
import { mapApplication, mapForm } from '@/lib/signup';
import { makeCardToken } from '@/lib/eventCard';
import { extractStudentId } from '@/lib/scan/studentCode';
import { notifySignupSubmitted } from '@/lib/userNotify';
import { getEffectiveRosterCohorts, matchesFacultyCode, normalizeEligibilityRules } from '@/lib/signupEligibility';
import { publishRealtime, RealtimeChannel } from '@/lib/realtime';
import { triggerEventSheetAutoSyncByFormId } from '@/lib/googleSheetsSync';
import type { SurveyAnswerValue } from '@/lib/surveyModel';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };
const UUID = /^[0-9a-f-]{36}$/i;

const fail = (err: any) => {
  if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
  if (err instanceof DbNotConfiguredError) return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูล' }, { status: 503 });
  console.error('[api/admin/signup-forms/:id/applications]', err);
  return NextResponse.json({ error: 'เกิดข้อผิดพลาด' }, { status: 500 });
};

/**
 * GET — ใบสมัครทั้งหมดของฟอร์ม
 * ฟอร์มแบบ "เฉพาะรายชื่อ" คืนรายชื่อนักศึกษาที่ยังไม่สมัครมาด้วย (ไว้ตามคนที่ยังไม่สมัคร)
 */
export async function GET(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const { id } = await params;
    if (!UUID.test(id)) return NextResponse.json({ error: 'ไม่พบฟอร์ม' }, { status: 404 });
    const sql = getSql();
    const [form] = await sql`select id, eligibility, cohort, id_prefixes, form from signup_forms where id = ${id}`;
    if (!form) return NextResponse.json({ error: 'ไม่พบฟอร์ม' }, { status: 404 });

    const rules = normalizeEligibilityRules(form.form?.eligibilityRules);
    const cohorts = getEffectiveRosterCohorts(form.cohort, rules);
    const prefixes: string[] = Array.isArray(form.id_prefixes) ? form.id_prefixes : [];
    const denySet = new Set(rules.denyList ?? []);

    const [apps, rawNotApplied] = await Promise.all([
      sql`select * from signup_applications where form_id = ${id} order by created_at desc limit 5000`,
      form.eligibility === 'roster'
        ? sql`
            select r.student_id, r.title, r.first_name, r.last_name, r.cohort, (r.firebase_uid is not null) as linked
            from student_roster r
            where (${cohorts.length === 0} or r.cohort = any(${cohorts}::smallint[]))
              and not exists (
                select 1 from signup_applications a
                where a.form_id = ${id} and a.student_id = r.student_id and a.status <> 'cancelled'
              )
            order by r.student_id
          `
        : Promise.resolve([]),
    ]);

    const notApplied = (rawNotApplied as any[]).filter((r) => {
      const sid = String(r.student_id || '');
      if (denySet.has(sid)) return false;
      if (prefixes.length > 0 && !prefixes.some((p) => sid.startsWith(p))) return false;
      if (!matchesFacultyCode(sid, rules.facultyCodes)) return false;
      return true;
    });

    const applications = apps.map((row) => {
      const a = mapApplication(row);
      const numericSid = a.studentId ? extractStudentId(a.studentId) : null;
      return { ...a, checkinCode: numericSid ?? makeCardToken(a.id) };
    });

    return NextResponse.json({ applications, notApplied });
  } catch (err) {
    return fail(err);
  }
}

/** PATCH { ids: number[], status, note? } — เปลี่ยนสถานะใบสมัครทีละหลายรายการ */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const { id } = await params;
    if (!UUID.test(id)) return NextResponse.json({ error: 'ไม่พบฟอร์ม' }, { status: 404 });
    const b = (await req.json().catch(() => ({}))) as { ids?: unknown; status?: unknown; note?: unknown };
    const ids = Array.isArray(b.ids) ? b.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 1000) : [];
    const status = ['submitted', 'approved', 'rejected', 'cancelled'].includes(String(b.status)) ? String(b.status) : null;
    if (!ids.length || !status) return NextResponse.json({ error: 'ข้อมูลไม่ครบ' }, { status: 422 });
    const note = b.note === undefined ? undefined : String(b.note ?? '').slice(0, 500) || null;

    const rows =
      note === undefined
        ? await getSql()`
            update signup_applications set status = ${status}, updated_at = now()
            where form_id = ${id} and id = any(${ids}::bigint[])
            returning *
          `
        : await getSql()`
            update signup_applications set status = ${status}, admin_note = ${note}, updated_at = now()
            where form_id = ${id} and id = any(${ids}::bigint[])
            returning *
          `;
    if (rows.length) {
      publishRealtime(RealtimeChannel.signupForm(id), RealtimeChannel.signupForms);
      after(() => triggerEventSheetAutoSyncByFormId(id));
      if (status === 'approved') {
        // แจ้งผู้ที่ได้รับอนุมัติ (บนเว็บ + อีเมลพร้อมบัตรเข้างาน) — ทีละคน กันซ้ำด้วย dedupe
        const origin = req.nextUrl.origin;
        after(async () => {
          const [formRow] = await getSql()`select * from signup_forms where id = ${id}`;
          if (!formRow) return;
          const form = mapForm(formRow);
          // ฟอร์มอนุมัติอัตโนมัติ: ส่งบัตรไปแล้วตอนสมัคร ไม่ต้องส่งซ้ำ
          if (form.autoApprove) return;
          for (const r of rows.slice(0, 300)) {
            const uid = String(r.firebase_uid || '');
            if (!uid || uid.startsWith('manual:')) continue;
            await notifySignupSubmitted({ uid, email: r.email ?? null, form, app: mapApplication(r), origin, variant: 'approved' }).catch(
              (e) => console.warn('[admin/applications] notify failed', e instanceof Error ? e.message : e)
            );
          }
        });
      }
    }
    return NextResponse.json({ ok: true, applications: rows.map(mapApplication) });
  } catch (err) {
    return fail(err);
  }
}

const MAX_ANSWER_LEN = 2000;

function sanitizeAdminAnswers(raw: unknown): Record<string, SurveyAnswerValue> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, SurveyAnswerValue> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = String(k).trim().slice(0, 120);
    if (!key) continue;
    if (Array.isArray(v)) {
      const arr = v.map((x) => String(x ?? '').slice(0, MAX_ANSWER_LEN)).filter(Boolean).slice(0, 50);
      if (arr.length > 0) out[key] = arr;
    } else if (v !== undefined && v !== null) {
      const s = String(v).trim().slice(0, MAX_ANSWER_LEN);
      if (s !== '') out[key] = s;
    }
  }
  return out;
}

function sanitizeAdminOtherAnswers(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = String(k).trim().slice(0, 120);
    const val = String(v ?? '').trim().slice(0, MAX_ANSWER_LEN);
    if (key && val) out[key] = val;
  }
  return out;
}

/**
 * POST — แอดมินเพิ่ม/บันทึกข้อมูลผู้ลงทะเบียนเอง (รองรับทั้งรายบุคคล และนำเข้าชุดใหญ่ { items: [...] })
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const { id } = await params;
    if (!UUID.test(id)) return NextResponse.json({ error: 'ไม่พบฟอร์ม' }, { status: 404 });

    const sql = getSql();
    const [form] = (await sql`
      select id, auto_approve from signup_forms where id = ${id} limit 1
    `) as Array<{ id: string; auto_approve?: boolean }>;
    if (!form) return NextResponse.json({ error: 'ไม่พบฟอร์ม' }, { status: 404 });

    const defaultStatus = form.auto_approve === false ? 'submitted' : 'approved';
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const isBatch = Array.isArray(body.items);
    const updateExisting = body.updateExisting === true || body.overwrite === true;
    const rawItems = isBatch
      ? (body.items as Array<Record<string, unknown>>).slice(0, 1000)
      : [body];

    if (rawItems.length === 0) {
      return NextResponse.json({ error: 'ไม่มีข้อมูลผู้สมัครที่จะบันทึก' }, { status: 422 });
    }

    // โหลดข้อมูลเดิมของฟอร์มนี้ + student_roster (ถ้ามีรหัสนักศึกษา) เพื่อกันซ้ำและผูก firebase_uid ที่รู้จัก
    const existingRows = (await sql`
      select id, firebase_uid, student_id, lower(coalesce(email, '')) as email_lc
      from signup_applications
      where form_id = ${id}
    `) as Array<{ id: number; firebase_uid: string; student_id: string | null; email_lc: string }>;

    const byStudentId = new Map<string, { id: number; firebase_uid: string }>();
    const byEmail = new Map<string, { id: number; firebase_uid: string }>();
    for (const r of existingRows) {
      if (r.student_id) byStudentId.set(r.student_id.trim(), { id: Number(r.id), firebase_uid: r.firebase_uid });
      if (r.email_lc) byEmail.set(r.email_lc, { id: Number(r.id), firebase_uid: r.firebase_uid });
    }

    const inputSids = Array.from(
      new Set(
        rawItems
          .map((it) => String(it?.studentId ?? '').trim())
          .filter((sid) => /^\d{8,12}$/.test(sid))
      )
    );
    const rosterBySid = new Map<
      string,
      { firebase_uid: string | null; title: string | null; first_name: string; last_name: string; email: string | null }
    >();
    if (inputSids.length > 0) {
      const rosterRows = (await sql`
        select student_id, firebase_uid, title, first_name, last_name, email
        from student_roster
        where student_id = any(${inputSids}::text[])
      `) as Array<{
        student_id: string;
        firebase_uid: string | null;
        title: string | null;
        first_name: string;
        last_name: string;
        email: string | null;
      }>;
      for (const rr of rosterRows) rosterBySid.set(rr.student_id, rr);
    }

    const createdApps: ReturnType<typeof mapApplication>[] = [];
    const updatedApps: ReturnType<typeof mapApplication>[] = [];
    let skipped = 0;
    const errors: Array<{ index: number; label: string; error: string }> = [];

    for (let i = 0; i < rawItems.length; i++) {
      const b = rawItems[i] || {};
      const studentId = String(b.studentId ?? '').trim().slice(0, 30) || null;
      const roster = studentId ? rosterBySid.get(studentId) : undefined;

      const firstName = String(b.firstName ?? roster?.first_name ?? '').trim().slice(0, 100);
      const lastName = String(b.lastName ?? roster?.last_name ?? '').trim().slice(0, 100);
      const title = String(b.title ?? roster?.title ?? '').trim().slice(0, 30) || null;
      const rawEmail = String(b.email ?? roster?.email ?? '').trim().toLowerCase().slice(0, 160);
      const email =
        rawEmail || (studentId && /^\d{8,12}$/.test(studentId) ? `${studentId}@psu.ac.th` : null);

      const label = studentId || firstName || email || `แถวที่ ${i + 1}`;
      if (!firstName) {
        if (!isBatch) {
          return NextResponse.json({ error: 'กรุณากรอกชื่อผู้สมัคร' }, { status: 422 });
        }
        errors.push({ index: i + 1, label, error: 'ไม่มีชื่อผู้สมัคร' });
        continue;
      }

      const status = ['submitted', 'approved', 'rejected', 'cancelled'].includes(String(b.status))
        ? String(b.status)
        : defaultStatus;
      const attending = b.attending !== false;
      const checkedIn = b.checkedIn === true;
      const adminNote = String(b.adminNote ?? '').trim().slice(0, 500) || null;
      const answers = sanitizeAdminAnswers(b.answers);
      const otherAnswers = sanitizeAdminOtherAnswers(b.otherAnswers);

      const dup =
        (studentId ? byStudentId.get(studentId) : undefined) ||
        (email ? byEmail.get(email) : undefined);

      if (dup) {
        if (!updateExisting) {
          if (!isBatch) {
            return NextResponse.json(
              { error: `ผู้สมัคร "${label}" ลงทะเบียนในฟอร์มนี้แล้ว` },
              { status: 409 }
            );
          }
          skipped++;
          continue;
        }

        const updated = await sql`
          update signup_applications set
            title = coalesce(${title}, title),
            first_name = ${firstName},
            last_name = ${lastName},
            student_id = coalesce(${studentId}, student_id),
            email = coalesce(${email}, email),
            status = ${status},
            attending = ${attending},
            admin_note = coalesce(${adminNote}, admin_note),
            answers = coalesce(answers, '{}'::jsonb) || ${JSON.stringify(answers)}::jsonb,
            other_answers = coalesce(other_answers, '{}'::jsonb) || ${JSON.stringify(otherAnswers)}::jsonb,
            checked_in_at = case when ${checkedIn} then coalesce(checked_in_at, now()) else checked_in_at end,
            updated_at = now()
          where form_id = ${id} and id = ${dup.id}
          returning *
        `;
        if (updated[0]) updatedApps.push(mapApplication(updated[0]));
        continue;
      }

      const firebaseUid =
        roster?.firebase_uid ||
        (studentId ? `manual:${studentId}` : email ? `manual:${email}` : `manual:${crypto.randomUUID()}`);

      const inserted = await sql`
        insert into signup_applications (
          form_id, firebase_uid, student_id, email, title, first_name, last_name,
          answers, other_answers, status, attending, admin_note, checked_in_at, created_at, updated_at
        ) values (
          ${id},
          ${firebaseUid},
          ${studentId},
          ${email},
          ${title},
          ${firstName},
          ${lastName},
          ${JSON.stringify(answers)}::jsonb,
          ${JSON.stringify(otherAnswers)}::jsonb,
          ${status},
          ${attending},
          ${adminNote},
          ${checkedIn ? new Date().toISOString() : null}::timestamptz,
          now(),
          now()
        )
        on conflict (form_id, firebase_uid) do update set
          title = excluded.title,
          first_name = excluded.first_name,
          last_name = excluded.last_name,
          student_id = coalesce(excluded.student_id, signup_applications.student_id),
          email = coalesce(excluded.email, signup_applications.email),
          status = excluded.status,
          attending = excluded.attending,
          admin_note = coalesce(excluded.admin_note, signup_applications.admin_note),
          answers = signup_applications.answers || excluded.answers,
          other_answers = signup_applications.other_answers || excluded.other_answers,
          checked_in_at = coalesce(excluded.checked_in_at, signup_applications.checked_in_at),
          updated_at = now()
        returning *
      `;

      if (inserted[0]) {
        const mapped = mapApplication(inserted[0]);
        createdApps.push(mapped);
        if (studentId) byStudentId.set(studentId, { id: mapped.id, firebase_uid: firebaseUid });
        if (email) byEmail.set(email, { id: mapped.id, firebase_uid: firebaseUid });
      }
    }

    if (createdApps.length > 0 || updatedApps.length > 0) {
      publishRealtime(RealtimeChannel.signupForm(id), RealtimeChannel.signupForms);
      after(() => triggerEventSheetAutoSyncByFormId(id));
    }

    if (!isBatch) {
      return NextResponse.json(
        { ok: true, application: createdApps[0] ?? updatedApps[0] ?? null },
        { status: 201 }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        created: createdApps.length,
        updated: updatedApps.length,
        skipped,
        errors,
      },
      { status: 201 }
    );
  } catch (err) {
    return fail(err);
  }
}

/** PUT — แอดมินแก้ไขข้อมูลผู้สมัครและคำตอบของใบสมัครรายบุคคล */
export async function PUT(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const { id } = await params;
    if (!UUID.test(id)) return NextResponse.json({ error: 'ไม่พบฟอร์ม' }, { status: 404 });

    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const applicationId = Number(b.applicationId);
    if (!Number.isInteger(applicationId) || applicationId <= 0) {
      return NextResponse.json({ error: 'ไม่พบรหัสใบสมัคร' }, { status: 422 });
    }

    const firstName = String(b.firstName ?? '').trim().slice(0, 100);
    const lastName = String(b.lastName ?? '').trim().slice(0, 100);
    if (!firstName) return NextResponse.json({ error: 'กรุณากรอกชื่อผู้สมัคร' }, { status: 422 });

    const title = String(b.title ?? '').trim().slice(0, 30) || null;
    const studentId = String(b.studentId ?? '').trim().slice(0, 30) || null;
    const email = String(b.email ?? '').trim().toLowerCase().slice(0, 160) || null;
    const status = ['submitted', 'approved', 'rejected', 'cancelled'].includes(String(b.status))
      ? String(b.status)
      : 'submitted';
    const attending = b.attending !== false;
    const adminNote = String(b.adminNote ?? '').trim().slice(0, 500) || null;
    const answers = sanitizeAdminAnswers(b.answers);
    const otherAnswers = sanitizeAdminOtherAnswers(b.otherAnswers);
    const checkedInMode =
      b.checkedIn === true ? 'set' : b.checkedIn === false ? 'clear' : 'keep';

    const rows = await getSql()`
      update signup_applications set
        title = ${title},
        first_name = ${firstName},
        last_name = ${lastName},
        student_id = ${studentId},
        email = ${email},
        status = ${status},
        attending = ${attending},
        admin_note = ${adminNote},
        answers = ${JSON.stringify(answers)}::jsonb,
        other_answers = ${JSON.stringify(otherAnswers)}::jsonb,
        checked_in_at = case
          when ${checkedInMode} = 'set' then coalesce(checked_in_at, now())
          when ${checkedInMode} = 'clear' then null
          else checked_in_at
        end,
        updated_at = now()
      where form_id = ${id} and id = ${applicationId}
      returning *
    `;

    if (!rows[0]) return NextResponse.json({ error: 'ไม่พบใบสมัครนี้' }, { status: 404 });
    publishRealtime(RealtimeChannel.signupForm(id), RealtimeChannel.signupForms);
    after(() => triggerEventSheetAutoSyncByFormId(id));
    return NextResponse.json({ ok: true, application: mapApplication(rows[0]) });
  } catch (err) {
    return fail(err);
  }
}

/** DELETE { ids: number[] } — แอดมินลบใบสมัครถาวร (ทีละรายการหรือหลายรายการ) */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const { id } = await params;
    if (!UUID.test(id)) return NextResponse.json({ error: 'ไม่พบฟอร์ม' }, { status: 404 });

    const b = (await req.json().catch(() => ({}))) as { ids?: unknown };
    const ids = Array.isArray(b.ids)
      ? b.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 1000)
      : [];
    if (!ids.length) return NextResponse.json({ error: 'กรุณาเลือกรายการที่ต้องการลบ' }, { status: 422 });

    const rows = await getSql()`
      delete from signup_applications
      where form_id = ${id} and id = any(${ids}::bigint[])
      returning id
    `;
    if (!rows.length) return NextResponse.json({ error: 'ไม่พบใบสมัครที่ต้องการลบ' }, { status: 404 });

    publishRealtime(RealtimeChannel.signupForm(id), RealtimeChannel.signupForms);
    after(() => triggerEventSheetAutoSyncByFormId(id));
    return NextResponse.json({ ok: true, deletedCount: rows.length, deletedIds: rows.map((r: any) => Number(r.id)) });
  } catch (err) {
    return fail(err);
  }
}
