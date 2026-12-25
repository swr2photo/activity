/**
 * ชั้นจัดเก็บข้อมูลผู้ดูแล (admin_users), บันทึกการใช้งาน (admin_logs) และการแจ้งเตือน (admin_notifications) ใน Postgres
 * - ฟังก์ชันบริสุทธิ์รับ `sql` จากภายนอก เพื่อทดสอบกับ Postgres จริงได้โดยไม่พึ่ง Next/Firebase runtime
 */
import crypto from 'node:crypto';
import type { AdminDepartment, AdminPermission, AdminRole } from '../types/admin.ts';
import { ALL_PERMISSIONS, ROLE_PERMISSIONS, normalizeDepartment } from '../types/admin.ts';

export type SqlTag = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown[]>;

export interface AdminUserRecord {
  uid: string;
  email: string;
  displayName: string;
  firstName: string;
  lastName: string;
  role: AdminRole;
  department: AdminDepartment;
  permissions: AdminPermission[];
  isActive: boolean;
  createdBy?: string;
  profileImage?: string;
  profileImagePosX?: number;
  profileImagePosY?: number;
  lastLoginAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminUserUpsertInput {
  uid: string;
  email?: string;
  displayName?: string;
  firstName?: string;
  lastName?: string;
  role?: string;
  department?: string;
  permissions?: unknown;
  isActive?: boolean;
  createdBy?: string | null;
  profileImage?: string | null;
  profileImagePosX?: number | null;
  profileImagePosY?: number | null;
  lastLoginAt?: string | Date | null;
  createdAt?: string | Date | null;
  updatedAt?: string | Date | null;
}

export interface AdminUserPatchInput {
  email?: string;
  displayName?: string;
  firstName?: string;
  lastName?: string;
  role?: AdminRole;
  department?: AdminDepartment;
  permissions?: AdminPermission[];
  isActive?: boolean;
  /** null หรือ '' = ลบรูปโปรไฟล์, undefined = คงค่าเดิม */
  profileImage?: string | null;
  profileImagePosX?: number | null;
  profileImagePosY?: number | null;
  lastLoginAt?: string | Date | null;
}

export interface AdminLogRecord {
  id: string;
  action: string;
  meta: Record<string, unknown>;
  actorUid: string | null;
  actorEmail: string | null;
  ua: string;
  at: string;
}

export interface AdminLogInsertInput {
  id?: string;
  action: string;
  meta?: Record<string, unknown>;
  actorUid?: string | null;
  actorEmail?: string | null;
  ua?: string;
  at?: string | Date | null;
}

export interface AdminNotificationRecord {
  id: string;
  type: string;
  title: string;
  message: string;
  departmentKey?: string;
  department?: string;
  createdAt: string;
}

export interface AdminNotificationInsertInput {
  id?: string;
  type?: string;
  title?: string;
  message?: string;
  departmentKey?: string | null;
  department?: string | null;
  createdAt?: string | Date | null;
}

const VALID_ROLES = new Set<string>(['super_admin', 'department_admin', 'moderator', 'viewer']);
const VALID_PERMS = new Set<string>(ALL_PERMISSIONS);

export function normalizeAdminRole(raw: unknown): AdminRole {
  const s = String(raw || '').trim();
  if (s === 'admin') return 'department_admin';
  if (VALID_ROLES.has(s)) return s as AdminRole;
  return 'viewer';
}

export function normalizeAdminPermissions(raw: unknown, role: AdminRole): AdminPermission[] {
  if (Array.isArray(raw)) {
    const out: AdminPermission[] = [];
    const seen = new Set<string>();
    for (const item of raw) {
      const p = String(item || '').trim();
      if (VALID_PERMS.has(p) && !seen.has(p)) {
        seen.add(p);
        out.push(p as AdminPermission);
      }
    }
    return out;
  }
  return [...(ROLE_PERMISSIONS[role] ?? [])];
}

export function clampPosPercent(raw: unknown): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  return Math.max(0, Math.min(100, raw));
}

