import { NextRequest } from 'next/server';
import {
  getAdminAuth,
  getAdminDb,
  getFirebaseProjectId,
  isFirebaseAdminConfigured,
} from './firebaseAdmin';
import {
  fetchFirestoreDocViaRest,
  verifyFirebaseIdTokenPublic,
  type VerifiedFirebaseToken,
} from './firebaseJwtVerify';
import { effectivePermissions, type AdminPermission, type AdminRole } from '@/types/admin';

export class ApiAuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.name = 'ApiAuthError';
    this.status = status;
  }
}

type CachedAdmin = {
  expiresAt: number;
  data: Record<string, any>;
};

// แคชข้อมูล admin ชั่วคราว 30 วินาทีในหน่วยความจำ ลดการยิง Firestore ซ้ำเมื่อ poll API
const adminCache = new Map<string, CachedAdmin>();
const ADMIN_CACHE_TTL_MS = 30_000;
const adminInflight = new Map<string, Promise<CachedAdmin["data"] | null>>();

/**
 * ตรวจสอบว่าผู้ใช้เข้าสู่ระบบ (Firebase Auth) โดยไม่ต้องเป็น Admin
 * - ใช้ Firebase Admin SDK เมื่อตั้งค่า Service Account ไว้
 * - หากไม่มี Service Account (เช่น local dev หรือ serverless ที่ใช้ Neon DB)
 *   จะตรวจสอบลายเซ็น RS256 ด้วย Public X.509 Certificate ทางการของ Google โดยตรง
 */
export async function verifyUserToken(req: NextRequest) {
  const authHeader = req.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new ApiAuthError('กรุณาเข้าสู่ระบบก่อนใช้งาน', 401);
  }

  const token = authHeader.split('Bearer ')[1]?.trim();
  if (!token) {
    throw new ApiAuthError('Token is missing', 401);
  }

  let decodedToken: VerifiedFirebaseToken;
  try {
    if (isFirebaseAdminConfigured()) {
      decodedToken = (await getAdminAuth().verifyIdToken(token)) as unknown as VerifiedFirebaseToken;
    } else {
      decodedToken = await verifyFirebaseIdTokenPublic(token, getFirebaseProjectId());
    }
  } catch (primaryErr) {
    // กรณี Admin SDK fail เพราะ clock skew เล็กน้อยหรือ config ตกหล่น ลองตรวจด้วย public certs ทางการอีกครั้ง
    if (isFirebaseAdminConfigured()) {
      try {
        decodedToken = await verifyFirebaseIdTokenPublic(token, getFirebaseProjectId());
      } catch {
        console.warn(
          '[apiAuth] verifyIdToken failed:',
          primaryErr instanceof Error ? primaryErr.message : 'unknown'
        );
        throw new ApiAuthError('Authentication failed: invalid or expired token', 401);
      }
    } else {
      console.warn(
        '[apiAuth] verifyFirebaseIdTokenPublic failed:',
        primaryErr instanceof Error ? primaryErr.message : 'unknown'
      );
      throw new ApiAuthError('Authentication failed: invalid or expired token', 401);
    }
  }

  return {
    uid: decodedToken.uid,
    email: trustedEmail(decodedToken),
    decodedToken,
    rawToken: token,
  };
}

/**
 * อีเมลที่เชื่อถือได้เท่านั้น — ใช้ตัดสินสิทธิ์ (บัญชี @psu.ac.th, รหัสนักศึกษา, คำเชิญแอดมิน)
 * - Google: ต้อง email_verified
 * - Microsoft: Firebase ไม่ตั้ง email_verified ให้ แต่ล็อกอินผ่าน tenant ของ PSU (ดู signInWithMicrosoft)
 * - วิธีอื่น (อีเมล/รหัสผ่าน ฯลฯ ถ้าเผลอเปิดไว้ใน Firebase Console) ต้องยืนยันอีเมลก่อน
 *   ไม่อย่างนั้นใครก็สมัครด้วยอีเมล @psu.ac.th ของคนอื่นแล้วสวมรอยได้
 */
function trustedEmail(t: { email?: string; email_verified?: boolean; firebase?: { sign_in_provider?: string } }) {
  const email = typeof t.email === 'string' ? t.email.trim().toLowerCase() : '';
  if (!email) return undefined;
  if (t.email_verified === true) return email;
  if (t.firebase?.sign_in_provider === 'microsoft.com') return email;
  return undefined;
}

