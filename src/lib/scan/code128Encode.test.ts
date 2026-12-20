import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCode128Geometry, code128SvgString, encodeCode128Codes, encodeCode128Runs } from './code128Encode.ts';
import { decodeCode128FromImage, decodeCode128Runs } from './code128Loose.ts';
import { extractStudentId } from './studentCode.ts';

/** เรนเดอร์อาร์เรย์ความกว้างแท่งเป็นภาพ RGBA เพื่อทดสอบสแกนกลับด้วย decodeCode128FromImage */
function renderRunsToRgba(widths: number[], modulePx = 3, quiet = 10) {
  const modules = [quiet, ...widths, quiet];
  const bits: number[] = [];
  modules.forEach((m, idx) => {
    const dark = idx > 0 && idx < modules.length - 1 && (idx - 1) % 2 === 0;
    for (let k = 0; k < m * modulePx; k++) bits.push(dark ? 1 : 0);
  });
  const W = bits.length + 20;
  const H = 80;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const bx = x - 10;
      const inBar = bx >= 0 && bx < bits.length && y >= 10 && y < H - 10;
      const v = inBar && bits[bx] ? 0 : 255;
      const o = (y * W + x) * 4;
      data[o] = data[o + 1] = data[o + 2] = v;
      data[o + 3] = 255;
    }
  }
  return { data, width: W, height: H };
}

test('encodeCode128 ใช้ Code C ที่กระชับสำหรับรหัสนักศึกษา 10 หลัก และถอดรหัสกลับได้ตรงเป๊ะ', () => {
  for (const sid of ['6910210016', '6710210317', '6810210967', '0012345678']) {
    const codes = encodeCode128Codes(sid);
    assert.ok(codes, `ต้องเข้ารหัส ${sid} ได้`);
    assert.equal(codes[0], 105, 'รหัส 10 หลักต้องเริ่มด้วย START_C (105)');
    assert.equal(codes.length, 1 + 5 + 2, '10 หลักใน Code C ใช้แค่ 8 สัญลักษณ์รวม start/checksum/stop');

    const runs = encodeCode128Runs(sid);
    assert.ok(runs);
    assert.equal(decodeCode128Runs(runs, true), sid);

    const decoded = decodeCode128FromImage(renderRunsToRgba(runs));
    assert.equal(decoded, sid);
    assert.equal(extractStudentId(decoded!), sid);
  }
});

test('encodeCode128 รองรับตัวเลขคี่, ข้อความผสม และ token บัตรเช็กอิน', () => {
  const samples = [
    '691021001', // 9 หลัก (เลขคี่)
    '272.AbCdEfGhIjKlMnOpQrStUv', // signed card token (<appId>.<22-char-sig>)
    '1042.a1B2c3D4e5F6g7H8i9J0_-',
    'S6710210317',
    'jomjai.b',
  ];
  for (const text of samples) {
    const runs = encodeCode128Runs(text);
    assert.ok(runs, `ต้องเข้ารหัส ${text} ได้`);
    assert.equal(decodeCode128Runs(runs, true), text, `decodeCode128Runs ต้องถอด ${text} กลับตรง`);
    assert.equal(decodeCode128FromImage(renderRunsToRgba(runs, 2)), text, `decodeCode128FromImage ต้องถอด ${text} กลับตรง`);
  }
});

test('encodeCode128 ปฏิเสธข้อความว่างและอักขระที่ไม่ใช่ ASCII', () => {
  assert.equal(encodeCode128Codes(''), null);
  assert.equal(encodeCode128Codes('ไทย'), null);
  assert.equal(encodeCode128Codes('abc\ndef'), null);
  assert.equal(code128SvgString(''), '');
});

test('code128SvgString สร้าง SVG เวกเตอร์ที่มี quiet zone, path สีดำ และป้ายข้อความปลอดภัย', () => {
  const g = buildCode128Geometry('6910210016', { barHeight: 40, quietModules: 10 });
  assert.ok(g);
  assert.equal(g.viewWidth, 110); // 10 quiet + 90 barcode + 10 quiet
  assert.equal(g.labelText, '6910210016');

  const svg = code128SvgString('272.AbCdEfGhIjKlMnOpQrStUv', { label: 'jomjai.b <test>' });
  assert.ok(svg.startsWith('<svg '));
  assert.ok(svg.includes('shape-rendering="crispEdges"'));
  assert.ok(svg.includes('fill="#000000"'));
  assert.ok(svg.includes('jomjai.b &lt;test&gt;'));
  assert.ok(!svg.includes('<test>'));

  const noLabel = code128SvgString('6910210016', { label: false });
  assert.ok(!noLabel.includes('<text '));
});
