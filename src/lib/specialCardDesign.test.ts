import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CARD_DESIGN } from './eventCardDesign.ts';
import { normalizeSpecialType, parseSpecialPeople, specialCardDesign, specialCardHolder, specialSerial } from './specialCardDesign.ts';

test('normalizeSpecialType cleans input and needs a label', () => {
  assert.equal(normalizeSpecialType({ label: '   ' }), null);
  const t = normalizeSpecialType({ label: 'staff', theme: 'nope', bandColor: 'red', showStudentId: 'yes', allowCheckin: false, sort: 5000 });
  assert.ok(t);
  assert.equal(t.label, 'STAFF');
  assert.equal(t.title, 'STAFF');
  assert.equal(t.theme, 'midnight');
  assert.equal(t.bandColor, '#dc2626');
  assert.equal(t.showStudentId, false);
  assert.equal(t.allowCheckin, false);
  assert.equal(t.sort, 999);
});

test('parseSpecialPeople reads comma and tab separated rows', () => {
  const rows = parseSpecialPeople('สมชาย ใจดี, ชาย, ฝ่ายลงทะเบียน, 6610210123\n\nสมหญิง\tหญิง\t\t12\tSomying@PSU.ac.th\n , ไม่มีชื่อ');
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], { name: 'สมชาย ใจดี', nickname: 'ชาย', position: 'ฝ่ายลงทะเบียน', studentId: '6610210123', email: '', note: '', appId: null });
  assert.equal(rows[1].studentId, '', 'too-short student id is dropped');
  assert.equal(rows[1].email, 'somying@psu.ac.th');
});

test('special card design keeps the event header but forces the type look', () => {
  const d = specialCardDesign(
    { ...DEFAULT_CARD_DESIGN, title: 'รับน้อง 69', requireApproved: true, contactQuestionIds: ['q1'] },
    { theme: 'gold', footerNote: '', showPhoto: false, showStudentId: true }
  );
  assert.equal(d.title, 'รับน้อง 69');
  assert.equal(d.theme, 'gold');
  assert.equal(d.footerNote, DEFAULT_CARD_DESIGN.footerNote);
  assert.equal(d.requireApproved, false);
  assert.deepEqual(d.contactQuestionIds, []);
  assert.equal(d.showPhoto, false);
});

test('special card holder carries the band, position and serial', () => {
  const h = specialCardHolder(
    { id: 7, name: 'สมชาย ใจดี', nickname: '', position: 'ฝ่ายพยาบาล', studentId: '' },
    { label: 'STAFF', title: 'ทีมงาน', bandColor: '#dc2626' },
    { verifyUrl: 'https://x/card/S7.sig' }
  );
  assert.deepEqual(h.band, { text: 'STAFF', color: '#dc2626' });
  assert.equal(h.roleLabel, 'STAFF · ทีมงาน');
  assert.equal(h.pairLabel, 'ฝ่ายพยาบาล');
  assert.equal(h.nickname, null);
  assert.equal(h.serial, 'STAFF-0007');
  assert.equal(specialSerial('V.I.P', 12), 'VIP-0012');
});
