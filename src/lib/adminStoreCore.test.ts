import assert from 'node:assert/strict';
import test from 'node:test';
import { createPgSql } from './pgAdapter.ts';
import {
  clampPosPercent,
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
  type SqlTag,
} from './adminStoreCore.ts';

test('adminStoreCore normalizes roles, permissions, positions, and timestamps', () => {
  assert.equal(normalizeAdminRole('super_admin'), 'super_admin');
  assert.equal(normalizeAdminRole('admin'), 'department_admin');
  assert.equal(normalizeAdminRole('unknown_role'), 'viewer');

  assert.deepEqual(normalizeAdminPermissions(['manage_users', 'bogus', 'manage_users'], 'viewer'), [
    'manage_users',
  ]);
  assert.deepEqual(normalizeAdminPermissions(undefined, 'viewer'), ['view_reports']);

  assert.equal(clampPosPercent(-10), 0);
  assert.equal(clampPosPercent(42), 42);
  assert.equal(clampPosPercent(150), 100);
  assert.equal(clampPosPercent(undefined), undefined);

  assert.equal(toIsoTimestamp({ seconds: 1700000000 }), new Date(1700000000 * 1000).toISOString());
  assert.equal(toIsoTimestamp(null), null);
});

const PG_TEST_URL = process.env.PG_TEST_URL || '';

test('adminStoreCore CRUD works end-to-end against real PostgreSQL', { skip: !PG_TEST_URL }, async () => {
  const sql = createPgSql(PG_TEST_URL) as unknown as SqlTag;

  // Idempotent schema creation
  await ensureAdminStoreSchema(sql);
  await ensureAdminStoreSchema(sql);

  // Sync meta
  assert.equal(await hasSyncMeta(sql, 'admin_users_v1'), false);
  await markSyncMeta(sql, 'admin_users_v1');
  assert.equal(await hasSyncMeta(sql, 'admin_users_v1'), true);

  // Create & seed-if-missing
  const created = await upsertAdminUserRow(sql, {
    uid: 'admin-1',
    email: 'boss@psu.ac.th',
    displayName: 'Boss Admin',
    firstName: 'Boss',
    lastName: 'Admin',
    role: 'super_admin',
    department: 'all',
    permissions: ['manage_admins', 'system_settings'],
    isActive: true,
    profileImage: 'https://example.com/boss.jpg',
    profileImagePosX: 40,
    profileImagePosY: 60,
  });
  assert.equal(created.uid, 'admin-1');
  assert.equal(created.role, 'super_admin');
  assert.equal(created.profileImage, 'https://example.com/boss.jpg');

  // seedAdminUserRowIfMissing must NOT overwrite existing row
  await seedAdminUserRowIfMissing(sql, {
    uid: 'admin-1',
    email: 'stale@psu.ac.th',
    role: 'viewer',
  });
  const afterSeed = await getAdminUserRow(sql, 'admin-1');
  assert.equal(afterSeed?.email, 'boss@psu.ac.th');
  assert.equal(afterSeed?.role, 'super_admin');

  // Add second admin in science_faculty
  await upsertAdminUserRow(sql, {
    uid: 'admin-2',
    email: 'sci@psu.ac.th',
    displayName: 'Sci Mod',
    role: 'moderator',
    department: 'science_faculty',
    permissions: ['manage_activities'],
    isActive: true,
  });

  const allAdmins = await listAdminUserRows(sql, 'all');
  assert.equal(allAdmins.length, 2);
  const sciAdmins = await listAdminUserRows(sql, 'science_faculty');
  assert.equal(sciAdmins.length, 1);
  assert.equal(sciAdmins[0].uid, 'admin-2');

  // Profile image map
  const imgMap = await getAdminProfileImagesMap(sql, ['admin-1', 'admin-2']);
  assert.equal(imgMap.get('admin-1'), 'https://example.com/boss.jpg');
  assert.equal(imgMap.has('admin-2'), false);

  // Patch: clear profileImage with null, preserve omitted role/department
  const patched = await patchAdminUserRow(sql, 'admin-1', {
    displayName: 'Boss Updated',
    profileImage: null,
    profileImagePosX: null,
    isActive: false,
  });
  assert.equal(patched?.displayName, 'Boss Updated');
  assert.equal(patched?.role, 'super_admin');
  assert.equal(patched?.profileImage, undefined);
  assert.equal(patched?.profileImagePosX, undefined);
  assert.equal(patched?.isActive, false);

  // Delete
  assert.equal(await deleteAdminUserRow(sql, 'admin-2'), true);
  assert.equal(await getAdminUserRow(sql, 'admin-2'), null);

  // Logs: idempotent insert + descending order
  await insertAdminLogRow(sql, {
    id: 'log-old',
    action: 'OLD_EVT',
    meta: { n: 1 },
    actorUid: 'admin-1',
    actorEmail: 'boss@psu.ac.th',
    at: '2026-01-01T00:00:00.000Z',
  });
  await insertAdminLogRow(sql, {
    id: 'log-old',
    action: 'DUPLICATE_IGNORED',
    at: '2026-01-02T00:00:00.000Z',
  });
  await insertAdminLogRow(sql, {
    id: 'log-new',
    action: 'NEW_EVT',
    meta: { ok: true },
    actorUid: 'admin-1',
    at: '2026-02-01T00:00:00.000Z',
  });
  const logs = await listAdminLogRows(sql, 10);
  assert.equal(logs.length, 2);
  assert.equal(logs[0].id, 'log-new');
  assert.equal(logs[1].action, 'OLD_EVT');

  // Notifications: idempotent insert + descending order
  await insertAdminNotificationRow(sql, {
    id: 'notif-1',
    type: 'info',
    title: 'Hello',
    message: 'World',
    departmentKey: 'science_faculty',
    createdAt: '2026-03-01T00:00:00.000Z',
  });
  const notifs = await listAdminNotificationRows(sql, 10);
  assert.equal(notifs.length, 1);
  assert.equal(notifs[0].title, 'Hello');
  assert.equal(notifs[0].departmentKey, 'science_faculty');
});
