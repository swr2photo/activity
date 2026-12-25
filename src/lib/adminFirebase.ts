// src/lib/adminFirebase.ts

import {
  collection,
  getDocs,
  query,
  where,
  orderBy,
  doc,
  updateDoc,
  addDoc,
  serverTimestamp,
  getDoc,
  limit as qLimit,
  documentId,
  startAfter,
  getCountFromServer,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';

// ✅ ใช้ Absolute Import เพื่อป้องกัน Path Error
import { adminDb as db, adminAuth as auth } from '@/lib/firebaseAdminClient';
import { adminFetchJson } from '@/lib/adminApiClient';
import { subscribeRealtimeChannels } from '@/lib/realtimeClient';
import { RealtimeChannel } from '@/lib/realtimeChannels';
import { saveLastLoginAccount } from '@/lib/lastLoginAccount';
import {
  onAuthStateChanged,
  GoogleAuthProvider,
  OAuthProvider,
  signInWithPopup,
  signOut as fbSignOut,
  type User,
} from 'firebase/auth';

import type {
  AdminDepartment,
  AdminProfile,
  AdminRole,
  AdminPermission,
} from '@/types/admin';
import { ROLE_PERMISSIONS, normalizeDepartment, deptEquals } from '@/types/admin';
import {
  normalizeHeroCoverSettings,
  type HeroCoverSettings,
} from '@/lib/heroCover';
import {
  normalizeLoginProviders,
  type LoginProvidersSettings,
} from '@/lib/loginProviders';
import {
  normalizePsuNetworkAccess,
  type PsuNetworkAccessSettings,
} from '@/lib/psuNetworkAccess';
import {
  normalizeSiteMaintenance,
  type SiteMaintenanceSettings,
} from '@/lib/siteMaintenance';
import dayjs from 'dayjs';

/* =========================
 * Constants & Utils
 * ========================= */
const toDateSafe = (v: any): Date | undefined => {
  if (!v) return undefined;
  if (v?.toDate) return v.toDate();
  if (v instanceof Date) return v;
  if (typeof v === 'number' || typeof v === 'string') {
    const d = new Date(v);
    return isNaN(+d) ? undefined : d;
  }
  return undefined;
};

// ตัด key undefined ออกก่อนส่งเข้า API/Firestore (ป้องกัน Error)
const stripUndefined = (obj: Record<string, any>) => {
  const out: Record<string, any> = {};
  Object.keys(obj).forEach((k) => {
    if (obj[k] !== undefined) out[k] = obj[k];
  });
  return out;
};

// clamp ค่าเปอร์เซ็นต์สำหรับตำแหน่งรูป (0–100)
const clampPercent = (v?: number) =>
  typeof v === 'number' ? Math.max(0, Math.min(100, v)) : undefined;

// สิทธิ์: เฉพาะ super_admin เท่านั้น
export const requireSuperAdmin = (admin?: { role?: AdminRole }) => admin?.role === 'super_admin';

/* =========================
 * Admins (Postgres API /api/admin/admins)
 * ========================= */
function mapApiAdminProfile(data: Record<string, unknown>): AdminProfile {
  const rawRole = String(data.role || 'viewer');
  const role = (rawRole === 'admin' ? 'department_admin' : rawRole) as AdminRole;
  return {
    uid: String(data.uid || ''),
    email: String(data.email ?? ''),
    displayName: String(data.displayName ?? ''),
    firstName: String(data.firstName ?? ''),
    lastName: String(data.lastName ?? ''),
    role,
    department: normalizeDepartment(typeof data.department === 'string' ? data.department : undefined),
    permissions: Array.isArray(data.permissions)
      ? (data.permissions as AdminPermission[])
      : (ROLE_PERMISSIONS[role] ?? []),
    isActive: data.isActive !== false,
    createdAt: toDateSafe(data.createdAt) ?? new Date(),
    updatedAt: toDateSafe(data.updatedAt) ?? new Date(),
    createdBy: typeof data.createdBy === 'string' ? data.createdBy : undefined,
    lastLoginAt: toDateSafe(data.lastLoginAt),
    profileImage: typeof data.profileImage === 'string' ? data.profileImage : undefined,
    profileImagePosX: typeof data.profileImagePosX === 'number' ? clampPercent(data.profileImagePosX) : undefined,
    profileImagePosY: typeof data.profileImagePosY === 'number' ? clampPercent(data.profileImagePosY) : undefined,
  };
}

// ดึงแอดมินทั้งหมด (แผน super_admin ใช้)
export const getAllAdmins = async (): Promise<AdminProfile[]> => {
  const res = await adminFetchJson<{ admins: Record<string, unknown>[] }>(
    '/api/admin/admins?department=all'
  );
  return (res.admins || []).map(mapApiAdminProfile);
};

// ดึงแอดมินตามสังกัด
export const getAdminsByDepartment = async (
  department: AdminDepartment
): Promise<AdminProfile[]> => {
  if (department === 'all') return getAllAdmins();
  const res = await adminFetchJson<{ admins: Record<string, unknown>[] }>(
    `/api/admin/admins?department=${encodeURIComponent(department)}`
  );
  return (res.admins || []).map(mapApiAdminProfile);
};

// ตรวจสอบแอดมินรายบุคคลจาก uid
export const getAdminByUid = async (
  uid: string
): Promise<{ exists: boolean; admin: AdminProfile | null }> => {
  const res = await adminFetchJson<{ exists: boolean; admin: Record<string, unknown> | null }>(
    `/api/admin/admins/${encodeURIComponent(uid)}`
  );
  return {
    exists: Boolean(res.exists),
    admin: res.admin ? mapApiAdminProfile(res.admin) : null,
  };
};

// สร้างแอดมิน (ต้องทราบ uid ของผู้ใช้ใน Auth)
export const createAdminUser = async (
  profile: Omit<AdminProfile, 'createdAt' | 'updatedAt'> & { uid: string }
) => {
  const payload = stripUndefined({
    ...profile,
    permissions: Array.isArray(profile.permissions) ? profile.permissions : [],
    profileImagePosX: clampPercent(profile.profileImagePosX),
    profileImagePosY: clampPercent(profile.profileImagePosY),
  });
  await adminFetchJson('/api/admin/admins', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
};

// แก้ไขแอดมิน
export const updateAdminUser = async (uid: string, data: Partial<AdminProfile>) => {
  const payload: Record<string, unknown> = stripUndefined({
    ...data,
    profileImagePosX: clampPercent(data.profileImagePosX),
    profileImagePosY: clampPercent(data.profileImagePosY),
  });

  if ('permissions' in data) {
    payload.permissions = Array.isArray(data.permissions) ? data.permissions : [];
  }

  // ส่ง null ชัดเจนเพื่อลบรูปโปรไฟล์ (ป้องกัน JSON.stringify ตัดคีย์ undefined ทิ้ง)
  if ('profileImage' in data && (data.profileImage === '' || data.profileImage === undefined)) {
    payload.profileImage = null;
  }
  if ('profileImagePosX' in data && data.profileImagePosX === undefined) {
    payload.profileImagePosX = null;
  }
  if ('profileImagePosY' in data && data.profileImagePosY === undefined) {
    payload.profileImagePosY = null;
  }

  await adminFetchJson(`/api/admin/admins/${encodeURIComponent(uid)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
};

// ลบแอดมิน
export const deleteAdminUser = async (uid: string) => {
  await adminFetchJson(`/api/admin/admins/${encodeURIComponent(uid)}`, {
    method: 'DELETE',
  });
};

/* =========================
 * Activities
 * ========================= */
export type {
  SurveyQuestion,
  SurveyConfig,
  SurveySection,
  SurveyQuestionType,
  SurveyLikertPresentation,
} from './surveyModel';
import type { SurveyConfig } from './surveyModel';

export interface ActivityFile {
  id: string;
  name: string;
  url: string;
  type: 'pdf' | 'image' | 'text' | 'link';
  description?: string;
}

export interface ActivitySession {
  id: string;
  name: string;
  startDateTime?: Date;
  endDateTime?: Date;
  files?: ActivityFile[]; // ไฟล์/เอกสารสำหรับกิจกรรมย่อย
}

export interface Activity {
  id: string;
  activityName: string;
  activityCode: string;
  userCode?: string;
  description?: string;
  bannerUrl?: string;
  bannerAspect?: 'cover' | 'contain';
  bannerColor?: string;
  bannerTintColor?: string;
  bannerTintOpacity?: number;
  location?: string;
  /** ห้อง / จุดจัดกิจกรรมจริง */
  venueRoom?: string;
  startDateTime?: Date;
  endDateTime?: Date;
  checkInRadius?: number;
  maxParticipants?: number;
  currentParticipants?: number;
  isActive: boolean;
  qrUrl?: string;
  department?: AdminDepartment | string;
  createdAt?: Date;
  closeReason?: string;
  stateVersion?: number;
  forceRefresh?: boolean;
  singleUserMode?: boolean;
  requiresUniversityLogin?: boolean;
  dynamicQREnabled?: boolean;
  dynamicToken?: string;
  previousDynamicToken?: string;
  /** จุดลงทะเบียนหน้างานที่แอดมินตั้ง — ใช้ในข้อความเมื่อ QR หมดอายุ */
  onsiteRegistrationPoint?: string;
  dynamicQrBgUrl?: string;
  customCode?: string;
  clicksCount?: number;
  linkEnabled?: boolean;
  linkStartAt?: Date;
  linkEndAt?: Date;
  sessions?: ActivitySession[]; // กิจกรรมย่อย
  surveyConfig?: SurveyConfig;  // แบบประเมิน
  files?: ActivityFile[];       // ไฟล์/เอกสารสำหรับกิจกรรมหลัก
}

export interface ActivityRecord {
  id: string;
  timestamp: Date;
  studentId: string;
  firstName: string;
  lastName: string;
  department: AdminDepartment | string;
  activityCode: string;
  faculty?: string;
  sessionId?: string; // ถ้าเช็คอินแบบเลือก session
  sessionName?: string;
  nameTitle?: string;
  email?: string;
  userId?: string;
  degree?: string;
  userType?: string;
  ipAddress?: string;
  userAgent?: string;
  institutionName?: string;
  location?: { latitude?: number; longitude?: number; accuracy?: number };
  checkedInSessions?: string[];
}

export interface UnivUser {
  uid: string;
  displayName?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  studentId?: string;
  faculty?: string;
  department?: AdminDepartment | string;
  degreeLevel?: string;
  isVerified: boolean;
  isActive: boolean;
  photoURL?: string;
  createdAt?: Date;
  lastLoginAt?: Date;
  loginCount?: number;
}

// ดึงทั้งหมดจากคอลเลกชันหลัก (fallback ไป legacy ถ้าไม่มี)
// ── cache กิจกรรมฝั่งแอดมิน ──────────────────────────────────────────────
// หลายแผง (แดชบอร์ด/รายชื่อ/แบบประเมิน) เรียกชุดเดียวกันซ้ำ ๆ ขณะสลับเมนู
// → เก็บผลไว้ 30 วินาที + รวมคำขอที่ซ้อนกันเป็นคำขอเดียว (in-flight dedupe)
// และล้าง cache ทุกครั้งที่สร้าง/แก้/ลบกิจกรรม
const ACTIVITY_CACHE_TTL_MS = 30_000;
const activityCache = new Map<string, { at: number; promise: Promise<Activity[]> }>();

export const invalidateActivitiesCache = () => activityCache.clear();

const cachedActivities = (key: string, loader: () => Promise<Activity[]>): Promise<Activity[]> => {
  const hit = activityCache.get(key);
  if (hit && Date.now() - hit.at < ACTIVITY_CACHE_TTL_MS) return hit.promise.then((list) => list.slice());
  const promise = loader().catch((err) => {
    activityCache.delete(key);
    throw err;
  });
  activityCache.set(key, { at: Date.now(), promise });
  return promise.then((list) => list.slice());
};

// ── event bus ภายในฝั่ง client เพื่อให้ subscribeActivities อัปเดตทันทีเมื่อสร้าง/แก้/ลบ ──
const activitySubscribers = new Set<() => void>();
export const notifyActivitiesChanged = () => {
  invalidateActivitiesCache();
  activitySubscribers.forEach((fn) => {
    try {
      fn();
    } catch {
      /* ignore */
    }
  });
};

const mapApiActivity = (data: Record<string, any>): Activity => ({
  ...data,
  id: String(data.id),
  activityName: data.activityName ?? '',
  activityCode: data.activityCode ?? '',
  userCode: data.userCode,
  description: data.description,
  bannerUrl: data.bannerUrl,
  bannerAspect: data.bannerAspect || 'cover',
  bannerColor: data.bannerColor,
  bannerTintColor: data.bannerTintColor,
  bannerTintOpacity: data.bannerTintOpacity,
  location: data.location,
  venueRoom: data.venueRoom,
  startDateTime: toDateSafe(data.startDateTime),
  endDateTime: toDateSafe(data.endDateTime),
  checkInRadius: data.checkInRadius ?? 50,
  maxParticipants: data.maxParticipants ?? 0,
  currentParticipants: data.currentParticipants ?? 0,
  isActive: data.isActive ?? true,
  qrUrl: data.qrUrl || data.qrCode || '',
  department: data.department,
  createdAt: toDateSafe(data.createdAt),
  closeReason: data.closeReason,
  stateVersion: data.stateVersion,
  forceRefresh: data.forceRefresh === true,
  singleUserMode: data.singleUserMode === true,
  requiresUniversityLogin: data.requiresUniversityLogin === true,
  dynamicQREnabled: data.dynamicQREnabled === true,
  dynamicToken: data.dynamicToken,
  previousDynamicToken: data.previousDynamicToken,
  onsiteRegistrationPoint: data.onsiteRegistrationPoint || '',
  dynamicQrBgUrl: data.dynamicQrBgUrl ?? data.dynamicQRBgUrl,
  customCode: data.customCode,
  clicksCount: data.clicksCount ?? 0,
  linkEnabled: data.linkEnabled !== false,
  linkStartAt: toDateSafe(data.linkStartAt),
  linkEndAt: toDateSafe(data.linkEndAt),
  sessions: Array.isArray(data.sessions)
    ? data.sessions.map((s: any) => ({
        ...s,
        startDateTime: toDateSafe(s.startDateTime),
        endDateTime: toDateSafe(s.endDateTime),
      }))
    : [],
  surveyConfig: data.surveyConfig,
  files: Array.isArray(data.files) ? data.files : Array.isArray(data.attachedFiles) ? data.attachedFiles : [],
});

export const getAllActivities = (): Promise<Activity[]> => cachedActivities("all", loadAllActivities);

const loadAllActivities = async (): Promise<Activity[]> => {
  const res = await adminFetchJson<{ activities: Record<string, any>[] }>('/api/admin/activities');
  return (res.activities || []).map(mapApiActivity);
};

export const getActivitiesByDepartment = (department: AdminDepartment): Promise<Activity[]> =>
  department === 'all'
    ? getAllActivities()
    : cachedActivities(`dept:${department}`, () => loadActivitiesByDepartment(department));

const loadActivitiesByDepartment = async (department: AdminDepartment): Promise<Activity[]> => {
  const res = await adminFetchJson<{ activities: Record<string, any>[] }>(
    `/api/admin/activities?department=${encodeURIComponent(department)}`
  );
  return (res.activities || []).map(mapApiActivity);
};

export const subscribeActivities = (
  department: AdminDepartment,
  cb: (activities: Activity[]) => void
): () => void => {
  let cancelled = false;
  let dirty = false;
  let debounceTimer: number | null = null;
  let unsubSignal: (() => void) | null = null;
  const load = async (fresh = true) => {
    try {
      const list = !fresh
        ? await getActivitiesByDepartment(department)
        : department === 'all'
          ? await loadAllActivities()
          : await loadActivitiesByDepartment(department);
      if (!cancelled) cb(list);
    } catch (err) {
      console.warn('[subscribeActivities] load failed:', err);
    }
  };
  const scheduleFreshLoad = () => {
    if (cancelled || debounceTimer !== null) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      dirty = true;
      return;
    }
    dirty = false;
    debounceTimer = window.setTimeout(() => {
      debounceTimer = null;
      if (!cancelled) void load();
    }, 600);
  };

  // ครั้งแรกใช้ผลร่วมกับส่วนอื่นที่เพิ่งโหลด (แดชบอร์ด ฯลฯ) — ไม่ยิงคำขอซ้ำตอนเปิดหน้า
  void load(false);
  const listener = () => {
    void load();
  };
  activitySubscribers.add(listener);

  // ฟังสัญญาณเรียลไทม์ผ่าน SSE (/api/realtime, fallback เป็น Firestore บน Vercel)
  if (typeof window !== 'undefined') {
    unsubSignal = subscribeRealtimeChannels([RealtimeChannel.activities], () => {
      scheduleFreshLoad();
    });
  }

  const onVisible = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible' && dirty) {
      scheduleFreshLoad();
    }
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisible);
  }

  // poll สำรองทุก 2 นาที (แทน 20 วินาทีเดิม) เพราะมี event bus + Firestore realtime signal คอยอัปเดตทันทีแล้ว
  const timer =
    typeof window !== 'undefined'
      ? window.setInterval(() => {
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
          void load();
        }, 120_000)
      : null;

  return () => {
    cancelled = true;
    activitySubscribers.delete(listener);
    if (debounceTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(debounceTimer);
    }
    if (timer !== null && typeof window !== 'undefined') {
      window.clearInterval(timer);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisible);
    }
    unsubSignal?.();
  };
};

export type ToggleActivityLiveResult = {
  extendedSchedule: boolean;
};

/** Toggle เปิด/ปิดกิจกรรมบน Neon DB */
export const toggleActivityLive = async (
  activityId: string,
  nextIsActive: boolean,
  _admin: { uid?: string; email?: string } = {},
  opts: { extendIfEnded?: boolean } = {}
): Promise<ToggleActivityLiveResult> => {
  const res = await adminFetchJson<{ extendedSchedule?: boolean }>(
    `/api/admin/activities/${encodeURIComponent(activityId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        isActive: nextIsActive,
        closeReason: nextIsActive ? '' : 'ปิดรับลงทะเบียนแล้ว',
        _extendIfEnded: opts.extendIfEnded === true,
      }),
    }
  );
  notifyActivitiesChanged();
  return { extendedSchedule: Boolean(res.extendedSchedule) };
};

/** เปิดกิจกรรมที่สิ้นสุดแล้วอีกครั้ง (บังคับ isActive + ขยายเวลา 24 ชม.) */
export const reopenEndedActivity = async (
  activityId: string,
  admin: { uid?: string; email?: string } = {}
): Promise<ToggleActivityLiveResult> => {
  return toggleActivityLive(activityId, true, admin, { extendIfEnded: true });
};

// Create/Update/Delete Activities
export type CreateActivityInput = {
  activityName: string;
  activityCode: string;
  userCode?: string;
  description?: string;
  bannerUrl?: string;
  bannerAspect?: 'cover' | 'contain';
  location?: string;
  venueRoom?: string;
  startDateTime?: Date;
  endDateTime?: Date;
  checkInRadius?: number;
  maxParticipants?: number;
  isActive?: boolean;
  qrUrl?: string;
  department?: string;
  forceRefresh?: boolean;
  singleUserMode?: boolean;
  requiresUniversityLogin?: boolean;
  headerTitle?: string;
  bannerColor?: string;
  bannerTintColor?: string;
  bannerTintOpacity?: number;
  latitude?: number;
  longitude?: number;
  scanEnabled?: boolean;
  targetUrl?: string;
  registrationCodeEnabled?: boolean;
  registrationCodePrefix?: string;
  registrationCodeDigits?: number;
  registrationCodeStart?: number;
  registrationCodeTotal?: number;
  registrationCodeNext?: number;
  registrationCodeAssigned?: number;
  dynamicQREnabled?: boolean;
  dynamicToken?: string;
  previousDynamicToken?: string;
  onsiteRegistrationPoint?: string;
};

export type UpdateActivityInput = Partial<CreateActivityInput> & {
  closeReason?: string;
  surveyConfig?: Activity['surveyConfig'];
};

export const createActivity = async (payload: CreateActivityInput) => {
  await adminFetchJson('/api/admin/activities', {
    method: 'POST',
    body: JSON.stringify(stripUndefined(payload as Record<string, any>)),
  });
  notifyActivitiesChanged();
};

export const updateActivity = async (activityId: string, patch: UpdateActivityInput) => {
  await adminFetchJson(`/api/admin/activities/${encodeURIComponent(activityId)}`, {
    method: 'PATCH',
    body: JSON.stringify(stripUndefined(patch as Record<string, any>)),
  });
  notifyActivitiesChanged();
};

/* =========================
 * Activity version history
 * ========================= */
export type ActivityVersionMeta = {
  id: string;
  savedAt?: Date;
  savedBy: string;
  mode: string;
  label?: string;
  stateVersion?: number;
};

export type ActivityVersionDoc = ActivityVersionMeta & {
  snapshot: Record<string, any>;
};

function cloneForVersionSnapshot(data: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(data || {})) {
    if (v === undefined) continue;
    // ไม่เก็บ FieldValue / serverTimestamp objects ที่ยังไม่ resolve
    if (typeof v === 'function') continue;
    out[k] = v;
  }
  return out;
}