export function toIsoTimestamp(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (typeof value === 'number' || typeof value === 'string') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const obj = value as { toDate?: () => Date; seconds?: number; _seconds?: number };
  if (typeof obj.toDate === 'function') {
    const d = obj.toDate();
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof obj.seconds === 'number') return new Date(obj.seconds * 1000).toISOString();
  if (typeof obj._seconds === 'number') return new Date(obj._seconds * 1000).toISOString();
  return null;
}

export async function ensureAdminStoreSchema(sql: SqlTag): Promise<void> {
  await sql`
    create table if not exists admin_users (
      uid text primary key,
      email text not null default '',
      display_name text not null default '',
      first_name text not null default '',
      last_name text not null default '',
      role text not null default 'viewer',
      department text not null default 'science_faculty',
      permissions jsonb not null default '[]'::jsonb,
      is_active boolean not null default true,
      created_by text,
      profile_image text,
      profile_image_pos_x double precision,
      profile_image_pos_y double precision,
      last_login_at timestamptz,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )
  `;
  await sql`create index if not exists idx_admin_users_department on admin_users (department)`;
  await sql`create index if not exists idx_admin_users_active on admin_users (is_active)`;

  await sql`
    create table if not exists admin_logs (
      id text primary key,
      action text not null,
      meta jsonb not null default '{}'::jsonb,
      actor_uid text,
      actor_email text,
      ua text not null default '',
      at timestamptz not null default now()
    )
  `;
  await sql`create index if not exists idx_admin_logs_at on admin_logs (at desc)`;

  await sql`
    create table if not exists admin_notifications (
      id text primary key,
      type text not null default 'info',
      title text not null default '',
      message text not null default '',
      department_key text,
      department text,
      created_at timestamptz not null default now()
    )
  `;
  await sql`create index if not exists idx_admin_notifications_created_at on admin_notifications (created_at desc)`;

  await sql`
    create table if not exists admin_sync_meta (
      key text primary key,
      synced_at timestamptz not null default now()
    )
  `;
}

export function mapAdminUserRow(r: Record<string, unknown>): AdminUserRecord {
  const role = normalizeAdminRole(r.role);
  const perms = normalizeAdminPermissions(r.permissions, role);
  const posX = clampPosPercent(typeof r.profile_image_pos_x === 'number' ? r.profile_image_pos_x : undefined);
  const posY = clampPosPercent(typeof r.profile_image_pos_y === 'number' ? r.profile_image_pos_y : undefined);
  const nowIso = new Date().toISOString();
  return {
    uid: String(r.uid),
    email: String(r.email ?? ''),
    displayName: String(r.display_name ?? ''),
    firstName: String(r.first_name ?? ''),
    lastName: String(r.last_name ?? ''),
    role,
    department: normalizeDepartment(r.department as string | null | undefined),
    permissions: perms,
    isActive: r.is_active !== false,
    createdBy: r.created_by ? String(r.created_by) : undefined,
    profileImage: r.profile_image ? String(r.profile_image) : undefined,
    profileImagePosX: posX,
    profileImagePosY: posY,
    lastLoginAt: toIsoTimestamp(r.last_login_at),
    createdAt: toIsoTimestamp(r.created_at) ?? nowIso,
    updatedAt: toIsoTimestamp(r.updated_at) ?? nowIso,
  };
}

export function mapAdminLogRow(r: Record<string, unknown>): AdminLogRecord {
  const meta =
    r.meta && typeof r.meta === 'object' && !Array.isArray(r.meta)
      ? (r.meta as Record<string, unknown>)
      : {};
  return {
    id: String(r.id),
    action: String(r.action ?? ''),
    meta,
    actorUid: r.actor_uid ? String(r.actor_uid) : null,
    actorEmail: r.actor_email ? String(r.actor_email) : null,
    ua: String(r.ua ?? ''),
    at: toIsoTimestamp(r.at) ?? new Date().toISOString(),
  };
}

export function mapAdminNotificationRow(r: Record<string, unknown>): AdminNotificationRecord {
  return {
    id: String(r.id),
    type: String(r.type ?? 'info'),
    title: String(r.title ?? ''),
    message: String(r.message ?? ''),
    departmentKey: r.department_key ? String(r.department_key) : undefined,
    department: r.department ? String(r.department) : undefined,
    createdAt: toIsoTimestamp(r.created_at) ?? new Date().toISOString(),
  };
}

