import { after, NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken, verifyUserToken } from '@/lib/apiAuth';
import { DbNotConfiguredError, getSql } from '@/lib/db';
import {
  canEditNow,
  canStudentSubmitClues,
  checkEligibility,
  cleanProfile,
  computeClueWindowStatus,
  computeStatus,
  countActive,
  getFormBySlug,
  mapApplication,
  publicForm,
  validateAnswers,
  validateClueAnswers,
} from '@/lib/signup';
import { buildDemoMatch } from '@/lib/signupBuddy';
import { getMyMatch, getSeniorPlayState } from '@/lib/eventMatch';
import { resolveUserPhotoMap, sanitizeAccountPhotoUrl } from '@/lib/userAvatarServer';
import { buildCardHolder, getCardDesign, resolveCardPhotoUrl } from '@/lib/eventCard';
import { buildSpecialHolder, getEventBaseDesign, listMySpecialCards, specialCardDesign, specialPhotoUrls } from '@/lib/specialCards';
import { getLinkedActivitySummaryForUser } from '@/lib/eventActivityLink';
import { publishEventForms, publishRealtime, RealtimeChannel } from '@/lib/realtime';
import { triggerEventSheetAutoSync } from '@/lib/googleSheetsSync';
import { notifySignupSubmitted } from '@/lib/userNotify';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ slug: string }> };
type ExistingAppRow = {
  id: number;
  status: string;
  attending: boolean;
  answers: Record<string, unknown> | null;
  other_answers: Record<string, string> | null;
};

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
    // ลดการรอฐานข้อมูลทีละทอด: งานที่ไม่พึ่งกันเริ่มพร้อมกัน
    const authed = Boolean(req.headers.get('authorization'));
    const [counts, user] = await Promise.all([countActive(form.id), authed ? verifyUserToken(req) : Promise.resolve(null)]);
    const status = computeStatus(form, counts.attending);

    let me: Record<string, unknown> | null = null;
    if (user) {
      const { uid, email, decodedToken } = user;
      const sql = getSql();
      const [elig, firstRows] = await Promise.all([
        checkEligibility(form, email),
        sql`select * from signup_applications where form_id = ${form.id} and firebase_uid = ${uid} limit 1`,
      ]);
      let rows = firstRows;
      // หากแอดมินเคยบันทึกข้อมูลผู้สมัครไว้ล่วงหน้า (manual:*) ให้ผูกกับบัญชีจริงอัตโนมัติทันทีเมื่อล็อกอิน
      if (!rows[0] && (elig.studentId || email)) {
        const emailLc = String(email || '').trim().toLowerCase();
        const sid = elig.studentId || '';
        const claimed = await sql`
          update signup_applications
             set firebase_uid = ${uid},
                 email = coalesce(nullif(${emailLc}, ''), email),
                 updated_at = now()
           where id = (
             select id from signup_applications
              where form_id = ${form.id}
                and firebase_uid like 'manual:%'
                and (
                  (${sid} <> '' and student_id = ${sid})
                  or (${emailLc} <> '' and lower(coalesce(email, '')) = ${emailLc})
                )
              order by created_at desc
              limit 1
           )
          returning *
        `;
        if (claimed[0]) rows = claimed;
      }
      const app = rows[0] ? mapApplication(rows[0]) : null;
      const active = app && app.status !== 'cancelled' ? app : null;

      const effectiveEligible = elig.eligible || Boolean(active);
      const effectiveSid = app?.studentId || elig.studentId;
      const wantsDemoMatch = req.nextUrl.searchParams.get('demoMatch') === '1';
      const canUseDemoMatch =
        wantsDemoMatch &&
        (form.role === 'senior' || form.role === 'junior') &&
        (effectiveSid === '6710210317' ||
          (await verifyAdminToken(req)
            .then(() => true)
            .catch(() => false)));

      // บัตรพิเศษของคนนี้ในงานเดียวกัน (STAFF ฯลฯ) — เลือกสแกนบัตรใดก็ได้ (เริ่มพร้อมงานอื่น)
      const specialCardsP =
        active && form.eventKey
          ? (async () => {
              const mine = await listMySpecialCards(form.eventKey!, { appId: active.id, studentId: effectiveSid ?? null, email: email ?? null });
              if (!mine.length) return [];
              const [baseDesign, photos] = await Promise.all([
                getEventBaseDesign(form.eventKey!),
                specialPhotoUrls(
                  mine.map((m) => m.card),
                  new Map(mine.map((m) => [m.type.id, m.type]))
                ),
              ]);
              return mine.map(({ card: c, type }) => ({
                label: type.label,
                title: type.title,
                design: specialCardDesign(baseDesign, type),
                holder: buildSpecialHolder(c, type, req.nextUrl.origin, photos.get(c.id) ?? null),
                checkedInAt: c.checkedInAt,
              }));
            })().catch(() => [])
          : Promise.resolve([]);

      // เมนู "ยืนยันการเล่น" ของพี่ (ซ่อนเมื่อแอดมินปิดเมนู)
      const buddyPlayP =
        form.role === 'senior' && form.eventKey && active && active.attending && active.status !== 'rejected'
          ? getSeniorPlayState(form.eventKey, { id: active.id, studentId: active.studentId ?? null })
              .then((st) => (st.lock === 'off' ? null : st))
              .catch(() => null)
          : Promise.resolve(null);

      const [realMatch, cardCfg, linkedActivity, demoPhotoMap] = await Promise.all([
        active && active.attending ? getMyMatch(active.id, form.role, form.eventKey) : Promise.resolve(null),
        active ? getCardDesign(form) : Promise.resolve(null),
        getLinkedActivitySummaryForUser(form, {
          uid,
          email,
          studentId: effectiveSid,
          signupCheckedInAt: active?.attending ? active.checkedInAt : null,
        }),
        canUseDemoMatch
          ? resolveUserPhotoMap([{ key: 'self', firebaseUid: uid, studentId: effectiveSid, email }])
          : Promise.resolve(new Map<string, string | null>()),
      ]);
      const demoPhotoUrl =
        demoPhotoMap.get('self') ?? sanitizeAccountPhotoUrl(decodedToken?.picture) ?? null;
      const match = canUseDemoMatch
        ? buildDemoMatch(form.role as 'junior' | 'senior', form.pairKind, demoPhotoUrl)
        : realMatch;
      const [card, cardPhotoUrl] =
        active && cardCfg?.enabled
          ? await Promise.all([
              buildCardHolder(form, active, cardCfg.design, req.nextUrl.origin),
              resolveCardPhotoUrl(cardCfg.design, active.id, { firebaseUid: uid, studentId: effectiveSid, email }),
            ])
          : [null, null];
      if (card) card.photoUrl = cardPhotoUrl;

      const [specialCards, buddyPlay] = await Promise.all([specialCardsP, buddyPlayP]);

      const clueEligible = canStudentSubmitClues(form.clueWindow, effectiveSid);
      const clueStatus = computeClueWindowStatus(form.clueWindow, form.clueQuestionIds, Date.now(), effectiveSid);
      me = {
        eligible: effectiveEligible,
        reason: effectiveEligible ? null : (elig.reason ?? null),
        studentId: elig.studentId,
        roster: elig.roster,
        application: app,
        canEdit: canEditNow(form, status),
        clueEligible,
        clueStatus,
        match,
        card: card && cardCfg ? { design: cardCfg.design, holder: card } : null,
        specialCards,
        cardPending: Boolean(active && active.attending && cardCfg?.enabled && !card),
        linkedActivity,
        buddyPlay,
      };
    }

    const publicLinkedActivity = me ? (me.linkedActivity ?? null) : await getLinkedActivitySummaryForUser(form, null);

    return NextResponse.json(
      {
        form: publicForm(form),
        status,
        activeCount: form.showCount ? counts.attending : null,
        linkedActivity: publicLinkedActivity,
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
    const sql = getSql();
    let existing = (await sql`
      select id, status, attending, answers, other_answers from signup_applications where form_id = ${form.id} and firebase_uid = ${uid} limit 1
    `)[0] as ExistingAppRow | undefined;

    if (!existing && (elig.studentId || email)) {
      const emailLc = String(email || '').trim().toLowerCase();
      const sid = elig.studentId || '';
      const claimed = (await sql`
        update signup_applications
           set firebase_uid = ${uid},
               email = coalesce(nullif(${emailLc}, ''), email),
               updated_at = now()
         where id = (
           select id from signup_applications
            where form_id = ${form.id}
              and firebase_uid like 'manual:%'
              and (
                (${sid} <> '' and student_id = ${sid})
                or (${emailLc} <> '' and lower(coalesce(email, '')) = ${emailLc})
              )
            order by created_at desc
            limit 1
         )
        returning id, status, attending, answers, other_answers
      `)[0] as ExistingAppRow | undefined;
      if (claimed) existing = claimed;
    }

    // ถ้ามีใบสมัครที่แอดมินเพิ่มให้ไว้แล้ว อนุญาตให้เจ้าของแก้ไข/ยืนยันสิทธิ์ได้แม้ไม่ได้อยู่ใน roster
    if (!elig.eligible && !(existing && existing.status !== 'cancelled')) {
      return NextResponse.json({ error: elig.reason }, { status: 403 });
    }

    const body = (await req.json().catch(() => ({}))) as {
      answers?: unknown;
      otherAnswers?: unknown;
      profile?: unknown;
      attending?: unknown;
    };
    const attending = form.rsvpEnabled ? body.attending !== false : true;
    const clueEligible = canStudentSubmitClues(form.clueWindow, elig.studentId);
    const skipCluesInMain = form.clueQuestionIds.length > 0 && (form.clueWindow.separate || !clueEligible);
    const v = validateAnswers(
      form,
      body.answers,
      body.otherAnswers,
      attending,
      skipCluesInMain ? { excludeQuestionIds: form.clueQuestionIds } : undefined
    );
    if (!v.ok) return NextResponse.json({ error: v.error, questionId: v.questionId }, { status: 422 });

    // ถ้าแยกเวลากรอกคำใบ้หรือรุ่นนี้ไม่ได้อยู่ในกลุ่มกรอกคำใบ้ → คงคำตอบคำใบ้เดิมที่เคยบันทึกไว้ไม่ให้หายเวลาแก้ไขใบสมัครหลัก
    const mergedAnswers: Record<string, unknown> = { ...v.answers };
    const mergedOther: Record<string, string> = { ...v.other };
    if (skipCluesInMain && existing) {
      const prevAns = existing.answers && typeof existing.answers === 'object' ? existing.answers : {};
      const prevOther = existing.other_answers && typeof existing.other_answers === 'object' ? existing.other_answers : {};
      for (const cid of form.clueQuestionIds) {
        if (prevAns[cid] !== undefined) mergedAnswers[cid] = prevAns[cid];
        if (prevOther[cid]) mergedOther[cid] = prevOther[cid];
      }
    }

    // ชื่อ: ใช้จากรายชื่อนักศึกษาเป็นหลัก (เชื่อถือได้) ไม่งั้นใช้ที่ผู้สมัครกรอก
    const person = elig.roster
      ? { title: elig.roster.title, firstName: elig.roster.firstName, lastName: elig.roster.lastName }
      : cleanProfile(body.profile);
    if (!person) return NextResponse.json({ error: 'กรุณากรอกชื่อและนามสกุล' }, { status: 422 });
    const counts = await countActive(form.id);
    const status = computeStatus(form, counts.attending);
    const answersJson = JSON.stringify(mergedAnswers);
    const otherJson = JSON.stringify(mergedOther);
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
      after(() => triggerEventSheetAutoSync(form.eventKey));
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
    const createdApp = mapApplication(rows[0]);
    after(async () => {
      await Promise.all([
        triggerEventSheetAutoSync(form.eventKey),
        // แจ้งเตือนบนเว็บ + อีเมล (พร้อมบัตรเข้างาน/QR ถ้าเปิดไว้) — ส่งครั้งเดียวต่อใบสมัคร
        notifySignupSubmitted({ uid, email: email ?? null, form, app: createdApp, origin: req.nextUrl.origin }).catch((e) =>
          console.warn('[api/signup] notify failed', e instanceof Error ? e.message : e)
        ),
      ]);
    });
    return NextResponse.json({ ok: true, created: true, application: createdApp });
  } catch (err) {
    return fail(err);
  }
}

