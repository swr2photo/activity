import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError, getSql } from '@/lib/db';
import { getAdminFirestore } from '@/lib/firebaseAdmin';
import { STUDENT_ID_RE, cohortOf, normalizeTitle } from '@/lib/rosterParse';
import { publishRealtime, RealtimeChannel } from '@/lib/realtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ studentId: string }> };

const fail = (err: any, fallback: string) => {
  if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
  if (err instanceof DbNotConfiguredError) return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูล' }, { status: 503 });
  if (err?.code === '23505') return NextResponse.json({ error: 'มีรหัสนักศึกษานี้ในรายชื่อแล้ว' }, { status: 409 });
  console.error('[api/admin/roster/:id]', err);
  return NextResponse.json({ error: fallback }, { status: 500 });
};

/**
 * PATCH /api/admin/roster/:studentId — แก้ไขรายชื่อ
 * body: { studentId?, title?, firstName, lastName? }
 * เปลี่ยนรหัสได้เฉพาะคนที่ยังไม่เคยเข้าระบบ (ผูกบัญชีด้วยรหัสจากอีเมล)
 */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_users' });
    const { studentId } = await params;
    if (!STUDENT_ID_RE.test(studentId)) return NextResponse.json({ error: 'ไม่พบรายชื่อ' }, { status: 404 });

    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const newId = String(b.studentId ?? studentId).trim();
    const first = String(b.firstName ?? '').trim().slice(0, 100);
    const last = String(b.lastName ?? '').trim().slice(0, 100);
    const hasDept = Object.prototype.hasOwnProperty.call(b, 'department');
    const dept = hasDept ? String(b.department ?? '').trim().slice(0, 120) || null : undefined;
    const hasFaculty = Object.prototype.hasOwnProperty.call(b, 'faculty');
    const faculty = hasFaculty ? String(b.faculty ?? '').trim().slice(0, 120) || null : undefined;
    if (!STUDENT_ID_RE.test(newId)) return NextResponse.json({ error: 'รหัสนักศึกษาต้องเป็นตัวเลข 8–12 หลัก' }, { status: 422 });
    if (!first) return NextResponse.json({ error: 'กรุณากรอกชื่อ' }, { status: 422 });

    const sql = getSql();
    const [cur] = await sql`select firebase_uid, faculty, department from student_roster where student_id = ${studentId}`;
    if (!cur) return NextResponse.json({ error: 'ไม่พบรายชื่อ' }, { status: 404 });
    if (newId !== studentId && cur.firebase_uid) {
      return NextResponse.json(
        { error: 'นักศึกษาคนนี้เข้าระบบแล้ว จึงเปลี่ยนรหัสไม่ได้ (รหัสผูกกับบัญชี @psu.ac.th) — ลบแล้วเพิ่มใหม่แทน' },
        { status: 409 }
      );
    }

    const nextFaculty = faculty !== undefined ? faculty : (cur.faculty as string | null);
    const nextDept = dept !== undefined ? dept : (cur.department as string | null);

    const rows = await sql`
      update student_roster set
        student_id = ${newId}, title = ${normalizeTitle(b.title)}, first_name = ${first}, last_name = ${last},
        cohort = ${cohortOf(newId)}, faculty = ${nextFaculty}, department = ${nextDept}, updated_at = now()
      where student_id = ${studentId}
      returning student_id, title, first_name, last_name, cohort, faculty, department, (firebase_uid is not null) as linked
    `;

    // ซิงก์สาขา/คณะไปยังโปรไฟล์ Firestore ด้วยหากผูกบัญชีแล้ว
    if (cur.firebase_uid && (nextDept || nextFaculty)) {
      try {
        const patch: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
        if (nextDept) patch.department = nextDept;
        if (nextFaculty) patch.faculty = nextFaculty;
        await getAdminFirestore().collection('universityUsers').doc(String(cur.firebase_uid)).set(patch, { merge: true });
      } catch {
        // non-fatal
      }
    }

    if (rows[0]) publishRealtime(RealtimeChannel.roster);
    return NextResponse.json({ row: rows[0] });
  } catch (err) {
    return fail(err, 'แก้ไขรายชื่อไม่สำเร็จ');
  }
}

/** DELETE /api/admin/roster/:studentId — ลบออกจากรายชื่อ (บัญชีผู้ใช้และใบสมัครเดิมไม่ถูกลบ) */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_users' });
    const { studentId } = await params;
    if (!STUDENT_ID_RE.test(studentId)) return NextResponse.json({ error: 'ไม่พบรายชื่อ' }, { status: 404 });
    const rows = await getSql()`delete from student_roster where student_id = ${studentId} returning student_id`;
    if (!rows[0]) return NextResponse.json({ error: 'ไม่พบรายชื่อ' }, { status: 404 });
    publishRealtime(RealtimeChannel.roster);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return fail(err, 'ลบรายชื่อไม่สำเร็จ');
  }
}