export async function hasSyncMeta(sql: SqlTag, key: string): Promise<boolean> {
  const rows = (await sql`select 1 as ok from admin_sync_meta where key = ${key} limit 1`) as Array<{
    ok: number;
  }>;
  return rows.length > 0;
}

export async function markSyncMeta(sql: SqlTag, key: string): Promise<void> {
  await sql`
    insert into admin_sync_meta (key, synced_at)
    values (${key}, now())
    on conflict (key) do update set synced_at = excluded.synced_at
  `;
}

export async function getAdminUserRow(sql: SqlTag, uid: string): Promise<AdminUserRecord | null> {
  const rows = (await sql`select * from admin_users where uid = ${uid} limit 1`) as Record<
    string,
    unknown
  >[];
  return rows[0] ? mapAdminUserRow(rows[0]) : null;
}

export async function listAdminUserRows(
  sql: SqlTag,
  department?: AdminDepartment | 'all'
): Promise<AdminUserRecord[]> {
  const rows =
    !department || department === 'all'
      ? ((await sql`select * from admin_users order by created_at asc, uid asc`) as Record<
          string,
          unknown
        >[])
      : ((await sql`
          select * from admin_users
          where department = ${normalizeDepartment(department)}
          order by created_at asc, uid asc
        `) as Record<string, unknown>[]);
  return rows.map(mapAdminUserRow);
}

export async function getAdminProfileImagesMap(
  sql: SqlTag,
  uids: readonly string[]
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (uids.length === 0) return out;
  const rows = (await sql`
    select uid, profile_image
    from admin_users
    where uid = any(${Array.from(uids)}::text[])
      and profile_image is not null
      and profile_image <> ''
  `) as Array<{ uid: string; profile_image: string }>;
  for (const r of rows) {
    if (r.uid && r.profile_image) out.set(String(r.uid), String(r.profile_image));
  }
  return out;
}

export async function upsertAdminUserRow(
  sql: SqlTag,
  input: AdminUserUpsertInput
): Promise<AdminUserRecord> {
  const role = normalizeAdminRole(input.role);
  const department = normalizeDepartment(input.department || 'science_faculty');
  const permissions = normalizeAdminPermissions(input.permissions, role);
  const profileImage =
    typeof input.profileImage === 'string' && input.profileImage.trim()
      ? input.profileImage.trim()
      : null;
  const posX = clampPosPercent(input.profileImagePosX ?? undefined) ?? null;
  const posY = clampPosPercent(input.profileImagePosY ?? undefined) ?? null;
  const lastLoginAt = toIsoTimestamp(input.lastLoginAt);
  const createdAt = toIsoTimestamp(input.createdAt) ?? new Date().toISOString();
  const updatedAt = toIsoTimestamp(input.updatedAt) ?? new Date().toISOString();

  const [row] = (await sql`
    insert into admin_users (
      uid, email, display_name, first_name, last_name,
      role, department, permissions, is_active, created_by,
      profile_image, profile_image_pos_x, profile_image_pos_y,
      last_login_at, created_at, updated_at
    ) values (
      ${input.uid.trim()},
      ${String(input.email ?? '').trim()},
      ${String(input.displayName ?? '').trim()},
      ${String(input.firstName ?? '').trim()},
      ${String(input.lastName ?? '').trim()},
      ${role},
      ${department},
      ${JSON.stringify(permissions)}::jsonb,
      ${input.isActive !== false},
      ${input.createdBy ? String(input.createdBy) : null},
      ${profileImage},
      ${posX},
      ${posY},
      ${lastLoginAt}::timestamptz,
      ${createdAt}::timestamptz,
      ${updatedAt}::timestamptz
    )
    on conflict (uid) do update set
      email = excluded.email,
      display_name = excluded.display_name,
      first_name = excluded.first_name,
      last_name = excluded.last_name,
      role = excluded.role,
      department = excluded.department,
      permissions = excluded.permissions,
      is_active = excluded.is_active,
      created_by = coalesce(excluded.created_by, admin_users.created_by),
      profile_image = excluded.profile_image,
      profile_image_pos_x = excluded.profile_image_pos_x,
      profile_image_pos_y = excluded.profile_image_pos_y,
      last_login_at = coalesce(excluded.last_login_at, admin_users.last_login_at),
      updated_at = excluded.updated_at
    returning *
  `) as Record<string, unknown>[];

  return mapAdminUserRow(row);
}

