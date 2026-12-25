/**
 * ดึงรูปโปรไฟล์ (photoURL) ของผู้ใช้จากบัญชี SCC Event ฝั่งเซิร์ฟเวอร์แบบเป็นชุด + แคชสั้น ๆ
 * ลำดับความสำคัญ:
 * 1) Firestore `universityUsers/{uid}.photoURL` (รูปที่ผู้ใช้แก้ไข/อัปโหลดในหน้าโปรไฟล์ หรือซิงก์จากบัญชี)
 * 2) Firestore `adminUsers/{uid}.profileImage` (รูปโปรไฟล์แอดมิน)
 * 3) Firebase Auth `user.photoURL` (รูปจาก Google / Microsoft ที่ใช้ล็อกอิน)
 *
 * รองรับใบสมัครที่แอดมินนำเข้าล่วงหน้า (`manual:*`) โดยตามหา `firebase_uid` จาก `student_roster` หรือค้นจาก `email` ให้อัตโนมัติ
 */
import 'server-only';
import { getSql, isDbConfigured } from '@/lib/db';
import { getAdminAuth, getAdminDb, isFirebaseAdminConfigured } from '@/lib/firebaseAdmin';
import { getAdminProfileImagesFromDb, syncAdminUsersFromFirestoreOnce } from '@/lib/adminStoreServer';
import { optimizeAvatarUrl } from '@/utils/avatar';

export type AvatarLookupTarget = {
  key: string;
  firebaseUid?: string | null;
  studentId?: string | null;
  email?: string | null;
};

type CacheEntry = {
  photoUrl: string | null;
  expiresAt: number;
};

const PHOTO_CACHE = new Map<string, CacheEntry>();
const HIT_TTL_MS = 5 * 60_000;
const MISS_TTL_MS = 90_000;

export function sanitizeAccountPhotoUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // อนุญาตเฉพาะ https://, รูปภายในเว็บ (/api/images/...), หรือ data:image/ ขนาดพอเหมาะ
  if (trimmed.startsWith('data:image/')) {
    return trimmed.length <= 350_000 ? trimmed : null;
  }
  if (trimmed.startsWith('/')) {
    return trimmed.startsWith('//') ? null : trimmed;
  }
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return optimizeAvatarUrl(trimmed, 256) ?? trimmed;
  } catch {
    return null;
  }
}

function isRealFirebaseUid(uid: string | null | undefined): uid is string {
  const s = (uid || '').trim();
  return Boolean(s && !s.startsWith('manual:') && s.length <= 128);
}

function cacheGet(cacheKey: string): string | null | undefined {
  const entry = PHOTO_CACHE.get(cacheKey);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    PHOTO_CACHE.delete(cacheKey);
    return undefined;
  }
  return entry.photoUrl;
}

function cacheSet(cacheKey: string, photoUrl: string | null) {
  if (PHOTO_CACHE.size > 2000) PHOTO_CACHE.clear();
  PHOTO_CACHE.set(cacheKey, {
    photoUrl,
    expiresAt: Date.now() + (photoUrl ? HIT_TTL_MS : MISS_TTL_MS),
  });
}

/**
 * คืน Map<target.key, photoUrl | null> สำหรับรายชื่อผู้ใช้หนึ่งชุด (ใช้ได้ทั้ง 1 คนและหลายคนในคำขอเดียว)
 */
