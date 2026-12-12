// src/app/api/register/route.ts — ลงทะเบียน/เช็กอินกิจกรรมผ่าน Neon PostgreSQL
import { after, NextRequest, NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';
import { getSql, isDbConfigured } from '@/lib/db';
import { verifyUserToken } from '@/lib/apiAuth';
import { syncActivityRegistrationToSignups } from '@/lib/eventActivityLink';
import { notifyActivityRegistered } from '@/lib/userNotify';
import { publishRealtime, RealtimeChannel } from '@/lib/realtime';
import { checkActivityEligibilityForUser } from '@/lib/activityAccessServer';
import {
  cleanQrScope,
  getDynamicQrSecret,
  verifyDynamicQrClaim,
  verifyDynamicQrToken,
} from '@/lib/dynamicQrToken';
import { assessGeo, normalizeGeoGuard, sanitizeSamples, type GeoAssessment } from '@/lib/geoGuardCore';
import {
  cleanDeviceId,
  cleanFingerprint,
  isDeviceShared,
  logSecurityEvent,
  riskSummary,
  saveCheckinRisk,
  verifyGeoChallenge,
} from '@/lib/geoGuard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RegisterBody = {
  activityCode: string;
  activityDocId?: string;
  /** id กิจกรรมย่อยจาก QR ของกิจกรรมย่อย */
  s?: string;
  location?: { latitude: number; longitude: number; accuracy?: number } | null;
  /** ตรวจตำแหน่งแบบหลายค่า + รหัสรอบตรวจ (ดู /api/register/geo-challenge) */
  geo?: { challenge?: string; samples?: unknown; clientNow?: number; tz?: string } | null;
  /** อุปกรณ์ (กันเครื่องเดียวเช็กอินแทนหลายบัญชี) */
  device?: { id?: string; fp?: string } | null;
  userCode?: string;
  dt?: string;
  claim?: string;
  profileOverride?: {
    studentId?: string;
    nameTitle?: string;
    firstName?: string;
    lastName?: string;
    faculty?: string;
    department?: string;
    degree?: string;
    userType?: string;
    institutionName?: string;
  };
};

function toDateSafe(v: unknown): Date | null {
  if (!v) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
}