/** เก็บ snapshot เอกสารปัจจุบันก่อนแก้ไข (Neon DB) */
export const archiveActivityVersion = async (
  qrDocId: string,
  currentData: Record<string, any>,
  meta: { savedBy: string; mode?: string; label?: string }
) => {
  if (!qrDocId || !currentData) return null;
  const res = await adminFetchJson<{ id: string }>(
    `/api/admin/activities/${encodeURIComponent(qrDocId)}/versions`,
    {
      method: 'POST',
      body: JSON.stringify({
        action: 'archive',
        snapshot: cloneForVersionSnapshot(currentData),
        savedBy: meta.savedBy || 'unknown',
        mode: meta.mode || 'edit',
        label: meta.label || '',
      }),
    }
  );
  return res.id;
};

/** รายการเวอร์ชันล่าสุด (Neon DB) */
export const listActivityVersions = async (qrDocId: string): Promise<ActivityVersionMeta[]> => {
  const res = await adminFetchJson<{ versions: Record<string, any>[] }>(
    `/api/admin/activities/${encodeURIComponent(qrDocId)}/versions`
  );
  return (res.versions || []).map((v) => ({
    id: String(v.id),
    savedAt: toDateSafe(v.savedAt),
    savedBy: String(v.savedBy || ''),
    mode: String(v.mode || 'edit'),
    label: String(v.label || ''),
    stateVersion: v.stateVersion,
  }));
};

