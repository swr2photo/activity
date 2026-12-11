import { NextRequest, NextResponse } from 'next/server';
import { getSql, isDbConfigured } from '@/lib/db';
import { fetchCardPhotoBytes, getCardDesign, resolveCardPhotoSource, verifyCardToken } from '@/lib/eventCard';
import { getSpecialCardPhoto, loadSpecialCard, verifySpecialCardToken } from '@/lib/specialCards';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ token: string }> };

const notFound = () => new NextResponse(null, { status: 404, headers: { 'Cache-Control': 'private, max-age=60' } });

/**
 * GET /api/card-photo/:token — รูปโปรไฟล์ของผู้ถือบัตร (สำหรับวาดบนบัตรเข้างาน)
 * - ใช้ token ลายเซ็นเดียวกับ QR บนบัตร (เดาไม่ได้) และส่งรูปเฉพาะเมื่อแอดมินเปิด "แสดงรูปบนบัตร"
 * - ส่งผ่านโดเมนเดียวกัน → หน้าเว็บวาดลง canvas/WebGL ได้ ไม่ติด CORS
 */
export async function GET(_req: NextRequest, { params }: Ctx) {
  try {
    const { token } = await params;
    if (!isDbConfigured()) return notFound();

    // บัตรพิเศษ (STAFF ฯลฯ): รูปจากรหัสนักศึกษา/อีเมลที่แอดมินกรอก — เฉพาะประเภทที่เปิดแสดงรูป และบัตรยังไม่ถูกยกเลิก
    const specialId = verifySpecialCardToken(token);
    if (specialId) {
      const sc = await loadSpecialCard(specialId);
      if (!sc || sc.card.revoked || !sc.type.showPhoto) return notFound();
      // รูปที่แอดมินอัปโหลดให้ใช้ก่อน ไม่มี → รูปจากบัญชีผู้ใช้
      const uploaded = await getSpecialCardPhoto(sc.card.id);
      const src = uploaded || !(sc.card.studentId || sc.card.email)
        ? null
        : await resolveCardPhotoSource({ studentId: sc.card.studentId || null, email: sc.card.email || null });
      const img = uploaded ?? (src ? await fetchCardPhotoBytes(src) : null);
      if (!img) return notFound();
      return new NextResponse(img.bytes as BodyInit, {
        headers: { 'Content-Type': img.type, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' },
      });
    }

    const appId = verifyCardToken(token);
    if (!appId) return notFound();

    const [row] = (await getSql()`
      select a.firebase_uid, a.student_id, a.email, a.status, a.attending, f.id as form_id, f.event_key
      from signup_applications a join signup_forms f on f.id = a.form_id
      where a.id = ${appId}
    `) as Array<{
      firebase_uid: string | null;
      student_id: string | null;
      email: string | null;
      status: string;
      attending: boolean;
      form_id: string;
      event_key: string | null;
    }>;
    if (!row || row.status === 'cancelled' || !row.attending) return notFound();

    const cfg = await getCardDesign({ id: row.form_id, eventKey: row.event_key });
    if (!cfg?.enabled || !cfg.design.showPhoto) return notFound();

    const src = await resolveCardPhotoSource({ firebaseUid: row.firebase_uid, studentId: row.student_id, email: row.email });
    const img = src ? await fetchCardPhotoBytes(src) : null;
    if (!img) return notFound();

    return new NextResponse(img.bytes as BodyInit, {
      headers: {
        'Content-Type': img.type,
        // รูปส่วนตัว — ไม่ให้ CDN เก็บ; URL มี ?v= ตามรูปต้นทางอยู่แล้ว จึงเก็บในเบราว์เซอร์ได้นาน
        'Cache-Control': 'private, max-age=86400',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    console.error('[api/card-photo]', err);
    return notFound();
  }
}