/** PATCH /api/signup/:slug — กรอก/แก้ไขคำใบ้ของพี่ฉลาก/พี่รหัสแยกตามช่วงเวลาคำใบ้ (ทำได้แม้ฟอร์มรับสมัครปิดแล้ว) */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  try {
    const { slug } = await params;
    const { uid, email } = await verifyUserToken(req);
    const form = await getFormBySlug(slug);
    if (!form) return NextResponse.json({ error: 'ไม่พบฟอร์มนี้' }, { status: 404 });

    if (!form.clueQuestionIds.length) {
      return NextResponse.json({ error: 'ฟอร์มนี้ยังไม่ได้กำหนดคำถามคำใบ้' }, { status: 400 });
    }

    const clueStatus = computeClueWindowStatus(form.clueWindow, form.clueQuestionIds);
    if (clueStatus === 'upcoming') {
      return NextResponse.json({ error: 'ยังไม่ถึงเวลาเปิดให้กรอกคำใบ้' }, { status: 409 });
    }
    if (clueStatus === 'closed') {
      return NextResponse.json({ error: 'ปิดรับการกรอกคำใบ้แล้ว' }, { status: 409 });
    }
    if (clueStatus === 'with_form') {
      const counts = await countActive(form.id);
      const status = computeStatus(form, counts.attending);
      if (!canEditNow(form, status)) {
        return NextResponse.json({ error: 'หมดเวลาแก้ไขคำใบ้แล้ว' }, { status: 409 });
      }
    }

    const elig = await checkEligibility(form, email);
    const sql = getSql();
    let existing = (await sql`
      select id, status, attending, answers, other_answers
      from signup_applications
      where form_id = ${form.id} and firebase_uid = ${uid}
      limit 1
    `)[0] as ExistingAppRow | undefined;

    if (!existing && (elig.studentId || email)) {
      const emailLc = String(email || '').trim().toLowerCase();
      const sid = elig.studentId || '';
      const claimed = (await sql`
        update signup_applications
           set firebase_uid = ${uid},
               email = coalesce(nullif(${emailLc}, ''), email),
               updated_at = now()
         where id = (
           select id from signup_applications
            where form_id = ${form.id}
              and firebase_uid like 'manual:%'
              and (
                (${sid} <> '' and student_id = ${sid})
                or (${emailLc} <> '' and lower(coalesce(email, '')) = ${emailLc})
              )
            order by created_at desc
            limit 1
         )
        returning id, status, attending, answers, other_answers
      `)[0] as ExistingAppRow | undefined;
      if (claimed) existing = claimed;
    }

    if (!existing || existing.status === 'cancelled' || existing.status === 'rejected' || !existing.attending) {
      return NextResponse.json({ error: 'ต้องมีใบสมัครที่เข้าร่วมงานอยู่ก่อนจึงจะกรอกคำใบ้ได้' }, { status: 403 });
    }

    const sidForClue = elig.studentId;
    if (!canStudentSubmitClues(form.clueWindow, sidForClue)) {
      return NextResponse.json({ error: 'ส่วนกรอกคำใบ้เปิดให้เฉพาะชั้นปีที่กำหนดเท่านั้น' }, { status: 403 });
    }

    const body = (await req.json().catch(() => ({}))) as { answers?: unknown; otherAnswers?: unknown };
    const v = validateClueAnswers(form, body.answers, body.otherAnswers);
    if (!v.ok) return NextResponse.json({ error: v.error, questionId: v.questionId }, { status: 422 });

    const nextAnswers: Record<string, unknown> = {
      ...(existing.answers && typeof existing.answers === 'object' ? existing.answers : {}),
    };
    const nextOther: Record<string, string> = {
      ...(existing.other_answers && typeof existing.other_answers === 'object' ? existing.other_answers : {}),
    };
    for (const cid of form.clueQuestionIds) {
      if (v.answers[cid] !== undefined) nextAnswers[cid] = v.answers[cid];
      else delete nextAnswers[cid];
      if (v.other[cid]) nextOther[cid] = v.other[cid];
      else delete nextOther[cid];
    }

    const [updated] = await sql`
      update signup_applications
         set answers = ${JSON.stringify(nextAnswers)}::jsonb,
             other_answers = ${JSON.stringify(nextOther)}::jsonb,
             updated_at = now()
       where id = ${existing.id}
      returning *
    `;

    publishRealtime(RealtimeChannel.signupForm(form.id), RealtimeChannel.signupForms);
    if (form.eventKey) await publishEventForms(form.eventKey);
    after(() => triggerEventSheetAutoSync(form.eventKey));
    return NextResponse.json({ ok: true, application: mapApplication(updated) });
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
    after(() => triggerEventSheetAutoSync(form.eventKey));
    return NextResponse.json({ ok: true, application: mapApplication(rows[0]) });
  } catch (err) {
    return fail(err);
  }
}
