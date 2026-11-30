import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError, getSql, isDbConfigured } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/roster?cohort=69&status=all|linked|unlinked&q=...&group=1
 * รายชื่อนักศึกษาจาก Neon + สรุปจำนวนที่เข้าระบบแล้ว แยกตามกลุ่ม
 */
export async function GET(req: NextRequest) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_users' });
    if (!isDbConfigured()) return NextResponse.json({ configured: false, rows: [], summary: null, groups: [] });

    const p = req.nextUrl.searchParams;
    const cohortRaw = p.get('cohort');
    const cohort = cohortRaw && /^\d{1,2}$/.test(cohortRaw) ? Number(cohortRaw) : null;
    const status = p.get('status') === 'linked' ? 'linked' : p.get('status') === 'unlinked' ? 'unlinked' : 'all';
    const groupRaw = p.get('group');
    const group = groupRaw && /^\d{1,3}$/.test(groupRaw) ? Number(groupRaw) : null;
    const q = (p.get('q') || '').trim().slice(0, 60);
    const like = q ? `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null;

    const sql = getSql();
    const [rows, summary, groups, cohorts] = await Promise.all([
      sql`
        select student_id, title, first_name, last_name, cohort, course_code, course_name, group_no,
               (firebase_uid is not null) as linked, linked_at, last_login_at
        from student_roster
        where (${cohort}::smallint is null or cohort = ${cohort})
          and (${group}::smallint is null or group_no = ${group})
          and (${status} = 'all'
               or (${status} = 'linked' and firebase_uid is not null)
               or (${status} = 'unlinked' and firebase_uid is null))
          and (${like}::text is null or student_id like ${like} or first_name ilike ${like} or last_name ilike ${like})
        order by group_no nulls last, student_id
        limit 1000
      `,
      sql`
        select count(*)::int as total, count(firebase_uid)::int as linked
        from student_roster
        where (${cohort}::smallint is null or cohort = ${cohort})
      `,
      sql`
        select group_no, count(*)::int as total, count(firebase_uid)::int as linked
        from student_roster
        where (${cohort}::smallint is null or cohort = ${cohort})
        group by group_no
        order by group_no nulls last
      `,
      sql`select cohort, count(*)::int as total from student_roster group by cohort order by cohort desc`,
    ]);

    return NextResponse.json({ configured: true, rows, summary: summary[0], groups, cohorts });
  } catch (err: any) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof DbNotConfiguredError) return NextResponse.json({ configured: false, rows: [], summary: null, groups: [] });
    console.error('[api/admin/roster]', err);
    return NextResponse.json({ error: 'โหลดรายชื่อไม่สำเร็จ' }, { status: 500 });
  }
}
