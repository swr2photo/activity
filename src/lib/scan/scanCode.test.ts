import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractStudentId } from './studentCode.ts';
import { createReadConfirmer, isMatrixFormat } from './scanConfirm.ts';

test('extractStudentId reads common student-card barcode shapes', () => {
  assert.equal(extractStudentId('6710210317'), '6710210317');
  assert.equal(extractStudentId('*6710210317*'), '6710210317');
  assert.equal(extractStudentId(' 6710-210-317 '), '6710210317');
  assert.equal(extractStudentId('S6710210317'), '6710210317');
  assert.equal(extractStudentId('ID:6710210317'), '6710210317');
  assert.equal(extractStudentId('0006710210317'), '6710210317');
  assert.equal(extractStudentId('6710210317@psu.ac.th'), '6710210317');
  assert.equal(extractStudentId('6710210317\u001d'), '6710210317');
});

test('extractStudentId refuses to guess', () => {
  assert.equal(extractStudentId('6710210317 6710210318'), null, 'two ids');
  assert.equal(extractStudentId('1234'), null);
  assert.equal(extractStudentId('https://event.psuscc.club/card/123.abc'), null);
  assert.equal(extractStudentId('ROOM 4021 ID 6710210317'), null, 'another number nearby');
});

test('read confirmer: QR at once, linear barcodes need two matching reads', () => {
  let t = 0;
  const confirm = createReadConfirmer({ need: 2, windowMs: 1000, now: () => t });
  assert.equal(confirm('https://x/card/1', 'QRCode'), 'https://x/card/1');
  assert.equal(confirm('6710210317', 'Code39'), null);
  t = 200;
  assert.equal(confirm('6710210318', 'Code39'), null, 'different read restarts the count');
  t = 400;
  assert.equal(confirm('6710210318', 'Code39'), '6710210318');
  t = 500;
  assert.equal(confirm('6710210318', 'Code39'), null, 'resets after confirming');
  t = 3000;
  assert.equal(confirm('6710210318', 'Code39'), null, 'too slow, starts again');
  assert.equal(isMatrixFormat('QR Code'), true);
  assert.equal(isMatrixFormat('code_128'), false);
});
