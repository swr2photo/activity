/**
 * บริการจัดการ adminUsers / adminLogs / adminNotifications ฝั่งเซิร์ฟเวอร์ (Postgres-first + Zero-Lockout Firestore auto-seed)
 *
 * - อ่านจาก Postgres ก่อนเสมอ (< 1 ms บนฐาน)
 * - หากเพิ่งย้ายระบบ จะดึงข้อมูลตั้งต้นจาก Firestore ครั้งเดียวอัตโนมัติ (admin_sync_meta)
 * - กรณีไม่พบ UID ใน Postgres จะ fallback ไปตรวจ Firestore adminUsers/{uid} อีกครั้งแล้วเก็บลง Postgres ทันที เพื่อกันล็อกเอาต์ 100%
 * - การแก้ไขสิทธิ์แอดมินจะ mirror กลับไป Firestore + Custom Claims ใน background (after) เพื่อให้ Firestore Rules ของคอลเลกชันอื่นยังทำงานได้ตรงกัน
 */
import 'server-only';
import { after } from 'next/server';
import { getSql, isDbConfigured } from '@/lib/db';
import {
  FieldValue,
  getAdminAuth,
  getAdminDb,
  getFirebaseProjectId,
  isFirebaseAdminConfigured,
} from '@/lib/firebaseAdmin';
import { fetchFirestoreDocViaRest } from '@/lib/firebaseJwtVerify';
import { publishRealtime, RealtimeChannel } from '@/lib/realtime';
import type { AdminDepartment } from '@/types/admin';
import {
  deleteAdminUserRow,
  ensureAdminStoreSchema,
  getAdminProfileImagesMap,
  getAdminUserRow,
  hasSyncMeta,
  insertAdminLogRow,
  insertAdminNotificationRow,
  listAdminLogRows,
  listAdminNotificationRows,
  listAdminUserRows,
  markSyncMeta,
  normalizeAdminPermissions,
  normalizeAdminRole,
  patchAdminUserRow,
  seedAdminUserRowIfMissing,
  toIsoTimestamp,
  upsertAdminUserRow,
  type AdminLogInsertInput,
  type AdminLogRecord,
  type AdminNotificationInsertInput,
  type AdminNotificationRecord,
  type AdminUserPatchInput,
  type AdminUserRecord,
  type AdminUserUpsertInput,
  type SqlTag,
} from '@/lib/adminStoreCore';

export type {
  AdminLogInsertInput,
  AdminLogRecord,
  AdminNotificationInsertInput,
  AdminNotificationRecord,
  AdminUserPatchInput,
  AdminUserRecord,
  AdminUserUpsertInput,
};

const globalForAdminStore = globalThis as typeof globalThis & {
  __activityAdminSchemaPromise?: Promise<void>;
  __activityAdminSyncDone?: Set<string>;
  __activityAdminSyncInflight?: Map<string, Promise<void>>;
};

function runInBackground(fn: () => Promise<void>) {
  const safe = async () => {
    try {
      await fn();
    } catch (err) {
      console.warn('[adminStoreServer] background task failed:', err instanceof Error ? err.message : err);
    }
  };
  try {
    after(safe);
  } catch {
    void safe();
  }
}

export async function ensureAdminTables(): Promise<SqlTag> {
  const sql = getSql() as unknown as SqlTag;
  if (!globalForAdminStore.__activityAdminSchemaPromise) {
    globalForAdminStore.__activityAdminSchemaPromise = ensureAdminStoreSchema(sql).catch((err) => {
      globalForAdminStore.__activityAdminSchemaPromise = undefined;
      throw err;
    });
  }
  await globalForAdminStore.__activityAdminSchemaPromise;
  return sql;
}

