import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyUserToken } from '@/lib/apiAuth';
import { DbNotConfiguredError, getSql } from '@/lib/db';
import {
  checkEligibility,
  cleanProfile,
  computeStatus,
  countActive,
  getFormBySlug,
  mapApplication,
  validateAnswers,
} from '@/lib/signup';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ slug: string }> };

const fail = (err: any) => {
  if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
  if (err instanceof DbNotConfiguredError) return NextResponse.json({ error: 'ระบบสมัครยังไม่พร้อมใช้งาน' }, { status: 503 });
  console.error('[api/signup]', err);
  return NextResponse.json({ error: 'เกิดข้อผิดพลาด กรุณาลองใหม่' }, { status: 500 });
};

/**
 * GET /api/signup/:slug — ข้อมูลฟอร์ม + สถานะการรับสมัคร (สาธารณะ)
 * ถ้าแนบ Authorization มาด้วย จะคืนสิทธิ์สมัครและใบสมัครของผู้ใช้คนนั้นเพิ่ม
 */
export async function GET(req: NextRequest, { params }: Ctx) {
  try {
    const { slug } = await params;
    const form = await getFormBySlug(slug);
    if (!form) return NextResponse.json({ error: 'ไม่พบฟอร์มนี้' }, { status: 404 });
    const active = await countActive(form.id);
    const status = computeStatus(form, active);

    let me: Record<string, unknown> | null = null;
    if (req.headers.get('authorization')) {
      const { uid, email } = await verifyUserToken(req);
      const elig = await checkEligibility(form, email);
      const rows = await getSql()`
        select * from signup_applications where form_id = ${form.id} and firebase_uid = ${uid} limit 1
      `;
      me = {
        eligible: elig.eligible,
        reason: elig.reason ?? null,
        studentId: elig.studentId,
        roster: elig.roster,
        application: rows[0] ? mapApplication(rows[0]) : null,
      };
    }

    return NextResponse.json(
      {
        form: {
          slug: form.slug,
          title: form.title,
          description: form.description,
          opensAt: form.opensAt,
          closesAt: form.closesAt,
          eligibility: form.eligibility,
          cohort: form.cohort,
          capacity: form.capacity,
          allowEdit: form.allowEdit,
          form: form.form,
        },
        status,
        activeCount: active,
        me,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return fail(err);
  }
}

/** POST /api/signup/:slug — ส่งใบสมัคร หรือแก้ไขคำตอบ (ถ้าฟอร์มอนุญาต) */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    const { slug } = await params;
    const { uid, email } = await verifyUserToken(req);
    const form = await getFormBySlug(slug);
    if (!form) return NextResponse.json({ error: 'ไม่พบฟอร์มนี้' }, { status: 404 });

    const elig = await checkEligibility(form, email);
    if (!elig.eligible) return NextResponse.json({ error: elig.reason }, { status: 403 });

    const body = (await req.json().catch(() => ({}))) as { answers?: unknown; otherAnswers?: unknown; profile?: unknown };
    const v = validateAnswers(form, body.answers, body.otherAnswers);
    if (!v.ok) return NextResponse.json({ error: v.error, questionId: v.questionId }, { status: 422 });

    // ชื่อ: ใช้จากรายชื่อนักศึกษาเป็นหลัก (เชื่อถือได้) ไม่งั้นใช้ที่ผู้สมัครกรอก
    const person = elig.roster
      ? { title: elig.roster.title, firstName: elig.roster.firstName, lastName: elig.roster.lastName }
      : cleanProfile(body.profile);
    if (!person) return NextResponse.json({ error: 'กรุณากรอกชื่อและนามสกุล' }, { status: 422 });

    const sql = getSql();
    const existing = (await sql`
      select id, status from signup_applications where form_id = ${form.id} and firebase_uid = ${uid} limit 1
    `)[0] as { id: number; status: string } | undefined;
    const active = await countActive(form.id);
    const status = computeStatus(form, active);

    const answersJson = JSON.stringify(v.answers);
    const otherJson = JSON.stringify(v.other);

    if (existing && existing.status !== 'cancelled') {
      // แก้ไขใบสมัครเดิม — ได้เฉพาะช่วงเปิดรับ/เต็มแล้ว และฟอร์มอนุญาตให้แก้
      if (!form.allowEdit) return NextResponse.json({ error: 'ฟอร์มนี้ไม่อนุญาตให้แก้ไขหลังส่งแล้ว' }, { status: 409 });
      if (status !== 'open' && status !== 'full') return NextResponse.json({ error: 'หมดเวลาแก้ไขใบสมัครแล้ว' }, { status: 409 });
      const rows = await sql`
        update signup_applications set
          answers = ${answersJson}::jsonb, other_answers = ${otherJson}::jsonb,
          title = ${person.title}, first_name = ${person.firstName}, last_name = ${person.lastName},
          updated_at = now()
        where id = ${existing.id}
        returning *
      `;
      return NextResponse.json({ ok: true, updated: true, application: mapApplication(rows[0]) });
    }

    if (status !== 'open') {
      const msg = status === 'full' ? 'ขออภัย จำนวนผู้สมัครเต็มแล้ว' : status === 'upcoming' ? 'ยังไม่เปิดรับสมัคร' : 'ปิดรับสมัครแล้ว';
      return NextResponse.json({ error: msg, status }, { status: 409 });
    }

    // ใส่ใหม่ (หรือสมัครใหม่หลังยกเลิก) — เช็กจำนวนรับในคำสั่งเดียวกัน กันสมัครเกินเมื่อมีคนกดพร้อมกัน
    const rows = await sql`
      insert into signup_applications
        (form_id, firebase_uid, student_id, email, title, first_name, last_name, answers, other_answers, status)
      select ${form.id}, ${uid}, ${elig.studentId}, ${String(email || '').toLowerCase() || null},
             ${person.title}, ${person.firstName}, ${person.lastName}, ${answersJson}::jsonb, ${otherJson}::jsonb, 'submitted'
      where ${form.capacity}::int is null
         or (select count(*) from signup_applications where form_id = ${form.id} and status <> 'cancelled') < ${form.capacity}::int
      on conflict (form_id, firebase_uid) do update set
        answers = excluded.answers, other_answers = excluded.other_answers,
        title = excluded.title, first_name = excluded.first_name, last_name = excluded.last_name,
        status = 'submitted', updated_at = now()
      returning *
    `;
    if (!rows[0]) return NextResponse.json({ error: 'ขออภัย จำนวนผู้สมัครเต็มแล้ว', status: 'full' }, { status: 409 });
    return NextResponse.json({ ok: true, created: true, application: mapApplication(rows[0]) });
  } catch (err) {
    return fail(err);
  }
}

/** DELETE /api/signup/:slug — ยกเลิกใบสมัครของตัวเอง (ระหว่างที่ยังเปิดรับ) */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  try {
    const { slug } = await params;
    const { uid } = await verifyUserToken(req);
    const form = await getFormBySlug(slug);
    if (!form) return NextResponse.json({ error: 'ไม่พบฟอร์มนี้' }, { status: 404 });
    const status = computeStatus(form, 0);
    if (status === 'closed') return NextResponse.json({ error: 'ปิดรับสมัครแล้ว ไม่สามารถยกเลิกได้' }, { status: 409 });
    const rows = await getSql()`
      update signup_applications set status = 'cancelled', updated_at = now()
      where form_id = ${form.id} and firebase_uid = ${uid} and status = 'submitted'
      returning *
    `;
    if (!rows[0]) return NextResponse.json({ error: 'ไม่พบใบสมัครที่ยกเลิกได้' }, { status: 404 });
    return NextResponse.json({ ok: true, application: mapApplication(rows[0]) });
  } catch (err) {
    return fail(err);
  }
}
