import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeMatches, type MatchPerson } from './eventMatchCore.ts';

const people = (n: number, prefix: string, start = 0): MatchPerson[] =>
  Array.from({ length: n }, (_, i) => ({ appId: start + i + 1, studentId: `${prefix}${String(i).padStart(3, '0')}` }));

test('random: ทุกน้องได้พี่ 1 คน และกระจายเท่ากัน (ต่างกันไม่เกิน 1)', () => {
  const juniors = people(143, '6910210');
  const seniors = people(40, '6810210', 1000);
  const r = computeMatches(juniors, seniors, 'random');
  assert.equal(r.pairs.length, 143);
  assert.equal(new Set(r.pairs.map((p) => p.juniorAppId)).size, 143);
  assert.ok(r.stats.maxPerSenior - r.stats.minPerSenior <= 1);
  assert.equal(r.stats.minPerSenior, 3);
  assert.equal(r.stats.maxPerSenior, 4);
});

test('random: น้องน้อยกว่าพี่ → พี่บางคนไม่มีน้อง แต่ไม่มีใครได้เกิน 1', () => {
  const r = computeMatches(people(5, '69'), people(8, '68', 100), 'random');
  assert.equal(r.pairs.length, 5);
  assert.equal(r.stats.maxPerSenior, 1);
  assert.equal(r.stats.unmatchedSeniors, 3);
});

test('code-line: จับคู่เลขท้ายเดียวกันก่อน และยังคงความยุติธรรม', () => {
  // เลขท้าย 2 หลักตรงกันทุกคู่ (000..049)
  const juniors = people(50, '6910210');
  const seniors = people(50, '6810210', 500);
  const r = computeMatches(juniors, seniors, 'code-line', { suffixDigits: 2 });
  assert.equal(r.pairs.length, 50);
  assert.equal(r.stats.sameLine, 50);
  assert.equal(r.stats.maxPerSenior, 1);
  const byId = new Map([...juniors, ...seniors].map((p) => [p.appId, p.studentId!]));
  for (const p of r.pairs) assert.equal(byId.get(p.juniorAppId)!.slice(-2), byId.get(p.seniorAppId)!.slice(-2));
});

test('code-line: สายเดียวกันเต็มแล้ว → กระจายไปพี่ที่ว่างแทน ไม่ทำให้ใครล้น', () => {
  const juniors: MatchPerson[] = Array.from({ length: 10 }, (_, i) => ({ appId: i + 1, studentId: `69102100${i % 2}1` }));
  const seniors: MatchPerson[] = Array.from({ length: 5 }, (_, i) => ({ appId: 100 + i, studentId: `6810210${i}01` }));
  const r = computeMatches(juniors, seniors, 'code-line', { suffixDigits: 2 });
  assert.equal(r.pairs.length, 10);
  assert.equal(r.stats.maxPerSenior, 2);
  assert.equal(r.stats.minPerSenior, 2);
});

test('ไม่มีพี่ → ไม่จับคู่', () => {
  const r = computeMatches(people(10, '69'), [], 'random');
  assert.equal(r.pairs.length, 0);
});

test('ประสิทธิภาพ: 20,000 น้อง × 5,000 พี่ ภายในเวลาสั้น', () => {
  const t = performance.now();
  const r = computeMatches(people(20000, '69'), people(5000, '68', 100000), 'code-line', { suffixDigits: 3 });
  assert.equal(r.pairs.length, 20000);
  assert.ok(performance.now() - t < 2000);
});
