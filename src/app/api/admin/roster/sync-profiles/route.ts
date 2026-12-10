import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError, getSql, isDbConfigured } from '@/lib/db';
import { getAdminFirestore } from '@/lib/firebaseAdmin';
import { publishRealtime, RealtimeChannel } from '@/lib/realtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RosterProfileRow = {
  student_id: string;
  title: string | null;
  first_name: string;
  last_name: string;
  faculty: string | null;
  department: string | null;
  firebase_uid: string | null;
};

/**
 * POST /api/admin/roster/sync-profiles — ซิงก์คณะ/สาขาจาก student_roster ไปยังโปรไฟล์ผู้ใช้ (Firestore: universityUsers)
 * และ activity_records สำหรับบัญชีที่มีอยู่ในระบบแล้ว
 */
export async function POST(req: NextRequest) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_users' });
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูล' }, { status: 503 });
    }

    const body = (await req.json().catch(() => ({}))) as { cohort?: number | string | null };
    const cohort =
      body.cohort != null && /^\d{1,2}$/.test(String(body.cohort)) ? Number(body.cohort) : null;

    const sql = getSql();
    const rosterRows = (await sql`
      select student_id, title, first_name, last_name, faculty, department, firebase_uid
      from student_roster
      where (${cohort}::smallint is null or cohort = ${cohort})
        and (department is not null or faculty is not null)
      order by student_id
      limit 2000
    `) as RosterProfileRow[];

    if (rosterRows.length === 0) {
      return NextResponse.json({
        ok: true,
        rosterChecked: 0,
        matchedProfiles: 0,
        updatedProfiles: 0,
        linkedRosterRows: 0,
        updatedRecords: 0,
      });
    }

    const byStudentId = new Map<string, RosterProfileRow>();
    for (const r of rosterRows) byStudentId.set(r.student_id, r);

    const fsDb = getAdminFirestore();
    const usersCol = fsDb.collection('universityUsers');

    // ค้นหาเอกสาร Firestore ที่ตรงกับ studentId ใน roster (ทีละ 30 ตามลิมิต Firestore `in`)
    const docMap = new Map<string, FirebaseFirestore.QueryDocumentSnapshot | FirebaseFirestore.DocumentSnapshot>();
    const ids = Array.from(byStudentId.keys());
    for (let i = 0; i < ids.length; i += 30) {
      const chunk = ids.slice(i, i + 30);
      const snap = await usersCol.where('studentId', 'in', chunk).get();
      for (const d of snap.docs) {
        docMap.set(d.id, d);
      }
    }

    // รวมกรณีที่ student_roster ผูก firebase_uid ไว้แล้วแต่ใน Firestore ยังไม่ได้เติม studentId
    for (const r of rosterRows) {
      if (r.firebase_uid && !docMap.has(r.firebase_uid)) {
        const snap = await usersCol.doc(r.firebase_uid).get();
        if (snap.exists) docMap.set(snap.id, snap);
      }
    }

    let updatedProfiles = 0;
    let linkedRosterRows = 0;
    const writes: Array<{ ref: FirebaseFirestore.DocumentReference; data: Record<string, unknown> }> = [];

    for (const [uid, snap] of docMap.entries()) {
      const data = (snap.data() || {}) as Record<string, unknown>;
      const sidFromDoc = String(data.studentId || '').trim();
      const email = String(data.email || '').trim().toLowerCase();
      const sidFromEmail = /^\d{8,12}@psu\.ac\.th$/.test(email) ? email.split('@')[0] : '';
      const sid = byStudentId.has(sidFromDoc) ? sidFromDoc : sidFromEmail;
      const r = byStudentId.get(sid);
      if (!r) continue;

      const patch: Record<string, unknown> = {};
      if (r.department && String(data.department || '').trim() !== r.department) {
        patch.department = r.department;
      }
      if (r.faculty && String(data.faculty || '').trim() !== r.faculty) {
        patch.faculty = r.faculty;
      }
      if (!sidFromDoc && r.student_id) {
        patch.studentId = r.student_id;
      }
      if (Object.keys(patch).length > 0) {
        writes.push({
          ref: usersCol.doc(uid),
          data: { ...patch, updatedAt: FieldValue.serverTimestamp() },
        });
      }

      if (!r.firebase_uid) {
        const linked = await sql`
          update student_roster
             set firebase_uid = ${uid},
                 email = coalesce(email, nullif(${email}, '')),
                 linked_at = coalesce(linked_at, now()),
                 updated_at = now()
           where student_id = ${r.student_id}
             and firebase_uid is null
             and not exists (select 1 from student_roster r2 where r2.firebase_uid = ${uid})
          returning student_id
        `;
        if (linked.length > 0) linkedRosterRows++;
      }
    }

    // เขียนลง Firestore เป็น batch (สูงสุด 450 ต่อ batch)
    for (let i = 0; i < writes.length; i += 450) {
      const batch = fsDb.batch();
      for (const w of writes.slice(i, i + 450)) {
        batch.set(w.ref, w.data, { merge: true });
      }
      await batch.commit();
      updatedProfiles += Math.min(450, writes.length - i);
    }

    // อัปเดต activity_records ที่รหัสนักศึกษาตรงกันให้สาขา/คณะตรงกับทะเบียนด้วย
    const updatedRecs = await sql`
      update activity_records ar
         set department = coalesce(r.department, ar.department),
             faculty = coalesce(r.faculty, ar.faculty),
             updated_at = now()
        from student_roster r
       where ar.student_id = r.student_id
         and (${cohort}::smallint is null or r.cohort = ${cohort})
         and (
           (r.department is not null and coalesce(ar.department, '') <> r.department)
           or (r.faculty is not null and coalesce(ar.faculty, '') <> r.faculty)
         )
      returning ar.id
    `;

    if (linkedRosterRows > 0) publishRealtime(RealtimeChannel.roster);

    return NextResponse.json({
      ok: true,
      rosterChecked: rosterRows.length,
      matchedProfiles: docMap.size,
      updatedProfiles,
      linkedRosterRows,
      updatedRecords: updatedRecs.length,
    });
  } catch (err: unknown) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof DbNotConfiguredError) {
      return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูล' }, { status: 503 });
    }
    console.error('[api/admin/roster/sync-profiles]', err);
    return NextResponse.json({ error: 'ซิงก์สาขาไปยังโปรไฟล์ไม่สำเร็จ' }, { status: 500 });
  }
}
