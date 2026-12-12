import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError, getSql } from '@/lib/db';
import { buildCardHoldersBatch, getCardDesign } from '@/lib/eventCard';
import { DEFAULT_CARD_DESIGN } from '@/lib/eventCardDesign';
import { mapApplication, mapForm, slugifyEventKey } from '@/lib/signup';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type Ctx = { params: Promise<{ eventKey: string }> };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET ?formId= — บัตรของผู้สมัครทุกคนในฟอร์ม (สำหรับหน้าพิมพ์บัตร)
 * ส่งคนที่รออนุมัติมาด้วย (pending: true) ให้แอดมินเลือกเองว่าจะพิมพ์หรือไม่
 */
export async function GET(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const key = slugifyEventKey((await params).eventKey);
    const formId = req.nextUrl.searchParams.get('formId') ?? '';
    if (!key || !UUID_RE.test(formId)) return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
    const sql = getSql();
    const [formRow] = await sql`select * from signup_forms where id = ${formId} and event_key = ${key}`;
    if (!formRow) return NextResponse.json({ error: 'ไม่พบฟอร์มในงานนี้' }, { status: 404 });
    const form = mapForm(formRow);
    const appRows = (await sql`
      select * from signup_applications
      where form_id = ${formId} and attending and status not in ('cancelled', 'rejected')
      order by student_id nulls last, id
      limit 3000
    `) as Array<Record<string, unknown>>;
    const apps = appRows.map(mapApplication);
    const cfg = await getCardDesign(form);
    const design = cfg?.design ?? DEFAULT_CARD_DESIGN;
    const photoTargets = new Map(
      appRows.map((r) => [Number(r.id), { firebaseUid: (r.firebase_uid as string | null) ?? null, studentId: (r.student_id as string | null) ?? null, email: (r.email as string | null) ?? null }])
    );
    const holders = await buildCardHoldersBatch(form, apps, design, req.nextUrl.origin, { ignoreApproval: true, photoTargets });
    return NextResponse.json(
      {
        form: { id: form.id, title: form.title, role: form.role },
        design,
        enabled: Boolean(cfg?.enabled),
        people: apps
          .filter((a) => holders.has(a.id))
          .map((a) => ({
            id: a.id,
            name: `${a.title ?? ''}${a.firstName} ${a.lastName}`.trim(),
            studentId: a.studentId,
            status: a.status,
            pending: design.requireApproved && a.status !== 'approved',
            checkedInAt: a.checkedInAt,
            holder: holders.get(a.id)!,
          })),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof DbNotConfiguredError) return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูล' }, { status: 503 });
    console.error('[api/admin/events/card/print]', err);
    return NextResponse.json({ error: 'เกิดข้อผิดพลาด' }, { status: 500 });
  }
}
