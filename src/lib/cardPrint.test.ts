import { test } from 'node:test';
import assert from 'node:assert/strict';
import { A4, backOrder, paginate, printScale, sheetGrid } from './cardPrint.ts';

test('sheetGrid fits cards on A4 with margins', () => {
  const s = sheetGrid('cr80');
  assert.equal(s.cols, 3);
  assert.equal(s.rows, 3);
  assert.equal(s.perPage, 9);
  assert.ok(s.originX >= 5 && s.originY >= 5);
  assert.ok(s.originX * 2 + s.cols * s.cardW + (s.cols - 1) * s.gap <= A4.w + 0.01);
  assert.ok(s.originY * 2 + s.rows * s.cardH + (s.rows - 1) * s.gap <= A4.h + 0.01);
  assert.equal(sheetGrid('md').perPage, 6);
  assert.equal(sheetGrid('lg').perPage, 4);
});

test('paginate splits evenly', () => {
  assert.deepEqual(paginate([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(paginate([], 9), []);
});

test('backOrder mirrors each row for long-edge duplex', () => {
  assert.deepEqual(backOrder([1, 2, 3, 4, 5, 6], 3), [3, 2, 1, 6, 5, 4]);
  // แถวสุดท้ายไม่เต็ม: ช่องว่างอยู่ฝั่งซ้ายของด้านหลัง
  assert.deepEqual(backOrder([1, 2, 3, 4], 3), [3, 2, 1, null, null, 4]);
});

test('printScale targets about 300 dpi', () => {
  assert.equal(printScale('cr80'), 1);
  assert.ok(printScale('lg') > printScale('md'));
});
