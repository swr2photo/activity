import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRevealPlan, ringLabel, type RevealPair } from './revealPlan.ts';

const p = (cs: number, senior: string, opts: Partial<RevealPair> = {}): RevealPair => ({
  pairId: `p${cs}`,
  csNo: cs,
  juniorName: `น้อง ${cs}`,
  nickname: null,
  juniorSid: `69100000${String(cs).padStart(2, '0')}`,
  juniorPresent: true,
  seniorKey: senior,
  seniorName: `พี่ ${senior}`,
  seniorSid: null,
  seniorPresent: true,
  ...opts,
});

test('seniors with two juniors are called first, then everyone else by CS', () => {
  const plan = buildRevealPlan([p(1, 'A'), p(2, 'B'), p(3, 'C'), p(4, 'B'), p(5, 'D'), p(6, 'D')]);
  assert.deepEqual(
    plan.calls.map((c) => [c.pair.csNo, c.slot, c.ring, c.shared]),
    [
      [2, 1, 0, true], // พี่ B: น้อง CS2 วงใน
      [4, 1, 1, true], //        น้อง CS4 วงนอก แนวเดียวกัน
      [5, 2, 0, true], // พี่ D
      [6, 2, 1, true],
      [1, 3, 0, false], // คู่ปกติตามคิว
      [3, 4, 0, false],
    ]
  );
  assert.deepEqual(plan.calls.map((c) => c.callNo), [1, 2, 3, 4, 5, 6]);
  assert.equal(plan.sharedSlots, 2);
  assert.equal(plan.singleSlots, 2);
  assert.equal(plan.juniorRings, 2);
  assert.equal(ringLabel(0, 2), 'วงใน');
  assert.equal(ringLabel(1, 2), 'วงนอก');
});

test('present-only: absent juniors are skipped, absent seniors set aside, half groups become singles', () => {
  const pairs = [
    p(1, 'A'),
    p(2, 'B'),
    p(3, 'B', { juniorPresent: false }), // พี่ B เหลือน้องคนเดียวที่มา → คู่ปกติ
    p(4, 'C', { seniorPresent: false }),
    p(5, 'C', { seniorPresent: false }),
    p(6, 'D'),
    p(7, 'D'),
  ];
  const all = buildRevealPlan(pairs);
  assert.equal(all.sharedSlots, 3, 'without the filter everyone counts');

  const plan = buildRevealPlan(pairs, { presentOnly: true });
  assert.deepEqual(plan.absentJuniors.map((x) => x.csNo), [3]);
  assert.deepEqual(plan.seniorAbsent.map((x) => x.csNo), [4, 5]);
  assert.deepEqual(
    plan.calls.map((c) => [c.pair.csNo, c.slot, c.shared]),
    [
      [6, 1, true],
      [7, 1, true],
      [1, 2, false],
      [2, 3, false],
    ]
  );
});

test('missing CS numbers go last and nobody is lost', () => {
  const plan = buildRevealPlan([p(2, 'A'), { ...p(0, 'B'), csNo: null }, p(1, 'C')]);
  assert.deepEqual(plan.calls.map((c) => c.pair.csNo), [1, 2, null]);
  assert.equal(plan.calls.length + plan.absentJuniors.length + plan.seniorAbsent.length, 3);
});
