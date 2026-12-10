import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_PERMISSIONS,
  can,
  canAccessDepartment,
  effectivePermissions,
  impliedBy,
  PERMISSION_PRESETS,
  ROLE_PERMISSIONS,
} from '../types/admin.ts';

describe('effectivePermissions', () => {
  it('super_admin gets every permission regardless of list', () => {
    assert.equal(effectivePermissions('super_admin', []).size, ALL_PERMISSIONS.length);
  });

  it('legacy manage_activities still covers signup forms, short links and check-in', () => {
    const s = effectivePermissions('moderator', ['manage_activities']);
    for (const p of ['manage_signup_forms', 'manage_short_links', 'checkin_scan'] as const) {
      assert.ok(s.has(p), p);
    }
  });

  it('a check-in-only staff member gets nothing else', () => {
    const s = effectivePermissions('viewer', ['checkin_scan']);
    assert.deepEqual([...s], ['checkin_scan']);
    assert.equal(can({ role: 'viewer', permissions: ['checkin_scan'] }, 'manage_signup_forms'), false);
  });

  it('explicit list is authoritative (empty list = no permissions)', () => {
    assert.equal(effectivePermissions('department_admin', []).size, 0);
  });

  it('missing list falls back to role defaults', () => {
    const s = effectivePermissions('viewer', undefined);
    assert.deepEqual([...s], ROLE_PERMISSIONS.viewer);
  });

  it('drops unknown permission strings', () => {
    assert.deepEqual([...effectivePermissions('viewer', ['view_reports', 'hack_everything'])], ['view_reports']);
  });
});

describe('impliedBy / presets', () => {
  it('reports which parent grants a child permission', () => {
    assert.equal(impliedBy('checkin_scan', ['view_reports', 'manage_activities']), 'manage_activities');
    assert.equal(impliedBy('checkin_scan', ['view_reports']), null);
  });

  it('presets only use known permissions and never grant system settings', () => {
    for (const p of PERMISSION_PRESETS) {
      for (const perm of p.permissions) assert.ok(ALL_PERMISSIONS.includes(perm), `${p.id}:${perm}`);
      assert.ok(!p.permissions.includes('system_settings'), p.id);
    }
  });
});

describe('canAccessDepartment', () => {
  it('super_admin and all-department admins can access every department', () => {
    assert.equal(canAccessDepartment({ role: 'super_admin', department: 'communities' }, 'science_faculty'), true);
    assert.equal(canAccessDepartment({ role: 'moderator', department: 'all' }, 'engineering_faculty'), true);
  });

  it('department-scoped admin can access own department and shared "all" items, but not other departments', () => {
    const admin = { role: 'department_admin', department: 'communities' };
    assert.equal(canAccessDepartment(admin, 'communities'), true);
    assert.equal(canAccessDepartment(admin, 'all'), true);
    assert.equal(canAccessDepartment(admin, 'engineering_faculty'), false);
    assert.equal(canAccessDepartment(admin, 'clubs'), false);
  });
});
