'use client';

// lib/firebaseAuth.ts
import {
  User,
  OAuthProvider,
  GoogleAuthProvider,
  AuthProvider,
  UserCredential,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  setPersistence,
  browserLocalPersistence,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  getAdditionalUserInfo,
  linkWithCredential,
  type AuthCredential,
  type AuthError,
} from 'firebase/auth';
import React from 'react';
import {
  doc,
  getDoc,
  setDoc,
  collection,
  query,
  where,
  getDocs,
  serverTimestamp,
} from 'firebase/firestore';
import type { DocumentData } from 'firebase/firestore';
import { auth, db } from './firebase';
import { notify } from './notify';
import { SessionManager } from './sessionManager';
import { validateThaiName, validateNameTitle } from '../utils/validation';
import {
  clearRefreshCache,
  isRefreshCacheFresh,
  readRefreshCache,
  RefreshCacheKey,
  RefreshCacheTtl,
  writeRefreshCache,
} from './refreshCache';
import { saveLastLoginAccount } from './lastLoginAccount';

export type SignInOptions = {
  /** ส่งอีเมลไปเป็น login_hint เพื่อให้ Microsoft/Google เข้าสู่ระบบบัญชีเดิมได้เร็วขึ้น */
  loginHint?: string;
  /** true = ข้ามหน้าเลือกบัญชีหากเบราว์เซอร์จำเซสชันบัญชีเดิมไว้อยู่แล้ว */
  fast?: boolean;
};

function rememberUserLogin(
  user: User,
  userData: UniversityUserProfile | null,
  explicitProvider?: AuthProviderId
) {
  const email = (user.email || userData?.email || '').trim().toLowerCase();
  if (!email) return;
  const providerFromUser = user.providerData?.some((p) => p?.providerId === 'microsoft.com')
    ? 'microsoft'
    : user.providerData?.some((p) => p?.providerId === 'google.com')
      ? 'google'
      : undefined;
  const provider: AuthProviderId =
    explicitProvider || userData?.authProvider || providerFromUser || 'microsoft';
  const fullName =
    userData?.username?.trim() ||
    [userData?.nameTitle, userData?.firstName, userData?.lastName].filter(Boolean).join(' ').trim() ||
    userData?.displayName?.trim() ||
    user.displayName?.trim() ||
    email.split('@')[0];

  saveLastLoginAccount(
    {
      provider,
      email,
      displayName: fullName,
      photoURL: user.photoURL || userData?.photoURL || undefined,
      studentId: userData?.studentId || undefined,
    },
    'user'
  );
}

/** ถูกโยนเมื่อกำลังพาไป OAuth แบบ redirect (ไม่ใช่ error จริง) */
export class AuthRedirectPendingError extends Error {
  code = 'auth/redirect-pending';
  constructor() {
    super('กำลังเปลี่ยนไปหน้าเข้าสู่ระบบ...');
    this.name = 'AuthRedirectPendingError';
  }
}

export const isInAppBrowser = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /Line\/|FBAN|FBAV|Instagram|MicroMessenger|Twitter/i.test(ua);
};

function shouldFallbackToRedirect(err: unknown): boolean {
  const code = String((err as { code?: string })?.code || '');
  // ผู้ใช้ปิดหน้าต่างล็อกอินเอง (popup-closed-by-user / cancelled-popup-request) = ยกเลิก
  // → ไม่เปิดหน้าล็อกอินแบบเต็มหน้าซ้ำ ให้ปุ่มกลับมากดได้ทันที
  return (
    code === 'auth/popup-blocked' ||
    code === 'auth/operation-not-supported-in-this-environment' ||
    code === 'auth/web-storage-unsupported'
  );
}

/** หลังหน้าต่างล็อกอินปิดลง รอผลอีกเท่านี้ก่อนถือว่าผู้ใช้ยกเลิก (Firebase เองรอราว 8–10 วินาที) */
const POPUP_CLOSED_GRACE_MS = 2000;
const POPUP_POLL_MS = 300;

function messageText(data: unknown): string {
  if (typeof data === 'string') return data;
  try {
    return JSON.stringify(data) ?? '';
  } catch {
    return '';
  }
}

function isWindowClosed(w: Window | null): boolean {
  try {
    return Boolean(w?.closed);
  } catch {
    return false;
  }
}

class PopupDismissedError extends Error {
  readonly code = 'auth/popup-closed-by-user';
  constructor() {
    super('popup closed by user');
    this.name = 'PopupDismissedError';
  }
}

/**
 * signInWithPopup ที่รู้ตัวเร็วเมื่อผู้ใช้ปิดหน้าต่างล็อกอิน
 * Firebase ตรวจว่าหน้าต่างปิดทุก 2 วิ แล้วรออีก 8 วิ ก่อนแจ้ง popup-closed-by-user → ปุ่มค้าง "กำลังเข้าสู่ระบบ..." ราว 10 วิ
 * ที่นี่จับหน้าต่างที่ Firebase เปิด (ครอบ window.open ชั่วคราวจนได้หน้าต่าง) แล้วเช็กเองทุก 0.3 วิ
 * ยกเลิกเร็วเฉพาะเมื่อ: หน้าต่างปิดแล้ว + ยังไม่มีข้อความจาก authDomain (= ยังไม่มีผลล็อกอินส่งกลับมา) + ผู้ใช้ยังไม่เปลี่ยน
 * ถ้ามีผลส่งกลับมาแล้ว ปล่อยให้ Firebase ทำต่อตามปกติ
 */