function mapFirestoreAdminDoc(uid: string, d: Record<string, unknown>): AdminUserUpsertInput {
  return {
    uid,
    email: typeof d.email === 'string' ? d.email : '',
    displayName: typeof d.displayName === 'string' ? d.displayName : '',
    firstName: typeof d.firstName === 'string' ? d.firstName : '',
    lastName: typeof d.lastName === 'string' ? d.lastName : '',
    role: typeof d.role === 'string' ? d.role : undefined,
    department: typeof d.department === 'string' && d.department ? d.department : 'science_faculty',
    permissions: d.permissions,
    isActive: d.isActive !== false,
    createdBy: typeof d.createdBy === 'string' ? d.createdBy : null,
    profileImage: typeof d.profileImage === 'string' ? d.profileImage : null,
    profileImagePosX: typeof d.profileImagePosX === 'number' ? d.profileImagePosX : null,
    profileImagePosY: typeof d.profileImagePosY === 'number' ? d.profileImagePosY : null,
    lastLoginAt: toIsoTimestamp(d.lastLoginAt ?? d.lastLogin),
    createdAt: toIsoTimestamp(d.createdAt),
    updatedAt: toIsoTimestamp(d.updatedAt),
  };
}

async function runSyncOnce(key: string, worker: (sql: SqlTag) => Promise<void>): Promise<void> {
  if (!isDbConfigured() || !isFirebaseAdminConfigured()) return;
  if (!globalForAdminStore.__activityAdminSyncDone) {
    globalForAdminStore.__activityAdminSyncDone = new Set();
  }
  if (!globalForAdminStore.__activityAdminSyncInflight) {
    globalForAdminStore.__activityAdminSyncInflight = new Map();
  }
  if (globalForAdminStore.__activityAdminSyncDone.has(key)) return;

  let inflight = globalForAdminStore.__activityAdminSyncInflight.get(key);
  if (!inflight) {
    inflight = (async () => {
      const sql = await ensureAdminTables();
      if (await hasSyncMeta(sql, key)) {
        globalForAdminStore.__activityAdminSyncDone!.add(key);
        return;
      }
      await worker(sql);
      await markSyncMeta(sql, key);
      globalForAdminStore.__activityAdminSyncDone!.add(key);
    })()
      .catch((err) => {
        console.warn(`[adminStoreServer] initial sync (${key}) failed:`, err instanceof Error ? err.message : err);
      })
      .finally(() => {
        globalForAdminStore.__activityAdminSyncInflight!.delete(key);
      });
    globalForAdminStore.__activityAdminSyncInflight.set(key, inflight);
  }
  await inflight;
}

export async function syncAdminUsersFromFirestoreOnce(): Promise<void> {
  await runSyncOnce('admin_users_v1', async (sql) => {
    const snap = await getAdminDb().collection('adminUsers').get();
    for (const docSnap of snap.docs) {
      await seedAdminUserRowIfMissing(sql, mapFirestoreAdminDoc(docSnap.id, docSnap.data() || {}));
    }
  });
}

export async function syncAdminLogsFromFirestoreOnce(): Promise<void> {
  await runSyncOnce('admin_logs_v1', async (sql) => {
    const snap = await getAdminDb().collection('logs').orderBy('at', 'desc').limit(200).get();
    for (const docSnap of snap.docs) {
      const d = docSnap.data() || {};
      await insertAdminLogRow(sql, {
        id: docSnap.id,
        action: String(d.action || ''),
        meta: d.meta && typeof d.meta === 'object' ? (d.meta as Record<string, unknown>) : {},
        actorUid: d.actorUid ?? null,
        actorEmail: d.actorEmail ?? null,
        ua: String(d.ua || ''),
        at: toIsoTimestamp(d.at),
      });
    }
  });
}

export async function syncAdminNotificationsFromFirestoreOnce(): Promise<void> {
  await runSyncOnce('admin_notifications_v1', async (sql) => {
    const snap = await getAdminDb()
      .collection('adminNotifications')
      .orderBy('createdAt', 'desc')
      .limit(50)
      .get();
    for (const docSnap of snap.docs) {
      const d = docSnap.data() || {};
      await insertAdminNotificationRow(sql, {
        id: docSnap.id,
        type: String(d.type || 'info'),
        title: String(d.title || ''),
        message: String(d.message || ''),
        departmentKey: d.departmentKey ?? null,
        department: d.department ?? null,
        createdAt: toIsoTimestamp(d.createdAt),
      });
    }
  });
}

