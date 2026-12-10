import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BUDDY_SCAN,
  extractCardToken,
  normalizeBuddyScanSettings,
  scanLockedUntil,
  scanWindowOpen,
  wrongScansLeft,
} from './buddyScanCore.ts';

const TOKEN = '123.abcdefghijklmnopqrstuv';

test('extractCardToken reads badge URLs and bare tokens only', () => {
  assert.equal(extractCardToken(`https://event.psuscc.club/card/${TOKEN}`), TOKEN);
  assert.equal(extractCardToken(`https://event.psuscc.club/card/${TOKEN}?x=1`), TOKEN);
  assert.equal(extractCardToken(TOKEN), TOKEN);
  assert.equal(extractCardToken('https://example.com/r/abc'), null);
  assert.equal(extractCardToken('123.short'), null);
  assert.equal(extractCardToken(''), null);
});

test('normalizeBuddyScanSettings fills defaults and clamps numbers', () => {
  assert.deepEqual(normalizeBuddyScanSettings(null), DEFAULT_BUDDY_SCAN);
  const s = normalizeBuddyScanSettings({ enabled: true, revealOnScan: false, maxWrongScans: 99, lockMinutes: 0 });
  assert.equal(s.enabled, true);
  assert.equal(s.revealOnScan, false);
  assert.equal(s.checkInOnScan, true);
  assert.equal(s.maxWrongScans, 20);
  assert.equal(s.lockMinutes, 1);
});

test('scanWindowOpen allows 3h before start to 6h after end', () => {
  const start = '2026-12-20T10:00:00.000Z';
  const end = '2026-12-20T13:00:00.000Z';
  assert.equal(scanWindowOpen(start, end, Date.parse('2026-12-20T06:59:00.000Z')), false);
  assert.equal(scanWindowOpen(start, end, Date.parse('2026-12-20T07:01:00.000Z')), true);
  assert.equal(scanWindowOpen(start, end, Date.parse('2026-12-20T18:59:00.000Z')), true);
  assert.equal(scanWindowOpen(start, end, Date.parse('2026-12-20T19:01:00.000Z')), false);
  assert.equal(scanWindowOpen(null, null), true);
});

test('wrong-scan lock kicks in after the limit and lifts after the window', () => {
  const s = { maxWrongScans: 3, lockMinutes: 10 };
  const now = Date.parse('2026-12-20T10:00:00.000Z');
  const min = 60_000;
  const wrong = [now - 9 * min, now - 5 * min, now - 1 * min];
  assert.equal(wrongScansLeft(wrong.slice(0, 2), s, now), 1);
  assert.equal(scanLockedUntil(wrong.slice(0, 2), s, now), null);
  assert.equal(scanLockedUntil(wrong, s, now), now + 1 * min);
  assert.equal(scanLockedUntil(wrong, s, now + 2 * min), null);
  assert.equal(scanLockedUntil(wrong, { maxWrongScans: 0, lockMinutes: 10 }, now), null);
});