export async function resolveUserPhotoMap(targets: readonly AvatarLookupTarget[]): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  if (targets.length === 0) return out;
  if (!isFirebaseAdminConfigured()) {
    for (const t of targets) out.set(t.key, null);
    return out;
  }

  // 1) เตรียม UID จริง (ถ้าใบสมัครเป็น manual:* ให้ลองหา firebase_uid จาก student_roster ก่อน)
  const uidByKey = new Map<string, string>();
  const needRosterSids = new Set<string>();
  const emailByKey = new Map<string, string>();

  for (const t of targets) {
    if (isRealFirebaseUid(t.firebaseUid)) {
      uidByKey.set(t.key, t.firebaseUid.trim());
    } else if (t.studentId && t.studentId.trim()) {
      needRosterSids.add(t.studentId.trim());
    }
    const em = (t.email || '').trim().toLowerCase();
    if (em) emailByKey.set(t.key, em);
    else if (t.studentId && /^\d{8,12}$/.test(t.studentId.trim())) {
      emailByKey.set(t.key, `${t.studentId.trim()}@psu.ac.th`);
    }
  }

  if (needRosterSids.size > 0) {
    try {
      const sql = getSql();
      const sids = Array.from(needRosterSids);
      const rosterRows = (await sql`
        select student_id, firebase_uid
        from student_roster
        where student_id = any(${sids}::text[])
          and firebase_uid is not null
          and firebase_uid <> ''
      `) as Array<{ student_id: string; firebase_uid: string }>;
      const rosterMap = new Map<string, string>();
      for (const r of rosterRows) {
        if (isRealFirebaseUid(r.firebase_uid)) {
          rosterMap.set(String(r.student_id).trim(), r.firebase_uid.trim());
        }
      }
      for (const t of targets) {
        if (!uidByKey.has(t.key) && t.studentId) {
          const found = rosterMap.get(t.studentId.trim());
          if (found) uidByKey.set(t.key, found);
        }
      }
    } catch (err) {
      console.warn('[userAvatarServer] roster uid lookup failed:', err instanceof Error ? err.message : err);
    }
  }

  // 2) เช็กแคชก่อน
  const uncachedUidKeys: string[] = [];
  const uncachedEmailKeys: string[] = [];
  const photoByUid = new Map<string, string | null>();
  const photoByEmail = new Map<string, string | null>();

  for (const t of targets) {
    const uid = uidByKey.get(t.key);
    if (uid) {
      const hit = cacheGet(`uid:${uid}`);
      if (hit !== undefined) {
        out.set(t.key, hit);
        continue;
      }
      uncachedUidKeys.push(t.key);
    } else {
      const em = emailByKey.get(t.key);
      if (!em) {
        out.set(t.key, null);
        continue;
      }
      const hit = cacheGet(`email:${em}`);
      if (hit !== undefined) {
        out.set(t.key, hit);
        continue;
      }
      uncachedEmailKeys.push(t.key);
    }
  }

  // 3) กรณีไม่มี UID แต่มีอีเมล → ค้นผู้ใช้จาก Firebase Auth ด้วย getUsers([{ email }]) เพื่อดึงทั้ง UID และ photoURL
  const resolvedEmailsToUid = new Map<string, string>();
  if (uncachedEmailKeys.length > 0) {
    const uniqueEmails = Array.from(
      new Set(uncachedEmailKeys.map((k) => emailByKey.get(k)).filter((x): x is string => Boolean(x)))
    ).slice(0, 100);

    try {
      const authRes = await getAdminAuth().getUsers(uniqueEmails.map((email) => ({ email })));
      for (const u of authRes.users) {
        const em = (u.email || '').trim().toLowerCase();
        if (!em) continue;
        resolvedEmailsToUid.set(em, u.uid);
        const pic = sanitizeAccountPhotoUrl(u.photoURL);
        if (pic) photoByEmail.set(em, pic);
      }
      for (const k of uncachedEmailKeys) {
        const em = emailByKey.get(k);
        if (!em) continue;
        const foundUid = resolvedEmailsToUid.get(em);
        if (foundUid) {
          uidByKey.set(k, foundUid);
          uncachedUidKeys.push(k);
        } else {
          cacheSet(`email:${em}`, null);
          out.set(k, null);
        }
      }
    } catch (err) {
      console.warn('[userAvatarServer] auth email lookup failed:', err instanceof Error ? err.message : err);
      for (const k of uncachedEmailKeys) out.set(k, null);
    }
  }

  // 4) ดึงรูปจาก Firestore (universityUsers), Postgres (admin_users) และ Firebase Auth แบบ batch สำหรับ UID ทั้งหมด
  const uniqueUids = Array.from(
    new Set(uncachedUidKeys.map((k) => uidByKey.get(k)).filter((x): x is string => Boolean(x)))
  ).slice(0, 100);

  if (uniqueUids.length > 0) {
    try {
      const db = getAdminDb();
      const userRefs = uniqueUids.map((uid) => db.collection('universityUsers').doc(uid));
      const usePgAdmins = isDbConfigured();

      const [userDocs, pgAdminPhotos, firestoreAdminDocs, authRes] = await Promise.all([
        db.getAll(...userRefs).catch(() => []),
        usePgAdmins
          ? syncAdminUsersFromFirestoreOnce()
              .then(() => getAdminProfileImagesFromDb(uniqueUids))
              .catch(() => new Map<string, string>())
          : Promise.resolve(new Map<string, string>()),
        usePgAdmins
          ? Promise.resolve([])
          : db
              .getAll(...uniqueUids.map((uid) => db.collection('adminUsers').doc(uid)))
              .catch(() => []),
        getAdminAuth()
          .getUsers(uniqueUids.map((uid) => ({ uid })))
          .catch(() => ({ users: [] })),
      ]);

      const userDocPhoto = new Map<string, string>();
      for (const snap of userDocs) {
        if (!snap?.exists) continue;
        const d = snap.data() as Record<string, unknown> | undefined;
        const p = sanitizeAccountPhotoUrl(d?.photoURL) ?? sanitizeAccountPhotoUrl(d?.profileImage);
        if (p) userDocPhoto.set(snap.id, p);
      }

      const adminDocPhoto = new Map<string, string>();
      for (const [uid, rawImg] of pgAdminPhotos.entries()) {
        const p = sanitizeAccountPhotoUrl(rawImg);
        if (p) adminDocPhoto.set(uid, p);
      }
      for (const snap of firestoreAdminDocs) {
        if (!snap?.exists) continue;
        const d = snap.data() as Record<string, unknown> | undefined;
        const p = sanitizeAccountPhotoUrl(d?.profileImage) ?? sanitizeAccountPhotoUrl(d?.photoURL);
        if (p) adminDocPhoto.set(snap.id, p);
      }

      const authPhoto = new Map<string, string>();
      for (const u of authRes.users) {
        const p = sanitizeAccountPhotoUrl(u.photoURL);
        if (p) authPhoto.set(u.uid, p);
      }

      for (const uid of uniqueUids) {
        const best = userDocPhoto.get(uid) ?? adminDocPhoto.get(uid) ?? authPhoto.get(uid) ?? null;
        photoByUid.set(uid, best);
        cacheSet(`uid:${uid}`, best);
      }
    } catch (err) {
      console.warn('[userAvatarServer] batch avatar lookup failed:', err instanceof Error ? err.message : err);
    }
  }

  for (const t of targets) {
    if (out.has(t.key)) continue;
    const uid = uidByKey.get(t.key);
    const em = emailByKey.get(t.key);
    const resolved = (uid ? photoByUid.get(uid) : undefined) ?? (em ? photoByEmail.get(em) : undefined) ?? null;
    if (em && !uid) cacheSet(`email:${em}`, resolved);
    if (em && resolved) cacheSet(`email:${em}`, resolved);
    out.set(t.key, resolved);
  }

  return out;
}
