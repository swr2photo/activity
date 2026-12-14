import { after, NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError, getSql } from '@/lib/db';
import { randomBytes } from 'crypto';
import { ACCENTS, mapForm, normalizeClueWindow, normalizeFormContent, normalizePairKind, packFormJson, slugifyEventKey } from '@/lib/signup';
import { normalizeLinkedActivityCode } from '@/lib/signupActivityLink';
import { normalizeEligibilityRules } from '@/lib/signupEligibility';
import { publishEventForms, publishRealtime, RealtimeChannel } from '@/lib/realtime';
import { triggerEventSheetAutoSync } from '@/lib/googleSheetsSync';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };
const UUID = /^[0-9a-f-]{36}$/i;

const fail = (err: any) => {
  if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
  if (err instanceof DbNotConfiguredError) return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูล' }, { status: 503 });
  if (err?.code === '23505') return NextResponse.json({ error: 'ลิงก์ (slug) นี้ถูกใช้แล้ว' }, { status: 409 });
  if (err?.code === '23514') return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง (slug ใช้ a-z, 0-9, - ยาว 3–40 ตัว / จำนวนรับต้องมากกว่า 0)' }, { status: 422 });
  console.error('[api/admin/signup-forms/:id]', err);
  return NextResponse.json({ error: 'เกิดข้อผิดพลาด' }, { status: 500 });
};

const toTs = (v: unknown) => {
  if (v === null || v === undefined || v === '') return null;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/** PUT — บันทึกการตั้งค่า + คำถามเพิ่มเติม */
export async function PUT(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const { id } = await params;
    if (!UUID.test(id)) return NextResponse.json({ error: 'ไม่พบฟอร์ม' }, { status: 404 });
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    const title = String(b.title ?? '').trim().slice(0, 150);
    if (!title) return NextResponse.json({ error: 'กรุณาตั้งชื่อฟอร์ม' }, { status: 422 });
    const slug = String(b.slug ?? '').trim().toLowerCase();
    const eligibility = ['roster', 'prefix', 'psu', 'anyone'].includes(String(b.eligibility)) ? String(b.eligibility) : 'roster';
    const role = ['participant', 'junior', 'senior'].includes(String(b.role)) ? String(b.role) : 'participant';
    const accent = ACCENTS.includes(String(b.accent) as (typeof ACCENTS)[number]) ? String(b.accent) : 'blue';
    const cohortRaw = b.cohort === null || b.cohort === '' || b.cohort === undefined ? null : Number(b.cohort);
    const eligibilityRules = normalizeEligibilityRules(b.eligibilityRules);
    const cohort =
      eligibility === 'roster'
        ? eligibilityRules.cohorts?.length === 1
          ? eligibilityRules.cohorts[0]
          : eligibilityRules.cohorts && eligibilityRules.cohorts.length > 1
            ? null
            : cohortRaw
        : cohortRaw;
    const capacity = b.capacity === null || b.capacity === '' || b.capacity === undefined ? null : Math.floor(Number(b.capacity));
    const prefixes = Array.isArray(b.idPrefixes)
      ? b.idPrefixes.map((p) => String(p).trim()).filter((p) => /^\d{1,6}$/.test(p)).slice(0, 12)
      : [];
    if (eligibility === 'prefix' && prefixes.length === 0 && !eligibilityRules.facultyCodes?.length) {
      return NextResponse.json({ error: 'กรุณาระบุรหัสนักศึกษาที่ขึ้นต้นด้วย หรือรหัสคณะอย่างน้อย 1 รายการ' }, { status: 422 });
    }
    const opensAt = toTs(b.opensAt);
    const closesAt = toTs(b.closesAt);
    const editUntil = toTs(b.editUntil);
    const eventStartsAt = toTs(b.eventStartsAt);
    const eventEndsAt = toTs(b.eventEndsAt);
    if (eventStartsAt && eventEndsAt && eventEndsAt < eventStartsAt) {
      return NextResponse.json({ error: 'เวลาสิ้นสุดงานต้องอยู่หลังเวลาเริ่ม' }, { status: 422 });
    }
    const mapUrl = String(b.eventMapUrl ?? '').trim().slice(0, 500);
    if (mapUrl && !/^https?:\/\/\S+$/i.test(mapUrl)) {
      return NextResponse.json({ error: 'ลิงก์แผนที่ต้องขึ้นต้นด้วย https://' }, { status: 422 });
    }
    if (opensAt && closesAt && opensAt >= closesAt) {
      return NextResponse.json({ error: 'เวลาปิดรับต้องอยู่หลังเวลาเปิดรับ' }, { status: 422 });
    }
    const sql = getSql();
    const [prevRow] = (await sql`select event_key, form from signup_forms where id = ${id} limit 1`) as Array<{
      event_key: string | null;
      form: Record<string, unknown> | null;
    }>;
    const prevFormJson = prevRow?.form && typeof prevRow.form === 'object' ? prevRow.form : {};

    const hasOwn = (k: string) => Object.prototype.hasOwnProperty.call(b, k);
    const normalized = normalizeFormContent(b.form);
    const questionIds = new Set(normalized.questions.map((q) => q.id));
    const clueIds = Array.isArray(b.clueQuestionIds)
      ? b.clueQuestionIds.map(String).filter((x) => questionIds.has(x)).slice(0, 20)
      : [];
    const pairKind = normalizePairKind(hasOwn('pairKind') ? b.pairKind : prevFormJson.pairKind);
    const clueWindow = normalizeClueWindow(hasOwn('clueWindow') ? b.clueWindow : prevFormJson.clueWindow);
    const linkedActivityCode = normalizeLinkedActivityCode(
      hasOwn('linkedActivityCode') ? b.linkedActivityCode : prevFormJson.linkedActivityCode
    );
    if (clueWindow.separate && clueWindow.opensAt && clueWindow.closesAt && clueWindow.opensAt >= clueWindow.closesAt) {
      return NextResponse.json({ error: 'เวลาปิดรับคำใบ้ต้องอยู่หลังเวลาเปิดรับคำใบ้' }, { status: 422 });
    }
    const content = packFormJson(normalized, eligibilityRules, b.eventSchedule, { pairKind, clueWindow, linkedActivityCode });
    const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max) || null;
    const eventKey = slugifyEventKey(b.eventKey);

    const rows = await sql`
      update signup_forms set
        slug = ${slug}, title = ${title}, description = ${text(b.description, 4000)},
        is_open = ${b.isOpen === true}, opens_at = ${opensAt}, closes_at = ${closesAt},
        eligibility = ${eligibility}, cohort = ${Number.isFinite(cohort as number) ? cohort : null},
        id_prefixes = ${prefixes},
        capacity = ${Number.isFinite(capacity as number) && (capacity as number) > 0 ? capacity : null},
        allow_edit = ${b.allowEdit !== false}, edit_until = ${editUntil},
        event_key = ${eventKey}, role = ${role},
        rsvp_enabled = ${b.rsvpEnabled === true}, rsvp_question = ${text(b.rsvpQuestion, 200)},
        auto_approve = ${b.autoApprove === true}, show_count = ${b.showCount !== false},
        confirm_message = ${text(b.confirmMessage, 1000)}, accent = ${accent},
        contact_info = ${text(b.contactInfo, 300)}, clue_question_ids = ${clueIds},
        event_starts_at = ${eventStartsAt}, event_ends_at = ${eventEndsAt},
        event_location = ${text(b.eventLocation, 200)}, event_room = ${text(b.eventRoom, 160)}, event_map_url = ${mapUrl || null},
        event_dress = ${text(b.eventDress, 200)}, event_bring = ${text(b.eventBring, 500)},
        form = ${content}::jsonb, updated_at = now()
      where id = ${id}
      returning *
    `;
    if (!rows[0]) return NextResponse.json({ error: 'ไม่พบฟอร์ม' }, { status: 404 });
    publishRealtime(RealtimeChannel.signupForm(id), RealtimeChannel.signupForms);
    if (eventKey) await publishEventForms(eventKey);
    after(() => triggerEventSheetAutoSync(prevRow?.event_key ?? null, eventKey));
    return NextResponse.json({ form: mapForm(rows[0]) });
  } catch (err) {
    return fail(err);
  }
}