const ERROR_MESSAGES: Record<string, { status: number; message: string }> = {
  ACT_NOT_FOUND: { status: 404, message: 'ไม่พบข้อมูลกิจกรรมในระบบ' },
  NO_PROFILE: { status: 400, message: 'ไม่พบโปรไฟล์ผู้ใช้ กรุณากรอกข้อมูลโปรไฟล์ก่อนลงทะเบียน' },
  ACCOUNT_DISABLED: { status: 403, message: 'บัญชีของคุณถูกระงับการใช้งาน' },
  NO_STUDENT_ID: { status: 400, message: 'โปรไฟล์ยังไม่มีรหัสนักศึกษา/รหัสผู้เข้าร่วม กรุณาแก้ไขโปรไฟล์ก่อน' },
  STUDENT_ID_TAKEN: { status: 403, message: 'รหัสนักศึกษาในโปรไฟล์เป็นของบัญชีอื่น กรุณาเข้าสู่ระบบด้วยบัญชี @psu.ac.th ของรหัสนี้ หรือแก้ไขโปรไฟล์' },
  UNIVERSITY_ONLY: { status: 403, message: 'กิจกรรมนี้จำกัดเฉพาะบัญชีมหาวิทยาลัย (@psu.ac.th)' },
  FORM_CLOSED: { status: 400, message: 'กิจกรรมปิดรับลงทะเบียนแล้ว หรือไม่อยู่ในช่วงเวลาที่กำหนด' },
  FULL: { status: 409, message: 'กิจกรรมนี้มีผู้สมัครครบจำนวนแล้ว' },
  ALREADY_REGISTERED: { status: 409, message: 'คุณได้ลงทะเบียนกิจกรรม/รอบนี้ไปแล้ว' },
  SINGLE_USER_TAKEN: { status: 409, message: 'กิจกรรมนี้อนุญาตให้ลงทะเบียนได้เพียงผู้ใช้เดียว และมีผู้ลงทะเบียนแล้ว' },
  INVALID_DYNAMIC_QR: { status: 400, message: 'QR Code หมดอายุหรือไม่ถูกต้อง กรุณาสแกนใหม่ที่หน้างาน' },
  SESSION_NOT_FOUND: { status: 404, message: 'ไม่พบกิจกรรมย่อยของ QR นี้ — อาจถูกลบหรือแก้ไขแล้ว กรุณาสแกนใหม่ที่หน้างาน' },
  SESSION_NOT_OPEN: { status: 400, message: 'กิจกรรมย่อยของ QR นี้ยังไม่เปิดหรือปิดเช็กอินแล้ว' },
  SESSION_QR_REQUIRED: {
    status: 400,
    message: 'ตอนนี้มีกิจกรรมย่อยเปิดพร้อมกันหลายจุด — กรุณาสแกน QR ของกิจกรรมย่อยที่จุดนั้นโดยตรง',
  },
  OUT_OF_RANGE: { status: 400, message: 'ตำแหน่งของคุณอยู่นอกรัศมีเช็กอินที่กำหนด' },
  LOCATION_REQUIRED: { status: 400, message: 'กรุณาเปิด GPS เพื่อยืนยันตำแหน่งก่อนลงทะเบียน' },
  LOCATION_STALE: { status: 400, message: 'ข้อมูลตำแหน่งหมดอายุ — กรุณารีเฟรชหน้าแล้วกดตรวจตำแหน่งใหม่' },
  ACCURACY_TOO_LOW: { status: 400, message: 'สัญญาณ GPS ยังไม่แม่นพอ — ออกไปที่โล่ง/ใกล้หน้าต่าง เปิด Wi-Fi แล้วตรวจตำแหน่งใหม่' },
  LOCATION_SUSPICIOUS: { status: 403, message: 'ระบบตรวจพบตำแหน่งผิดปกติ (อาจมีการจำลองตำแหน่ง) — ปิดแอปจำลองตำแหน่ง/โหมดนักพัฒนา แล้วลองใหม่ หรือติดต่อเจ้าหน้าที่หน้างาน' },
  DEVICE_SHARED: { status: 403, message: 'อุปกรณ์นี้ถูกใช้เช็กอินกิจกรรมนี้ด้วยบัญชีอื่นแล้ว — ผู้เข้าร่วมแต่ละคนต้องเช็กอินด้วยเครื่องของตัวเอง หากมีปัญหาโปรดติดต่อเจ้าหน้าที่'},
};

const PSU_FACULTY_BY_CODE: Record<string, string> = {
  '01': 'คณะวิศวกรรมศาสตร์',
  '02': 'คณะวิทยาศาสตร์',
  '03': 'คณะแพทยศาสตร์',
  '04': 'คณะทรัพยากรธรรมชาติ',
  '05': 'คณะศึกษาศาสตร์',
  '06': 'คณะมนุษยศาสตร์และสังคมศาสตร์',
  '07': 'คณะเศรษฐศาสตร์',
  '08': 'คณะบริหารธุรกิจ',
  '09': 'คณะศิลปกรรมศาสตร์',
  '10': 'คณะพยาบาลศาสตร์',
  '11': 'คณะเภสัชศาสตร์',
  '12': 'คณะทันตแพทยศาสตร์',
  '13': 'คณะสัตวแพทยศาสตร์',
  '14': 'คณะนิติศาสตร์',
  '15': 'คณะอุตสาหกรรมเกษตร',
  '16': 'คณะการจัดการสิ่งแวดล้อม',
  '18': 'คณะเทคนิคการแพทย์',
};

function inferPsuFaculty(studentId: string): string {
  const sid = (studentId || '').trim();
  if (sid.length >= 10 && /^\d+$/.test(sid) && ['1', '2', '3'].includes(sid.substring(2, 3))) {
    return PSU_FACULTY_BY_CODE[sid.substring(3, 5)] || '';
  }
  if (sid.length >= 8) {
    return PSU_FACULTY_BY_CODE[sid.substring(2, 4)] || '';
  }
  return '';
}

