import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missingSessions, missingSessionsMessage, requiredSurveySessions } from './surveyAccess.ts';

const sessions = [
  { id: 's1', name: 'รอบเช้า' },
  { id: 's2', name: 'รอบบ่าย' },
  { id: 's3', name: '' },
];

test('requiredSurveySessions follows the admin setting', () => {
  assert.deepEqual(requiredSurveySessions(sessions, null), []);
  assert.deepEqual(requiredSurveySessions(sessions, { sessionEligibility: 'any' }), []);
  assert.deepEqual(
    requiredSurveySessions(sessions, { sessionEligibility: 'all' }).map((s) => s.id),
    ['s1', 's2', 's3']
  );
  assert.deepEqual(
    requiredSurveySessions(sessions, { sessionEligibility: 'specific', requiredSessionIds: ['s2'] }).map((s) => s.name),
    ['รอบบ่าย']
  );
  assert.equal(requiredSurveySessions(sessions, { sessionEligibility: 'all' })[2].name, 'รอบที่ 3');
});

test('missingSessions lists required sessions without a check-in', () => {
  const all = requiredSurveySessions(sessions, { sessionEligibility: 'all' });
  assert.deepEqual(missingSessions(all, ['s1']).map((s) => s.id), ['s2', 's3']);
  assert.deepEqual(missingSessions(all, ['s1', 's2', 's3']), []);
  assert.deepEqual(missingSessions([], ['s1']), []);
});

test('missingSessionsMessage names the missing sessions', () => {
  assert.match(missingSessionsMessage([{ name: 'รอบบ่าย' }]), /ยังขาด: รอบบ่าย/);
  assert.match(missingSessionsMessage([{ name: 'a' }, { name: 'b' }, { name: 'c' }, { name: 'd' }]), /และอีก 1 รอบ/);
});