export async function verifyAdminToken(
  req: NextRequest,
  opts?: { requiredPermission?: AdminPermission; allowedRoles?: AdminRole[] }
) {
  const { uid, email, decodedToken, rawToken } = await verifyUserToken(req);
  const hasAdminSdk = isFirebaseAdminConfigured();

  const now = Date.now();
  let adminData: Record<string, any> | undefined;
  const cached = adminCache.get(uid);
  if (cached && cached.expiresAt > now) {
    adminData = cached.data;
  } else if (hasAdminSdk) {
    // หน้าแอดมินยิงหลายคำขอพร้อมกัน → ใช้การอ่าน Firestore ครั้งเดียวร่วมกัน (เดิมอ่านซ้ำทุกคำขอ)
    let pending = adminInflight.get(uid);
    if (!pending) {
      pending = getAdminDb()
        .collection('adminUsers')
        .doc(uid)
        .get()
        .then((doc) => (doc.exists ? doc.data() || {} : null))
        .finally(() => adminInflight.delete(uid));
      adminInflight.set(uid, pending);
    }
    const data = await pending;
    if (!data) {
      throw new ApiAuthError('Authentication failed: User is not an admin', 403);
    }
    adminData = data;
    adminCache.set(uid, { data: adminData, expiresAt: now + ADMIN_CACHE_TTL_MS });
  } else {
    // ใช้ Firestore REST API ทางการด้วย verified Firebase ID Token ของผู้ใช้ (บังคับใช้ Firestore Rules จริง)
    let restDoc: Record<string, unknown> | null = null;
    try {
      restDoc = await fetchFirestoreDocViaRest(getFirebaseProjectId(), 'adminUsers', uid, rawToken);
    } catch (err) {
      console.warn('[apiAuth] Firestore REST admin lookup failed:', err instanceof Error ? err.message : err);
    }

    if (restDoc) {
      adminData = restDoc;
    } else if (decodedToken.isActive === true && typeof decodedToken.role === 'string' && decodedToken.role) {
      // Fallback: Custom Claims ที่ลงลายเซ็น RS256 โดย Firebase Auth
      adminData = {
        role: decodedToken.role,
        department: decodedToken.department || 'science_faculty',
        isActive: true,
        email,
      };
    } else {
      throw new ApiAuthError('Authentication failed: User is not an admin', 403);
    }
    adminCache.set(uid, { data: adminData, expiresAt: now + ADMIN_CACHE_TTL_MS });
  }

  if (adminData?.isActive !== true) {
    adminCache.delete(uid);
    if (hasAdminSdk && decodedToken.isActive === true) {
      getAdminAuth()
        .setCustomUserClaims(uid, { role: null, department: null, isActive: false })
        .catch(() => {});
    }
    throw new ApiAuthError('Authentication failed: Admin account is not active', 403);
  }

  const rawRole = String(adminData.role || decodedToken.role || '');
  const role = (rawRole === 'admin' ? 'department_admin' : rawRole) as AdminRole;
  const department = String(adminData.department || 'science_faculty');
  if (
    hasAdminSdk &&
    (decodedToken.role !== role ||
      decodedToken.department !== department ||
      decodedToken.isActive !== true)
  ) {
    getAdminAuth()
      .setCustomUserClaims(uid, { role, department, isActive: true })
      .catch(() => {});
  }
  // รวมสิทธิ์ย่อยที่ถูกครอบด้วยสิทธิ์หลัก (เช่น manage_activities → checkin_scan) — super_admin ได้ทุกสิทธิ์
  const permissions: AdminPermission[] = Array.from(effectivePermissions(role, adminData.permissions));

  if (opts?.allowedRoles && !opts.allowedRoles.includes(role)) {
    throw new ApiAuthError('Forbidden: insufficient role', 403);
  }

  if (opts?.requiredPermission && !permissions.includes(opts.requiredPermission)) {
    throw new ApiAuthError(`Forbidden: missing permission ${opts.requiredPermission}`, 403);
  }

  return {
    uid,
    email,
    role,
    department: String(adminData.department || 'science_faculty'),
    permissions,
    adminData,
  };
}