/**
 * อ่านข้อมูลแอดมินแบบเร็วที่สุด (Postgres < 1 ms)
 * หากไม่พบใน Postgres จะลองดึงจาก Firestore adminUsers/{uid} (Admin SDK ก่อน แล้ว fallback ไป REST ด้วย ID token ของผู้ใช้)
 * แล้วเก็บลง Postgres ทันที — กันล็อกเอาต์และกัน 500 แม้ Admin SDK มีปัญหาชั่วคราว
 */
export async function getAdminUserFast(
  uid: string,
  opts: { idToken?: string } = {}
): Promise<AdminUserRecord | null> {
  const cleanUid = uid.trim();
  if (!cleanUid) return null;

  const toRecordFromFirestore = (d: Record<string, unknown>): AdminUserRecord => {
    const mapped = mapFirestoreAdminDoc(cleanUid, d);
    const role = normalizeAdminRole(mapped.role);
    return {
      uid: cleanUid,
      email: mapped.email ?? '',
      displayName: mapped.displayName ?? '',
      firstName: mapped.firstName ?? '',
      lastName: mapped.lastName ?? '',
      role,
      department: (mapped.department || 'science_faculty') as AdminDepartment,
      permissions: normalizeAdminPermissions(mapped.permissions, role),
      isActive: mapped.isActive !== false,
      createdBy: mapped.createdBy ?? undefined,
      profileImage: mapped.profileImage ?? undefined,
      profileImagePosX: mapped.profileImagePosX ?? undefined,
      profileImagePosY: mapped.profileImagePosY ?? undefined,
      lastLoginAt: toIsoTimestamp(mapped.lastLoginAt),
      createdAt: toIsoTimestamp(mapped.createdAt) ?? new Date().toISOString(),
      updatedAt: toIsoTimestamp(mapped.updatedAt) ?? new Date().toISOString(),
    };
  };

  let sql: SqlTag | null = null;
  if (isDbConfigured()) {
    try {
      sql = await ensureAdminTables();
      const row = await getAdminUserRow(sql, cleanUid);
      if (row) return row;
    } catch (err) {
      console.warn('[adminStoreServer] Postgres admin lookup failed:', err instanceof Error ? err.message : err);
      sql = null;
    }
  }

  let firestoreData: Record<string, unknown> | null = null;

  if (isFirebaseAdminConfigured()) {
    try {
      const snap = await getAdminDb().collection('adminUsers').doc(cleanUid).get();
      if (snap.exists) {
        firestoreData = (snap.data() || {}) as Record<string, unknown>;
      }
    } catch (err) {
      console.warn('[adminStoreServer] Admin SDK adminUsers lookup failed:', err instanceof Error ? err.message : err);
    }
  }

  if (!firestoreData && opts.idToken) {
    try {
      const restDoc = await fetchFirestoreDocViaRest(
        getFirebaseProjectId(),
        'adminUsers',
        cleanUid,
        opts.idToken
      );
      if (restDoc) firestoreData = restDoc;
    } catch (err) {
      console.warn('[adminStoreServer] Firestore REST adminUsers lookup failed:', err instanceof Error ? err.message : err);
    }
  }

  if (!firestoreData) return null;

  if (sql) {
    try {
      const synced = await upsertAdminUserRow(sql, mapFirestoreAdminDoc(cleanUid, firestoreData));
      runInBackground(() => syncAdminUsersFromFirestoreOnce());
      return synced;
    } catch (err) {
      console.warn('[adminStoreServer] Postgres admin upsert failed:', err instanceof Error ? err.message : err);
    }
  }

  return toRecordFromFirestore(firestoreData);
}

