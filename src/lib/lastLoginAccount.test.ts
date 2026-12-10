import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatLastLoginRelativeTh,
  isLastAccountEligible,
  sanitizeLastLoginAccount,
} from './lastLoginAccount.ts';

test('sanitizeLastLoginAccount validates provider, email, and safe photoURL', () => {
  const valid = sanitizeLastLoginAccount({
    provider: 'microsoft',
    email: '  6610210001@PSU.AC.TH ',
    displayName: 'สมชาย ใจดี',
    photoURL: 'https://lh3.googleusercontent.com/avatar.jpg',
    studentId: '6610210001',
    lastLoginAt: 1700000000000,
  });
  assert.deepEqual(valid, {
    provider: 'microsoft',
    email: '6610210001@psu.ac.th',
    displayName: 'สมชาย ใจดี',
    photoURL: 'https://lh3.googleusercontent.com/avatar.jpg',
    studentId: '6610210001',
    lastLoginAt: 1700000000000,
  });

  // Reject unsafe javascript: photoURL and fallback displayName
  const stripped = sanitizeLastLoginAccount({
    provider: 'google',
    email: 'guest@gmail.com',
    displayName: '',
    photoURL: 'javascript:alert(1)',
    lastLoginAt: 1700000000000,
  });
  assert.equal(stripped?.displayName, 'guest');
  assert.equal(stripped?.photoURL, undefined);

  assert.equal(sanitizeLastLoginAccount({ provider: 'other', email: 'a@b.com' }), null);
  assert.equal(sanitizeLastLoginAccount({ provider: 'google', email: 'invalid' }), null);
});

test('isLastAccountEligible enforces admin provider toggle and universityOnly rule', () => {
  const psuMs = sanitizeLastLoginAccount({
    provider: 'microsoft',
    email: '6610210001@psu.ac.th',
    displayName: 'Student',
    lastLoginAt: 1,
  });
  const extGoogle = sanitizeLastLoginAccount({
    provider: 'google',
    email: 'visitor@gmail.com',
    displayName: 'Visitor',
    lastLoginAt: 1,
  });

  assert.equal(
    isLastAccountEligible(psuMs, { providers: { microsoft: true, google: true }, universityOnly: true }),
    true
  );
  assert.equal(
    isLastAccountEligible(psuMs, { providers: { microsoft: false, google: true }, universityOnly: false }),
    false
  );
  assert.equal(
    isLastAccountEligible(extGoogle, { providers: { microsoft: true, google: true }, universityOnly: false }),
    true
  );
  assert.equal(
    isLastAccountEligible(extGoogle, { providers: { microsoft: true, google: true }, universityOnly: true }),
    false
  );
});

test('formatLastLoginRelativeTh produces readable Thai relative times', () => {
  const now = 1_700_000_000_000;
  assert.equal(formatLastLoginRelativeTh(now - 20_000, now), 'เมื่อสักครู่');
  assert.equal(formatLastLoginRelativeTh(now - 5 * 60_000, now), '5 นาทีที่แล้ว');
  assert.equal(formatLastLoginRelativeTh(now - 3 * 3600_000, now), '3 ชม. ที่แล้ว');
  assert.equal(formatLastLoginRelativeTh(now - 4 * 86400_000, now), '4 วันที่แล้ว');
  assert.equal(formatLastLoginRelativeTh(now - 45 * 86400_000, now), 'เคยเข้าใช้งานแล้ว');
});