/** DELETE — ลบฟอร์ม (ใบสมัครทั้งหมดของฟอร์มนี้ถูกลบตาม) */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const { id } = await params;
    if (!UUID.test(id)) return NextResponse.json({ error: 'ไม่พบฟอร์ม' }, { status: 404 });
    const rows = (await getSql()`delete from signup_forms where id = ${id} returning id, event_key`) as Array<{ id: string; event_key: string | null }>;
    if (!rows[0]) return NextResponse.json({ error: 'ไม่พบฟอร์ม' }, { status: 404 });
    publishRealtime(RealtimeChannel.signupForm(id), RealtimeChannel.signupForms);
    after(() => triggerEventSheetAutoSync(rows[0].event_key));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return fail(err);
  }
}

/**
 * POST { action: 'rotate-export' | 'disable-export' } — จัดการลิงก์ข้อมูลสดสำหรับ Google Sheets
 * rotate = สร้างลิงก์ใหม่ (ลิงก์เก่าใช้ไม่ได้ทันที) / disable = ปิดลิงก์
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const { id } = await params;
    if (!UUID.test(id)) return NextResponse.json({ error: 'ไม่พบฟอร์ม' }, { status: 404 });
    const b = (await req.json().catch(() => ({}))) as { action?: string };
    const token = b.action === 'rotate-export' ? randomBytes(24).toString('base64url') : b.action === 'disable-export' ? null : undefined;
    if (token === undefined) return NextResponse.json({ error: 'คำสั่งไม่ถูกต้อง' }, { status: 422 });
    const rows = await getSql()`update signup_forms set export_token = ${token}, updated_at = now() where id = ${id} returning *`;
    if (!rows[0]) return NextResponse.json({ error: 'ไม่พบฟอร์ม' }, { status: 404 });
    publishRealtime(RealtimeChannel.signupForm(id), RealtimeChannel.signupForms);
    return NextResponse.json({ form: mapForm(rows[0]) });
  } catch (err) {
    return fail(err);
  }
}