export const getActivityVersion = async (
  qrDocId: string,
  versionId: string
): Promise<ActivityVersionDoc | null> => {
  try {
    const res = await adminFetchJson<{ version: Record<string, any> }>(
      `/api/admin/activities/${encodeURIComponent(qrDocId)}/versions?versionId=${encodeURIComponent(versionId)}`
    );
    const v = res.version;
    if (!v) return null;
    return {
      id: String(v.id),
      savedAt: toDateSafe(v.savedAt),
      savedBy: String(v.savedBy || ''),
      mode: String(v.mode || 'edit'),
      label: String(v.label || ''),
      stateVersion: v.stateVersion,
      snapshot: v.snapshot || {},
    };
  } catch {
    return null;
  }
};

export type ActivityVersionDiffRow = {
  key: string;
  label: string;
  versionValue: string;
  currentValue: string;
};

const ACTIVITY_COMPARE_FIELDS: { key: string; label: string }[] = [
  { key: 'activityName', label: 'ชื่อกิจกรรม' },
  { key: 'headerTitle', label: 'หัวข้อส่วนหัว' },
  { key: 'description', label: 'รายละเอียด' },
  { key: 'venueRoom', label: 'ห้อง / จุดจัดกิจกรรม' },
  { key: 'location', label: 'ตำแหน่งบนแผนที่' },
  { key: 'latitude', label: 'ละติจูด' },
  { key: 'longitude', label: 'ลองจิจูด' },
  { key: 'checkInRadius', label: 'รัศมีเช็คอิน (ม.)' },
  { key: 'startDateTime', label: 'วันเริ่ม' },
  { key: 'endDateTime', label: 'วันสิ้นสุด' },
  { key: 'isActive', label: 'สถานะเผยแพร่' },
  { key: 'scanEnabled', label: 'เปิดสแกน' },
  { key: 'requiresUniversityLogin', label: 'ต้องล็อกอินมหาวิทยาลัย' },
  { key: 'singleUserMode', label: 'โหมดผู้ใช้คนเดียว' },
  { key: 'maxParticipants', label: 'จำนวนผู้เข้าร่วมสูงสุด' },
  { key: 'bannerUrl', label: 'URL แบนเนอร์' },
  { key: 'bannerColor', label: 'สีแบนเนอร์' },
  { key: 'bannerTintColor', label: 'สีทับแบนเนอร์' },
  { key: 'bannerTintOpacity', label: 'ความทึบสีทับ' },
  { key: 'registrationCodeEnabled', label: 'ใช้รหัสลงทะเบียน' },
  { key: 'registrationCodePrefix', label: 'คำนำหน้ารหัส' },
  { key: 'registrationCodeDigits', label: 'จำนวนหลักรหัส' },
  { key: 'registrationCodeStart', label: 'รหัสเริ่มต้น' },
  { key: 'registrationCodeTotal', label: 'จำนวนรหัสทั้งหมด' },
  { key: 'dynamicQREnabled', label: 'QR แบบหมุนเวียน' },
  { key: 'onsiteRegistrationPoint', label: 'จุดลงทะเบียนหน้างาน' },
  { key: 'sessions', label: 'รอบกิจกรรม' },
  { key: 'surveyConfig', label: 'แบบประเมิน' },
  { key: 'files', label: 'ไฟล์แนบ' },
];

