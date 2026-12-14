import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError, getSql } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/people?q= — ค้นหานักศึกษาจากรายชื่อทะเบียน (รหัส / ชื่อ / นามสกุล)
 * ใช้เลือกบุคคลที่สมัครได้ (รายชื่ออนุญาต) ทั้งในกิจกรรมและฟอร์มสมัคร — แอดมินทุกคนที่จัดการกิจกรรมหรือฟอร์มได้
 */
export async function GET(req: NextRequest) {
  try {
    await verifyAdminToken(req);
    const q = (req.nextUrl.searchParams.get('q') || '').trim().slice(0, 60);
    if (q.length < 2) return NextResponse.json({ people: [] });
    const like = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
    const prefix = /^\d+$/.test(q) ? `${q}%` : null;
    const rows = (await getSql()`
      select student_id, title, first_name, last_name, cohort
      from student_roster
      where (${prefix}::text is not null and student_id like ${prefix})
         or first_name ilike ${like} or last_name ilike ${like}
         or (coalesce(first_name, '') || ' ' || coalesce(last_name, '')) ilike ${like}
      order by student_id
      limit 20
    `) as Array<{ student_id: string; title: string | null; first_name: string | null; last_name: string | null; cohort: number | null }>;
    return NextResponse.json(
      {
        people: rows.map((r) => ({
          studentId: r.student_id,
          name: `${r.title ?? ''}${r.first_name ?? ''} ${r.last_name ?? ''}`.trim(),
          cohort: r.cohort,
        })),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof DbNotConfiguredError) return NextResponse.json({ people: [] });
    console.error('[api/admin/people]', err);
    return NextResponse.json({ error: 'ค้นหาไม่สำเร็จ' }, { status: 500 });
  }
}