export async function seedAdminUserRowIfMissing(
  sql: SqlTag,
  input: AdminUserUpsertInput
): Promise<void> {
  const role = normalizeAdminRole(input.role);
  const department = normalizeDepartment(input.department || 'science_faculty');
  const permissions = normalizeAdminPermissions(input.permissions, role);
  const profileImage =
    typeof input.profileImage === 'string' && input.profileImage.trim()
      ? input.profileImage.trim()
      : null;
  const posX = clampPosPercent(input.profileImagePosX ?? undefined) ?? null;
  const posY = clampPosPercent(input.profileImagePosY ?? undefined) ?? null;
  const lastLoginAt = toIsoTimestamp(input.lastLoginAt);
  const createdAt = toIsoTimestamp(input.createdAt) ?? new Date().toISOString();
  const updatedAt = toIsoTimestamp(input.updatedAt) ?? new Date().toISOString();

  await sql`
    insert into admin_users (
      uid, email, display_name, first_name, last_name,
      role, department, permissions, is_active, created_by,
      profile_image, profile_image_pos_x, profile_image_pos_y,
      last_login_at, created_at, updated_at
    ) values (
      ${input.uid.trim()},
      ${String(input.email ?? '').trim()},
      ${String(input.displayName ?? '').trim()},
      ${String(input.firstName ?? '').trim()},
      ${String(input.lastName ?? '').trim()},
      ${role},
      ${department},
      ${JSON.stringify(permissions)}::jsonb,
      ${input.isActive !== false},
      ${input.createdBy ? String(input.createdBy) : null},
      ${profileImage},
      ${posX},
      ${posY},
      ${lastLoginAt}::timestamptz,
      ${createdAt}::timestamptz,
      ${updatedAt}::timestamptz
    )
    on conflict (uid) do nothing
  `;
}

export async function patchAdminUserRow(
  sql: SqlTag,
  uid: string,
  patch: AdminUserPatchInput
): Promise<AdminUserRecord | null> {
  const existing = await getAdminUserRow(sql, uid);
  if (!existing) return null;

  const nextRole = patch.role !== undefined ? normalizeAdminRole(patch.role) : existing.role;
  const nextDepartment =
    patch.department !== undefined ? normalizeDepartment(patch.department) : existing.department;
  const nextPermissions =
    patch.permissions !== undefined
      ? normalizeAdminPermissions(patch.permissions, nextRole)
      : existing.permissions;
  const nextIsActive = patch.isActive !== undefined ? Boolean(patch.isActive) : existing.isActive;
  const nextEmail = patch.email !== undefined ? String(patch.email).trim() : existing.email;
  const nextDisplayName =
    patch.displayName !== undefined ? String(patch.displayName).trim() : existing.displayName;
  const nextFirstName =
    patch.firstName !== undefined ? String(patch.firstName).trim() : existing.firstName;
  const nextLastName =
    patch.lastName !== undefined ? String(patch.lastName).trim() : existing.lastName;

  let nextProfileImage: string | null = existing.profileImage ?? null;
  if ('profileImage' in patch && patch.profileImage !== undefined) {
    nextProfileImage =
      typeof patch.profileImage === 'string' && patch.profileImage.trim()
        ? patch.profileImage.trim()
        : null;
  }

  let nextPosX: number | null = existing.profileImagePosX ?? null;
  if ('profileImagePosX' in patch && patch.profileImagePosX !== undefined) {
    nextPosX = patch.profileImagePosX === null ? null : (clampPosPercent(patch.profileImagePosX) ?? null);
  }
  let nextPosY: number | null = existing.profileImagePosY ?? null;
  if ('profileImagePosY' in patch && patch.profileImagePosY !== undefined) {
    nextPosY = patch.profileImagePosY === null ? null : (clampPosPercent(patch.profileImagePosY) ?? null);
  }

  const nextLastLoginAt =
    patch.lastLoginAt !== undefined
      ? toIsoTimestamp(patch.lastLoginAt)
      : (existing.lastLoginAt ?? null);

  const [row] = (await sql`
    update admin_users set
      email = ${nextEmail},
      display_name = ${nextDisplayName},
      first_name = ${nextFirstName},
      last_name = ${nextLastName},
      role = ${nextRole},
      department = ${nextDepartment},
      permissions = ${JSON.stringify(nextPermissions)}::jsonb,
      is_active = ${nextIsActive},
      profile_image = ${nextProfileImage},
      profile_image_pos_x = ${nextPosX},
      profile_image_pos_y = ${nextPosY},
      last_login_at = ${nextLastLoginAt}::timestamptz,
      updated_at = now()
    where uid = ${uid}
    returning *
  `) as Record<string, unknown>[];

  return row ? mapAdminUserRow(row) : null;
}

