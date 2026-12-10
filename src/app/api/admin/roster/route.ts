import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError, getSql, isDbConfigured } from '@/lib/db';
import { STUDENT_ID_RE, cohortOf, normalizeTitle } from '@/lib/rosterParse';
import { publishRealtime, RealtimeChannel } from '@/lib/realtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/roster?cohort=69&status=all|linked|unlinked&q=...
 * รายชื่อนักศึกษาจาก Neon + สรุปจำนวนที่เข้าระบบแล้ว (ไม่แบ่งกลุ่ม)
 */
export async function GET(req: NextRequest) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_users' });
    if (!isDbConfigured()) return NextResponse.json({ configured: false, rows: [], summary: null });

    const p = req.nextUrl.searchParams;
    const cohortRaw = p.get('cohort');
    const cohort = cohortRaw && /^\d{1,2}$/.test(cohortRaw) ? Number(cohortRaw) : null;
    const status = p.get('status') === 'linked' ? 'linked' : p.get('status') === 'unlinked' ? 'unlinked' : 'all';
    const q = (p.get('q') || '').trim().slice(0, 60);
    const like = q ? `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null;

    const sql = getSql();
    const [rows, summary, cohorts] = await Promise.all([
      sql`
        select student_id, title, first_name, last_name, cohort, faculty, department, source,
               (firebase_uid is not null) as linked, linked_at, last_login_at
        from student_roster
        where (${cohort}::smallint is null or cohort = ${cohort})
          and (${status} = 'all'
               or (${status} = 'linked' and firebase_uid is not null)
               or (${status} = 'unlinked' and firebase_uid is null))
          and (${like}::text is null or student_id like ${like} or first_name ilike ${like} or last_name ilike ${like} or coalesce(department, '') ilike ${like})
        order by student_id
        limit 2000
      `,
      sql`
        select count(*)::int as total, count(firebase_uid)::int as linked
        from student_roster
        where (${cohort}::smallint is null or cohort = ${cohort})
      `,
      sql`select cohort, count(*)::int as total from student_roster group by cohort order by cohort desc`,
    ]);

    return NextResponse.json({ configured: true, rows, summary: summary[0], cohorts });
  } catch (err: any) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof DbNotConfiguredError) return NextResponse.json({ configured: false, rows: [], summary: null });
    console.error('[api/admin/roster]', err);
    return NextResponse.json({ error: 'โหลดรายชื่อไม่สำเร็จ' }, { status: 500 });
  }
}

/**
 * POST /api/admin/roster — เพิ่มรายชื่อ (คนเดียวหรือหลายคน)
 * body: { rows: [{ studentId, title?, firstName, lastName? }] }
 * รหัสที่มีอยู่แล้วจะถูกข้าม (ไม่ทับข้อมูลเดิม) และรายงานกลับว่าข้ามรหัสไหน
 */
export async function POST(req: NextRequest) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_users' });
    if (!isDbConfigured()) return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูล' }, { status: 503 });

    const body = (await req.json().catch(() => ({}))) as { rows?: unknown };
    const input = Array.isArray(body.rows) ? body.rows.slice(0, 2000) : [];
    const rows: { id: string; title: string | null; first: string; last: string; cohort: number; faculty: string | null; department: string | null }[] = [];
    const invalid: { studentId: string; reason: string }[] = [];
    const seen = new Set<string>();
    for (const r of input as Record<string, unknown>[]) {
      const id = String(r?.studentId ?? '').trim();
      const first = String(r?.firstName ?? '').trim().slice(0, 100);
      const last = String(r?.lastName ?? '').trim().slice(0, 100);
      const faculty = String(r?.faculty ?? '').trim().slice(0, 120) || 'คณะวิทยาศาสตร์';
      const department = String(r?.department ?? '').trim().slice(0, 120) || null;
      if (!STUDENT_ID_RE.test(id)) invalid.push({ studentId: id, reason: 'รหัสนักศึกษาต้องเป็นตัวเลข 8–12 หลัก' });
      else if (!first) invalid.push({ studentId: id, reason: 'ไม่มีชื่อ' });
      else if (seen.has(id)) invalid.push({ studentId: id, reason: 'รหัสซ้ำในรายการ' });
      else {
        seen.add(id);
        rows.push({ id, title: normalizeTitle(r?.title), first, last, cohort: cohortOf(id), faculty, department });
      }
    }
    if (rows.length === 0) {
      return NextResponse.json({ error: invalid[0]?.reason || 'ไม่มีรายชื่อที่จะเพิ่ม', invalid }, { status: 422 });
    }

    const inserted = (await getSql().query(
      `insert into student_roster (student_id, title, first_name, last_name, cohort, faculty, department, source)
       select id, title, first_name, last_name, cohort, faculty, department, 'admin'
       from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::smallint[], $6::text[], $7::text[])
         as t(id, title, first_name, last_name, cohort, faculty, department)
       on conflict (student_id) do nothing
       returning student_id`,
      [
        rows.map((r) => r.id),
        rows.map((r) => r.title),
        rows.map((r) => r.first),
        rows.map((r) => r.last),
        rows.map((r) => r.cohort),
        rows.map((r) => r.faculty),
        rows.map((r) => r.department),
      ]
    )) as { student_id: string }[];

    const added = new Set(inserted.map((r) => r.student_id));
    if (added.size) publishRealtime(RealtimeChannel.roster);
    return NextResponse.json({
      added: added.size,
      skippedExisting: rows.filter((r) => !added.has(r.id)).map((r) => r.id),
      invalid,
    });
  } catch (err: any) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof DbNotConfiguredError) return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูล' }, { status: 503 });
    console.error('[api/admin/roster POST]', err);
    return NextResponse.json({ error: 'เพิ่มรายชื่อไม่สำเร็จ' }, { status: 500 });
  }
}
