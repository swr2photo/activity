import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError, getSql, isDbConfigured } from '@/lib/db';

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
        select student_id, title, first_name, last_name, cohort,
               (firebase_uid is not null) as linked, linked_at, last_login_at
        from student_roster
        where (${cohort}::smallint is null or cohort = ${cohort})
          and (${status} = 'all'
               or (${status} = 'linked' and firebase_uid is not null)
               or (${status} = 'unlinked' and firebase_uid is null))
          and (${like}::text is null or student_id like ${like} or first_name ilike ${like} or last_name ilike ${like})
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