function signInWithPopupFast(provider: AuthProvider): Promise<UserCredential> {
  if (typeof window === 'undefined') return signInWithPopup(auth, provider);

  const authOrigin = (() => {
    const domain = auth.app.options.authDomain;
    try {
      return domain ? new URL(`https://${domain}`).origin : null;
    } catch {
      return null;
    }
  })();
  const uidBefore = auth.currentUser?.uid ?? null;
  const originalOpen = window.open;
  let popup: Window | null = null;
  let heardFromAuth = false;
  let settled = false;

  const wrappedOpen = function (...args: Parameters<typeof window.open>) {
    const w = originalOpen.apply(window, args);
    if (!popup && w) popup = w;
    return w;
  } as typeof window.open;
  window.open = wrappedOpen;
  const restoreOpen = () => {
    if (window.open === wrappedOpen) window.open = originalOpen;
  };
  // iframe ของ authDomain ส่งข้อความหลายแบบ (handshake, ผลเช็ก webStorageSupport, authEvent ว่างตอนเริ่ม)
  // นับเฉพาะ authEvent ของ popup จริง (type = signInViaPopup) ว่าเป็น "ผลล็อกอินส่งกลับมาแล้ว"
  const onMessage = (e: MessageEvent) => {
    if (!popup || !authOrigin || e.origin !== authOrigin) return;
    const text = messageText(e.data);
    if (text.includes('authEvent') && text.includes('signInViaPopup')) heardFromAuth = true;
  };
  window.addEventListener('message', onMessage);

  return new Promise<UserCredential>((resolve, reject) => {
    let timer = 0;
    let closedAt = 0;
    const finish = () => {
      settled = true;
      window.clearTimeout(timer);
      restoreOpen();
      window.removeEventListener('message', onMessage);
    };

    signInWithPopup(auth, provider).then(
      (cred) => {
        if (settled) return;
        finish();
        resolve(cred);
      },
      (err) => {
        if (settled) return;
        finish();
        reject(err);
      }
    );

    const poll = () => {
      if (settled) return;
      if (popup) restoreOpen();
      if (isWindowClosed(popup) && !heardFromAuth) {
        if (!closedAt) closedAt = Date.now();
        else if (Date.now() - closedAt >= POPUP_CLOSED_GRACE_MS && (auth.currentUser?.uid ?? null) === uidBefore) {
          finish();
          reject(new PopupDismissedError());
          return;
        }
      }
      timer = window.setTimeout(poll, POPUP_POLL_MS);
    };
    timer = window.setTimeout(poll, POPUP_POLL_MS);
  });
}

async function signInWithPopupOrRedirect(provider: AuthProvider): Promise<UserCredential> {
  await setPersistence(auth, browserLocalPersistence);
  try {
    return await signInWithPopupFast(provider);
  } catch (err) {
    if (!shouldFallbackToRedirect(err)) throw err;
    await signInWithRedirect(auth, provider);
    throw new AuthRedirectPendingError();
  }
}

const PROVIDER_LABEL: Record<'microsoft' | 'google', string> = { microsoft: 'PSU Microsoft', google: 'Google' };

/**
 * อีเมลเดียวกันเคยเข้าสู่ระบบด้วยอีกวิธีแล้ว (Firebase: one account per email)
 * เก็บ credential ของวิธีที่เพิ่งลองไว้ — เมื่อผู้ใช้เข้าสู่ระบบด้วยวิธีเดิมสำเร็จ จะผูกให้อัตโนมัติ (ครั้งหน้าใช้ได้ทั้งสองวิธี)
 */
export class AccountExistsError extends Error {
  readonly code = 'auth/account-exists-with-different-credential';
  readonly email: string | null;
  readonly existingProvider: 'microsoft' | 'google';
  readonly attemptedProvider: 'microsoft' | 'google';
  constructor(email: string | null, attemptedProvider: 'microsoft' | 'google') {
    const existing = attemptedProvider === 'google' ? 'microsoft' : 'google';
    super(`account exists with ${existing}`);
    this.name = 'AccountExistsError';
    this.email = email;
    this.existingProvider = existing;
    this.attemptedProvider = attemptedProvider;
  }
}

let pendingLink: { email: string; credential: AuthCredential } | null = null;

async function signInRememberingConflicts(provider: AuthProvider, kind: 'microsoft' | 'google'): Promise<UserCredential> {
  try {
    return await signInWithPopupOrRedirect(provider);
  } catch (err) {
    const e = err as AuthError;
    if (e?.code !== 'auth/account-exists-with-different-credential') throw err;
    const credential = kind === 'google' ? GoogleAuthProvider.credentialFromError(e) : OAuthProvider.credentialFromError(e);
    const email = typeof e.customData?.email === 'string' ? e.customData.email : null;
    pendingLink = credential && email ? { email: email.toLowerCase(), credential } : null;
    throw new AccountExistsError(email, kind);
  }
}

/** ผูกวิธีเข้าสู่ระบบที่ค้างไว้ (ถ้าอีเมลตรงกัน) — ล้มเหลวก็ไม่กระทบการเข้าสู่ระบบ */
async function linkPendingCredential(user: User): Promise<void> {
  const p = pendingLink;
  if (!p || (user.email || '').toLowerCase() !== p.email) return;
  pendingLink = null;
  try {
    await linkWithCredential(user, p.credential);
  } catch (e) {
    console.warn('[auth] link pending credential skipped:', (e as AuthError)?.code || e);
  }
}

function detectAuthProviderId(cred: UserCredential): AuthProviderId | null {
  const pid = String(cred.providerId || '');
  if (pid === 'google.com') return 'google';
  if (pid === 'microsoft.com') return 'microsoft';
  const fromUser = cred.user.providerData.map((p) => p.providerId);
  if (fromUser.includes('google.com')) return 'google';
  if (fromUser.includes('microsoft.com')) return 'microsoft';
  return null;
}

export type UserType = 'university' | 'external';
export type AuthProviderId = 'microsoft' | 'google';

export interface UniversityUserProfile {
  uid: string;
  email: string;
  displayName: string;
  firstName: string;
  lastName: string;
  /** คำนำหน้าชื่อ เช่น นาย / นางสาว */
  nameTitle?: string;
  studentId: string;
  degreeLevel: string;
  department: string;
  faculty: string;
  username?: string;
  photoURL?: string;
  /** นักศึกษา/บุคลากร ม.อ. หรือบุคคลภายนอก */
  userType?: UserType;
  authProvider?: AuthProviderId;
  /** สถานศึกษา (บุคคลภายนอก) */
  institutionName?: string;
  /** ระดับการศึกษา (บุคคลภายนอก) — อาจซ้ำกับ degreeLevel */
  educationLevel?: string;
  isActive: boolean;
  /** kept for compatibility; no longer used for gating */
  isVerified?: boolean;
  createdAt: any;
  updatedAt: any;
  lastLoginAt: any;
  loginCount: number;
  /** รุ่นจากรายชื่อนักศึกษาใน Neon (student_roster) เช่น 69 */
  rosterCohort?: number | null;
}

type RosterMatch = {
  studentId: string;
  title: string | null;
  firstName: string;
  lastName: string;
  cohort: number | null;
  faculty?: string | null;
  department?: string | null;
};

/**
 * จับคู่กับรายชื่อนักศึกษา (Neon) หลังเข้าสู่ระบบ — ไม่บล็อกการเข้าสู่ระบบ:
 * หมดเวลา 2.5 วินาที / ผิดพลาด / ยังไม่ได้ตั้งค่าฐานข้อมูล → คืน null แล้วทำงานต่อตามปกติ
 */
