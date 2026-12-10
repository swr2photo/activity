import { after, NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyUserToken } from '@/lib/apiAuth';
import { getSql, isDbConfigured } from '@/lib/db';
import { publishRealtime, RealtimeChannel } from '@/lib/realtime';
import { getAdminFirestore } from '@/lib/firebaseAdmin';
import { FieldValue } from 'firebase-admin/firestore';
import { triggerEventSheetAutoSyncByFormIds } from '@/lib/googleSheetsSync';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RosterRow = {
  student_id: string;
  title: string | null;
  first_name: string;
  last_name: string;
  cohort: number | null;
  faculty: string | null;
  department: string | null;
  linked_at: string | null;
};

/**
 * POST /api/roster/match — เรียกหลังนักศึกษาเข้าสู่ระบบด้วยบัญชี @psu.ac.th
 * จับคู่รหัสนักศึกษา (จากอีเมลใน ID token ที่ยืนยันแล้ว ไม่เชื่อค่าที่ client ส่งมา) กับรายชื่อใน Neon
 * แล้วบันทึกว่าเข้าระบบแล้ว + คืนชื่อ/คณะ/สาขาเพื่อเติมโปรไฟล์อัตโนมัติ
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
    const [rows, claimedApps] = await Promise.all([
      sql`
        update student_roster set
          firebase_uid  = coalesce(firebase_uid, ${uid}),
          email         = coalesce(email, ${mail}),
          linked_at     = coalesce(linked_at, now()),
          last_login_at = now(),
          updated_at    = now()
        where student_id = ${studentId}
          and (firebase_uid is null or firebase_uid = ${uid})
        returning student_id, title, first_name, last_name, cohort, faculty, department, linked_at
      `,
      // ผูกใบสมัครที่แอดมินเพิ่มไว้ล่วงหน้า / นำเข้าจาก Google Sheets (manual:*) เข้ากับบัญชีจริงทันทีตอนล็อกอิน
      sql`
        update signup_applications a
           set firebase_uid = ${uid},
               email = coalesce(nullif(${mail}, ''), a.email),
               updated_at = now()
         where a.firebase_uid like 'manual:%'
           and (
             a.student_id = ${studentId}
             or lower(coalesce(a.email, '')) = ${mail}
           )
           and not exists (
             select 1 from signup_applications ex
              where ex.form_id = a.form_id
                and ex.firebase_uid = ${uid}
           )
        returning a.id, a.form_id
      `,
    ]);

    const claimed = claimedApps as Array<{ id: number; form_id: string }>;
    if (claimed.length > 0) {
      const formIds = Array.from(new Set(claimed.map((c) => c.form_id)));
      const channels = formIds.map((fid) => RealtimeChannel.signupForm(fid));
      publishRealtime(...channels, RealtimeChannel.signupForms);
      after(() => triggerEventSheetAutoSyncByFormIds(formIds));
    }

    const r = (rows as RosterRow[])[0];
    if (!r) return NextResponse.json({ configured: true, matched: false, claimedSignups: claimed.length });

    // ซิงก์คณะ/สาขาจากทะเบียนนักศึกษาลงโปรไฟล์ Firestore ฝั่งเซิร์ฟเวอร์ด้วย (ถ้ามีเอกสารอยู่แล้วและยังไม่เคยแก้เอง)
    if (r.department || r.faculty) {
      try {
        const fsDb = getAdminFirestore();
        const userRef = fsDb.collection('universityUsers').doc(uid);
        const snap = await userRef.get();
        if (snap.exists) {
          const prev = (snap.data() || {}) as Record<string, unknown>;
          const prevDept = String(prev.department || '').trim();
          const prevFaculty = String(prev.faculty || '').trim();
          const patch: Record<string, unknown> = {};
          if (r.faculty && (!prevFaculty || prevFaculty === 'ไม่ระบุ')) {
            patch.faculty = r.faculty;
          }
          if (
            r.department &&
            !prev.departmentUserEdited &&
            (!prevDept ||
              prevDept === 'ไม่ระบุ' ||
              prevDept === 'เทคโนโลยีชีวภาพ' ||
              prevDept === 'วัสดุศาสตร์')
          ) {
            patch.department = r.department;
          }
          if (Object.keys(patch).length > 0) {
            await userRef.set({ ...patch, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
          }
        }
      } catch {
        // non-fatal: ฝั่ง client ยังซิงก์ผ่าน Firestore SDK ได้ต่อ
      }
    }

    publishRealtime(RealtimeChannel.roster);
    return NextResponse.json({
      configured: true,
      matched: true,
      claimedSignups: claimed.length,
      roster: {
        studentId: r.student_id,
        title: r.title,
        firstName: r.first_name,
        lastName: r.last_name,
        cohort: r.cohort,
        faculty: r.faculty ?? null,
        department: r.department ?? null,
      },
    });
  } catch (err: unknown) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error('[api/roster/match]', err);
    // ห้ามทำให้การเข้าสู่ระบบล้ม — ตอบว่าไม่พบแทน
    return NextResponse.json({ configured: true, matched: false, error: 'match failed' });
  }
}
