import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError, getSql } from '@/lib/db';
import { buildCardHolder, getCardDesign, resolveCardPhotoUrl } from '@/lib/eventCard';
import { DEFAULT_CARD_DESIGN, normalizeCardDesign } from '@/lib/eventCardDesign';
import { mapApplication, mapForm, slugifyEventKey } from '@/lib/signup';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ eventKey: string }> };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST { formId, appId, design? } — บัตรของผู้สมัครคนหนึ่ง (สำหรับแอดมินดูตัวอย่าง)
 * - ส่ง design มา = ใช้ดีไซน์ที่กำลังแก้ (ยังไม่บันทึก) ไม่ส่ง = ดีไซน์ที่บันทึกไว้
 * - ผู้สมัครที่ยังไม่มีบัตรจริง (รออนุมัติ/ยกเลิก/ไม่เข้าร่วม) ยังดูหน้าตาบัตรได้ พร้อมบอกเหตุผลใน note
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const key = slugifyEventKey((await params).eventKey);
    const b = (await req.json().catch(() => ({}))) as { formId?: unknown; appId?: unknown; design?: unknown };
    const formId = typeof b.formId === 'string' && UUID_RE.test(b.formId) ? b.formId : null;
    const appId = Number(b.appId);
    if (!key || !formId || !Number.isSafeInteger(appId) || appId <= 0) {
      return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
    }
    const sql = getSql();
    const [formRow] = await sql`select * from signup_forms where id = ${formId} and event_key = ${key}`;
    if (!formRow) return NextResponse.json({ error: 'ไม่พบฟอร์มในงานนี้' }, { status: 404 });
    const [appRow] = await sql`select * from signup_applications where id = ${appId} and form_id = ${formId}`;
    if (!appRow) return NextResponse.json({ error: 'ไม่พบผู้สมัคร' }, { status: 404 });

    const form = mapForm(formRow);
    const app = mapApplication(appRow);
    const saved = await getCardDesign(form);
    const design = b.design ? normalizeCardDesign(b.design) : (saved?.design ?? DEFAULT_CARD_DESIGN);

    let note: string | null = null;
    if (app.status === 'cancelled') note = 'ผู้สมัครยกเลิกแล้ว — บัตรนี้ใช้เข้างานไม่ได้';
    else if (app.status === 'rejected') note = 'ใบสมัครไม่ผ่าน — บัตรนี้ใช้เข้างานไม่ได้';
    else if (!app.attending) note = 'ผู้สมัครแจ้งไม่เข้าร่วม — ยังไม่ได้รับบัตร';
    else if (design.requireApproved && app.status !== 'approved') note = 'รออนุมัติ — ผู้สมัครจะเห็นบัตรเมื่ออนุมัติแล้ว';
    else if (!saved?.enabled) note = 'ยังไม่ได้เปิดให้ผู้เข้าร่วมเห็นบัตร';

    // ดูตัวอย่างได้เสมอ: กรณียังไม่มีบัตรจริง สร้างจากข้อมูลเดียวกันโดยไม่ติดเงื่อนไขสถานะ
    const holder =
      (await buildCardHolder(form, app, design, req.nextUrl.origin)) ??
      (await buildCardHolder(form, { ...app, attending: true, status: 'approved' }, { ...design, requireApproved: false }, req.nextUrl.origin));
    if (holder) {
      holder.photoUrl = await resolveCardPhotoUrl(design, app.id, {
        firebaseUid: appRow.firebase_uid,
        studentId: app.studentId,
        email: app.email,
      });
    }
    return NextResponse.json({ design, holder, note, checkedInAt: app.checkedInAt }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof DbNotConfiguredError) return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูล' }, { status: 503 });
    console.error('[api/admin/events/card/preview]', err);
    return NextResponse.json({ error: 'เกิดข้อผิดพลาด' }, { status: 500 });
  }
}