export async function deleteAdminUserRow(sql: SqlTag, uid: string): Promise<boolean> {
  const rows = (await sql`delete from admin_users where uid = ${uid} returning uid`) as Array<{
    uid: string;
  }>;
  return rows.length > 0;
}

export async function insertAdminLogRow(
  sql: SqlTag,
  input: AdminLogInsertInput
): Promise<AdminLogRecord> {
  const id = (input.id && input.id.trim()) || crypto.randomUUID();
  const action = String(input.action || '').trim().slice(0, 120) || 'UNKNOWN';
  const meta =
    input.meta && typeof input.meta === 'object' && !Array.isArray(input.meta) ? input.meta : {};
  const at = toIsoTimestamp(input.at) ?? new Date().toISOString();
  const ua = String(input.ua ?? '').slice(0, 500);

  const rows = (await sql`
    insert into admin_logs (id, action, meta, actor_uid, actor_email, ua, at)
    values (
      ${id},
      ${action},
      ${JSON.stringify(meta)}::jsonb,
      ${input.actorUid ?? null},
      ${input.actorEmail ?? null},
      ${ua},
      ${at}::timestamptz
    )
    on conflict (id) do nothing
    returning *
  `) as Record<string, unknown>[];

  if (rows[0]) return mapAdminLogRow(rows[0]);
  return {
    id,
    action,
    meta,
    actorUid: input.actorUid ?? null,
    actorEmail: input.actorEmail ?? null,
    ua,
    at,
  };
}

export async function listAdminLogRows(sql: SqlTag, limit = 100): Promise<AdminLogRecord[]> {
  const safeLimit = Math.max(1, Math.min(500, Math.floor(limit) || 100));
  const rows = (await sql`
    select id, action, meta, actor_uid, actor_email, ua, at
    from admin_logs
    order by at desc, id desc
    limit ${safeLimit}
  `) as Record<string, unknown>[];
  return rows.map(mapAdminLogRow);
}

export async function insertAdminNotificationRow(
  sql: SqlTag,
  input: AdminNotificationInsertInput
): Promise<AdminNotificationRecord> {
  const id = (input.id && input.id.trim()) || crypto.randomUUID();
  const type = String(input.type ?? 'info').trim() || 'info';
  const title = String(input.title ?? '').trim();
  const message = String(input.message ?? '').trim();
  const createdAt = toIsoTimestamp(input.createdAt) ?? new Date().toISOString();

  const rows = (await sql`
    insert into admin_notifications (id, type, title, message, department_key, department, created_at)
    values (
      ${id},
      ${type},
      ${title},
      ${message},
      ${input.departmentKey ?? null},
      ${input.department ?? null},
      ${createdAt}::timestamptz
    )
    on conflict (id) do nothing
    returning *
  `) as Record<string, unknown>[];

  if (rows[0]) return mapAdminNotificationRow(rows[0]);
  return {
    id,
    type,
    title,
    message,
    departmentKey: input.departmentKey ?? undefined,
    department: input.department ?? undefined,
    createdAt,
  };
}

export async function listAdminNotificationRows(
  sql: SqlTag,
  limit = 20
): Promise<AdminNotificationRecord[]> {
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit) || 20));
  const rows = (await sql`
    select id, type, title, message, department_key, department, created_at
    from admin_notifications
    order by created_at desc, id desc
    limit ${safeLimit}
  `) as Record<string, unknown>[];
  return rows.map(mapAdminNotificationRow);
}
