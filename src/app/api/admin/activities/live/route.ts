import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError, getSql } from '@/lib/db';
import { canAccessDepartment } from '@/types/admin';
import { maskName, maskStudentId } from '@/lib/pdpaMask';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/activities/live?code=XXX — ข้อมูลสดสำหรับจอ QR หน้างาน
 * จำนวนผู้ลงทะเบียน + ล่าสุด 10 คน (ชื่อ/รหัสถูกปิดบังที่เซิร์ฟเวอร์ — จอสาธารณะไม่ได้รับข้อมูลเต็ม, PDPA)
 */
export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdminToken(req);
    const code = (req.nextUrl.searchParams.get('code') || '').trim().toUpperCase().slice(0, 40);
    // จอ QR ของกิจกรรมย่อย → นับ/แสดงเฉพาะคนที่เช็กอินกิจกรรมย่อยนั้น
    const session = (req.nextUrl.searchParams.get('session') || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
    if (!code) return NextResponse.json({ error: 'ไม่พบรหัสกิจกรรม' }, { status: 400 });
    const sql = getSql();
    const [act] = (await sql`
      select department, max_participants from activities where upper(activity_code) = ${code} limit 1
    `) as Array<{ department: string; max_participants: number }>;
    if (!act) return NextResponse.json({ error: 'ไม่พบกิจกรรม' }, { status: 404 });
    if (!canAccessDepartment(admin, act.department)) {
      return NextResponse.json({ error: 'ไม่มีสิทธิ์ดูกิจกรรมนี้' }, { status: 403 });
    }
    const [[c], recent] = session
      ? await Promise.all([
          sql`
            select count(*)::int as n from activity_records
            where upper(activity_code) = ${code} and ${session} = any(checked_in_sessions)
          `,
          sql`
            select id, name_title, first_name, last_name, student_id, session_name, updated_at
            from activity_records where upper(activity_code) = ${code} and ${session} = any(checked_in_sessions)
            order by updated_at desc limit 10
          `,
        ])
      : await Promise.all([
          sql`select count(*)::int as n from activity_records where upper(activity_code) = ${code}`,
          sql`
            select id, name_title, first_name, last_name, student_id, session_name, updated_at
            from activity_records where upper(activity_code) = ${code}
            order by updated_at desc limit 10
          `,
        ]);
    return NextResponse.json(
      {
        total: Number((c as { n: number }).n) || 0,
        capacity: Number(act.max_participants) || 0,
        recent: (recent as Array<Record<string, unknown>>).map((r) => ({
          id: String(r.id),
          name: maskName(`${r.name_title ?? ''}${r.first_name ?? ''} ${r.last_name ?? ''}`.trim()),
          studentId: maskStudentId(r.student_id ? String(r.student_id) : null),
          session: r.session_name ? String(r.session_name) : null,
          at: new Date(r.updated_at as string).toISOString(),
        })),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof DbNotConfiguredError) return NextResponse.json({ total: 0, capacity: 0, recent: [] });
    console.error('[api/admin/activities/live]', err);
    return NextResponse.json({ error: 'เกิดข้อผิดพลาด' }, { status: 500 });
  }
}
