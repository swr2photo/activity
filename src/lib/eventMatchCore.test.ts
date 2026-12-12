import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cohortOf, computeMatches, filterParticipantsByCohorts, type MatchPerson } from './eventMatchCore.ts';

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

test('cohort filter: เลือกจับคู่เฉพาะปี 2 หรือรวมปี 3-4 ได้ถูกต้อง', () => {
  const juniors = people(12, '6910210');
  const y2 = people(6, '6810210', 100);
  const y3 = people(4, '6710210', 200);
  const y4 = people(2, '6610210', 300);
  const allSeniors = [...y2, ...y3, ...y4, { appId: 999, studentId: null }];

  assert.equal(cohortOf('6810210001'), '68');
  assert.equal(cohortOf(null), '');

  // เฉพาะพี่ปี 2 (รหัส 68)
  const onlyY2 = filterParticipantsByCohorts(allSeniors, ['68']);
  assert.equal(onlyY2.length, 6);
  const rY2 = computeMatches(juniors, onlyY2, 'random');
  assert.equal(rY2.pairs.length, 12);
  const y2Ids = new Set(y2.map((s) => s.appId));
  assert.ok(rY2.pairs.every((p) => y2Ids.has(p.seniorAppId)));

  // รวมพี่ปี 2 + ปี 3 + ปี 4
  const withUpper = filterParticipantsByCohorts(allSeniors, ['68', '67', '66']);
  assert.equal(withUpper.length, 12);
  const rAll = computeMatches(juniors, withUpper, 'random');
  assert.equal(rAll.stats.minPerSenior, 1);
  assert.equal(rAll.stats.maxPerSenior, 1);
  assert.ok(rAll.pairs.every((p) => p.seniorAppId !== 999));

  // null = ทุกรุ่นรวมคนไม่มีรหัส
  assert.equal(filterParticipantsByCohorts(allSeniors, null).length, allSeniors.length);
});

test('existingCounts: เติมเฉพาะน้องใหม่ให้พี่ที่มีน้องน้อยที่สุดก่อน ไม่ให้พี่ที่มี 2 คนอยู่แล้วล้นเป็น 3', () => {
  const newJuniors = people(4, '6910210', 500);
  const seniors = people(10, '6810210', 100);
  // พี่ 2 คนแรกมีน้องอยู่แล้ว 2 คน, พี่อีก 8 คนมีน้องอยู่แล้ว 1 คน
  const existingCounts = new Map<number, number>();
  seniors.forEach((s, i) => existingCounts.set(s.appId, i < 2 ? 2 : 1));

  for (const strategy of ['random', 'code-line'] as const) {
    const r = computeMatches(newJuniors, seniors, strategy, { suffixDigits: 2, existingCounts });
    assert.equal(r.pairs.length, 4);
    assert.equal(r.stats.minPerSenior, 1);
    assert.equal(r.stats.maxPerSenior, 2);
    // ห้ามเติมให้พี่ 2 คนแรกที่มีอยู่แล้ว 2 คนเด็ดขาด
    const overloaded = new Set([seniors[0].appId, seniors[1].appId]);
    assert.ok(r.pairs.every((p) => !overloaded.has(p.seniorAppId)));
  }
});

test('existingCounts: พี่ที่ยังไม่มีน้อง (0 คน) ต้องได้รับน้องก่อนพี่ที่มี 1 คนแล้ว', () => {
  const newJuniors = people(3, '6910210', 700);
  const seniors = people(5, '6810210', 200);
  // พี่ 2 คนแรกมี 0, พี่อีก 3 คนมี 1
  const existingCounts = new Map<number, number>([
    [seniors[0].appId, 0],
    [seniors[1].appId, 0],
    [seniors[2].appId, 1],
    [seniors[3].appId, 1],
    [seniors[4].appId, 1],
  ]);
  const r = computeMatches(newJuniors, seniors, 'random', { existingCounts });
  assert.equal(r.pairs.length, 3);
  const addedBySenior = new Map<number, number>();
  for (const p of r.pairs) addedBySenior.set(p.seniorAppId, (addedBySenior.get(p.seniorAppId) ?? 0) + 1);
  // พี่ 2 คนแรกต้องได้น้องอย่างน้อยคนละ 1 คนแน่นอน
  assert.ok((addedBySenior.get(seniors[0].appId) ?? 0) >= 1);
  assert.ok((addedBySenior.get(seniors[1].appId) ?? 0) >= 1);
  assert.equal(r.stats.minPerSenior, 1);
  assert.equal(r.stats.maxPerSenior, 2);
});

test('avoid: no junior gets a senior they must avoid, loads stay balanced', () => {
  const juniors = people(121, '69');
  const seniors = people(101, '68', 1000);
  // ทุกน้องห้ามได้พี่ 2 คน (เช่น พี่คนเดิมก่อนและหลังปรับสมดุล)
  const avoid = new Map(juniors.map((j, i) => [j.appId, new Set([seniors[i % 101].appId, seniors[(i * 7 + 3) % 101].appId])]));
  for (let round = 0; round < 20; round++) {
    const r = computeMatches(juniors, seniors, 'random', { avoid });
    assert.equal(r.stats.avoidedLeft, 0);
    assert.equal(r.pairs.length, 121);
    assert.equal(new Set(r.pairs.map((p) => p.juniorAppId)).size, 121);
    for (const p of r.pairs) assert.ok(!avoid.get(p.juniorAppId)!.has(p.seniorAppId));
    const load = new Map<number, number>();
    for (const p of r.pairs) load.set(p.seniorAppId, (load.get(p.seniorAppId) ?? 0) + 1);
    assert.equal(Math.min(...load.values()), 1);
    assert.equal(Math.max(...load.values()), 2);
    assert.equal(load.size, 101);
  }
});