export async function listAdminUsersServer(
  department: AdminDepartment | 'all' = 'all'
): Promise<AdminUserRecord[]> {
  if (isDbConfigured()) {
    const sql = await ensureAdminTables();
    await syncAdminUsersFromFirestoreOnce();
    return listAdminUserRows(sql, department);
  }

  if (!isFirebaseAdminConfigured()) return [];
  const col = getAdminDb().collection('adminUsers');
  const snap =
    department === 'all' ? await col.get() : await col.where('department', '==', department).get();
  return snap.docs.map((d) => {
    const m = mapFirestoreAdminDoc(d.id, d.data() || {});
    const role = normalizeAdminRole(m.role);
    return {
      uid: d.id,
      email: m.email ?? '',
      displayName: m.displayName ?? '',
      firstName: m.firstName ?? '',
      lastName: m.lastName ?? '',
      role,
      department: (m.department || 'science_faculty') as AdminDepartment,
      permissions: normalizeAdminPermissions(m.permissions, role),
      isActive: m.isActive !== false,
      createdBy: m.createdBy ?? undefined,
      profileImage: m.profileImage ?? undefined,
      profileImagePosX: m.profileImagePosX ?? undefined,
      profileImagePosY: m.profileImagePosY ?? undefined,
      lastLoginAt: toIsoTimestamp(m.lastLoginAt),
      createdAt: toIsoTimestamp(m.createdAt) ?? new Date().toISOString(),
      updatedAt: toIsoTimestamp(m.updatedAt) ?? new Date().toISOString(),
    };
  });
}

function mirrorAdminToFirestoreAndClaims(record: AdminUserRecord) {
  if (!isFirebaseAdminConfigured()) return;
  runInBackground(async () => {
    const db = getAdminDb();
    const payload: Record<string, unknown> = {
      uid: record.uid,
      email: record.email,
      displayName: record.displayName,
      firstName: record.firstName,
      lastName: record.lastName,
      role: record.role,
      department: record.department,
      permissions: record.permissions,
      isActive: record.isActive,
      updatedAt: FieldValue.serverTimestamp(),
    };
    if (record.createdBy) payload.createdBy = record.createdBy;
    if (record.profileImage) payload.profileImage = record.profileImage;
    else payload.profileImage = FieldValue.delete();
    if (typeof record.profileImagePosX === 'number') payload.profileImagePosX = record.profileImagePosX;
    if (typeof record.profileImagePosY === 'number') payload.profileImagePosY = record.profileImagePosY;

    await db.collection('adminUsers').doc(record.uid).set(payload, { merge: true });
    await getAdminAuth()
      .setCustomUserClaims(
        record.uid,
        record.isActive
          ? { role: record.role, department: record.department, isActive: true }
          : { role: null, department: null, isActive: false }
      )
      .catch(() => {});
  });
}

export async function createAdminUserServer(input: AdminUserUpsertInput): Promise<AdminUserRecord> {
  const sql = await ensureAdminTables();
  const saved = await upsertAdminUserRow(sql, input);
  publishRealtime(RealtimeChannel.adminUser(saved.uid), RealtimeChannel.adminUsers);
  mirrorAdminToFirestoreAndClaims(saved);
  return saved;
}

export async function updateAdminUserServer(
  uid: string,
  patch: AdminUserPatchInput,
  opts: { broadcast?: boolean; mirrorFirestore?: boolean } = {}
): Promise<AdminUserRecord | null> {
  const sql = await ensureAdminTables();
  // ให้แน่ใจว่ามีแถวอยู่ใน Postgres ก่อน (กรณีแอดมินเก่าที่ยังไม่ได้ถูกดึงมา)
  const existing = await getAdminUserFast(uid);
  if (!existing) return null;

  const updated = await patchAdminUserRow(sql, uid, patch);
  if (!updated) return null;

  if (opts.broadcast !== false) {
    publishRealtime(RealtimeChannel.adminUser(updated.uid), RealtimeChannel.adminUsers);
  }
  if (opts.mirrorFirestore !== false) {
    mirrorAdminToFirestoreAndClaims(updated);
  }
  return updated;
}

export async function deleteAdminUserServer(uid: string): Promise<boolean> {
  const sql = await ensureAdminTables();
  const deleted = await deleteAdminUserRow(sql, uid);
  publishRealtime(RealtimeChannel.adminUser(uid), RealtimeChannel.adminUsers);

  if (isFirebaseAdminConfigured()) {
    runInBackground(async () => {
      await getAdminDb().collection('adminUsers').doc(uid).delete().catch(() => {});
      await getAdminAuth()
        .setCustomUserClaims(uid, { role: null, department: null, isActive: false })
        .catch(() => {});
    });
  }
  return deleted;
}

