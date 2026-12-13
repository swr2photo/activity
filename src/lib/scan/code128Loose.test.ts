import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CODE128_PATTERNS, code128Checksum, code128Text, decodeCode128FromImage, decodeCode128Runs } from './code128Loose.ts';

/** สร้างความกว้างแท่งของ Code 128 จากลำดับรหัส (start … ข้อมูล) — เติม checksum + ตัวหยุดให้ */
function encode(codes: number[]): number[] {
  const all = [...codes, code128Checksum(codes), 106];
  const widths: number[] = [];
  for (const c of all) widths.push(...CODE128_PATTERNS[c]);
  widths.push(2); // บาร์ปิดท้ายตัวหยุด
  return widths;
}

/** วาดบาร์โค้ดลงภาพ RGBA: พื้นหลังมืด, ขอบขาวแค่ 2 โมดูล (เหมือนบัตรดิจิทัล), แนวตั้งหรือแนวนอน */
function render(widths: number[], { module = 3, vertical = false, reverse = false } = {}) {
  const modules = [2, ...(reverse ? [...widths].reverse() : widths), 2];
  const bits: number[] = [];
  modules.forEach((m, i) => {
    // ช่องแรก/สุดท้าย = ขอบขาว; ในบาร์โค้ด แท่งคู่ = มืด
    const dark = i > 0 && i < modules.length - 1 && (i - 1) % 2 === 0;
    for (let k = 0; k < m * module; k++) bits.push(dark ? 1 : 0);
  });
  const pad = 40;
  const len = bits.length + pad * 2;
  const thick = 60;
  const W = vertical ? thick + pad * 2 : len;
  const H = vertical ? len : thick + pad * 2;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const along = vertical ? y - pad : x - pad;
      const across = vertical ? x - pad : y - pad;
      let v = 25; // พื้นหลังมืด (หน้าจอแอป)
      if (along >= 0 && along < bits.length && across >= 0 && across < thick) v = bits[along] ? 10 : 245;
      const o = (y * W + x) * 4;
      data[o] = data[o + 1] = data[o + 2] = v;
      data[o + 3] = 255;
    }
  return { data, width: W, height: H };
}

const studentCodes = [105, 67, 10, 21, 3, 17]; // Code C: "6710210317"

test('checksum and text decoding across code sets', () => {
  assert.equal(code128Checksum(studentCodes), 43);
  assert.equal(code128Text([...studentCodes, 43]), '6710210317');
  // Code B "S" แล้วสลับเป็น C สำหรับตัวเลข
  assert.equal(code128Text([104, 51, 99, 67, 10, 21, 3, 17, 0]), 'S6710210317');
  // Code A ตัวพิมพ์ใหญ่ + shift ไป B หนึ่งตัว
  assert.equal(code128Text([103, 33, 98, 66, 34, 0]), 'AbB');
});

test('reads a digital-card barcode with no quiet zone, both orientations and directions', () => {
  const widths = encode(studentCodes);
  assert.equal(decodeCode128FromImage(render(widths)), '6710210317');
  assert.equal(decodeCode128FromImage(render(widths, { vertical: true })), '6710210317');
  assert.equal(decodeCode128FromImage(render(widths, { vertical: true, reverse: true })), '6710210317', 'upside down');
  assert.equal(decodeCode128FromImage(render(widths, { module: 2 })), '6710210317', 'small modules');
});

test('accept filter and rejects bad checksums', () => {
  const widths = encode(studentCodes);
  assert.equal(decodeCode128FromImage(render(widths), { accept: () => false }), null);
  // เปลี่ยนตัวข้อมูลตัวหนึ่งโดยไม่แก้ checksum → ต้องไม่อ่าน
  const bad = [...widths];
  bad.splice(6, 6, ...CODE128_PATTERNS[68]);
  assert.equal(decodeCode128Runs(bad, true), null);
  assert.equal(decodeCode128FromImage(render(bad)), null);
});

test('ignores images without a barcode', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const W = 320;
  const H = 240;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const v = rnd() < 0.5 ? 20 : 235;
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }
  assert.equal(decodeCode128FromImage({ data, width: W, height: H }), null);
});
