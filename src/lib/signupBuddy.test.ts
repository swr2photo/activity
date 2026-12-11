import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buddyRoleLabel,
  canStudentSubmitClues,
  computeClueWindowStatus,
  extractPersonExtras,
  normalizeClueWindow,
  normalizePairKind,
  pairLabels,
} from './signupBuddy.ts';
import type { SurveyQuestion } from './surveyModel.ts';

test('pairLabels and buddyRoleLabel switch cleanly between พี่รหัส and พี่ฉลาก', () => {
  assert.equal(normalizePairKind('raffle'), 'raffle');
  assert.equal(normalizePairKind('unknown'), 'code');
  assert.deepEqual(pairLabels('code'), { senior: 'พี่รหัส', junior: 'น้องรหัส', pair: 'สายรหัส' });
  assert.deepEqual(pairLabels('raffle'), { senior: 'พี่ฉลาก', junior: 'น้องฉลาก', pair: 'สายฉลาก' });
  assert.equal(buddyRoleLabel('senior', 'raffle'), 'พี่ฉลาก');
  assert.equal(buddyRoleLabel('junior', 'raffle'), 'น้องฉลาก');
  assert.equal(buddyRoleLabel('senior', 'code'), 'พี่รหัส');
  assert.equal(buddyRoleLabel('participant', 'raffle'), 'ผู้เข้าร่วม');
});

test('computeClueWindowStatus evaluates separate schedule states accurately', () => {
  const now = Date.parse('2026-12-12T10:00:00Z');
  assert.equal(computeClueWindowStatus({ separate: true, isOpen: true, opensAt: null, closesAt: null, allowedPrefixes: [] }, []), 'none');
  assert.equal(computeClueWindowStatus({ separate: false, isOpen: false, opensAt: null, closesAt: null, allowedPrefixes: [] }, ['q1']), 'with_form');
  assert.equal(computeClueWindowStatus({ separate: true, isOpen: false, opensAt: null, closesAt: null, allowedPrefixes: [] }, ['q1'], now), 'closed');
  assert.equal(
    computeClueWindowStatus({ separate: true, isOpen: true, opensAt: '2026-12-13T00:00:00Z', closesAt: null, allowedPrefixes: [] }, ['q1'], now),
    'upcoming'
  );
  assert.equal(
    computeClueWindowStatus(
      { separate: true, isOpen: true, opensAt: '2026-12-11T00:00:00Z', closesAt: '2026-12-15T00:00:00Z', allowedPrefixes: [] },
      ['q1'],
      now
    ),
    'open'
  );
  assert.equal(
    computeClueWindowStatus(
      { separate: true, isOpen: true, opensAt: '2026-12-10T00:00:00Z', closesAt: '2026-12-11T00:00:00Z', allowedPrefixes: [] },
      ['q1'],
      now
    ),
    'closed'
  );

  const normalized = normalizeClueWindow({
    separate: true,
    isOpen: true,
    opensAt: 'invalid',
    closesAt: '2026-12-20T00:00:00Z',
    allowedPrefixes: ['68', '68', 'abc', '67'],
  });
  assert.equal(normalized.opensAt, null);
  assert.equal(normalized.closesAt, '2026-12-20T00:00:00.000Z');
  assert.deepEqual(normalized.allowedPrefixes, ['68', '67']);

  // จำกัดเฉพาะปี 2 (รหัส 68)
  const year2Only = normalizeClueWindow({ separate: true, isOpen: true, allowedPrefixes: ['68'] });
  assert.equal(canStudentSubmitClues(year2Only, '6810210591'), true);
  assert.equal(canStudentSubmitClues(year2Only, '6710210317'), false);
  assert.equal(canStudentSubmitClues(year2Only, null), false);
  assert.equal(computeClueWindowStatus(year2Only, ['q1'], now, '6810210591'), 'open');
  assert.equal(computeClueWindowStatus(year2Only, ['q1'], now, '6710210317'), 'not_applicable');

  // ไม่จำกัดรุ่น → ทุกชั้นปีกรอกได้
  const allYears = normalizeClueWindow({ separate: false, allowedPrefixes: [] });
  assert.equal(canStudentSubmitClues(allYears, '6710210317'), true);
  assert.equal(canStudentSubmitClues(allYears, null), true);
});

