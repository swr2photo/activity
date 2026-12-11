import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveKioskTheme, seasonalTheme } from './kioskThemes.ts';

const th = (iso: string) => new Date(`${iso}T12:00:00+07:00`);

test('seasonalTheme picks the festival for Thai dates', () => {
  assert.equal(seasonalTheme(th('2026-12-11')), 'christmas');
  assert.equal(seasonalTheme(th('2026-12-26')), 'christmas');
  assert.equal(seasonalTheme(th('2026-12-27')), 'newyear');
  assert.equal(seasonalTheme(th('2027-01-10')), 'newyear');
  assert.equal(seasonalTheme(th('2027-02-06')), 'cny');
  assert.equal(seasonalTheme(th('2027-02-14')), 'valentine');
  assert.equal(seasonalTheme(th('2027-04-13')), 'songkran');
  assert.equal(seasonalTheme(th('2026-11-20')), 'loykrathong');
  assert.equal(seasonalTheme(th('2026-08-15')), 'classic');
});

test('seasonalTheme uses Thai time near midnight', () => {
  // 26 ธ.ค. 23:30 น. เวลาไทย = 16:30 UTC → ยังเป็นคริสต์มาส
  assert.equal(seasonalTheme(new Date('2026-12-26T16:30:00Z')), 'christmas');
  // 27 ธ.ค. 00:30 น. เวลาไทย = 26 ธ.ค. 17:30 UTC → ปีใหม่แล้ว
  assert.equal(seasonalTheme(new Date('2026-12-26T17:30:00Z')), 'newyear');
});

test('resolveKioskTheme honours a manual choice', () => {
  assert.equal(resolveKioskTheme('songkran', th('2026-12-11')).id, 'songkran');
  assert.equal(resolveKioskTheme('auto', th('2026-12-11')).id, 'christmas');
});
