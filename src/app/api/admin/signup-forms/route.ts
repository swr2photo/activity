import { after, NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError, getSql, isDbConfigured } from '@/lib/db';
import { computeStatus, mapForm, slugifyEventKey } from '@/lib/signup';
import { publishRealtime, RealtimeChannel } from '@/lib/realtime';
import { triggerEventSheetAutoSync } from '@/lib/googleSheetsSync';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const fail = (err: any) => {
  if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
  if (err instanceof DbNotConfiguredError) return NextResponse.json({ configured: false, forms: [] });
  if (err?.code === '23505') return NextResponse.json({ error: 'ลิงก์ (slug) นี้ถูกใช้แล้ว' }, { status: 409 });
  if (err?.code === '23514') return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง (slug ใช้ a-z, 0-9, - ยาว 3–40 ตัว)' }, { status: 422 });
  console.error('[api/admin/signup-forms]', err);
  return NextResponse.json({ error: 'เกิดข้อผิดพลาด' }, { status: 500 });
};

/** GET — รายการฟอร์มทั้งหมด + จำนวนผู้สมัคร (เข้าร่วม / ไม่เข้าร่วม) */
export async function GET(req: NextRequest) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    if (!isDbConfigured()) return NextResponse.json({ configured: false, forms: [] });
    const rows = await getSql()`
      select f.*,
             (select count(*)::int from signup_applications a where a.form_id = f.id and a.status <> 'cancelled' and a.attending) as attending,
             (select count(*)::int from signup_applications a where a.form_id = f.id and a.status <> 'cancelled' and not a.attending) as declined
      from signup_forms f
      order by f.created_at desc
    `;
    return NextResponse.json({
      configured: true,
      forms: rows.map((r: any) => {
        const f = mapForm(r);
        return { ...f, activeCount: r.attending, declinedCount: r.declined, status: computeStatus(f, r.attending) };
      }),
    });
  } catch (err) {
    return fail(err);
  }
}

const SENIOR_STARTER = {
  sections: [
    { id: 'general', label: 'ข้อมูลพี่รหัส', order: 0 },
    { id: 'clues', label: 'คำใบ้ให้น้องรหัส', description: 'น้องจะเห็นคำใบ้เหล่านี้ (ไม่เห็นชื่อ) จนกว่าจะถึงเวลาเฉลย', order: 1 },
  ],
  questions: [
    { id: 'nickname', type: 'text', question: 'ชื่อเล่น', required: true, sectionId: 'general' },
    { id: 'phone', type: 'tel', question: 'เบอร์โทรศัพท์', required: true, sectionId: 'general' },
    { id: 'clue1', type: 'text', question: 'คำใบ้ที่ 1 (เช่น สีที่ชอบ)', required: true, sectionId: 'clues' },
    { id: 'clue2', type: 'text', question: 'คำใบ้ที่ 2 (เช่น งานอดิเรก)', required: true, sectionId: 'clues' },
    { id: 'clue3', type: 'textarea', question: 'คำใบ้ที่ 3 (เช่น สิ่งที่อยากบอกน้อง)', required: false, sectionId: 'clues' },
  ],
};
const JUNIOR_STARTER = {
  sections: [{ id: 'general', label: 'ข้อมูลน้องรหัส', order: 0 }],
  questions: [
    { id: 'nickname', type: 'text', question: 'ชื่อเล่น', required: true, sectionId: 'general' },
    { id: 'phone', type: 'tel', question: 'เบอร์โทรศัพท์', required: true, sectionId: 'general' },
    { id: 'shirt', type: 'single_select', question: 'ไซซ์เสื้อ', options: ['S', 'M', 'L', 'XL', '2XL'], required: true, sectionId: 'general' },
    { id: 'allergy', type: 'textarea', question: 'แพ้อาหาร/ยา หรือโรคประจำตัว (ถ้ามี)', required: false, sectionId: 'general' },
  ],
};

/** POST — สร้างฟอร์มใหม่ (ค่าเริ่มต้น: ปิดอยู่) พร้อม preset น้อง/พี่ */
export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const title = String(body.title ?? '').trim().slice(0, 150);
    const slug = String(body.slug ?? '').trim().toLowerCase();
    if (!title) return NextResponse.json({ error: 'กรุณาตั้งชื่อฟอร์ม' }, { status: 422 });
    const cohort = Number.isInteger(body.cohort) ? (body.cohort as number) : null;
    const eligibility = ['roster', 'prefix', 'psu', 'anyone'].includes(String(body.eligibility)) ? String(body.eligibility) : 'roster';
    const role = ['participant', 'junior', 'senior'].includes(String(body.role)) ? String(body.role) : 'participant';
    const prefixes = Array.isArray(body.idPrefixes) ? body.idPrefixes.map(String).filter((p) => /^\d{1,6}$/.test(p)).slice(0, 10) : [];
    const starter = role === 'senior' ? SENIOR_STARTER : role === 'junior' ? JUNIOR_STARTER : { questions: [] };
    const clueIds = role === 'senior' ? ['clue1', 'clue2', 'clue3'] : [];

    const rows = await getSql()`
      insert into signup_forms
        (slug, title, description, eligibility, cohort, id_prefixes, role, event_key, rsvp_enabled, rsvp_question,
         accent, form, clue_question_ids, created_by)
      values (${slug}, ${title}, ${String(body.description ?? '').slice(0, 2000) || null}, ${eligibility}, ${cohort},
              ${prefixes}, ${role}, ${slugifyEventKey(body.eventKey)}, ${body.rsvpEnabled === true},
              ${body.rsvpEnabled === true ? 'จะเข้าร่วมงานรับน้องหรือไม่?' : null},
              ${role === 'senior' ? 'violet' : 'blue'}, ${JSON.stringify(starter)}::jsonb, ${clueIds},
              ${admin.email ?? admin.uid})
      returning *
    `;
    const created = mapForm(rows[0]);
    publishRealtime(RealtimeChannel.signupForms);
    after(() => triggerEventSheetAutoSync(created.eventKey));
    return NextResponse.json({ form: created });
  } catch (err) {
    return fail(err);
  }
}
