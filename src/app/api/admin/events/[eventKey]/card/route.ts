import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError, getSql } from '@/lib/db';
import { DEFAULT_CARD_DESIGN, normalizeCardDesign } from '@/lib/eventCardDesign';
import { formCardKey } from '@/lib/eventCard';
import { slugifyEventKey } from '@/lib/signup';
import { publishEventForms } from '@/lib/realtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ eventKey: string }> };

const fail = (err: any) => {
  if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
  if (err instanceof DbNotConfiguredError) return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูล' }, { status: 503 });
  console.error('[api/admin/events/card]', err);
  return NextResponse.json({ error: 'เกิดข้อผิดพลาด' }, { status: 500 });
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** ฟอร์มที่จะแก้บัตร (ต้องอยู่ในงานนี้) — ไม่ส่ง formId = ดีไซน์ร่วมของงานแบบเดิม */
async function resolveFormId(key: string, raw: string | null): Promise<string | null | 'invalid'> {
  if (!raw) return null;
  if (!UUID_RE.test(raw)) return 'invalid';
  const [row] = await getSql()`select id from signup_forms where id = ${raw} and event_key = ${key}`;
  return row ? raw : 'invalid';
}

/** GET ?formId= — ดีไซน์บัตรของฟอร์ม (ยังไม่เคยตั้ง → ดีไซน์ร่วมเดิมของงาน) + สถิติเช็กอินของฟอร์ม */
export async function GET(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const key = slugifyEventKey((await params).eventKey);
    if (!key) return NextResponse.json({ error: 'ไม่พบงาน' }, { status: 404 });
    const formId = await resolveFormId(key, req.nextUrl.searchParams.get('formId'));
    if (formId === 'invalid') return NextResponse.json({ error: 'ไม่พบฟอร์มในงานนี้' }, { status: 404 });
    const sql = getSql();
    const keys = formId ? [formCardKey(formId), key] : [key];
    const [rows, [stats]] = await Promise.all([
      sql`select event_key, design, enabled, updated_at from event_card_designs where event_key = any(${keys})`,
      sql`
        select count(*) filter (where a.status not in ('cancelled','rejected') and a.attending)::int as holders,
               count(a.checked_in_at)::int as checked_in
        from signup_applications a join signup_forms f on f.id = a.form_id
        where f.event_key = ${key} and (${formId}::uuid is null or a.form_id = ${formId}::uuid)
      `,
    ]);
    const row = rows.find((r) => r.event_key === keys[0]) ?? rows.find((r) => r.event_key === key);
    return NextResponse.json({
      enabled: Boolean(row?.enabled),
      design: row ? normalizeCardDesign(row.design) : DEFAULT_CARD_DESIGN,
      updatedAt: row?.updated_at ?? null,
      /** true = ฟอร์มนี้ยังใช้ดีไซน์ร่วมเดิมของงาน (บันทึกครั้งแรกจะแยกเป็นของฟอร์มนี้) */
      inherited: Boolean(formId && row && row.event_key === key),
      stats,
    });
  } catch (err) {
    return fail(err);
  }
}

/** PUT ?formId= { design, enabled } — บันทึกดีไซน์ของฟอร์มนี้เท่านั้น (ไม่กระทบฟอร์มอื่นในงานเดียวกัน) */
export async function PUT(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const key = slugifyEventKey((await params).eventKey);
    if (!key) return NextResponse.json({ error: 'ไม่พบงาน' }, { status: 404 });
    const formId = await resolveFormId(key, req.nextUrl.searchParams.get('formId'));
    if (formId === 'invalid') return NextResponse.json({ error: 'ไม่พบฟอร์มในงานนี้' }, { status: 404 });
    const b = (await req.json().catch(() => ({}))) as { design?: unknown; enabled?: unknown };
    const design = normalizeCardDesign(b.design);
    const rowKey = formId ? formCardKey(formId) : key;
    await getSql()`
      insert into event_card_designs (event_key, design, enabled, updated_at)
      values (${rowKey}, ${JSON.stringify(design)}::jsonb, ${b.enabled === true}, now())
      on conflict (event_key) do update set design = excluded.design, enabled = excluded.enabled, updated_at = now()
    `;
    await publishEventForms(key);
    return NextResponse.json({ ok: true, design, enabled: b.enabled === true });
  } catch (err) {
    return fail(err);
  }
}
