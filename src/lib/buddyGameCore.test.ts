import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  absentRevealTime,
  applySeniorTrack,
  countTracks,
  DEFAULT_BUDDY_GAME,
  isSeniorPlaying,
  isSeniorPlayingWithChoice,
  normalizeBuddyGameSettings,
  normalizeSeniorTracks,
  parseStudentIds,
  planRebalance,
  selfChoiceLock,
  showCsOnCard,
  type RebalancePair,
} from './buddyGameCore.ts';

const seq = () => {
  let i = 0;
  return (n: number) => i++ % n;
};

test('normalizeBuddyGameSettings keeps safe values', () => {
  assert.deepEqual(normalizeBuddyGameSettings(null), DEFAULT_BUDDY_GAME);
  const s = normalizeBuddyGameSettings({ csOnJuniorCard: 'always', seniorEarlyView: true, absentReveal: 'custom', absentRevealAt: 'bad', excludedSeniors: [3, '3', -1, 'x', 7] });
  assert.equal(s.csOnJuniorCard, 'always');
  assert.equal(s.seniorEarlyView, true);
  assert.equal(s.absentReveal, 'off', 'custom without a valid time is off');
  assert.deepEqual(s.excludedSeniors, [3, 7]);
});

test('CS on card and absent reveal time rules', () => {
  const s = { ...DEFAULT_BUDDY_GAME };
  assert.equal(showCsOnCard(s, true, false), false);
  assert.equal(showCsOnCard(s, true, true), true);
  assert.equal(showCsOnCard({ ...s, csOnJuniorCard: 'always' }, true, false), true);
  assert.equal(showCsOnCard({ ...s, csOnJuniorCard: 'off' }, true, true), false);
  assert.equal(showCsOnCard({ ...s, csOnJuniorCard: 'always' }, false, false), false);
  assert.equal(absentRevealTime(s, '2026-12-20T14:00:00Z'), null);
  assert.equal(absentRevealTime({ ...s, absentReveal: 'eventEnd' }, '2026-12-20T14:00:00Z'), Date.parse('2026-12-20T14:00:00Z'));
  assert.equal(absentRevealTime({ ...s, absentReveal: 'custom', absentRevealAt: '2026-12-21T01:00:00.000Z' }, null), Date.parse('2026-12-21T01:00:00Z'));
});

const pair = (matchId: number, seniorAppId: number, found = false): RebalancePair => ({ matchId, juniorAppId: 100 + matchId, seniorAppId, found });

test('planRebalance gives seniors with none a junior from seniors with two', () => {
  // พี่ 1,2,3 มีน้อง 2 คน / พี่ 4,5 ยังไม่มี
  const pairs = [pair(1, 1), pair(2, 1), pair(3, 2), pair(4, 2), pair(5, 3), pair(6, 3)];
  const plan = planRebalance(pairs, [1, 2, 3, 4, 5], { rng: seq() });
  assert.equal(plan.before.zero, 2);
  assert.equal(plan.after.zero, 0);
  assert.ok(plan.after.max - plan.after.min <= 1);
  assert.equal(plan.moves.length, 2);
  assert.ok(plan.moves.every((m) => m.reason === 'balance' && [4, 5].includes(m.toSenior)));
});

test('planRebalance moves juniors away from seniors who do not play and keeps found pairs', () => {
  // พี่ 9 ไม่เล่น — น้อง 2 คนของพี่ 9 (คนหนึ่งเจอกันแล้ว)
  const pairs = [pair(1, 1), pair(2, 9), pair(3, 9, true), pair(4, 2)];
  const plan = planRebalance(pairs, [1, 2, 3], { rng: seq() });
  assert.equal(plan.stuck, 1, 'found pair stays unless moveFound');
  const moved = plan.moves.find((m) => m.matchId === 2)!;
  assert.equal(moved.reason, 'not_playing');
  assert.equal(moved.toSenior, 3, 'goes to the senior with no junior');
  const all = planRebalance(pairs, [1, 2, 3], { rng: seq(), moveFound: true });
  assert.equal(all.stuck, 0);
  assert.equal(all.moves.filter((m) => m.reason === 'not_playing').length, 2);
});