function normalizeCompareValue(key: string, raw: any): string {
  if (raw === undefined || raw === null || raw === '') return '—';

  if (key === 'isActive') return raw ? 'เผยแพร่แล้ว' : 'ฉบับร่าง';
  if (
    key === 'scanEnabled' ||
    key === 'requiresUniversityLogin' ||
    key === 'singleUserMode' ||
    key === 'registrationCodeEnabled' ||
    key === 'dynamicQREnabled'
  ) {
    return raw ? 'เปิด' : 'ปิด';
  }

  if (key === 'startDateTime' || key === 'endDateTime') {
    const d = toDateSafe(raw);
    return d ? dayjs(d).format('DD/MM/YYYY HH:mm') : '—';
  }

  if (key === 'description') {
    const text = String(raw)
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) return '—';
    return text.length > 160 ? `${text.slice(0, 160)}…` : text;
  }

  if (key === 'sessions') {
    const list = Array.isArray(raw) ? raw : [];
    if (!list.length) return 'ไม่มีรอบ';
    return list
      .map((s: any) => {
        const start = toDateSafe(s?.startDateTime);
        const end = toDateSafe(s?.endDateTime);
        const range =
          start || end
            ? ` (${start ? dayjs(start).format('DD/MM HH:mm') : '?'} – ${end ? dayjs(end).format('DD/MM HH:mm') : '?'})`
            : '';
        return `${s?.name || 'รอบ'}${range}`;
      })
      .join(' · ');
  }

  if (key === 'surveyConfig') {
    const cfg = raw && typeof raw === 'object' ? raw : {};
    if (!cfg.enabled) return 'ปิด';
    const qCount = Array.isArray(cfg.questions) ? cfg.questions.length : 0;
    return `เปิด · ${qCount} คำถาม · เงื่อนไข: ${cfg.sessionEligibility || 'any'}`;
  }

  if (key === 'files') {
    const list = Array.isArray(raw) ? raw : [];
    if (!list.length) return 'ไม่มีไฟล์';
    return list.map((f: any) => f?.name || f?.url || 'ไฟล์').join(', ');
  }

  if (typeof raw === 'boolean') return raw ? 'ใช่' : 'ไม่';
  if (typeof raw === 'number') return String(raw);
  if (typeof raw === 'object') {
    try {
      return JSON.stringify(raw);
    } catch {
      return String(raw);
    }
  }
  return String(raw);
}

/** เปรียบเทียบ snapshot เวอร์ชันกับเอกสารปัจจุบัน (แสดงเฉพาะฟิลด์ที่ต่าง) */
export function diffActivityVersionAgainstCurrent(
  versionSnapshot: Record<string, any>,
  currentData: Record<string, any>
): ActivityVersionDiffRow[] {
  const rows: ActivityVersionDiffRow[] = [];
  for (const { key, label } of ACTIVITY_COMPARE_FIELDS) {
    const versionValue = normalizeCompareValue(key, versionSnapshot?.[key]);
    const currentValue = normalizeCompareValue(key, currentData?.[key]);
    if (versionValue === currentValue) continue;
    rows.push({ key, label, versionValue, currentValue });
  }
  return rows;
}

