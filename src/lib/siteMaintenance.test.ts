import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRetryAfterSeconds,
  DEFAULT_ACTIVITIES_MAINTENANCE_TITLE,
  DEFAULT_SITE_CLOSED_TITLE,
  DEFAULT_SITE_MAINTENANCE,
  evaluateSiteMaintenance,
  isMaintenanceBypassIp,
  normalizeSiteMaintenance,
  publicSiteMaintenanceSummary,
} from './siteMaintenance.ts';

test('normalizeSiteMaintenance คืนค่าเริ่มต้นปลอดภัยและรองรับ fallback จากฟิลด์เก่า', () => {
  const fromLegacy = normalizeSiteMaintenance(undefined, {
    maintenanceEnabled: true,
    maintenanceMessage: 'ปิดระบบเพื่ออัปเกรดฐานข้อมูล',
  });
  assert.equal(fromLegacy.siteClosed.enabled, true);
  assert.equal(fromLegacy.siteClosed.title, DEFAULT_SITE_CLOSED_TITLE);
  assert.equal(fromLegacy.siteClosed.message, 'ปิดระบบเพื่ออัปเกรดฐานข้อมูล');
  assert.equal(fromLegacy.activitiesMaintenance.enabled, false);
  assert.equal(fromLegacy.activitiesMaintenance.blockRegistration, true);

  const normalized = normalizeSiteMaintenance({
    siteClosed: {
      enabled: false,
      title: '  ปิดเว็บชั่วคราว  ',
      message: '  ปรับปรุงเซิร์ฟเวอร์  ',
      resumeAt: '2026-12-20T10:00:00+07:00',
      contactNote: 'เพจ PSU SCC',
      allowIps: ['49.228.10.5', 'not-an-ip', '202.29.144.0/24'],
    },
    activitiesMaintenance: {
      enabled: true,
      title: '',
      message: 'อัปเดตตารางกิจกรรม',
      resumeAt: 'invalid-date',
      blockRegistration: false,
      showAlternativeLinks: true,
    },
  });

  assert.equal(normalized.siteClosed.enabled, false);
  assert.equal(normalized.siteClosed.title, 'ปิดเว็บชั่วคราว');
  assert.equal(normalized.siteClosed.resumeAt, '2026-12-20T03:00:00.000Z');
  assert.deepEqual(normalized.siteClosed.allowIps, ['49.228.10.5', '202.29.144.0/24']);
  assert.equal(normalized.activitiesMaintenance.enabled, true);
  assert.equal(normalized.activitiesMaintenance.title, DEFAULT_ACTIVITIES_MAINTENANCE_TITLE);
  assert.equal(normalized.activitiesMaintenance.resumeAt, null);
  assert.equal(normalized.activitiesMaintenance.blockRegistration, false);
});

test('evaluateSiteMaintenance: โหมดปิดเว็บชั่วคราวบล็อกทั้งเว็บ ยกเว้น /admin, พาธระบบ และ IP ข้อยกเว้น', () => {
  const now = Date.parse('2026-12-16T00:00:00.000Z');
  const settings = normalizeSiteMaintenance({
    siteClosed: {
      enabled: true,
      title: 'ปิดเว็บชั่วคราว',
      message: 'ปรับปรุงระบบหลัก',
      resumeAt: '2026-12-16T01:30:00.000Z',
      allowIps: ['49.228.55.12', '202.29.144.0/24'],
    },
  });

  // ผู้ใช้ทั่วไปเข้าหน้าแรก -> rewrite ไป /maintenance พร้อม Retry-After
  const home = evaluateSiteMaintenance({ settings, clientIp: '184.22.1.9', pathname: '/', nowMs: now });
  assert.equal(home.blocked, true);
  assert.equal(home.scope, 'site');
  assert.equal(home.action, 'rewrite_site_maintenance');
  assert.equal(home.retryAfterSeconds, 5400);
  assert.equal(home.shouldNoIndex, true);
  assert.equal(home.disableCdnCache, true);

  // ผู้ใช้ทั่วไปเข้า /signup -> ถูกบล็อกเช่นกันเมื่อปิดทั้งเว็บ
  const signup = evaluateSiteMaintenance({ settings, clientIp: '184.22.1.9', pathname: '/signup/rubnong', nowMs: now });
  assert.equal(signup.blocked, true);
  assert.equal(signup.action, 'rewrite_site_maintenance');

  // Public API -> คืน JSON 503
  const api = evaluateSiteMaintenance({ settings, clientIp: '184.22.1.9', pathname: '/api/signup', nowMs: now });
  assert.equal(api.blocked, true);
  assert.equal(api.action, 'json_503');

  // แอดมินเข้า /admin และ /api/admin/* -> เข้าได้เสมอแม้ IP ไม่อยู่ใน allowIps
  assert.equal(
    evaluateSiteMaintenance({ settings, clientIp: '184.22.1.9', pathname: '/admin', nowMs: now }).blocked,
    false
  );
  assert.equal(
    evaluateSiteMaintenance({ settings, clientIp: '184.22.1.9', pathname: '/api/admin/site-settings', nowMs: now }).blocked,
    false
  );
  assert.equal(
    evaluateSiteMaintenance({ settings, clientIp: '184.22.1.9', pathname: '/maintenance', nowMs: now }).blocked,
    false
  );

  // IP ในรายการข้อยกเว้น -> เข้าชมหน้าเว็บปกติได้ (พร้อมปิด CDN cache กันรั่วไปคนอื่น)
  const bypassed = evaluateSiteMaintenance({ settings, clientIp: '49.228.55.12', pathname: '/', nowMs: now });
  assert.equal(bypassed.blocked, false);
  assert.equal(bypassed.bypassedBy, 'allow_ip');
  assert.equal(bypassed.disableCdnCache, true);

  assert.equal(isMaintenanceBypassIp('202.29.144.88', settings).bypassed, true);
  assert.equal(isMaintenanceBypassIp('1.2.3.4', settings).bypassed, false);
});