test('planRebalance never moves found pairs when not allowed', () => {
  const pairs = [pair(1, 1, true), pair(2, 1, true), pair(3, 1, true)];
  const plan = planRebalance(pairs, [1, 2], { rng: seq() });
  assert.equal(plan.moves.length, 0);
  assert.equal(plan.after.zero, 1);
});

test('playing cohorts limit which seniors play', () => {
  const s = normalizeBuddyGameSettings({ playingCohorts: ['68', 'x', 68], excludedSeniors: [5] });
  assert.deepEqual(s.playingCohorts, ['68']);
  assert.equal(isSeniorPlaying(s, 1, '6810210001'), true);
  assert.equal(isSeniorPlaying(s, 2, '6710210001'), false);
  assert.equal(isSeniorPlaying(s, 3, null), false, 'no student id = not in any cohort');
  assert.equal(isSeniorPlaying(s, 5, '6810210005'), false, 'excluded wins');
  assert.equal(isSeniorPlaying(DEFAULT_BUDDY_GAME, 2, '6710210001'), true, 'no cohort setting = everyone');
});

test('senior tracks: parse pasted IDs, set, replace and clear', () => {
  const pasted = '1\t6810210591\tภัคธร\n2\t6810210263\tฟา\nxx 123 6810210591';
  assert.deepEqual(parseStudentIds(pasted), ['6810210591', '6810210263']);
  let t = applySeniorTrack({}, ' ICT ', parseStudentIds(pasted), true);
  assert.deepEqual(t, { '6810210591': 'ICT', '6810210263': 'ICT' });
  t = applySeniorTrack(t, 'ICT', ['6810210263', '6810210999'], true);
  assert.deepEqual(t, { '6810210263': 'ICT', '6810210999': 'ICT' });
  t = applySeniorTrack(t, 'DS', ['6810210111'], false);
  assert.deepEqual(countTracks(t), [{ label: 'ICT', count: 2 }, { label: 'DS', count: 1 }]);
  t = applySeniorTrack(t, '', ['6810210999'], false);
  assert.equal(t['6810210999'], undefined);
  assert.deepEqual(normalizeSeniorTracks({ abc: 'ICT', '6810210111': '  ', '6810210222': 'x'.repeat(40) }), { '6810210222': 'x'.repeat(24) });
});

test('senior self choice: skip removes from play only while the menu is on; locks', () => {
  const g = normalizeBuddyGameSettings({ playingCohorts: ['68'], excludedSeniors: [5] });
  assert.equal(g.seniorSelfChoice, true);
  assert.equal(isSeniorPlayingWithChoice(g, 1, '6810210001', null), true);
  assert.equal(isSeniorPlayingWithChoice(g, 1, '6810210001', true), true);
  assert.equal(isSeniorPlayingWithChoice(g, 1, '6810210001', false), false);
  assert.equal(isSeniorPlayingWithChoice(g, 1, '6710210001', true), false);
  const off = { ...g, seniorSelfChoice: false };
  assert.equal(isSeniorPlayingWithChoice(off, 1, '6810210001', false), true);

  const at = Date.parse('2026-12-15T00:00:00Z');
  assert.equal(selfChoiceLock(g, { appId: 1, studentId: '6810210001', published: false, now: at }), null);
  assert.equal(selfChoiceLock(off, { appId: 1, studentId: '6810210001', published: false }), 'off');
  assert.equal(selfChoiceLock(g, { appId: 5, studentId: '6810210005', published: false }), 'admin');
  assert.equal(selfChoiceLock(g, { appId: 1, studentId: '6710210001', published: false }), 'admin');
  assert.equal(selfChoiceLock(g, { appId: 1, studentId: '6810210001', published: true }), 'published');
  const dl = normalizeBuddyGameSettings({ selfChoiceUntil: '2026-12-14T00:00:00Z' });
  assert.equal(selfChoiceLock(dl, { appId: 1, studentId: '6810210001', published: false, now: at }), 'deadline');
  assert.equal(normalizeBuddyGameSettings({ seniorSelfChoice: false, selfChoiceUntil: 'nope' }).selfChoiceUntil, null);
});