/** โหลดเวอร์ชัน + เอกสารปัจจุบัน แล้วคืน diff */
export const compareActivityVersionWithCurrent = async (
  qrDocId: string,
  versionId: string
): Promise<{
  version: ActivityVersionDoc;
  current: Record<string, any>;
  diffs: ActivityVersionDiffRow[];
}> => {
  const res = await adminFetchJson<{ version: Record<string, any>; current: Record<string, any> }>(
    `/api/admin/activities/${encodeURIComponent(qrDocId)}/versions?versionId=${encodeURIComponent(versionId)}`
  );
  if (!res.version) throw new Error('VERSION_NOT_FOUND');
  const version: ActivityVersionDoc = {
    id: String(res.version.id),
    savedAt: toDateSafe(res.version.savedAt),
    savedBy: String(res.version.savedBy || ''),
    mode: String(res.version.mode || 'edit'),
    label: String(res.version.label || ''),
    stateVersion: res.version.stateVersion,
    snapshot: res.version.snapshot || {},
  };
  const current = res.current || {};
  return {
    version,
    current,
    diffs: diffActivityVersionAgainstCurrent(version.snapshot || {}, current),
  };
};

/** ย้อนกลับไปเวอร์ชันที่เลือก (Neon DB) */
export const restoreActivityVersion = async (
  qrDocId: string,
  versionId: string,
  _admin: { uid?: string; email?: string } = {}
) => {
  const res = await adminFetchJson<{ activity: Record<string, any> }>(
    `/api/admin/activities/${encodeURIComponent(qrDocId)}/versions`,
    {
      method: 'POST',
      body: JSON.stringify({ action: 'restore', versionId }),
    }
  );
  notifyActivitiesChanged();
  return res.activity;
};

export const deleteActivity = async (activityId: string) => {
  await adminFetchJson(`/api/admin/activities/${encodeURIComponent(activityId)}`, {
    method: 'DELETE',
  });
  notifyActivitiesChanged();
};

/* =========================
 * Activity Records (Neon DB)
 * ========================= */
export const getAllActivityRecords = async (): Promise<ActivityRecord[]> => {
  const res = await adminFetchJson<{ records: Record<string, any>[] }>('/api/admin/records?all=1');
  return (res.records || []).map((data) => ({
    ...data,
    id: String(data.id),
    timestamp: toDateSafe(data.timestamp) ?? new Date(),
    studentId: data.studentId ?? '',
    firstName: data.firstName ?? '',
    lastName: data.lastName ?? '',
    department: data.department ?? '',
    activityCode: data.activityCode ?? '',
    faculty: data.faculty,
  }));
};

export const getActivityRecordsByDepartment = async (
  department: AdminDepartment
): Promise<ActivityRecord[]> => {
  if (department === 'all') return getAllActivityRecords();
  const res = await adminFetchJson<{ records: Record<string, any>[] }>(
    `/api/admin/records?department=${encodeURIComponent(department)}&all=1`
  );
  return (res.records || []).map((data) => ({
    ...data,
    id: String(data.id),
    timestamp: toDateSafe(data.timestamp) ?? new Date(),
    studentId: data.studentId ?? '',
    firstName: data.firstName ?? '',
    lastName: data.lastName ?? '',
    department: data.department ?? '',
    activityCode: data.activityCode ?? '',
    faculty: data.faculty,
  }));
};

export const deleteActivityRecord = async (recordId: string): Promise<void> => {
  await adminFetchJson(`/api/admin/records/${encodeURIComponent(recordId)}`, {
    method: 'DELETE',
  });
  notifyActivitiesChanged();
};

// ปรับจำนวนผู้เข้าร่วมจาก activityCode
export const adjustParticipantsByActivityCode = async (
  activityCode: string,
  delta: number
): Promise<void> => {
  await adminFetchJson(`/api/admin/activities/${encodeURIComponent(activityCode)}`, {
    method: 'PATCH',
    body: JSON.stringify({ participantsDelta: delta }),
  });
  notifyActivitiesChanged();
};

/* =========================
 * Users
 * ========================= */
const mapUnivUser = (d: { id: string; data: () => any }): UnivUser => {
  const data = d.data() as any;
  return {
    uid: d.id,
    displayName: data.displayName,
    firstName: data.firstName,
    lastName: data.lastName,
    email: data.email,
    studentId: data.studentId,
    faculty: data.faculty,
    department: data.department,
    degreeLevel: data.degreeLevel,
    isVerified: data.isVerified ?? true,
    isActive: data.isActive ?? true,
    photoURL: data.photoURL,
    createdAt: toDateSafe(data.createdAt),
    lastLoginAt: toDateSafe(data.lastLoginAt),
    loginCount: typeof data.loginCount === 'number' ? data.loginCount : undefined,
  };
};

/** นักศึกษาเก็บชื่อคณะ/สาขาเป็นภาษาไทย — แมปเข้าสังกัดแอดมิน */
const userBelongsToAdminDept = (u: UnivUser, department: AdminDepartment): boolean => {
  if (department === 'all') return true;
  return (
    deptEquals(u.faculty, department) ||
    deptEquals(String(u.department || ''), department) ||
    normalizeDepartment(u.faculty) === department ||
    normalizeDepartment(String(u.department || '')) === department
  );
};

/** อัปเดตสถานะทั้ง universityUsers และ users (mirror) */
const patchUserStatus = async (uid: string, patch: Record<string, any>) => {
  const cleaned = { ...patch, updatedAt: serverTimestamp() };
  await updateDoc(doc(db, 'universityUsers', uid), cleaned);
  try {
    const mirror = doc(db, 'users', uid);
    const snap = await getDoc(mirror);
    if (snap.exists()) await updateDoc(mirror, cleaned);
  } catch {
    /* best-effort */
  }
};

export const getAllUsers = async (): Promise<UnivUser[]> => {
  const snap = await getDocs(collection(db, 'universityUsers'));
  return snap.docs.map((d) => mapUnivUser(d));
};

/* ── โหลดผู้ใช้แบบแบ่งก้อน (ไม่ดึงทั้งคอลเลกชันในครั้งเดียว) ───────────────
 * เรียงตาม document ID → ใช้ single-field index ที่มีอยู่แล้ว ไม่ต้องสร้าง composite index
 * สังกัด/สถานะของผู้ใช้จับคู่แบบยืดหยุ่น (ชื่อคณะภาษาไทย, ค่าว่าง = ค่าเริ่มต้น)
 * จึงกรองฝั่ง client หลังได้แต่ละก้อนมา
 */
export type UserCursor = QueryDocumentSnapshot<DocumentData> | null;
export type UsersChunk = { users: UnivUser[]; cursor: UserCursor; done: boolean };
export const USERS_CHUNK_SIZE = 150;

export const getUsersChunk = async (cursor: UserCursor, size = USERS_CHUNK_SIZE): Promise<UsersChunk> => {
  const base = collection(db, 'universityUsers');
  const qy = cursor
    ? query(base, orderBy(documentId()), startAfter(cursor), qLimit(size))
    : query(base, orderBy(documentId()), qLimit(size));
  const snap = await getDocs(qy);
  return {
    users: snap.docs.map((d) => mapUnivUser(d)),
    cursor: snap.docs[snap.docs.length - 1] ?? cursor,
    done: snap.docs.length < size,
  };
};