async function matchRoster(firebaseUser: User): Promise<RosterMatch | null> {
  try {
    const token = await firebaseUser.getIdToken();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2500);
    const res = await fetch('/api/roster/match', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = (await res.json()) as { matched?: boolean; roster?: RosterMatch };
    return json.matched && json.roster ? json.roster : null;
  } catch {
    return null;
  }
}

/** ระดับการศึกษาสำหรับบุคคลภายนอก */
export const EDUCATION_LEVEL_OPTIONS = [
  'มัธยมศึกษาตอนต้น',
  'มัธยมศึกษาตอนปลาย',
  'ประกาศนียบัตรวิชาชีพ (ปวช.)',
  'ประกาศนียบัตรวิชาชีพชั้นสูง (ปวส.)',
  'ปริญญาตรี',
  'ปริญญาโท',
  'ปริญญาเอก',
  'อื่นๆ',
] as const;

export interface AuthState {
  user: User | null;
  userData: UniversityUserProfile | null;
  loading: boolean;
  error: string | null;
}

/** อนุญาตเฉพาะโดเมน PSU */
export const AUTH_ALLOWED_DOMAINS = ['@psu.ac.th'] as const;

export const facultyMap: Record<string, string> = {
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

export const departmentMap: Record<string, Record<string, string>> = {
  '01': {
    '01': 'วิศวกรรมคอมพิวเตอร์',
    '02': 'วิศวกรรมไฟฟ้า',
    '03': 'วิศวกรรมเครื่องกล',
    '04': 'วิศวกรรมโยธา',
    '05': 'วิศวกรรมเคมี',
    '06': 'วิศวกรรมอุตสาหการ',
    '07': 'วิศวกรรมเหมืองแร่และวัสดุ',
    '08': 'วิศวกรรมสิ่งแวดล้อม',
    '09': 'วิศวกรรมชีวการแพทย์',
    '10': 'วิศวกรรมปัญญาประดิษฐ์',
  },
  '02': {
    '01': 'คณิตศาสตร์',
    '02': 'ฟิสิกส์',
    '03': 'เคมี',
    '04': 'ชีววิทยา',
    '05': 'วิทยาการคอมพิวเตอร์',
    '06': 'สถิติ',
    '07': 'วิทยาการคำนวณ',
    '08': 'เทคโนโลยีสารสนเทศและการสื่อสาร',
    '09': 'จุลชีววิทยา',
    '10': 'เทคโนโลยีชีวภาพ',
    '11': 'วัสดุศาสตร์',
    '12': 'วิทยาศาสตร์พอลิเมอร์',
    '13': 'วิทยาศาสตร์และเทคโนโลยีการอาหาร',
    '14': 'เคมี-ชีววิทยาประยุกต์',
    '15': 'เทคโนโลยีสารสนเทศ (ต่อเนื่อง)',
  },
  '03': {
    '01': 'แพทยศาสตรบัณฑิต',
    '02': 'กายภาพบำบัด',
    '03': 'รังสีเทคนิค',
    '04': 'ฉุกเฉินการแพทย์',
  },
  '04': {
    '01': 'ทรัพยากรธรรมชาติและสิ่งแวดล้อม',
    '02': 'สัตวศาสตร์',
    '03': 'วาริชศาสตร์และนวัตกรรมการประมง',
    '04': 'พืชศาสตร์',
  },
  '05': {
    '01': 'การศึกษาปฐมวัย',
    '02': 'วิทยาศาสตรศึกษา',
    '03': 'การประถมศึกษา',
  },
  '06': {
    '01': 'ภาษาไทย',
    '02': 'ภาษาอังกฤษ',
    '03': 'ประวัติศาสตร์',
    '04': 'รัฐศาสตร์',
    '05': 'สังคมวิทยา',
    '06': 'จิตวิทยา',
  },
  '07': {
    '01': 'เศรษฐศาสตร์',
  },
  '08': {
    '01': 'การจัดการ',
    '02': 'การตลาด',
    '03': 'การบัญชี',
    '04': 'การเงินและการลงทุน',
    '05': 'ระบบสารสนเทศทางธุรกิจ',
    '06': 'รัฐประศาสนศาสตร์',
  },
  '09': {
    '01': 'ทัศนศิลป์',
    '02': 'การออกแบบ',
  },
  '10': {
    '01': 'พยาบาลศาสตรบัณฑิต',
  },
  '11': {
    '01': 'เภสัชศาสตรบัณฑิต',
  },
  '12': {
    '01': 'ทันตแพทยศาสตรบัณฑิต',
  },
  '13': {
    '01': 'สัตวแพทยศาสตรบัณฑิต',
  },
  '14': {
    '01': 'นิติศาสตรบัณฑิต',
  },
  '15': {
    '01': 'วิทยาศาสตร์และเทคโนโลยีอาหาร',
    '02': 'เทคโนโลยีการจัดการอุตสาหกรรมเกษตร',
  },
};

/**
 * แมปข้อมูลจากรหัสนักศึกษา ม.อ. (10 หลัก เช่น 6710210317 = ปี 67 + ระดับ 1 ป.ตรี + คณะ 02 วิทยาศาสตร์)
 * หรืออีเมลนักศึกษา เป็น faculty / department / degreeLevel
 */
export const parseStudentInfo = (emailOrStudentId: string) => {
  const studentId = (emailOrStudentId || '').trim().split('@')[0];

  let degreeLevel = 'ไม่ระบุ';
  let faculty = 'ไม่ระบุ';
  let department = 'ไม่ระบุ';

  if (studentId.length >= 8) {
    const yearCode = studentId.substring(0, 2);
    const currentYear = (new Date().getFullYear() + 543) % 100;
    const studentYear = parseInt(yearCode, 10);

    // รูปแบบรหัสนักศึกษา ม.อ. 10 หลัก: YY (0..2) + Degree/Campus (2..3) + Faculty (3..5) + ...
    const isTenDigitPsu =
      studentId.length >= 10 &&
      /^\d+$/.test(studentId) &&
      ['1', '2', '3'].includes(studentId.substring(2, 3)) &&
      Boolean(facultyMap[studentId.substring(3, 5)]);

    const degreeDigit = isTenDigitPsu ? studentId.substring(2, 3) : '';
    const facultyCode = isTenDigitPsu ? studentId.substring(3, 5) : studentId.substring(2, 4);
    // รหัสนักศึกษา ม.อ. 10 หลัก (เช่น 6910210156 = ปี 69 + วิทยาเขต 1 + คณะ 02 + ป.ตรี 1 + ลำดับ 0156)
    // ไม่ได้เก็บรหัสสาขาไว้ในหลักที่ 6-7 — ใช้เฉพาะรหัสแบบเก่า (< 10 หลัก) หรือดึงจาก student_roster แทน
    const deptCode = isTenDigitPsu ? '' : studentId.substring(4, 6);

    if (/^[Mm]/.test(studentId) || degreeDigit === '2') {
      degreeLevel = 'ปริญญาโท';
    } else if (/^[Dd]/.test(studentId) || degreeDigit === '3') {
      degreeLevel = 'ปริญญาเอก';
    } else if (degreeDigit === '1' || (!Number.isNaN(studentYear) && studentYear <= currentYear + 1)) {
      degreeLevel = 'ปริญญาตรี';
    }

    faculty = facultyMap[facultyCode] || 'ไม่ระบุ';
    department = deptCode ? departmentMap[facultyCode]?.[deptCode] || 'ไม่ระบุ' : 'ไม่ระบุ';
  }

  return { studentId, degreeLevel, faculty, department };
};

/** ตรวจโดเมนอีเมลว่าเป็น PSU */
export const isUniversityEmail = (email: string): boolean => {
  return AUTH_ALLOWED_DOMAINS.some((d) => email.toLowerCase().endsWith(d));
};

/** แปลง Firebase Auth error → ข้อความภาษาไทยแบบกลาง (ไม่มี “บัญชีมีอยู่แล้ว…”) */
export const mapAuthError = (err: any): string => {
  if (err instanceof AuthRedirectPendingError || err?.code === 'auth/redirect-pending') {
    return '';
  }
  if (err instanceof AccountExistsError) {
    const existing = PROVIDER_LABEL[err.existingProvider];
    const attempted = PROVIDER_LABEL[err.attemptedProvider];
    return `${err.email ? `อีเมล ${err.email}` : 'อีเมลนี้'} เคยเข้าสู่ระบบด้วย ${existing} — กรุณากด “เข้าสู่ระบบด้วย ${existing}” ครั้งนี้ แล้วระบบจะเชื่อม ${attempted} ให้ใช้ได้ทั้งสองแบบ`;
  }
  const code = String(err?.code || '');
  const rawMsg = String(err?.message || '');

  switch (code) {
    case 'auth/account-exists-with-different-credential':
      return 'อีเมลนี้เคยเข้าสู่ระบบด้วยวิธีอื่นแล้ว กรุณาใช้วิธีเดิม (Microsoft หรือ Google) ที่ผูกกับบัญชีนี้';
    case 'auth/popup-closed-by-user':
      return 'การเข้าสู่ระบบถูกยกเลิก กรุณาลองใหม่อีกครั้ง';
    case 'auth/popup-blocked':
      return 'เบราว์เซอร์บล็อกหน้าต่างล็อกอิน — ระบบจะลองเปิดแบบเต็มหน้าต่าง หากยังไม่ได้ ให้เปิดใน Chrome/Safari';
    case 'auth/unauthorized-domain':
      return 'โดเมนเว็บนี้ยังไม่ได้รับอนุญาตใน Firebase Auth (ต้องเพิ่ม event.psuscc.club ใน Authorized domains) — กรุณาติดต่อผู้ดูแลระบบ';
    case 'auth/operation-not-allowed':
      return 'ยังไม่ได้เปิดใช้การเข้าสู่ระบบด้วย Google ใน Firebase Console — กรุณาติดต่อผู้ดูแลระบบ';
    case 'auth/network-request-failed':
      return 'มีปัญหาการเชื่อมต่ออินเทอร์เน็ต กรุณาลองใหม่';
    case 'auth/too-many-requests':
      return 'พยายามเข้าสู่ระบบบ่อยเกินไป กรุณารอสักครู่';
    default:
      if (rawMsg.toLowerCase().includes('popup')) {
        return 'ไม่สามารถเปิดหน้าต่างล็อกอินได้ กรุณาอนุญาต Popup หรือลองใหม่ใน Chrome/Safari';
      }
      return `เกิดข้อผิดพลาด: ${rawMsg || code}`;
  }
};

const splitDisplayName = (displayName: string) => {
  let firstName = 'ไม่ระบุ';
  let lastName = 'ไม่ระบุ';
  const thaiMatch = displayName.match(/\(([\u0E00-\u0E7F\s]+)\)/);
  if (thaiMatch?.[1]) {
    const nameParts = thaiMatch[1].trim().split(/\s+/);
    firstName = nameParts[0] || 'ไม่ระบุ';
    lastName = nameParts.slice(1).join(' ') || 'ไม่ระบุ';
  } else {
    const nameParts = displayName.trim().split(/\s+/).filter(Boolean);
    firstName = nameParts[0] || 'ไม่ระบุ';
    lastName = nameParts.slice(1).join(' ') || 'ไม่ระบุ';
  }
  return { firstName, lastName };
};

/** studentId คงที่สำหรับบุคคลภายนอก (ให้ผ่าน activityRecords rules) */
export const makeExternalStudentId = (uid: string) =>
  `EXT-${uid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 16)}`;

export const isExternalUser = (profile?: UniversityUserProfile | null): boolean =>
  profile?.userType === 'external';

/** โปรไฟล์ครบพอสำหรับลงทะเบียนหรือยัง */
export const isProfileComplete = (profile?: UniversityUserProfile | null): boolean => {
  if (!profile) return false;
  const hasName =
    !!profile.nameTitle?.trim() &&
    !!profile.firstName?.trim() &&
    profile.firstName !== 'ไม่ระบุ' &&
    !!profile.lastName?.trim() &&
    profile.lastName !== 'ไม่ระบุ';
  if (!hasName) return false;
  if (
    !validateNameTitle(profile.nameTitle!) ||
    !validateThaiName(profile.firstName) ||
    !validateThaiName(profile.lastName)
  ) {
    return false;
  }
  if (profile.userType === 'external') {
    return !!(profile.institutionName?.trim() && (profile.educationLevel || profile.degreeLevel)?.trim());
  }
  return true;
};

/** Firestore ไม่รับค่า undefined — ตัดช่องที่ไม่มีค่าออกก่อนบันทึก (null / '' / 0 ยังเก็บตามเดิม) */
const withoutUndefined = <T extends object>(obj: T): T =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T;

async function upsertUserAfterSignIn(
  firebaseUser: User,
  authProvider: AuthProviderId,
  opts: { requireUniversityEmail: boolean }
): Promise<UniversityUserProfile> {
  if (!firebaseUser.email) {
    await firebaseSignOut(auth);
    throw new Error('ไม่พบอีเมลจากบัญชีที่เข้าสู่ระบบ');
  }

  const email = firebaseUser.email;
  const isUni = isUniversityEmail(email);

  if (opts.requireUniversityEmail && !isUni) {
    await firebaseSignOut(auth);
    throw new Error('กรุณาใช้บัญชีของมหาวิทยาลัยเท่านั้น (@psu.ac.th)');
  }

  const userType: UserType = isUni ? 'university' : 'external';
  const displayName = firebaseUser.displayName || '';
  const { firstName, lastName } = splitDisplayName(displayName);

  let studentId = '';
  let degreeLevel = 'ไม่ระบุ';
  let department = 'ไม่ระบุ';
  let faculty = 'ไม่ระบุ';

  if (userType === 'university') {
    const parsed = parseStudentInfo(email);
    studentId = parsed.studentId;
    degreeLevel = parsed.degreeLevel;
    department = parsed.department;
    faculty = parsed.faculty;
  } else {
    studentId = makeExternalStudentId(firebaseUser.uid);
  }

  const userDocRef = doc(db, 'universityUsers', firebaseUser.uid);
  // อ่านโปรไฟล์เดิม + จับคู่รายชื่อนักศึกษาพร้อมกัน (ไม่เพิ่มเวลาเข้าสู่ระบบ)
  const [existing, roster] = await Promise.all([
    getDoc(userDocRef),
    userType === 'university' ? matchRoster(firebaseUser) : Promise.resolve(null),
  ]);
  const rosterTitle = roster?.title && validateNameTitle(roster.title) ? roster.title : undefined;
  const rosterFaculty = roster?.faculty?.trim() || '';
  const rosterDept = roster?.department?.trim() || '';
  const rosterFields = roster
    ? { rosterCohort: roster.cohort }
    : {};

  let userData: UniversityUserProfile;
  if (existing.exists()) {
    const prev = existing.data() as UniversityUserProfile;

    if (prev.isActive === false) {
      await firebaseSignOut(auth);
      throw new Error('บัญชีของคุณถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบ');
    }

    const healedFaculty =
      prev.faculty && prev.faculty !== 'ไม่ระบุ' ? prev.faculty : rosterFaculty || faculty;
    const healedDegree =
      prev.degreeLevel && prev.degreeLevel !== 'ไม่ระบุ' ? prev.degreeLevel : degreeLevel;
    const prevDept = String(prev.department || '').trim();
    const shouldHealDeptFromRoster =
      Boolean(rosterDept) &&
      !(prev as UniversityUserProfile & { departmentUserEdited?: boolean }).departmentUserEdited &&
      (!prevDept ||
        prevDept === 'ไม่ระบุ' ||
        prevDept === 'เทคโนโลยีชีวภาพ' ||
        prevDept === 'วัสดุศาสตร์');
    const healedDept = shouldHealDeptFromRoster
      ? rosterDept
      : prevDept && prevDept !== 'ไม่ระบุ'
        ? prevDept
        : rosterDept || department;

    userData = {
      ...prev,
      displayName: firebaseUser.displayName || prev.displayName,
      photoURL: firebaseUser.photoURL || prev.photoURL,
      userType: prev.userType || userType,
      authProvider,
      // เติม studentId / faculty / degreeLevel ที่เคยเป็น 'ไม่ระบุ' จากรหัสนักศึกษาอัตโนมัติ
      studentId: prev.studentId || studentId,
      faculty: healedFaculty,
      degreeLevel: healedDegree,
      department: healedDept,
      // เติมชื่อจากรายชื่อนักศึกษาเฉพาะช่องที่ยังว่าง (ไม่ทับที่ผู้ใช้แก้เอง)
      // (ชื่อจากบัญชี Microsoft มักเป็นภาษาอังกฤษ ซึ่งไม่ผ่านเงื่อนไขชื่อภาษาไทยของโปรไฟล์)
      nameTitle: prev.nameTitle && validateNameTitle(prev.nameTitle) ? prev.nameTitle : rosterTitle || prev.nameTitle,
      firstName: validateThaiName(prev.firstName || '') ? prev.firstName : roster?.firstName || prev.firstName,
      lastName: validateThaiName(prev.lastName || '') ? prev.lastName : roster?.lastName || prev.lastName,
      ...rosterFields,
      updatedAt: serverTimestamp(),
      lastLoginAt: serverTimestamp(),
      loginCount: (prev.loginCount || 0) + 1,
      isVerified: true,
    };
    await setDoc(userDocRef, withoutUndefined(userData), { merge: true });
  } else {
    userData = {
      uid: firebaseUser.uid,
      email,
      displayName,
      // นักศึกษาที่อยู่ในรายชื่อ → ใช้ชื่อ-นามสกุลภาษาไทยจากทะเบียนแทนชื่อจากบัญชี Microsoft
      firstName: roster?.firstName || firstName,
      lastName: roster?.lastName || lastName,
      ...(rosterTitle ? { nameTitle: rosterTitle } : {}),
      ...rosterFields,
      studentId,
      degreeLevel,
      department: rosterDept || department,
      faculty: rosterFaculty || faculty,
      userType,
      authProvider,
      ...(userType === 'external' ? { institutionName: '', educationLevel: '' } : {}),
      photoURL: firebaseUser.photoURL || '',
      isActive: true,
      isVerified: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastLoginAt: serverTimestamp(),
      loginCount: 1,
    };
    await setDoc(userDocRef, withoutUndefined(userData) as DocumentData);
  }

  return userData;
}

/** ล็อกอินด้วย Microsoft + บันทึก/อัปเดตโปรไฟล์ (เฉพาะ @psu.ac.th) */
export const signInWithMicrosoft = async (
  opts?: SignInOptions
): Promise<{
  user: User;
  userData: UniversityUserProfile;
}> => {
  if (isInAppBrowser()) {
    throw new Error(
      'เบราว์เซอร์ในแอป (LINE/FB/IG) อาจทำให้เข้าสู่ระบบล้มเหลว กรุณาเปิดลิงก์นี้ใน Chrome/Safari แล้วลองใหม่'
    );
  }

  const provider = new OAuthProvider('microsoft.com');
  provider.addScope('openid');
  provider.addScope('email');
  provider.addScope('profile');
  const params: Record<string, string> = {
    tenant: 'psu.ac.th',
    domain_hint: 'psu.ac.th',
  };
  if (opts?.loginHint) {
    params.login_hint = opts.loginHint.trim();
  }
  if (!opts?.fast) {
    params.prompt = 'select_account';
  }
  provider.setCustomParameters(params);

  const result = await signInRememberingConflicts(provider, 'microsoft');
  try {
    getAdditionalUserInfo(result);
  } catch {
    /* noop */
  }
  await linkPendingCredential(result.user);

  const userData = await upsertUserAfterSignIn(result.user, 'microsoft', {
    requireUniversityEmail: true,
  });
  rememberUserLogin(result.user, userData, 'microsoft');
  await SessionManager.ensureSession(result.user.uid, result.user.email || '');
  return { user: result.user, userData };
};

/**
 * ล็อกอินด้วย Google
 * - @psu.ac.th → ถือเป็นผู้ใช้มหาวิทยาลัย
 * - อื่นๆ → บุคคลภายนอก ต้องกรอกสถานศึกษา/ระดับการศึกษา
 * - ถ้า popup ใช้ไม่ได้ → เปลี่ยนเป็น redirect อัตโนมัติ
 */
export const signInWithGoogle = async (
  opts?: SignInOptions
): Promise<{
  user: User;
  userData: UniversityUserProfile;
}> => {
  if (isInAppBrowser()) {
    throw new Error(
      'เบราว์เซอร์ในแอป (LINE/FB/IG) อาจทำให้เข้าสู่ระบบล้มเหลว กรุณาเปิดลิงก์นี้ใน Chrome/Safari แล้วลองใหม่'
    );
  }

  const provider = new GoogleAuthProvider();
  provider.addScope('email');
  provider.addScope('profile');
  const params: Record<string, string> = {};
  if (opts?.loginHint) {
    params.login_hint = opts.loginHint.trim();
  }
  if (!opts?.fast) {
    params.prompt = 'select_account';
  }
  if (Object.keys(params).length > 0) {
    provider.setCustomParameters(params);
  }

  const result = await signInRememberingConflicts(provider, 'google');
  try {
    getAdditionalUserInfo(result);
  } catch {
    /* noop */
  }
  await linkPendingCredential(result.user);

  const userData = await upsertUserAfterSignIn(result.user, 'google', {
    requireUniversityEmail: false,
  });
  rememberUserLogin(result.user, userData, 'google');
  await SessionManager.ensureSession(result.user.uid, result.user.email || '');
  return { user: result.user, userData };
};

/**
 * รับผลลัพธ์หลัง redirect กลับมา (singleton — เรียกกี่ครั้งก็ได้ ผลเดียวกัน)
 * รองรับทั้ง Google และ Microsoft
 */
let redirectResultPromise: Promise<{
  user: User;
  userData: UniversityUserProfile;
  provider: AuthProviderId;
} | null> | null = null;

export const consumeAuthRedirectResult = async (): Promise<{
  user: User;
  userData: UniversityUserProfile;
  provider: AuthProviderId;
} | null> => {
  if (!redirectResultPromise) {
    redirectResultPromise = (async () => {
      await setPersistence(auth, browserLocalPersistence);
      let result: UserCredential | null;
      try {
        result = await getRedirectResult(auth);
      } catch (err) {
        const e = err as AuthError;
        if (e?.code !== 'auth/account-exists-with-different-credential') throw err;
        const pid = (e.customData as { _tokenResponse?: { providerId?: string } } | undefined)?._tokenResponse?.providerId;
        const kind = pid === 'google.com' ? 'google' : pid === 'microsoft.com' ? 'microsoft' : null;
        if (!kind) throw err;
        const credential = kind === 'google' ? GoogleAuthProvider.credentialFromError(e) : OAuthProvider.credentialFromError(e);
        const email = typeof e.customData?.email === 'string' ? e.customData.email : null;
        pendingLink = credential && email ? { email: email.toLowerCase(), credential } : null;
        throw new AccountExistsError(email, kind);
      }
      if (!result?.user) return null;
      await linkPendingCredential(result.user);

      try {
        getAdditionalUserInfo(result);
      } catch {
        /* noop */
      }

      const provider = detectAuthProviderId(result);
      if (!provider) {
        await firebaseSignOut(auth);
        throw new Error('ไม่รองรับผู้ให้บริการเข้าสู่ระบบนี้');
      }

      const userData = await upsertUserAfterSignIn(result.user, provider, {
        requireUniversityEmail: provider === 'microsoft',
      });
      rememberUserLogin(result.user, userData, provider);
      await SessionManager.ensureSession(result.user.uid, result.user.email || '');
      return { user: result.user, userData, provider };
    })();
  }
  return redirectResultPromise;
};

/**
 * แสดงข้อผิดพลาดการเข้าสู่ระบบในแถบแจ้งเตือน — ใช้กับปุ่มเข้าสู่ระบบที่ไม่มีที่แสดงข้อความเอง
 * (กันกรณี error หลุดเป็น "Uncaught (in promise)" แล้วผู้ใช้ไม่รู้ว่าเกิดอะไรขึ้น)
 */
export function notifyAuthError(e: unknown): void {
  const code = String((e as { code?: string })?.code || '');
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return;
  const msg = mapAuthError(e) || (e as Error)?.message;
  if (!msg) return;
  const conflict = e instanceof AccountExistsError;
  notify({
    title: conflict ? 'ใช้วิธีเข้าสู่ระบบเดิมของบัญชีนี้' : 'เข้าสู่ระบบไม่สำเร็จ',
    description: msg,
    variant: conflict ? 'warning' : 'error',
    duration: conflict ? 15000 : undefined,
    dedupeKey: 'auth-error',
  });
}

/** ออกจากระบบ */
export const signOutUser = async (): Promise<void> => {
  await firebaseSignOut(auth);
};

/** ดึงโปรไฟล์ผู้ใช้ (พร้อมซ่อม faculty / degreeLevel จากรหัสนักศึกษาอัตโนมัติหากเคยถูกบันทึกเป็น 'ไม่ระบุ') */
export const getUserProfile = async (uid: string): Promise<UniversityUserProfile | null> => {
  const ref = doc(db, 'universityUsers', uid);
  const snap = await getDoc(ref);
  if (!snap.exists()) return null;
  const data = snap.data() as UniversityUserProfile;
  if (
    data.userType !== 'external' &&
    (!data.faculty || data.faculty === 'ไม่ระบุ' || !data.degreeLevel || data.degreeLevel === 'ไม่ระบุ')
  ) {
    const parsed = parseStudentInfo(data.studentId || data.email || '');
    const patch: Record<string, string> = {};
    if ((!data.faculty || data.faculty === 'ไม่ระบุ') && parsed.faculty !== 'ไม่ระบุ') {
      data.faculty = parsed.faculty;
      patch.faculty = parsed.faculty;
    }
    if ((!data.degreeLevel || data.degreeLevel === 'ไม่ระบุ') && parsed.degreeLevel !== 'ไม่ระบุ') {
      data.degreeLevel = parsed.degreeLevel;
      patch.degreeLevel = parsed.degreeLevel;
    }
    if ((!data.department || data.department === 'ไม่ระบุ') && parsed.department !== 'ไม่ระบุ') {
      data.department = parsed.department;
      patch.department = parsed.department;
    }
    if (Object.keys(patch).length > 0) {
      void setDoc(ref, { ...patch, updatedAt: serverTimestamp() }, { merge: true }).catch(() => {});
    }
  }
  return data;
};

/** อัปเดตโปรไฟล์ */
export const updateUserProfile = async (
  uid: string,
  updates: Partial<UniversityUserProfile>
): Promise<void> => {
  const ref = doc(db, 'universityUsers', uid);
  const deptTouched =
    typeof updates.department === 'string' &&
    updates.department.trim().length > 0 &&
    updates.department.trim() !== 'ไม่ระบุ';
  await setDoc(
    ref,
    {
      ...updates,
      ...(deptTouched ? { departmentUserEdited: true } : {}),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
};

/** เช็กสถานะผู้ใช้ (ไม่มี pending/verify gate แล้ว) */
export const checkUserStatus = async (uid: string): Promise<{
  isActive: boolean;
  isVerified: boolean;
  canRegister: boolean;
}> => {
  const userData = await getUserProfile(uid);
  if (!userData) {
    return { isActive: false, isVerified: true, canRegister: false };
  }
  return {
    isActive: userData.isActive,
    isVerified: true,
    canRegister: userData.isActive,
  };
};

/** ค้นหาผู้ใช้ด้วยรหัสนักศึกษา */
export const findUserByStudentId = async (
  studentId: string
): Promise<UniversityUserProfile | null> => {
  const qy = query(collection(db, 'universityUsers'), where('studentId', '==', studentId));
  const snap = await getDocs(qy);
  return !snap.empty ? (snap.docs[0].data() as UniversityUserProfile) : null;
};

/** Hook จัดการ auth state */
type AuthShellCache = {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  userData: UniversityUserProfile | null;
};

function healProfileInMemory(data: UniversityUserProfile | null): UniversityUserProfile | null {
  if (!data || data.userType === 'external') return data;
  if (
    !data.faculty ||
    data.faculty === 'ไม่ระบุ' ||
    !data.degreeLevel ||
    data.degreeLevel === 'ไม่ระบุ'
  ) {
    const parsed = parseStudentInfo(data.studentId || data.email || '');
    return {
      ...data,
      faculty: !data.faculty || data.faculty === 'ไม่ระบุ' ? parsed.faculty : data.faculty,
      degreeLevel:
        !data.degreeLevel || data.degreeLevel === 'ไม่ระบุ' ? parsed.degreeLevel : data.degreeLevel,
      department:
        !data.department || data.department === 'ไม่ระบุ' ? parsed.department : data.department,
    };
  }
  return data;
}

function readAuthShell(): AuthShellCache | null {
  const raw = readRefreshCache<AuthShellCache>(RefreshCacheKey.auth)?.data ?? null;
  if (!raw) return null;
  return {
    ...raw,
    userData: healProfileInMemory(raw.userData),
  };
}

function writeAuthShell(user: User, userData: UniversityUserProfile | null) {
  writeRefreshCache<AuthShellCache>(RefreshCacheKey.auth, {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    photoURL: user.photoURL,
    userData,
  });
}

/** เชลล์พอให้ Navbar/เมนูแสดงได้ทันทีตอนรีเฟรช — ยังไม่ใช่ Firebase User เต็ม */
function shellAsUser(shell: AuthShellCache): User {
  return {
    uid: shell.uid,
    email: shell.email,
    displayName: shell.displayName,
    photoURL: shell.photoURL,
  } as User;
}

function initialAuthState(): AuthState {
  // SSR / hydrate ต้องค่าคงที่ — อ่าน cache ใน useLayoutEffect แทน
  return { user: null, userData: null, loading: true, error: null };
}

/**
 * Shared singleton auth store (แทนการสร้าง onAuthStateChanged ซ้ำในทุก component)
 * - ลด Firestore reads ซ้ำระหว่าง Navbar + /register + /my-history
 * - เมื่อแก้ไขโปรไฟล์จากจุดใดจุดหนึ่ง ทุก component จะได้ userData ใหม่พร้อมกันทันที
 * - ไม่ต้องวาง Provider ใน layout.tsx เพื่อไม่ให้ดึง Firebase SDK เข้าหน้าสาธารณะ
 */
type AuthListener = (state: AuthState) => void;

const authStore = {
  state: initialAuthState(),
  listeners: new Set<AuthListener>(),
  initialized: false,
  ensuredSessionUid: null as string | null,
  redirectConsumed: false,
};

function emitAuthState(next: AuthState) {
  authStore.state = next;
  authStore.listeners.forEach((fn) => fn(next));
}

function patchAuthState(updater: (prev: AuthState) => AuthState) {
  emitAuthState(updater(authStore.state));
}

function ensureAuthStoreStarted() {
  if (authStore.initialized || typeof window === 'undefined' || !auth) return;
  authStore.initialized = true;

  onAuthStateChanged(auth, async (firebaseUser) => {
    try {
      if (firebaseUser) {
        const cached = readAuthShell();
        const cacheFresh =
          cached?.uid === firebaseUser.uid &&
          isRefreshCacheFresh(RefreshCacheKey.auth, RefreshCacheTtl.auth);

        const shouldEnsureSession = authStore.ensuredSessionUid !== firebaseUser.uid;
        if (shouldEnsureSession) {
          authStore.ensuredSessionUid = firebaseUser.uid;
          void SessionManager.ensureSession(firebaseUser.uid, firebaseUser.email || '');
        }

        const maybeHealFromRoster = (u: User, profile: UniversityUserProfile | null) => {
          if (!profile || profile.userType === 'external' || !u.email || !isUniversityEmail(u.email)) return;
          const dept = String(profile.department || '').trim();
          const edited = Boolean((profile as UniversityUserProfile & { departmentUserEdited?: boolean }).departmentUserEdited);
          if (edited) return;
          if (dept && dept !== 'ไม่ระบุ' && dept !== 'เทคโนโลยีชีวภาพ' && dept !== 'วัสดุศาสตร์') return;
          void matchRoster(u).then((roster) => {
            if (!roster?.department && !roster?.faculty) return;
            const patch: Partial<UniversityUserProfile> = {};
            if (roster.department && roster.department !== dept) patch.department = roster.department;
            if (roster.faculty && (!profile.faculty || profile.faculty === 'ไม่ระบุ')) patch.faculty = roster.faculty;
            if (Object.keys(patch).length === 0) return;
            const nextProfile: UniversityUserProfile = { ...profile, ...patch };
            void setDoc(doc(db, 'universityUsers', u.uid), { ...patch, updatedAt: serverTimestamp() }, { merge: true }).catch(() => {});
            writeAuthShell(u, nextProfile);
            patchAuthState((prev) =>
              prev.user?.uid === u.uid ? { ...prev, userData: nextProfile } : prev
            );
          });
        };

        if (cacheFresh && cached.userData) {
          writeAuthShell(firebaseUser, cached.userData);
          rememberUserLogin(firebaseUser, cached.userData);
          emitAuthState({
            user: firebaseUser,
            userData: cached.userData,
            loading: false,
            error: null,
          });
          maybeHealFromRoster(firebaseUser, cached.userData);
          return;
        }

        let userData = await getUserProfile(firebaseUser.uid);
        if (!userData) {
          await new Promise((r) => setTimeout(r, 400));
          userData = await getUserProfile(firebaseUser.uid);
        }
        writeAuthShell(firebaseUser, userData);
        rememberUserLogin(firebaseUser, userData);
        emitAuthState({ user: firebaseUser, userData, loading: false, error: null });
        maybeHealFromRoster(firebaseUser, userData);
      } else {
        authStore.ensuredSessionUid = null;
        clearRefreshCache(RefreshCacheKey.auth);
        emitAuthState({ user: null, userData: null, loading: false, error: null });
      }
    } catch (e: any) {
      clearRefreshCache(RefreshCacheKey.auth);
      emitAuthState({ user: null, userData: null, loading: false, error: e.message });
    }
  });

  if (!authStore.redirectConsumed) {
    authStore.redirectConsumed = true;
    void (async () => {
      try {
        const result = await consumeAuthRedirectResult();
        if (!result) return;
        authStore.ensuredSessionUid = result.user.uid;
        writeAuthShell(result.user, result.userData);
        emitAuthState({
          user: result.user,
          userData: result.userData,
          loading: false,
          error: null,
        });
      } catch (e: any) {
        const msg = mapAuthError(e) || e?.message;
        if (msg) patchAuthState((prev) => ({ ...prev, loading: false, error: msg }));
        notifyAuthError(e);
      }
    })();
  }
}

export const useAuth = () => {
  const [authState, setAuthState] = React.useState<AuthState>(() =>
    authStore.initialized ? authStore.state : initialAuthState()
  );

  // ตอนรีเฟรช: คืนเชลล์จาก session ก่อน paint — ไม่ต้องรอ Firebase / ไม่แวบปุ่ม login
  React.useLayoutEffect(() => {
    if (authStore.state.user?.uid) {
      setAuthState(authStore.state);
      return;
    }
    const shell = readAuthShell();
    if (!shell?.uid) return;
    const shellState: AuthState = {
      user: shellAsUser(shell),
      userData: shell.userData,
      loading: false,
      error: null,
    };
    if (!authStore.state.user?.uid) {
      authStore.state = shellState;
    }
    setAuthState(shellState);
  }, []);

  React.useEffect(() => {
    authStore.listeners.add(setAuthState);
    ensureAuthStoreStarted();
    setAuthState(authStore.state);
    return () => {
      authStore.listeners.delete(setAuthState);
    };
  }, []);

  const login = React.useCallback(async (opts?: SignInOptions) => {
    try {
      const { user, userData } = await signInWithMicrosoft(opts);
      authStore.ensuredSessionUid = user.uid;
      writeAuthShell(user, userData);
      emitAuthState({ user, userData, loading: false, error: null });
      return { user, userData };
    } catch (e: any) {
      if (e instanceof AuthRedirectPendingError || e?.code === 'auth/redirect-pending') {
        return { user: null, userData: null, redirecting: true as const };
      }
      throw e;
    }
  }, []);

  const loginWithGoogle = React.useCallback(async (opts?: SignInOptions) => {
    try {
      const { user, userData } = await signInWithGoogle(opts);
      authStore.ensuredSessionUid = user.uid;
      writeAuthShell(user, userData);
      emitAuthState({ user, userData, loading: false, error: null });
      return { user, userData };
    } catch (e: any) {
      if (e instanceof AuthRedirectPendingError || e?.code === 'auth/redirect-pending') {
        return { user: null, userData: null, redirecting: true as const };
      }
      throw e;
    }
  }, []);

  const logout = React.useCallback(async () => {
    const uid = auth.currentUser?.uid;
    if (uid) await SessionManager.destroySession(uid);
    await signOutUser();
    authStore.ensuredSessionUid = null;
    clearRefreshCache(RefreshCacheKey.auth);
    clearRefreshCache(RefreshCacheKey.homeActivities);
    if (uid) clearRefreshCache(`${RefreshCacheKey.signupMyStatus}:${uid}`);
    emitAuthState({ user: null, userData: null, loading: false, error: null });
  }, []);

  const refreshUserData = React.useCallback(async () => {
    const firebaseUser = auth.currentUser;
    if (!firebaseUser) return null;
    const userData = await getUserProfile(firebaseUser.uid);
    writeAuthShell(firebaseUser, userData);
    patchAuthState((prev) => ({ ...prev, user: firebaseUser, userData }));
    return userData;
  }, []);

  return { ...authState, login, loginWithGoogle, logout, refreshUserData };
};

/** สำหรับ admin (คงฟังก์ชันไว้เพื่อความเข้ากันได้) */
export const approveUser = async (uid: string): Promise<void> => {
  await updateUserProfile(uid, { isActive: true, isVerified: true });
};
export const suspendUser = async (uid: string): Promise<void> => {
  await updateUserProfile(uid, { isActive: false });
};

/** Utility เพิ่มเติม */
export const getAllUsers = async (): Promise<UniversityUserProfile[]> => {
  const snap = await getDocs(collection(db, 'universityUsers'));
  return snap.docs.map((d) => d.data() as UniversityUserProfile);
};
/** ไม่มีแนวคิด pending อีกต่อไป เพื่อความเข้ากันได้ คืนค่าเป็น [] */
export const getPendingUsers = async (): Promise<UniversityUserProfile[]> => {
  return [];
};
