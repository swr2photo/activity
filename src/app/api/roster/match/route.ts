import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyUserToken } from '@/lib/apiAuth';
import { getSql, isDbConfigured } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RosterRow = {
  student_id: string;
  title: string | null;
  first_name: string;
  last_name: string;
  cohort: number | null;
  course_code: string | null;
  course_name: string | null;
  group_no: number | null;
  linked_at: string | null;
};

/**
 * POST /api/roster/match — เรียกหลังนักศึกษาเข้าสู่ระบบด้วยบัญชี @psu.ac.th
 * จับคู่รหัสนักศึกษา (จากอีเมลใน ID token ที่ยืนยันแล้ว ไม่เชื่อค่าที่ client ส่งมา) กับรายชื่อใน Neon
 * แล้วบันทึกว่าเข้าระบบแล้ว + คืนชื่อ/กลุ่มเพื่อเติมโปรไฟล์อัตโนมัติ
 */
export async function POST(req: NextRequest) {
  try {
    const { uid, email } = await verifyUserToken(req);
    if (!isDbConfigured()) return NextResponse.json({ configured: false, matched: false });

    const mail = String(email || '').toLowerCase();
    if (!mail.endsWith('@psu.ac.th')) return NextResponse.json({ configured: true, matched: false });
    const studentId = mail.split('@')[0];
    if (!/^\d{8,12}$/.test(studentId)) return NextResponse.json({ configured: true, matched: false });

    const sql = getSql();
    // ผูกบัญชีครั้งแรก (linked_at) และอัปเดตเวลาเข้าระบบล่าสุดทุกครั้ง
    // ไม่ทับ firebase_uid เดิมถ้าเคยผูกกับบัญชีอื่น
    const rows = (await sql`
      update student_roster set
        firebase_uid  = coalesce(firebase_uid, ${uid}),
        email         = coalesce(email, ${mail}),
        linked_at     = coalesce(linked_at, now()),
        last_login_at = now(),
        updated_at    = now()
      where student_id = ${studentId}
        and (firebase_uid is null or firebase_uid = ${uid})
      returning student_id, title, first_name, last_name, cohort, course_code, course_name, group_no, linked_at
    `) as RosterRow[];

    const r = rows[0];
    if (!r) return NextResponse.json({ configured: true, matched: false });
    return NextResponse.json({
      configured: true,
      matched: true,
      roster: {
        studentId: r.student_id,
        title: r.title,
        firstName: r.first_name,
        lastName: r.last_name,
        cohort: r.cohort,
        courseCode: r.course_code,
        courseName: r.course_name,
        groupNo: r.group_no,
      },
    });
  } catch (err: any) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error('[api/roster/match]', err);
    // ห้ามทำให้การเข้าสู่ระบบล้ม — ตอบว่าไม่พบแทน
    return NextResponse.json({ configured: true, matched: false, error: 'match failed' });
  }
}