/** จำนวนผู้ใช้ทั้งระบบ (นับฝั่งเซิร์ฟเวอร์ ไม่ดาวน์โหลดเอกสาร) */
export const countAllUsers = async (): Promise<number> =>
  (await getCountFromServer(collection(db, 'universityUsers'))).data().count;

export const filterUsersForDepartment = (users: UnivUser[], department: AdminDepartment): UnivUser[] =>
  department === 'all' ? users : users.filter((u) => userBelongsToAdminDept(u, department));

/**
 * ค้นหาผ่าน index โดยตรง (prefix) — รหัสนักศึกษา / อีเมล / ชื่อ
 * ใช้ range query บนฟิลด์เดียว จึงไม่ต้องมี composite index
 */
export const searchUsersIndexed = async (term: string, max = 20): Promise<UnivUser[]> => {
  const t = term.trim();
  if (t.length < 2) return [];
  const base = collection(db, 'universityUsers');
  const lower = t.toLowerCase();
  const title = lower[0].toUpperCase() + lower.slice(1);
  const variants = Array.from(new Set([t, lower, title]));
  const fields = /^[0-9]+$/.test(t) ? ['studentId'] : t.includes('@') ? ['email'] : ['email', 'firstName', 'lastName', 'studentId'];
  const queries = fields.flatMap((f) =>
    variants.map((v) => getDocs(query(base, where(f, '>=', v), where(f, '<=', `${v}\uf8ff`), qLimit(max))).catch(() => null))
  );
  const snaps = await Promise.all(queries);
  const map = new Map<string, UnivUser>();
  for (const s of snaps) s?.docs.forEach((d) => map.set(d.id, mapUnivUser(d)));
  return Array.from(map.values());
};

export const getPendingUsers = async (): Promise<UnivUser[]> => {
  const all = await getAllUsers();
  return all.filter((u) => u.isVerified === false);
};

export const getUsersByDepartment = async (
  department: AdminDepartment
): Promise<UnivUser[]> => {
  const all = await getAllUsers();
  if (department === 'all') return all;
  return all.filter((u) => userBelongsToAdminDept(u, department));
};

export const getPendingUsersByDepartment = async (
  department: AdminDepartment
): Promise<UnivUser[]> => {
  const users = await getUsersByDepartment(department);
  return users.filter((u) => u.isVerified === false);
};

/* =========================
 * User status
 * ========================= */
export const approveUser = async (uid: string): Promise<void> => {
  await patchUserStatus(uid, { isVerified: true, isActive: true });
};

export const suspendUser = async (uid: string): Promise<void> => {
  await patchUserStatus(uid, { isActive: false });
};

export const activateUser = async (uid: string): Promise<void> => {
  await patchUserStatus(uid, { isActive: true });
};

/* =========================
 * Logging (admin events — Postgres API /api/admin/logs + SSE)
 * ========================= */
export const logAdminEvent = async (
  action: string,
  meta: Record<string, unknown> = {},
  _actor?: { uid?: string; email?: string }
) => {
  void _actor;
  try {
    if (!auth?.currentUser) return;
    await adminFetchJson('/api/admin/logs', {
      method: 'POST',
      body: JSON.stringify({
        action,
        meta,
        ua: typeof navigator !== 'undefined' ? navigator.userAgent : '',
      }),
    });
  } catch (e) {
    console.warn('logAdminEvent failed:', e);
  }
};

/* ===== Logs helper: get + subscribe realtime ===== */
export interface AdminLogEntry {
  id: string;
  action: string;
  meta?: Record<string, unknown>;
  actorUid?: string | null;
  actorEmail?: string | null;
  ua?: string;
  at?: Date;
}

function mapApiLogRow(v: Record<string, unknown>): AdminLogEntry {
  return {
    id: String(v.id || ''),
    action: String(v.action || ''),
    meta: v.meta && typeof v.meta === 'object' ? (v.meta as Record<string, unknown>) : {},
    actorUid: typeof v.actorUid === 'string' ? v.actorUid : null,
    actorEmail: typeof v.actorEmail === 'string' ? v.actorEmail : null,
    ua: String(v.ua || ''),
    at: toDateSafe(v.at),
  };
}

export async function getAdminLogs(max: number = 100): Promise<AdminLogEntry[]> {
  const res = await adminFetchJson<{ logs: Record<string, unknown>[] }>(
    `/api/admin/logs?limit=${encodeURIComponent(String(max))}`
  );
  return (res.logs || []).map(mapApiLogRow);
}

export function subscribeAdminLogs(cb: (rows: AdminLogEntry[]) => void, max: number = 100) {
  let cancelled = false;
  let timer: number | null = null;
  let dirty = false;

  const load = async () => {
    try {
      const rows = await getAdminLogs(max);
      if (!cancelled) cb(rows);
    } catch (err) {
      console.warn('[subscribeAdminLogs] load failed:', err);
    }
  };

  const scheduleLoad = () => {
    if (cancelled || timer !== null) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      dirty = true;
      return;
    }
    dirty = false;
    timer = window.setTimeout(() => {
      timer = null;
      if (!cancelled) void load();
    }, 350);
  };

  void load();

  const unsubSignal =
    typeof window !== 'undefined'
      ? subscribeRealtimeChannels([RealtimeChannel.adminLogs], () => scheduleLoad())
      : () => {};

  const onVisible = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible' && dirty) {
      scheduleLoad();
    }
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisible);
  }

  const poll =
    typeof window !== 'undefined'
      ? window.setInterval(() => {
          if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
            void load();
          }
        }, 120_000)
      : null;

  return () => {
    cancelled = true;
    unsubSignal();
    if (timer !== null && typeof window !== 'undefined') window.clearTimeout(timer);
    if (poll !== null && typeof window !== 'undefined') window.clearInterval(poll);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
  };
}

/* =========================
 * Invites
 * ========================= */
export type InviteStatus = 'pending' | 'accepted' | 'cancelled' | 'expired';

export interface AdminInvite {
  id: string;
  email: string;
  role: AdminRole;
  department: AdminDepartment;
  permissions: AdminPermission[];
  invitedByUid: string;
  invitedByEmail?: string;
  status: InviteStatus;
  token: string;
  createdAt?: Date;
  expiresAt?: Date;
  acceptedAt?: Date;
  acceptedByUid?: string;
}

const genToken = () =>
  Math.random().toString(36).slice(2) + '-' + Date.now().toString(36);

export const createAdminInvite = async (payload: {
  email: string;
  role: AdminRole;
  department: AdminDepartment;
  permissions: AdminPermission[];
  invitedByUid: string;
  invitedByEmail?: string;
}): Promise<string> => {
  const token = genToken();
  const data = {
    ...payload,
    status: 'pending' as InviteStatus,
    token,
    createdAt: serverTimestamp(),
    expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000), // 14 days
  };
  await addDoc(collection(db, 'adminInvites'), data);
  return token;
};