test('extractPersonExtras extracts junior nickname and contact channels cleanly', () => {
  const juniorQuestions: SurveyQuestion[] = [
    { id: 'q_mx3r96c2_1mr', type: 'text', question: 'ชื่อเล่น', required: true },
    { id: 'q_mx3r9zy6_epz', type: 'text', question: 'instagram user ', required: true },
    { id: 'q_note', type: 'text', question: 'อาหารที่แพ้', required: false },
  ];
  const res = extractPersonExtras(
    juniorQuestions,
    { q_mx3r96c2_1mr: 'อ๋อมแอ๋ม', q_mx3r9zy6_epz: 'ig : pr_1exn', q_note: 'ไม่มี' },
    {}
  );
  assert.equal(res.nickname, 'อ๋อมแอ๋ม');
  assert.deepEqual(res.contacts, [
    {
      label: 'IG',
      value: '@pr_1exn',
      platform: 'ig',
      href: 'https://www.instagram.com/pr_1exn/',
      copyValue: 'pr_1exn',
    },
  ]);

  // Respects excludeIds (e.g. clue questions never leak into contacts) and splits multiple channels
  const seniorQuestions: SurveyQuestion[] = [
    { id: 'nickname', type: 'text', question: 'ชื่อเล่น', required: true },
    { id: 'q_contact', type: 'text', question: 'ช่องทางการติดต่อ เช่น instagram facebook', required: true },
    { id: 'q_clue', type: 'text', question: 'คำใบ้เกี่ยวกับช่องทาง/งานอดิเรก', required: false },
  ];
  const resSenior = extractPersonExtras(
    seniorQuestions,
    { nickname: 'เกม', q_contact: 'Ig: game_dev, FB: Game Dev', q_clue: 'ชอบเล่นเกม' },
    {},
    ['q_clue']
  );
  assert.equal(resSenior.nickname, 'เกม');
  assert.deepEqual(resSenior.contacts, [
    {
      label: 'IG',
      value: '@game_dev',
      platform: 'ig',
      href: 'https://www.instagram.com/game_dev/',
      copyValue: 'game_dev',
    },
    {
      label: 'FB',
      value: 'Game Dev',
      platform: 'fb',
      href: 'https://www.facebook.com/search/people/?q=Game%20Dev',
      copyValue: 'Game Dev',
    },
  ]);
});

test('CS queue numbers are event-wide, ordered by student ID, zero-padded', async () => {
  const { assignCsNumbers, formatCsNo } = await import('./signupBuddy.ts');
  const map = assignCsNumbers([
    { appId: 30, studentId: '6910210300' },
    { appId: 10, studentId: '6910210100' },
    { appId: 99, studentId: null },
    { appId: 20, studentId: '6910210200' },
  ]);
  assert.deepEqual([...map.entries()], [[10, 1], [20, 2], [30, 3], [99, 4]]);
  assert.equal(formatCsNo(1), 'CS01');
  assert.equal(formatCsNo(12), 'CS12');
  assert.equal(formatCsNo(120), 'CS120');
  assert.equal(formatCsNo(null), null);
  assert.equal(formatCsNo(0), null);
});

test('mergeCsLocks keeps locked numbers and appends new juniors', async () => {
  const { mergeCsLocks } = await import('./signupBuddy.ts');
  const juniors = [
    { appId: 1, studentId: '6910210001' },
    { appId: 2, studentId: '6910210005' },
    { appId: 4, studentId: '6910210003' }, // จับคู่เพิ่มทีหลัง รหัสอยู่ตรงกลาง
    { appId: 5, studentId: '6910210002' }, // จับคู่เพิ่มทีหลัง
  ];
  // ล็อกไว้: 1 → CS01, 2 → CS03, 3 → CS02 (คนที่ 3 หลุดจากการจับคู่ไปแล้ว)
  const locks = new Map([[1, 1], [2, 3], [3, 2]]);
  const m = mergeCsLocks(juniors, locks);
  assert.equal(m.get(1), 1);
  assert.equal(m.get(2), 3);
  assert.equal(m.get(5), 4, 'new juniors continue after the highest locked number, by student id');
  assert.equal(m.get(4), 5);
  assert.equal(m.has(3), false);
  // ไม่มีล็อก = เรียงตามรหัสตามเดิม
  assert.equal(mergeCsLocks(juniors, new Map()).get(5), 2);
});
