import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyUserToken } from '@/lib/apiAuth';
import { DbNotConfiguredError, getSql } from '@/lib/db';
import { eligibilityWithRoster, findRosterPerson, mapForm } from '@/lib/signup';
import { extractPsuStudentId } from '@/lib/signupEligibility';
import { getLinkedActivityMapForSignups } from '@/lib/eventActivityLink';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_SLUGS = 40;

type AppRow = {
  id: number;
  form_id: string;
  firebase_uid: string;
  status: string;
  attending: boolean;
  checked_in_at: unknown;
};

/**
 * GET /api/signup/my-status?slugs=a,b,c — สถานะของผู้ใช้ในหลายฟอร์มพร้อมกัน (ใช้บนหน้า /signup)
 * แทนการเรียก GET /api/signup/:slug ทีละฟอร์ม: ตรวจ token ครั้งเดียว + query รวม ไม่โหลดผลจับคู่/บัตรเข้างาน
 * (อ่านอย่างเดียว — การผูกใบสมัครที่แอดมินบันทึกล่วงหน้ากับบัญชีจริงยังทำตอนเปิดหน้าฟอร์ม)
 */
export async function GET(req: NextRequest) {
  try {
    const { uid, email } = await verifyUserToken(req);
    const slugs = [
      ...new Set(
        (req.nextUrl.searchParams.get('slugs') || '')
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter((s) => /^[a-z0-9][a-z0-9-]{2,39}$/.test(s))
      ),
    ].slice(0, MAX_SLUGS);
    if (slugs.length === 0) return NextResponse.json({ statuses: {} }, { headers: { 'Cache-Control': 'no-store' } });

    const sql = getSql();
    const studentId = extractPsuStudentId(email);
    const emailLc = String(email || '').trim().toLowerCase();
    const sid = studentId ?? '';

    const [formRows, roster] = await Promise.all([
      sql`select * from signup_forms where slug = any(${slugs}::text[])`,
      findRosterPerson(studentId),
    ]);
    const forms = formRows.map(mapForm);
    const ids = forms.map((f) => f.id);

    // ใบสมัครของบัญชีนี้ + ใบที่แอดมินบันทึกไว้ล่วงหน้าด้วยรหัส/อีเมลเดียวกัน (ยังไม่ผูกบัญชี)
    const appRows = (ids.length
      ? await sql`
          select id, form_id, firebase_uid, status, attending, checked_in_at
          from signup_applications
          where form_id = any(${ids}::uuid[])
            and (
              firebase_uid = ${uid}
              or (
                firebase_uid like 'manual:%'
                and ((${sid} <> '' and student_id = ${sid}) or (${emailLc} <> '' and lower(coalesce(email, '')) = ${emailLc}))
              )
            )
          order by (firebase_uid = ${uid}) desc, created_at desc
        `
      : []) as unknown as AppRow[];

    const appByForm = new Map<string, AppRow>();
    for (const a of appRows) if (!appByForm.has(a.form_id)) appByForm.set(a.form_id, a);

    // ป้ายขั้นตอนกิจกรรมที่เชื่อมโยง (เฉพาะใบสมัครที่ยังเข้าร่วม) — โหลดรวมครั้งเดียว
    const linkedInput = forms.flatMap((f) => {
      const a = appByForm.get(f.id);
      if (!a || a.status === 'cancelled' || !a.attending) return [];
      return [
        {
          id: a.id,
          eventKey: f.eventKey,
          linkedActivityCode: f.linkedActivityCode,
          checkedInAt: a.checked_in_at ? new Date(a.checked_in_at as string).toISOString() : null,
        },
      ];
    });
    const linkedMap = linkedInput.length
      ? await getLinkedActivityMapForSignups(linkedInput, { uid, studentId }).catch(() => new Map())
      : new Map();

    const statuses: Record<string, unknown> = {};
    for (const f of forms) {
      const a = appByForm.get(f.id);
      const active = a && a.status !== 'cancelled' ? a : null;
      if (active) {
        if (active.attending === false) {
          statuses[f.slug] = { kind: 'declined' };
        } else {
          const linked = linkedMap.get(active.id);
          statuses[f.slug] = {
            kind: 'applied',
            approved: active.status === 'approved',
            rejected: active.status === 'rejected',
            ...(linked ? { linkedPhase: linked.phase, linkedPhaseLabel: linked.phaseLabel } : {}),
          };
        }
        continue;
      }
      const elig = eligibilityWithRoster(f, email, roster);
      statuses[f.slug] = elig.eligible ? { kind: 'eligible' } : { kind: 'ineligible', reason: elig.reason ?? null };
    }

    return NextResponse.json({ statuses }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof DbNotConfiguredError) return NextResponse.json({ error: 'ระบบสมัครยังไม่พร้อมใช้งาน' }, { status: 503 });
    console.error('[api/signup/my-status]', err);
    return NextResponse.json({ error: 'เกิดข้อผิดพลาด กรุณาลองใหม่' }, { status: 500 });
  }
}