export const getAdminInvitesByDepartment = async (
  dept: AdminDepartment | 'all'
): Promise<AdminInvite[]> => {
  let snap;
  if (dept === 'all') {
    snap = await getDocs(collection(db, 'adminInvites'));
  } else {
    const qy = query(collection(db, 'adminInvites'), where('department', '==', dept));
    snap = await getDocs(qy);
  }
  return snap.docs.map((d) => {
    const v = d.data() as any;
    return {
      id: d.id,
      email: v.email,
      role: v.role,
      department: v.department,
      permissions: (v.permissions || []) as AdminPermission[],
      invitedByUid: v.invitedByUid,
      invitedByEmail: v.invitedByEmail,
      status: (v.status || 'pending') as InviteStatus,
      token: v.token,
      createdAt: toDateSafe(v.createdAt),
      expiresAt: toDateSafe(v.expiresAt),
      acceptedAt: toDateSafe(v.acceptedAt),
      acceptedByUid: v.acceptedByUid,
    } as AdminInvite;
  });
};

export const cancelAdminInvite = async (inviteId: string): Promise<void> => {
  await updateDoc(doc(db, 'adminInvites', inviteId), {
    status: 'cancelled',
    updatedAt: serverTimestamp(),
  });
};

export const acceptAdminInviteByToken = async (
  token: string,
  uid: string
): Promise<AdminInvite | null> => {
  const qy = query(
    collection(db, 'adminInvites'),
    where('token', '==', token),
    where('status', '==', 'pending')
  );
  const snap = await getDocs(qy);
  if (snap.empty) return null;
  const d = snap.docs[0];
  const v = d.data() as any;

  await updateDoc(doc(db, 'adminInvites', d.id), {
    status: 'accepted',
    acceptedAt: serverTimestamp(),
    acceptedByUid: uid,
  });

  return {
    id: d.id,
    email: v.email,
    role: v.role,
    department: v.department,
    permissions: (v.permissions || []) as AdminPermission[],
    invitedByUid: v.invitedByUid,
    invitedByEmail: v.invitedByEmail,
    status: 'accepted',
    token: v.token,
    createdAt: toDateSafe(v.createdAt),
    expiresAt: toDateSafe(v.expiresAt),
    acceptedAt: new Date(),
    acceptedByUid: uid,
  } as AdminInvite;
};

/* =========================
 * Auth helpers
 * ========================= */
// Only adminUsers — legacy `admins` has no Firestore rules and causes 403 for students.
const ADMIN_COLLECTIONS = ['adminUsers'] as const;

type RawAdminDoc = Partial<AdminProfile> & {
  permissions?: string[];
};

const toAdminProfileFrom = (user: User, raw: RawAdminDoc): AdminProfile => ({
  uid: user.uid,
  email: user.email ?? raw.email ?? '',
  displayName: user.displayName ?? raw.displayName ?? '',
  firstName: raw.firstName ?? '',
  lastName: raw.lastName ?? '',
  role: (raw.role as AdminRole) ?? 'viewer',
  department: (raw.department as AdminDepartment) ?? 'all',
  permissions: Array.isArray(raw.permissions)
    ? (raw.permissions as AdminPermission[])
    : (ROLE_PERMISSIONS[(raw.role as AdminRole) ?? 'viewer'] ?? []),
  isActive: raw.isActive ?? true,
  createdAt: raw.createdAt ?? null,
  updatedAt: raw.updatedAt ?? null,
  createdBy: raw.createdBy,
  lastLoginAt: raw.lastLoginAt ?? null,
  profileImage: raw.profileImage,
  profileImagePosX: typeof (raw as any).profileImagePosX === 'number'
    ? clampPercent((raw as any).profileImagePosX)
    : undefined,
  profileImagePosY: typeof (raw as any).profileImagePosY === 'number'
    ? clampPercent((raw as any).profileImagePosY)
    : undefined,
});

async function readAdminDoc(uid: string) {
  for (const col of ADMIN_COLLECTIONS) {
    const ref = doc(db, col, uid);
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) return { ref, data: snap.data() as RawAdminDoc };
    } catch (e: any) {
      const code = e?.code || '';
      if (code === 'permission-denied' || String(e?.message || '').includes('PERMISSION')) {
        continue;
      }
      throw e;
    }
  }
  return { ref: null as any, data: null as RawAdminDoc | null };
}

async function waitForAuthUser(): Promise<User | null> {
  if (auth.currentUser) return auth.currentUser;
  return await new Promise<User | null>((resolve) => {
    const unsub = onAuthStateChanged(auth, (u) => {
      unsub();
      resolve(u);
    });
  });
}

