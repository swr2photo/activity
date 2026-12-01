import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError, getSql } from '@/lib/db';
import { DEFAULT_CARD_DESIGN, normalizeCardDesign } from '@/lib/eventCardDesign';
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

/** GET — ดีไซน์บัตรของงาน + สถิติเช็กอิน */
export async function GET(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    const key = slugifyEventKey((await params).eventKey);
    if (!key) return NextResponse.json({ error: 'ไม่พบงาน' }, { status: 404 });
    const sql = getSql();
    const [[row], [stats]] = await Promise.all([
      sql`select design, enabled, updated_at from event_card_designs where event_key = ${key}`,
      sql`
        select count(*) filter (where a.status not in ('cancelled','rejected') and a.attending)::int as holders,
               count(a.checked_in_at)::int as checked_in
        from signup_applications a join signup_forms f on f.id = a.form_id
        where f.event_key = ${key}
      `,
    ]);
    return NextResponse.json({
      enabled: Boolean(row?.enabled),
      design: row ? normalizeCardDesign(row.design) : DEFAULT_CARD_DESIGN,
      updatedAt: row?.updated_at ?? null,
      stats,
    });
  } catch (err) {
    return fail(err);
  }
}

/** PUT { design, enabled } — บันทึกดีไซน์และเปิด/ปิดการแสดงบัตรให้ผู้เข้าร่วม */
export async function PUT(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    const key = slugifyEventKey((await params).eventKey);
    if (!key) return NextResponse.json({ error: 'ไม่พบงาน' }, { status: 404 });
    const b = (await req.json().catch(() => ({}))) as { design?: unknown; enabled?: unknown };
    const design = normalizeCardDesign(b.design);
    await getSql()`
      insert into event_card_designs (event_key, design, enabled, updated_at)
      values (${key}, ${JSON.stringify(design)}::jsonb, ${b.enabled === true}, now())
      on conflict (event_key) do update set design = excluded.design, enabled = excluded.enabled, updated_at = now()
    `;
    await publishEventForms(key);
    return NextResponse.json({ ok: true, design, enabled: b.enabled === true });
  } catch (err) {
    return fail(err);
  }
}
