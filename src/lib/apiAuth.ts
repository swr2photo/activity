import { NextRequest } from 'next/server';
import {
  getAdminAuth,
  getFirebaseProjectId,
  isFirebaseAdminConfigured,
} from './firebaseAdmin';
import {
  fetchFirestoreDocViaRest,
  verifyFirebaseIdTokenPublic,
  type VerifiedFirebaseToken,
} from './firebaseJwtVerify';
import { getAdminUserFast } from './adminStoreServer';
import { isDbConfigured } from './db';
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
  freshUntil: number;
  staleUntil: number;
  data: Record<string, unknown>;
};

// Stale-While-Revalidate cache:
// - 0..60s: คืนทันที (0 ms)
// - 60..300s: คืนค่าเดิมทันทีและรีเฟรชในเบื้องหลัง (ไม่บล็อกคำขอ)
// - เมื่อแก้/ลบ/ปิดสิทธิ์แอดมิน API จะเรียก invalidateAdminCache(uid) เพื่อล้างทันที
const globalForAdminCache = globalThis as typeof globalThis & {
  __activityAdminAuthCache?: Map<string, CachedAdmin>;
  __activityAdminAuthInflight?: Map<string, Promise<Record<string, unknown> | null>>;
};

const adminCache = (globalForAdminCache.__activityAdminAuthCache ??= new Map<string, CachedAdmin>());
const adminInflight = (globalForAdminCache.__activityAdminAuthInflight ??= new Map<
  string,
  Promise<Record<string, unknown> | null>
>());

const ADMIN_FRESH_MS = 60_000;
const ADMIN_STALE_MS = 300_000;

/** ล้างแคชสิทธิ์แอดมินทันที (เรียกหลังสร้าง/แก้ไข/ปิดใช้งาน/ลบแอดมิน) */
export function invalidateAdminCache(uid?: string) {
  if (uid) {
    adminCache.delete(uid);
  } else {
    adminCache.clear();
  }
}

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

async function fetchAdminRecord(
  uid: string,
  opts: { rawToken: string; decodedToken: VerifiedFirebaseToken; email?: string }
): Promise<Record<string, unknown> | null> {
  // 1) อ่านจาก Postgres ก่อน (< 1 ms บนฐาน) พร้อม auto-fallback Firestore เมื่อยังไม่พบ UID
  if (isDbConfigured() || isFirebaseAdminConfigured()) {
    const rec = await getAdminUserFast(uid);
    if (rec) return rec as unknown as Record<string, unknown>;
    if (isFirebaseAdminConfigured()) return null;
  }

  // 2) Fallback เมื่อไม่มีทั้ง DB และ Admin SDK → ใช้ Firestore REST API ด้วย ID token ของผู้ใช้
  let restDoc: Record<string, unknown> | null = null;
  try {
    restDoc = await fetchFirestoreDocViaRest(getFirebaseProjectId(), 'adminUsers', uid, opts.rawToken);
  } catch (err) {
    console.warn('[apiAuth] Firestore REST admin lookup failed:', err instanceof Error ? err.message : err);
  }
  if (restDoc) return restDoc;

  if (
    opts.decodedToken.isActive === true &&
    typeof opts.decodedToken.role === 'string' &&
    opts.decodedToken.role
  ) {
    return {
      role: opts.decodedToken.role,
      department: opts.decodedToken.department || 'science_faculty',
      isActive: true,
      email: opts.email,
    };
  }
  return null;
}

function refreshAdminRecord(
  uid: string,
  opts: { rawToken: string; decodedToken: VerifiedFirebaseToken; email?: string }
): Promise<Record<string, unknown> | null> {
  let pending = adminInflight.get(uid);
  if (!pending) {
    pending = fetchAdminRecord(uid, opts)
      .then((data) => {
        const ts = Date.now();
        if (data && data.isActive === true) {
          adminCache.set(uid, {
            data,
            freshUntil: ts + ADMIN_FRESH_MS,
            staleUntil: ts + ADMIN_STALE_MS,
          });
        } else {
          adminCache.delete(uid);
        }
        return data;
      })
      .finally(() => adminInflight.delete(uid));
    adminInflight.set(uid, pending);
  }
  return pending;
}

export async function verifyAdminToken(
  req: NextRequest,
  opts?: { requiredPermission?: AdminPermission; allowedRoles?: AdminRole[] }
) {
  const { uid, email, decodedToken, rawToken } = await verifyUserToken(req);
  const hasAdminSdk = isFirebaseAdminConfigured();

  const now = Date.now();
  let adminData: Record<string, unknown> | undefined;
  const cached = adminCache.get(uid);
  if (cached && cached.freshUntil > now) {
    adminData = cached.data;
  } else if (cached && cached.staleUntil > now) {
    // SWR: คืนค่าเดิมทันทีและรีเฟรชในเบื้องหลัง (ถ้าสิทธิ์ถูกปิดจะถูกลบจากแคชทันที)
    adminData = cached.data;
    void refreshAdminRecord(uid, { rawToken, decodedToken, email }).catch(() => {});
  } else {
    const data = await refreshAdminRecord(uid, { rawToken, decodedToken, email });
    if (!data) {
      throw new ApiAuthError('Authentication failed: User is not an admin', 403);
    }
    adminData = data;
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