async function readOptionalFirestoreProfile(uid: string): Promise<Record<string, any> | null> {
  try {
    const { getAdminDb } = await import('@/lib/firebaseAdmin');
    const snap = await getAdminDb().collection('universityUsers').doc(uid).get();
    return snap.exists ? (snap.data() as Record<string, any>) : null;
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  try {
    if (!isDbConfigured()) {
      return NextResponse.json({ ok: false, error: 'ระบบฐานข้อมูลยังไม่พร้อมใช้งาน' }, { status: 503 });
    }

    const authUser = await verifyUserToken(req);
    const body = (await req.json()) as RegisterBody;

    const activityCode = String(body?.activityCode || '').trim().toUpperCase();
    if (!activityCode) {
      return NextResponse.json({ ok: false, error: 'กรุณาระบุรหัสกิจกรรม' }, { status: 400 });
    }

    const rawIp =
      req.headers.get('x-forwarded-for') ||
      req.headers.get('x-real-ip') ||
      'unknown';
    const clientIp = rawIp.split(',')[0].trim() || 'unknown';
    const userAgent = (req.headers.get('user-agent') || '').slice(0, 300);

    const sql = getSql();
    const docIdHint = String(body?.activityDocId || '').trim();

    // โหลดกิจกรรม, โปรไฟล์เสริม (ถ้ามี), รายชื่อนักศึกษา และบันทึกเดิมพร้อมกัน
    const recordId = `${activityCode}_${authUser.uid}`;
    const [actRows, rosterRows, existingRecRows, fbProfile] = await Promise.all([
      docIdHint
        ? sql`
            select * from activities
            where id = ${docIdHint} and upper(activity_code) = ${activityCode}
            limit 1
          `
        : sql`
            select * from activities
            where upper(activity_code) = ${activityCode}
            limit 1
          `,
      sql`
        select student_id, title, first_name, last_name, email
        from student_roster
        where firebase_uid = ${authUser.uid}
           or (${authUser.email ?? ''} <> '' and lower(email) = ${authUser.email ?? ''})
        limit 1
      `,
      sql`select * from activity_records where id = ${recordId} limit 1`,
      readOptionalFirestoreProfile(authUser.uid),
    ]);

    if (!(actRows as any[]).length) throw new Error('ACT_NOT_FOUND');
    const act = (actRows as Record<string, any>[])[0];
    const roster = (rosterRows as Record<string, any>[])[0] ?? null;
    const existingRec = (existingRecRows as Record<string, any>[])[0] ?? null;
    const ov = body?.profileOverride || {};

    if (fbProfile?.isActive === false) throw new Error('ACCOUNT_DISABLED');

    // อีเมลจาก ID token ที่ยืนยันแล้วเท่านั้น
    const userEmail = String(authUser.email || '').trim().toLowerCase();
    const psuIdFromEmail = /^\d{8,12}@psu\.ac\.th$/.test(userEmail) ? userEmail.split('@')[0] : '';
    const profileStudentId =
      psuIdFromEmail ||
      String(roster?.student_id || fbProfile?.studentId || ov.studentId || '').trim();

    if (!profileStudentId) throw new Error('NO_STUDENT_ID');

    // กันสวมรอยรหัสนักศึกษา PSU ของผู้อื่น
    if (!psuIdFromEmail && /^\d{8,12}$/.test(profileStudentId)) {
      const ownerRows = (await sql`
        select firebase_uid from student_roster
        where student_id = ${profileStudentId}
          and firebase_uid is not null
          and firebase_uid <> ${authUser.uid}
        limit 1
      `) as Array<{ firebase_uid: string }>;
      if (ownerRows.length > 0) throw new Error('STUDENT_ID_TAKEN');
    }

    // ตรวจสิทธิ์การลงทะเบียนกิจกรรม (บัญชี ม.อ., ชั้นปี, รายชื่อทะเบียน, สมัครงานล่วงหน้า, allowList/denyList)
    if (!existingRec) {
      const accessRules =
        act.extra && typeof act.extra === 'object'
          ? (act.extra as Record<string, unknown>).accessRules
          : undefined;
      const elig = await checkActivityEligibilityForUser(
        {
          activityCode,
          requiresUniversityLogin: Boolean(act.requires_university_login),
          accessRules,
        },
        { uid: authUser.uid, email: userEmail, studentId: profileStudentId }
      );
      if (!elig.eligible) {
        return NextResponse.json(
          { ok: false, code: elig.code, error: elig.reason || 'คุณไม่มีสิทธิ์ลงทะเบียนกิจกรรมนี้' },
          { status: 403 }
        );
      }
    }

    // QR ของกิจกรรมย่อย (?s=<id>) → เช็กอินกิจกรรมย่อยนั้นโดยตรง (token ของ QR ผูกกับกิจกรรมย่อย)
    const qrScope = cleanQrScope(body?.s);

    // ตรวจ Dynamic QR ฝั่งเซิร์ฟเวอร์
    if (act.dynamic_qr_enabled === true) {
      const dt = String(body?.dt || '').trim();
      const claimIn = String(body?.claim || '').trim();
      const secret = getDynamicQrSecret();
      const hmacOk = dt ? verifyDynamicQrToken(secret, activityCode, dt, Date.now(), qrScope) : false;
      const legacyOk =
        !qrScope && Boolean(dt) && (dt === act.dynamic_token || dt === act.previous_dynamic_token);
      const claimOk =
        dt && claimIn ? verifyDynamicQrClaim(secret, activityCode, dt, claimIn, Date.now(), qrScope) : false;
      if (!hmacOk && !legacyOk && !claimOk) {
        throw new Error('INVALID_DYNAMIC_QR');
      }
    }

    // ตรวจวันเวลาเปิดรับ / รอบย่อย
    const now = new Date();
    if (act.is_active === false) throw new Error('FORM_CLOSED');

    let sessionId: string | undefined;
    let sessionName: string | undefined;
    let inWindow = false;
    type SessionRow = { id?: unknown; name?: unknown; startDateTime?: unknown; endDateTime?: unknown };
    const sessions: SessionRow[] = Array.isArray(act.sessions) ? act.sessions : [];

    if (sessions.length > 0) {
      const isOpen = (s: SessionRow) => {
        const sStart = toDateSafe(s.startDateTime);
        const sEnd = toDateSafe(s.endDateTime);
        return Boolean(sStart && sEnd && now >= sStart && now <= sEnd);
      };
      let activeSession: SessionRow | undefined;
      if (qrScope) {
        // สแกน QR ของกิจกรรมย่อย → ใช้กิจกรรมย่อยนั้นเท่านั้น
        activeSession = sessions.find((s) => String(s?.id ?? '') === qrScope);
        if (!activeSession) throw new Error('SESSION_NOT_FOUND');
        if (!isOpen(activeSession)) throw new Error('SESSION_NOT_OPEN');
      } else {
        const open = sessions.filter(isOpen);
        // กิจกรรมย่อยเปิดพร้อมกันหลายจุด → ต้องสแกน QR ของจุดนั้น (ไม่เดาให้)
        if (open.length > 1) throw new Error('SESSION_QR_REQUIRED');
        activeSession = open[0];
      }
      if (activeSession) {
        inWindow = true;
        sessionId = String(activeSession.id || '');
        sessionName = String(activeSession.name || '');
      }
    } else {
      const start = toDateSafe(act.start_date_time);
      const end = toDateSafe(act.end_date_time);
      inWindow = (!start || now >= start) && (!end || now <= end);
    }

    if (!inWindow) throw new Error('FORM_CLOSED');

    const isNewRecord = !existingRec;
    if (!isNewRecord) {
      const existingSessions: string[] = Array.isArray(existingRec.checked_in_sessions)
        ? existingRec.checked_in_sessions
        : [];
      if (sessionId) {
        if (existingSessions.includes(sessionId)) {
          throw new Error('ALREADY_REGISTERED');
        }
      } else {
        throw new Error('ALREADY_REGISTERED');
      }
    }

    // ── ตรวจพิกัด + กันโกง (หลายชั้น ดู geoGuardCore) ──
    const geoCfg = normalizeGeoGuard((act.extra as Record<string, unknown> | null)?.geoGuard);
    const deviceId = cleanDeviceId(body?.device?.id);
    const deviceFp = cleanFingerprint(body?.device?.fp);
    const actLat = Number(act.latitude);
    const actLng = Number(act.longitude);
    const radius = Number(act.check_in_radius || 0);
    const loc = body?.location;
    const hasGeofence = Number.isFinite(actLat) && Number.isFinite(actLng) && radius > 0;
    const deviceShared = geoCfg.level !== 'off' ? await isDeviceShared(activityCode, authUser.uid, deviceId) : false;
    let geoAssessment: GeoAssessment | null = null;
    let geoFallback: string | null = null;
    const securityLog = (code: string, detail: unknown) =>
      after(() => logSecurityEvent({ activityCode, uid: authUser.uid, code, detail, ip: clientIp, userAgent }));

    if (hasGeofence) {
      const samples = sanitizeSamples(body?.geo?.samples);
      const dynamicQrPassed = act.dynamic_qr_enabled === true; // ผ่านการตรวจ Dynamic QR ด้านบนแล้ว
      if (!samples.length && geoCfg.qrFallback && dynamicQrPassed && !deviceShared) {
        // ระบบสำรอง: GPS ใช้ไม่ได้ (เครื่องบางรุ่น/ในอาคาร) แต่สแกน QR เปลี่ยนรหัสที่หน้างานถูกต้อง
        geoFallback = 'dynamic_qr';
      } else {
        // รองรับหน้าเว็บรุ่นเก่าที่ส่งพิกัดเดียว (จะติด LOCATION_STALE เมื่อเปิดระบบกันโกง → ให้รีเฟรชหน้า)
        if (!samples.length && loc && Number.isFinite(loc.latitude) && Number.isFinite(loc.longitude)) {
          samples.push({ lat: loc.latitude, lng: loc.longitude, acc: Number(loc.accuracy || 0), t: Date.now() });
        }
        geoAssessment = assessGeo({
          samples,
          target: { lat: actLat, lng: actLng, radius },
          config: geoCfg,
          challengeIssuedAt: verifyGeoChallenge(body?.geo?.challenge, authUser.uid, activityCode),
          serverNow: Date.now(),
          clientNow: Number.isFinite(Number(body?.geo?.clientNow)) ? Number(body?.geo?.clientNow) : null,
          clientTz: typeof body?.geo?.tz === 'string' ? body.geo.tz.slice(0, 64) : null,
          deviceShared,
        });
        if (geoAssessment.verdict === 'block') {
          if (geoAssessment.code === 'LOCATION_SUSPICIOUS' || geoAssessment.code === 'LOCATION_STALE') {
            securityLog(geoAssessment.code, riskSummary(geoAssessment, { deviceId, deviceFp }));
          }
          throw new Error(deviceShared && geoAssessment.code === 'LOCATION_SUSPICIOUS' && geoAssessment.score <= 3 ? 'DEVICE_SHARED' : geoAssessment.code);
        }
      }
    } else if (deviceShared) {
      // ไม่มีจุดเช็กอิน GPS แต่เครื่องเดียวกันเช็กอินหลายบัญชี
      securityLog('DEVICE_SHARED', { deviceId, deviceFp });
      throw new Error('DEVICE_SHARED');
    }
    const checkinRisk = riskSummary(geoAssessment, { deviceId, deviceFp, ...(geoFallback ? { fallback: geoFallback } : {}) });
    if (geoAssessment?.verdict === 'flag') securityLog('FLAGGED', checkinRisk);

    // Single user mode claim
    if (isNewRecord && act.single_user_mode === true) {
      const requester = userEmail || authUser.uid;
      const claimed = (await sql`
        insert into activity_claims (activity_code, uid, email, claimed_at)
        values (${activityCode}, ${authUser.uid}, ${requester}, now())
        on conflict (activity_code) do nothing
        returning email
      `) as Array<{ email: string }>;
      if (claimed.length === 0) {
        const existingClaim = (await sql`
          select email from activity_claims where activity_code = ${activityCode} limit 1
        `) as Array<{ email: string }>;
        if (existingClaim[0]?.email && existingClaim[0].email !== requester) {
          throw new Error('SINGLE_USER_TAKEN');
        }
      }
    }

    const userType = String(ov.userType ?? fbProfile?.userType ?? (userEmail.endsWith('@psu.ac.th') ? 'university' : 'external'));
    const rawFaculty = String(ov.faculty ?? fbProfile?.faculty ?? '').trim();
    const resolvedFaculty =
      rawFaculty && rawFaculty !== 'ไม่ระบุ'
        ? rawFaculty
        : userType === 'external'
          ? 'บุคคลภายนอก'
          : inferPsuFaculty(profileStudentId);

    const nameTitle = String(ov.nameTitle ?? fbProfile?.nameTitle ?? roster?.title ?? '').trim();
    const firstName = String(ov.firstName ?? fbProfile?.firstName ?? roster?.first_name ?? '').trim();
    const lastName = String(ov.lastName ?? fbProfile?.lastName ?? roster?.last_name ?? '').trim();
    const department = String(
      ov.department ??
        (userType === 'external'
          ? fbProfile?.institutionName || fbProfile?.department
          : fbProfile?.department) ??
        ''
    ).trim();
    const degree = String(ov.degree ?? fbProfile?.educationLevel ?? fbProfile?.degreeLevel ?? '').trim();
    const institutionName = String(ov.institutionName ?? fbProfile?.institutionName ?? '').trim();
    const expectedUserCode = String(act.user_code || '').trim();
    const locLat = geoAssessment?.fused?.lat ?? (loc && Number.isFinite(loc.latitude) ? loc.latitude : 0);
    const locLng = geoAssessment?.fused?.lng ?? (loc && Number.isFinite(loc.longitude) ? loc.longitude : 0);
    // แจ้งเตือนบนเว็บ + อีเมล "ลงทะเบียนแล้ว" พร้อมเวลาเปิดแบบประเมิน (ทำหลังตอบกลับ)
    const notifyRegistered = () => {
      publishRealtime(RealtimeChannel.activityRecords(activityCode));
      notifyRegisteredUser();
    };
    const notifyRegisteredUser = () =>
      after(() =>
        notifyActivityRegistered({
          uid: authUser.uid,
          email: userEmail,
          name: `${nameTitle}${firstName} ${lastName}`.trim() || null,
          act: {
            activity_code: activityCode,
            activity_name: String(act.activity_name || activityCode),
            end_date_time: act.end_date_time,
            sessions: act.sessions,
            survey_config: act.survey_config,
          },
          sessionId: sessionId ?? null,
          sessionName: sessionName ?? null,
          origin: req.nextUrl.origin,
        }).catch((e) => console.warn('[api/register] notify failed', e instanceof Error ? e.message : e))
      );
    const persistRisk = () =>
      after(() =>
        saveCheckinRisk(recordId, { deviceId, fingerprint: deviceFp, risk: checkinRisk }).catch((err) =>
          console.warn('[api/register] save risk failed', err instanceof Error ? err.message : err)
        )
      );

    if (isNewRecord) {
      // จองที่นั่งแบบ atomic ใน Postgres (ป้องกัน race condition เกินจำนวนรับ)
      const maxP = Number(act.max_participants || 0);
      const seatRows = (await sql`
        update activities
        set current_participants = current_participants + 1,
            updated_at = now()
        where id = ${act.id}
          and is_active = true
          and (${maxP} <= 0 or current_participants < ${maxP})
        returning current_participants
      `) as Array<{ current_participants: number }>;

      if (!seatRows.length) throw new Error('FULL');

      const checkedInSessions = sessionId ? [sessionId] : [];
      const sessionsDetails = sessionId
        ? [{ sessionId, sessionName: sessionName || '', timestamp: now.toISOString() }]
        : [];

      try {
        await sql`
          insert into activity_records (
            id, activity_id, activity_code, activity_name, activity_department,
            user_id, email, microsoft_id, student_id,
            name_title, first_name, last_name, faculty, department, degree,
            user_type, institution_name,
            location_lat, location_lng, ip_address, user_agent, user_code,
            transcript_saved, session_id, session_name,
            checked_in_sessions, sessions_details, registered_at, updated_at
          ) values (
            ${recordId}, ${act.id}, ${activityCode}, ${String(act.activity_name || activityCode)},
            ${String(act.department || 'science_faculty')},
            ${authUser.uid}, ${userEmail}, ${authUser.uid}, ${profileStudentId},
            ${nameTitle}, ${firstName}, ${lastName}, ${resolvedFaculty}, ${department}, ${degree},
            ${userType}, ${institutionName},
            ${locLat}, ${locLng}, ${clientIp}, ${userAgent}, ${expectedUserCode},
            true, ${sessionId ?? null}, ${sessionName ?? null},
            ${checkedInSessions}, ${JSON.stringify(sessionsDetails)}::jsonb, now(), now()
          )
        `;
      } catch (insertErr: any) {
        // คืนที่นั่งหาก insert ชน unique key (ผู้ใช้กดซ้ำพร้อมกัน)
        await sql`
          update activities
          set current_participants = greatest(0, current_participants - 1), updated_at = now()
          where id = ${act.id}
        `;
        if (String(insertErr?.code || '') === '23505') {
          throw new Error('ALREADY_REGISTERED', { cause: insertErr });
        }
        throw insertErr;
      }

      revalidateTag('activities', 'max');
      persistRisk();
      notifyRegistered();
      after(() =>
        syncActivityRegistrationToSignups(activityCode, {
          uid: authUser.uid,
          email: userEmail,
          studentId: profileStudentId,
        })
      );
      return NextResponse.json({
        ok: true,
        recordId,
        isNewRecord: true,
        checkedInSessions,
        sessionName,
      });
    } else {
      // ลงทะเบียนรอบเพิ่มเติม (multi-session)
      const currentSessions: string[] = Array.isArray(existingRec.checked_in_sessions)
        ? existingRec.checked_in_sessions
        : [];
      const currentDetails: any[] = Array.isArray(existingRec.sessions_details)
        ? existingRec.sessions_details
        : [];
      const nextSessions = sessionId ? [...currentSessions, sessionId] : currentSessions;
      const nextDetails = sessionId
        ? [...currentDetails, { sessionId, sessionName: sessionName || '', timestamp: now.toISOString() }]
        : currentDetails;

      await sql`
        update activity_records
        set name_title = ${nameTitle},
            first_name = ${firstName},
            last_name = ${lastName},
            faculty = ${resolvedFaculty},
            department = ${department},
            degree = ${degree},
            institution_name = ${institutionName},
            location_lat = ${locLat},
            location_lng = ${locLng},
            ip_address = ${clientIp},
            user_agent = ${userAgent},
            session_id = ${sessionId ?? existingRec.session_id ?? null},
            session_name = ${sessionName ?? existingRec.session_name ?? null},
            checked_in_sessions = ${nextSessions},
            sessions_details = ${JSON.stringify(nextDetails)}::jsonb,
            updated_at = now()
        where id = ${recordId}
      `;

      persistRisk();
      notifyRegistered();
      after(() =>
        syncActivityRegistrationToSignups(activityCode, {
          uid: authUser.uid,
          email: userEmail,
          studentId: profileStudentId,
        })
      );
      return NextResponse.json({
        ok: true,
        recordId,
        isNewRecord: false,
        checkedInSessions: nextSessions,
        sessionName,
      });
    }
  } catch (e: any) {
    const code = String(e?.message || '');
    const mapped = ERROR_MESSAGES[code];
    if (mapped) {
      return NextResponse.json({ ok: false, code, error: mapped.message }, { status: mapped.status });
    }
    const status = e?.status || 500;
    if (status >= 500) console.error('[api/register] error:', e);
    return NextResponse.json(
      {
        ok: false,
        error:
          status < 500 && e?.message ? e.message : 'ไม่สามารถบันทึกการลงทะเบียนได้ กรุณาลองใหม่',
      },
      { status }
    );
  }
}
