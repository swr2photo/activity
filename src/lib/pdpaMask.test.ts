import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maskIdsInText, maskName, maskStudentId } from './pdpaMask.ts';

test('maskName drops the title and hides most of the name', () => {
  assert.equal(maskName('นายสมชาย ใจดี'), 'สม••• ใ••');
  assert.equal(maskName('นางสาวมิว ใจดีมาก'), 'มิ•• ใ••••');
  assert.equal(maskName('Alexander Smith'), 'Al••••• S••••');
  assert.equal(maskName(''), '');
  assert.equal(maskName(null), '');
  assert.ok(!maskName('นายสมชาย ใจดี').includes('สมชาย'));
});

test('maskStudentId keeps only the prefix and last two digits', () => {
  assert.equal(maskStudentId('6710210317'), '6710••••17');
  assert.equal(maskStudentId('12345'), '12•••');
  assert.equal(maskStudentId(null), null);
});

test('maskIdsInText hides student IDs inside messages', () => {
  assert.equal(maskIdsInText('ไม่พบรหัส 6710210317 ในรายชื่อ'), 'ไม่พบรหัส 6710••••17 ในรายชื่อ');
  assert.equal(maskIdsInText('เช็กอินสำเร็จ'), 'เช็กอินสำเร็จ');
});