async function fetchAdminMeFromApi(
  user: User,
  forceRefresh = false
): Promise<{ status: 'ok'; admin: AdminProfile } | { status: 'not_admin' } | { status: 'disabled' } | { status: 'error' }> {
  try {
    const token = await user.getIdToken(forceRefresh);
    const res = await fetch('/api/admin/me', {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (res.status === 401 && !forceRefresh) {
      return fetchAdminMeFromApi(user, true);
    }
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      code?: string;
      admin?: Record<string, unknown>;
    };
    if (res.ok && body.ok && body.admin) {
      return { status: 'ok', admin: mapApiAdminProfile(body.admin) };
    }
    if (res.status === 403) {
      if (body.code === 'ADMIN_DISABLED') return { status: 'disabled' };
      return { status: 'not_admin' };
    }
    return { status: 'error' };
  } catch {
    return { status: 'error' };
  }
}

export async function getCurrentAdmin(): Promise<AdminProfile | null> {
  try {
    const user = await waitForAuthUser();
    if (!user) return null;

    const apiRes = await fetchAdminMeFromApi(user);
    if (apiRes.status === 'ok') return apiRes.admin;
    if (apiRes.status === 'disabled') throw new Error('ADMIN_DISABLED');
    if (apiRes.status === 'not_admin') return null;

    // Fallback ไป Firestore เฉพาะเมื่อเรียก API ไม่สำเร็จ (network/5xx)
    const { data } = await readAdminDoc(user.uid);
    if (!data) return null;
    if (data.isActive === false) throw new Error('ADMIN_DISABLED');
    return toAdminProfileFrom(user, data);
  } catch (e: any) {
    if (e?.message === 'ADMIN_DISABLED') throw e;
    const code = e?.code || '';
    if (code === 'permission-denied' || String(e?.message || '').includes('PERMISSION')) {
      return null;
    }
    console.warn('getCurrentAdmin:', e);
    return null;
  }
}

export type AdminSignInProvider = 'google' | 'microsoft';
export type AdminSignInOptions = {
  loginHint?: string;
  fast?: boolean;
};

export async function signInAdmin(
  method: AdminSignInProvider = 'google',
  opts?: AdminSignInOptions
): Promise<AdminProfile> {
  const provider =
    method === 'microsoft'
      ? (() => {
          const p = new OAuthProvider('microsoft.com');
          p.addScope('openid');
          p.addScope('email');
          p.addScope('profile');
          const params: Record<string, string> = {
            tenant: 'psu.ac.th',
            domain_hint: 'psu.ac.th',
          };
          if (opts?.loginHint) params.login_hint = opts.loginHint.trim();
          if (!opts?.fast) params.prompt = 'select_account';
          p.setCustomParameters(params);
          return p;
        })()
      : (() => {
          const p = new GoogleAuthProvider();
          const params: Record<string, string> = {};
          if (opts?.loginHint) params.login_hint = opts.loginHint.trim();
          if (!opts?.fast) params.prompt = 'select_account';
          if (Object.keys(params).length > 0) p.setCustomParameters(params);
          return p;
        })();
  const cred = await signInWithPopup(auth, provider);
  const user = cred.user;

  const idToken = await user.getIdToken(true);
  let profile: AdminProfile | null = null;

  // 1) ตรวจสิทธิ์ผ่าน /api/admin/me (Postgres < 1 ms บนฐาน — ไม่ต้องรอ Firestore client handshake)
  const firstCheck = await fetchAdminMeFromApi(user);
  if (firstCheck.status === 'ok') {
    profile = firstCheck.admin;
  } else if (firstCheck.status === 'disabled') {
    await fbSignOut(auth);
    throw new Error('ADMIN_DISABLED');
  } else if (firstCheck.status === 'not_admin') {
    // ลองรับคำเชิญแอดมินผ่าน Server API
    const claimRes = await fetch('/api/invites/claim', {
      method: 'POST',
      headers: { Authorization: `Bearer ${idToken}` },
    }).catch(() => null);

    if (claimRes?.ok) {
      await user.getIdToken(true);
      const afterClaim = await fetchAdminMeFromApi(user);
      if (afterClaim.status === 'ok') {
        profile = afterClaim.admin;
      } else if (afterClaim.status === 'disabled') {
        await fbSignOut(auth);
        throw new Error('ADMIN_DISABLED');
      }
    } else if (claimRes) {
      const body = await claimRes.json().catch(() => ({}));
      if (body?.error === 'ADMIN_DISABLED') {
        await fbSignOut(auth);
        throw new Error('ADMIN_DISABLED');
      }
    }
  } else {
    // Fallback กรณี /api/admin/me เกิด 5xx/network error → ใช้ Firestore ตรงแบบเดิม
    const { data } = await readAdminDoc(user.uid);
    if (data?.isActive === false) {
      await fbSignOut(auth);
      throw new Error('ADMIN_DISABLED');
    }
    if (data) profile = toAdminProfileFrom(user, data);
  }

  if (!profile) {
    await fbSignOut(auth);
    throw new Error('NOT_ADMIN');
  }
  if (!profile.isActive) {
    await fbSignOut(auth);
    throw new Error('ADMIN_DISABLED');
  }

  // อัปเดต lastLoginAt ในเบื้องหลัง (ไม่บล็อกการเข้าหน้าหลัก)
  void adminFetchJson('/api/admin/me', {
    method: 'PATCH',
    body: JSON.stringify({ touchLastLogin: true }),
  }).catch(() => {});

  saveLastLoginAccount(
    {
      provider: method,
      email: profile.email || user.email || '',
      displayName:
        profile.displayName ||
        [profile.firstName, profile.lastName].filter(Boolean).join(' ').trim() ||
        user.displayName ||
        profile.email,
      photoURL: profile.profileImage || user.photoURL || undefined,
    },
    'admin'
  );
  return profile;
}

export async function signOutAdmin(): Promise<void> {
  await fbSignOut(auth);
}

/* =========================
 * System Settings
 * ========================= */
export interface SystemSettings {
  maintenanceEnabled: boolean;
  maintenanceMessage?: string;
  maintenanceWhitelist?: string[];
  siteMaintenance?: SiteMaintenanceSettings;
  bannerStandardWidth?: number;
  bannerStandardHeight?: number;
  bannerFit?: 'cover' | 'contain';
  heroCover?: HeroCoverSettings;
  loginProviders?: LoginProvidersSettings;
  psuNetworkAccess?: PsuNetworkAccessSettings;
  transcriptSystemEnabled?: boolean;
  /** IP ของแอดมินที่เซิร์ฟเวอร์ตรวจจับได้ล่าสุด (อ่านอย่างเดียว ไม่บันทึกกลับ DB) */
  detectedClientIp?: string;
  updatedAt?: Date;
}

const settingsSubscribers = new Set<(s: SystemSettings) => void>();

function normalizeSystemSettings(d: Record<string, any> = {}, detectedClientIp?: string): SystemSettings {
  const siteMaintenance = normalizeSiteMaintenance(d.siteMaintenance, {
    maintenanceEnabled: d.maintenanceEnabled,
    maintenanceMessage: d.maintenanceMessage,
  });
  return {
    maintenanceEnabled: siteMaintenance.siteClosed.enabled,
    maintenanceMessage: siteMaintenance.siteClosed.message,
    maintenanceWhitelist: Array.isArray(d.maintenanceWhitelist) ? d.maintenanceWhitelist : [],
    siteMaintenance,
    bannerStandardWidth: typeof d.bannerStandardWidth === 'number' ? d.bannerStandardWidth : 1600,
    bannerStandardHeight: typeof d.bannerStandardHeight === 'number' ? d.bannerStandardHeight : 600,
    bannerFit: d.bannerFit === 'contain' ? 'contain' : 'cover',
    heroCover: normalizeHeroCoverSettings(d.heroCover),
    loginProviders: normalizeLoginProviders(d.loginProviders),
    psuNetworkAccess: normalizePsuNetworkAccess(d.psuNetworkAccess),
    transcriptSystemEnabled: d.transcriptSystemEnabled !== false,
    detectedClientIp,
    updatedAt: toDateSafe(d.updatedAt) ?? undefined,
  };
}

export async function getSystemSettings(): Promise<SystemSettings> {
  const res = await adminFetchJson<{ settings: Record<string, any>; clientIp?: string }>('/api/admin/site-settings');
  return normalizeSystemSettings(res.settings || {}, typeof res.clientIp === 'string' ? res.clientIp : undefined);
}

export async function updateSystemSettings(patch: Partial<SystemSettings>): Promise<SystemSettings> {
  const { detectedClientIp: _ignoredClientIp, ...rest } = patch;
  void _ignoredClientIp;
  const cleanPatch: Partial<SystemSettings> = {
    ...rest,
    ...(patch.heroCover !== undefined
      ? { heroCover: normalizeHeroCoverSettings(patch.heroCover) }
      : {}),
    ...(patch.loginProviders !== undefined
      ? { loginProviders: normalizeLoginProviders(patch.loginProviders) }
      : {}),
    ...(patch.psuNetworkAccess !== undefined
      ? { psuNetworkAccess: normalizePsuNetworkAccess(patch.psuNetworkAccess) }
      : {}),
    ...(patch.siteMaintenance !== undefined
      ? { siteMaintenance: normalizeSiteMaintenance(patch.siteMaintenance) }
      : {}),
  };
  const res = await adminFetchJson<{ settings: Record<string, any>; clientIp?: string }>('/api/admin/site-settings', {
    method: 'PUT',
    body: JSON.stringify(stripUndefined(cleanPatch as Record<string, any>)),
  });
  const updated = normalizeSystemSettings(res.settings || {}, typeof res.clientIp === 'string' ? res.clientIp : undefined);
  settingsSubscribers.forEach((cb) => {
    try {
      cb(updated);
    } catch {
      /* ignore */
    }
  });
  return updated;
}

export function subscribeSystemSettings(cb: (s: SystemSettings) => void) {
  let cancelled = false;
  settingsSubscribers.add(cb);
  void getSystemSettings()
    .then((s) => {
      if (!cancelled) cb(s);
    })
    .catch((err) => {
      console.warn('[subscribeSystemSettings] load failed:', err);
    });
  return () => {
    cancelled = true;
    settingsSubscribers.delete(cb);
  };
}
