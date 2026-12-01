import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyUserToken } from '@/lib/apiAuth';
import { DbNotConfiguredError, getSql } from '@/lib/db';
import {
  canEditNow,
  checkEligibility,
  cleanProfile,
  computeStatus,
  countActive,
  getFormBySlug,
  mapApplication,
  publicForm,
  validateAnswers,
} from '@/lib/signup';
import { getMyMatch } from '@/lib/eventMatch';
import { buildCardHolder, getCardDesign } from '@/lib/eventCard';
import { publishRealtime, RealtimeChannel } from '@/lib/realtime';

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
 * แนบ Authorization มาด้วย → คืนสิทธิ์สมัคร, ใบสมัคร, ผลจับคู่สายรหัส และบัตรเข้างานของผู้ใช้คนนั้น
 */
export async function GET(req: NextRequest, { params }: Ctx) {
  try {
    const { slug } = await params;
    const form = await getFormBySlug(slug);
    if (!form) return NextResponse.json({ error: 'ไม่พบฟอร์มนี้' }, { status: 404 });
    const counts = await countActive(form.id);
    const status = computeStatus(form, counts.attending);

    let me: Record<string, unknown> | null = null;
    if (req.headers.get('authorization')) {
      const { uid, email } = await verifyUserToken(req);
      const elig = await checkEligibility(form, email);
      const rows = await getSql()`
        select * from signup_applications where form_id = ${form.id} and firebase_uid = ${uid} limit 1
      `;
      const app = rows[0] ? mapApplication(rows[0]) : null;
      const active = app && app.status !== 'cancelled' ? app : null;

      const [match, cardCfg] = await Promise.all([
        active && active.attending ? getMyMatch(active.id, form.role, form.eventKey) : Promise.resolve(null),
        active ? getCardDesign(form.eventKey) : Promise.resolve(null),
      ]);
      const card =
        active && cardCfg?.enabled ? await buildCardHolder(form, active, cardCfg.design, req.nextUrl.origin) : null;

      me = {
        eligible: elig.eligible,
        reason: elig.reason ?? null,
        studentId: elig.studentId,
        roster: elig.roster,
        application: app,
        canEdit: canEditNow(form, status),
        match,
        card: card && cardCfg ? { design: cardCfg.design, holder: card } : null,
        cardPending: Boolean(active && active.attending && cardCfg?.enabled && !card),
      };
    }

    return NextResponse.json(
      {
        form: publicForm(form),
        status,
        activeCount: form.showCount ? counts.attending : null,
        me,
        /** ช่องสัญญาณเรียลไทม์ของฟอร์มนี้ (ดู src/lib/realtime.ts) */
        live: RealtimeChannel.signupForm(form.id),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return fail(err);
  }
}

/** POST /api/signup/:slug — ส่งใบสมัคร (หรือตอบว่าไม่เข้าร่วม) หรือแก้ไขคำตอบ */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    const { slug } = await params;
    const { uid, email } = await verifyUserToken(req);
    const form = await getFormBySlug(slug);
    if (!form) return NextResponse.json({ error: 'ไม่พบฟอร์มนี้' }, { status: 404 });

    const elig = await checkEligibility(form, email);
    if (!elig.eligible) return NextResponse.json({ error: elig.reason }, { status: 403 });

    const body = (await req.json().catch(() => ({}))) as {
      answers?: unknown;
      otherAnswers?: unknown;
      profile?: unknown;
      attending?: unknown;
    };
    const attending = form.rsvpEnabled ? body.attending !== false : true;
    const v = validateAnswers(form, body.answers, body.otherAnswers, attending);
    if (!v.ok) return NextResponse.json({ error: v.error, questionId: v.questionId }, { status: 422 });

    // ชื่อ: ใช้จากรายชื่อนักศึกษาเป็นหลัก (เชื่อถือได้) ไม่งั้นใช้ที่ผู้สมัครกรอก
    const person = elig.roster
      ? { title: elig.roster.title, firstName: elig.roster.firstName, lastName: elig.roster.lastName }
      : cleanProfile(body.profile);
    if (!person) return NextResponse.json({ error: 'กรุณากรอกชื่อและนามสกุล' }, { status: 422 });

    const sql = getSql();
    const existing = (await sql`
      select id, status, attending from signup_applications where form_id = ${form.id} and firebase_uid = ${uid} limit 1
    `)[0] as { id: number; status: string; attending: boolean } | undefined;
    const counts = await countActive(form.id);
    const status = computeStatus(form, counts.attending);
    const answersJson = JSON.stringify(v.answers);
    const otherJson = JSON.stringify(v.other);
    const newStatus = form.autoApprove ? 'approved' : 'submitted';

    if (existing && existing.status !== 'cancelled') {
      if (!canEditNow(form, status)) {
        return NextResponse.json(
          { error: form.allowEdit ? 'หมดเวลาแก้ไขใบสมัครแล้ว' : 'ฟอร์มนี้ไม่อนุญาตให้แก้ไขหลังส่งแล้ว' },
          { status: 409 }
        );
      }
      // เปลี่ยนจากไม่เข้าร่วม → เข้าร่วม ต้องยังมีที่ว่าง
      const becomingAttending = attending && !existing.attending;
      const rows = await sql`
        update signup_applications set
          answers = ${answersJson}::jsonb, other_answers = ${otherJson}::jsonb, attending = ${attending},
          title = ${person.title}, first_name = ${person.firstName}, last_name = ${person.lastName},
          updated_at = now()
        where id = ${existing.id}
          and (not ${becomingAttending}
               or ${form.capacity}::int is null
               or (select count(*) from signup_applications where form_id = ${form.id} and status <> 'cancelled' and attending) < ${form.capacity}::int)
        returning *
      `;
      if (!rows[0]) return NextResponse.json({ error: 'ขออภัย จำนวนผู้เข้าร่วมเต็มแล้ว', status: 'full' }, { status: 409 });
      publishRealtime(RealtimeChannel.signupForm(form.id), RealtimeChannel.signupForms);
      return NextResponse.json({ ok: true, updated: true, application: mapApplication(rows[0]) });
    }

    // ตอบว่า "ไม่เข้าร่วม" ส่งได้ตราบที่ฟอร์มยังไม่ปิด (ไม่ติดจำนวนรับ)
    const acceptable = status === 'open' || (status === 'full' && !attending);
    if (!acceptable) {
      const msg = status === 'full' ? 'ขออภัย จำนวนผู้สมัครเต็มแล้ว' : status === 'upcoming' ? 'ยังไม่เปิดรับสมัคร' : 'ปิดรับสมัครแล้ว';
      return NextResponse.json({ error: msg, status }, { status: 409 });
    }

    // ใส่ใหม่ (หรือสมัครใหม่หลังยกเลิก) — เช็กจำนวนรับในคำสั่งเดียวกัน กันสมัครเกินเมื่อมีคนกดพร้อมกัน
    const rows = await sql`
      insert into signup_applications
        (form_id, firebase_uid, student_id, email, title, first_name, last_name, answers, other_answers, status, attending)
      select ${form.id}, ${uid}, ${elig.studentId}, ${String(email || '').toLowerCase() || null},
             ${person.title}, ${person.firstName}, ${person.lastName}, ${answersJson}::jsonb, ${otherJson}::jsonb,
             ${newStatus}, ${attending}
      where not ${attending}
         or ${form.capacity}::int is null
         or (select count(*) from signup_applications where form_id = ${form.id} and status <> 'cancelled' and attending) < ${form.capacity}::int
      on conflict (form_id, firebase_uid) do update set
        answers = excluded.answers, other_answers = excluded.other_answers, attending = excluded.attending,
        title = excluded.title, first_name = excluded.first_name, last_name = excluded.last_name,
        status = excluded.status, updated_at = now()
      returning *
    `;
    if (!rows[0]) return NextResponse.json({ error: 'ขออภัย จำนวนผู้สมัครเต็มแล้ว', status: 'full' }, { status: 409 });
    publishRealtime(RealtimeChannel.signupForm(form.id), RealtimeChannel.signupForms);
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
      where form_id = ${form.id} and firebase_uid = ${uid} and status in ('submitted', 'approved')
      returning *
    `;
    if (!rows[0]) return NextResponse.json({ error: 'ไม่พบใบสมัครที่ยกเลิกได้' }, { status: 404 });
    publishRealtime(RealtimeChannel.signupForm(form.id), RealtimeChannel.signupForms);
    return NextResponse.json({ ok: true, application: mapApplication(rows[0]) });
  } catch (err) {
    return fail(err);
  }
}