export async function getAdminProfileImagesFromDb(uids: readonly string[]): Promise<Map<string, string>> {
  if (!isDbConfigured() || uids.length === 0) return new Map();
  try {
    const sql = await ensureAdminTables();
    return await getAdminProfileImagesMap(sql, uids);
  } catch {
    return new Map();
  }
}

export async function recordAdminLogServer(input: AdminLogInsertInput): Promise<AdminLogRecord | null> {
  if (isDbConfigured()) {
    try {
      const sql = await ensureAdminTables();
      const row = await insertAdminLogRow(sql, input);
      publishRealtime(RealtimeChannel.adminLogs);
      return row;
    } catch (err) {
      console.warn('[adminStoreServer] Postgres insert log failed:', err instanceof Error ? err.message : err);
    }
  }

  if (isFirebaseAdminConfigured()) {
    try {
      const ref = await getAdminDb().collection('logs').add({
        action: input.action,
        meta: input.meta ?? {},
        actorUid: input.actorUid ?? null,
        actorEmail: input.actorEmail ?? null,
        ua: input.ua ?? '',
        at: FieldValue.serverTimestamp(),
      });
      return {
        id: ref.id,
        action: input.action,
        meta: input.meta ?? {},
        actorUid: input.actorUid ?? null,
        actorEmail: input.actorEmail ?? null,
        ua: input.ua ?? '',
        at: new Date().toISOString(),
      };
    } catch (err) {
      console.warn('[adminStoreServer] Firestore insert log failed:', err instanceof Error ? err.message : err);
    }
  }
  return null;
}

export async function listAdminLogsServer(limit = 100): Promise<AdminLogRecord[]> {
  if (isDbConfigured()) {
    const sql = await ensureAdminTables();
    await syncAdminLogsFromFirestoreOnce();
    return listAdminLogRows(sql, limit);
  }
  if (!isFirebaseAdminConfigured()) return [];
  const snap = await getAdminDb()
    .collection('logs')
    .orderBy('at', 'desc')
    .limit(Math.max(1, Math.min(500, limit)))
    .get();
  return snap.docs.map((d) => {
    const v = d.data() || {};
    return {
      id: d.id,
      action: String(v.action || ''),
      meta: v.meta && typeof v.meta === 'object' ? (v.meta as Record<string, unknown>) : {},
      actorUid: v.actorUid ?? null,
      actorEmail: v.actorEmail ?? null,
      ua: String(v.ua || ''),
      at: toIsoTimestamp(v.at) ?? new Date().toISOString(),
    };
  });
}

export async function listAdminNotificationsServer(limit = 20): Promise<AdminNotificationRecord[]> {
  if (isDbConfigured()) {
    const sql = await ensureAdminTables();
    await syncAdminNotificationsFromFirestoreOnce();
    return listAdminNotificationRows(sql, limit);
  }
  if (!isFirebaseAdminConfigured()) return [];
  const snap = await getAdminDb()
    .collection('adminNotifications')
    .orderBy('createdAt', 'desc')
    .limit(Math.max(1, Math.min(100, limit)))
    .get();
  return snap.docs.map((d) => {
    const v = d.data() || {};
    return {
      id: d.id,
      type: String(v.type || 'info'),
      title: String(v.title || ''),
      message: String(v.message || ''),
      departmentKey: v.departmentKey ? String(v.departmentKey) : undefined,
      department: v.department ? String(v.department) : undefined,
      createdAt: toIsoTimestamp(v.createdAt) ?? new Date().toISOString(),
    };
  });
}

export async function insertAdminNotificationServer(
  input: AdminNotificationInsertInput
): Promise<AdminNotificationRecord | null> {
  if (!isDbConfigured()) return null;
  const sql = await ensureAdminTables();
  const row = await insertAdminNotificationRow(sql, input);
  publishRealtime(RealtimeChannel.adminNotifications);
  return row;
}