test('evaluateSiteMaintenance: โหมดปิดปรับปรุงหน้ากิจกรรมปิดเฉพาะส่วนกิจกรรมและยังเปิด /signup, /card, /my-history', () => {
  const settings = normalizeSiteMaintenance({
    activitiesMaintenance: {
      enabled: true,
      title: 'ปิดปรับปรุงหน้ากิจกรรม',
      message: 'กำลังอัปเดตตาราง',
      blockRegistration: true,
    },
  });

  // /, /activities, /register -> แสดงหน้าปิดปรับปรุงกิจกรรม
  for (const p of ['/', '/activities', '/register']) {
    const r = evaluateSiteMaintenance({ settings, clientIp: '184.22.1.9', pathname: p });
    assert.equal(r.blocked, true, `expected ${p} blocked`);
    assert.equal(r.scope, 'activities');
    assert.equal(r.action, 'render_activities_maintenance');
    assert.equal(r.disableCdnCache, true);
  }

  // /api/activities และ /api/register -> JSON 503
  for (const p of ['/api/activities', '/api/activities/ACT01', '/api/register', '/api/dynamic-qr/validate']) {
    const r = evaluateSiteMaintenance({ settings, clientIp: '184.22.1.9', pathname: p });
    assert.equal(r.blocked, true, `expected ${p} blocked`);
    assert.equal(r.action, 'json_503');
  }

  // ส่วนอื่นของเว็บยังเข้าใช้งานได้ตามปกติ
  for (const p of ['/signup', '/signup/rubnong', '/api/signup', '/card/abc123', '/my-history', '/api/my-history']) {
    const r = evaluateSiteMaintenance({ settings, clientIp: '184.22.1.9', pathname: p });
    assert.equal(r.blocked, false, `expected ${p} allowed`);
  }

  // หากปิด blockRegistration -> /register และ /api/register ยังเข้าได้
  const listOnly = normalizeSiteMaintenance({
    activitiesMaintenance: { enabled: true, blockRegistration: false },
  });
  assert.equal(
    evaluateSiteMaintenance({ settings: listOnly, clientIp: '184.22.1.9', pathname: '/activities' }).blocked,
    true
  );
  assert.equal(
    evaluateSiteMaintenance({ settings: listOnly, clientIp: '184.22.1.9', pathname: '/register' }).blocked,
    false
  );
  assert.equal(
    evaluateSiteMaintenance({ settings: listOnly, clientIp: '184.22.1.9', pathname: '/api/register' }).blocked,
    false
  );
});

test('computeRetryAfterSeconds และ publicSiteMaintenanceSummary ทำงานถูกต้องและไม่รั่ว allowIps', () => {
  const now = Date.parse('2026-12-16T00:00:00.000Z');
  assert.equal(computeRetryAfterSeconds(null, now), null);
  assert.equal(computeRetryAfterSeconds('2026-12-15T23:00:00.000Z', now), null);
  assert.equal(computeRetryAfterSeconds('2026-12-16T00:10:00.000Z', now), 600);

  const s = normalizeSiteMaintenance({
    siteClosed: { enabled: true, allowIps: ['1.2.3.4'] },
  });
  const pub = publicSiteMaintenanceSummary(s);
  assert.equal('allowIps' in pub.siteClosed, false);
  assert.equal(pub.siteClosed.enabled, true);
  assert.equal(DEFAULT_SITE_MAINTENANCE.siteClosed.enabled, false);
});
