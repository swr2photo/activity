import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSignupImportTemplateHeaders,
  parseDelimitedTable,
  parseSignupRowsFromMatrix,
  parseSignupText,
} from './signupImport.ts';

test('parseDelimitedTable handles CSV quotes and TSV tabs', () => {
  const csv = 'รหัสนักศึกษา,ชื่อ,หมายเหตุ\n6910210001,สมชาย,"แพ้อาหารทะเล, ถั่ว"';
  assert.deepEqual(parseDelimitedTable(csv), [
    ['รหัสนักศึกษา', 'ชื่อ', 'หมายเหตุ'],
    ['6910210001', 'สมชาย', 'แพ้อาหารทะเล, ถั่ว'],
  ]);

  const tsv = '6910210001\tนายสมชาย ใจดี\n6910210002\tนางสาวสมหญิง รักเรียน';
  assert.deepEqual(parseDelimitedTable(tsv), [
    ['6910210001', 'นายสมชาย ใจดี'],
    ['6910210002', 'นางสาวสมหญิง รักเรียน'],
  ]);
});

test('parseSignupRowsFromMatrix maps core fields, custom form questions, and auto-fills PSU email', () => {
  const questions = [
    { id: 'nickname', question: 'ชื่อเล่น', type: 'text' as const },
    { id: 'ig', question: 'instagram user ', type: 'text' as const },
  ];
  const matrix = [
    ['รหัสนักศึกษา', 'คำนำหน้า', 'ชื่อ', 'นามสกุล', 'ชื่อเล่น', 'instagram user', 'เช็กอิน', 'หมายเหตุ'],
    ['6910210001', 'นาย', 'สมชาย', 'ใจดี', 'ชาย', 'somchai_psu', 'เช็กอินแล้ว', 'ลงทะเบียนหน้างาน'],
    ['6910210002', '', 'นางสาวสมหญิง รักเรียน', '', 'หญิง', '@somying', '', ''],
  ];

  const res = parseSignupRowsFromMatrix(matrix, questions);
  assert.equal(res.hasHeader, true);
  assert.equal(res.errors.length, 0);
  assert.equal(res.rows.length, 2);

  assert.equal(res.rows[0].studentId, '6910210001');
  assert.equal(res.rows[0].email, '6910210001@psu.ac.th');
  assert.equal(res.rows[0].checkedIn, true);
  assert.deepEqual(res.rows[0].answers, { nickname: 'ชาย', ig: 'somchai_psu' });

  assert.equal(res.rows[1].title, 'นางสาว');
  assert.equal(res.rows[1].firstName, 'สมหญิง');
  assert.equal(res.rows[1].lastName, 'รักเรียน');
  assert.deepEqual(res.rows[1].answers, { nickname: 'หญิง', ig: '@somying' });
});

test('parseSignupText parses headerless pasted lines and flags duplicates', () => {
  const text = [
    '6910210010 นายกรภัทร์ รัตนแก้วมณี',
    '6910210011 น.ส.กวินทิพย์ ใจสบาย 6910210011@psu.ac.th',
    '6910210010 นายกรภัทร์ รัตนแก้วมณี',
  ].join('\n');

  const res = parseSignupText(text);
  assert.equal(res.hasHeader, false);
  assert.equal(res.rows.length, 2);
  assert.equal(res.errors.length, 1);
  assert.equal(res.rows[0].firstName, 'กรภัทร์');
  assert.equal(res.rows[1].title, 'นางสาว');
  assert.equal(res.rows[1].email, '6910210011@psu.ac.th');
});

test('buildSignupImportTemplateHeaders includes custom questions', () => {
  const headers = buildSignupImportTemplateHeaders([
    { id: 'q1', question: 'ชื่อเล่น' },
    { id: 'q2', question: 'instagram user ' },
  ]);
  assert.deepEqual(headers, [
    'รหัสนักศึกษา',
    'คำนำหน้า',
    'ชื่อ',
    'นามสกุล',
    'อีเมล',
    'ชื่อเล่น',
    'instagram user',
    'หมายเหตุ',
  ]);
});
