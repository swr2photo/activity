/**
 * ตัวอ่าน Code 128 แบบผ่อนปรน — ทางสำรองเมื่อ ZXing / BarcodeDetector อ่านไม่ได้
 *
 * บัตรนักศึกษาดิจิทัล (เช่น บัตร PSU บนแอปมือถือ) วาดแถบบาร์ชนขอบบัตร มีขอบขาวแค่ราว 2 โมดูล
 * แต่มาตรฐานกำหนดขอบขาว (quiet zone) 10 โมดูล — พอกล้องเห็นพื้นหลังมืดรอบบัตร ตัวอ่านมาตรฐานจึงไม่ยอมอ่าน
 * ตัวนี้ไม่ตรวจขอบขาว แต่ตรวจรูปแบบทุกตัวอักษร, ความกว้างที่สม่ำเสมอ, ตัวหยุด และ checksum
 * (ผู้เรียกควรรับเฉพาะข้อความที่เป็นรหัสนักศึกษา เพื่อกันอ่านผิดอีกชั้น)
 *
 * ไม่พึ่ง DOM — ทดสอบได้ใน Node
 */

/** ความกว้างบาร์/ช่องว่างของรหัส 0–106 (106 = ตัวหยุด ไม่รวมบาร์ปิดท้าย 2 โมดูล) */
export const CODE128_PATTERNS: ReadonlyArray<readonly number[]> = [
  [2, 1, 2, 2, 2, 2], [2, 2, 2, 1, 2, 2], [2, 2, 2, 2, 2, 1], [1, 2, 1, 2, 2, 3], [1, 2, 1, 3, 2, 2],
  [1, 3, 1, 2, 2, 2], [1, 2, 2, 2, 1, 3], [1, 2, 2, 3, 1, 2], [1, 3, 2, 2, 1, 2], [2, 2, 1, 2, 1, 3],
  [2, 2, 1, 3, 1, 2], [2, 3, 1, 2, 1, 2], [1, 1, 2, 2, 3, 2], [1, 2, 2, 1, 3, 2], [1, 2, 2, 2, 3, 1],
  [1, 1, 3, 2, 2, 2], [1, 2, 3, 1, 2, 2], [1, 2, 3, 2, 2, 1], [2, 2, 3, 2, 1, 1], [2, 2, 1, 1, 3, 2],
  [2, 2, 1, 2, 3, 1], [2, 1, 3, 2, 1, 2], [2, 2, 3, 1, 1, 2], [3, 1, 2, 1, 3, 1], [3, 1, 1, 2, 2, 2],
  [3, 2, 1, 1, 2, 2], [3, 2, 1, 2, 2, 1], [3, 1, 2, 2, 1, 2], [3, 2, 2, 1, 1, 2], [3, 2, 2, 2, 1, 1],
  [2, 1, 2, 1, 2, 3], [2, 1, 2, 3, 2, 1], [2, 3, 2, 1, 2, 1], [1, 1, 1, 3, 2, 3], [1, 3, 1, 1, 2, 3],
  [1, 3, 1, 3, 2, 1], [1, 1, 2, 3, 1, 3], [1, 3, 2, 1, 1, 3], [1, 3, 2, 3, 1, 1], [2, 1, 1, 3, 1, 3],
  [2, 3, 1, 1, 1, 3], [2, 3, 1, 3, 1, 1], [1, 1, 2, 1, 3, 3], [1, 1, 2, 3, 3, 1], [1, 3, 2, 1, 3, 1],
  [1, 1, 3, 1, 2, 3], [1, 1, 3, 3, 2, 1], [1, 3, 3, 1, 2, 1], [3, 1, 3, 1, 2, 1], [2, 1, 1, 3, 3, 1],
  [2, 3, 1, 1, 3, 1], [2, 1, 3, 1, 1, 3], [2, 1, 3, 3, 1, 1], [2, 1, 3, 1, 3, 1], [3, 1, 1, 1, 2, 3],
  [3, 1, 1, 3, 2, 1], [3, 3, 1, 1, 2, 1], [3, 1, 2, 1, 1, 3], [3, 1, 2, 3, 1, 1], [3, 3, 2, 1, 1, 1],
  [3, 1, 4, 1, 1, 1], [2, 2, 1, 4, 1, 1], [4, 3, 1, 1, 1, 1], [1, 1, 1, 2, 2, 4], [1, 1, 1, 4, 2, 2],
  [1, 2, 1, 1, 2, 4], [1, 2, 1, 4, 2, 1], [1, 4, 1, 1, 2, 2], [1, 4, 1, 2, 2, 1], [1, 1, 2, 2, 1, 4],
  [1, 1, 2, 4, 1, 2], [1, 2, 2, 1, 1, 4], [1, 2, 2, 4, 1, 1], [1, 4, 2, 1, 1, 2], [1, 4, 2, 2, 1, 1],
  [2, 4, 1, 2, 1, 1], [2, 2, 1, 1, 1, 4], [4, 1, 3, 1, 1, 1], [2, 4, 1, 1, 1, 2], [1, 3, 4, 1, 1, 1],
  [1, 1, 1, 2, 4, 2], [1, 2, 1, 1, 4, 2], [1, 2, 1, 2, 4, 1], [1, 1, 4, 2, 1, 2], [1, 2, 4, 1, 1, 2],
  [1, 2, 4, 2, 1, 1], [4, 1, 1, 2, 1, 2], [4, 2, 1, 1, 1, 2], [4, 2, 1, 2, 1, 1], [2, 1, 2, 1, 4, 1],
  [2, 1, 4, 1, 2, 1], [4, 1, 2, 1, 2, 1], [1, 1, 1, 1, 4, 3], [1, 1, 1, 3, 4, 1], [1, 3, 1, 1, 4, 1],
  [1, 1, 4, 1, 1, 3], [1, 1, 4, 3, 1, 1], [4, 1, 1, 1, 1, 3], [4, 1, 1, 3, 1, 1], [1, 1, 3, 1, 4, 1],
  [1, 1, 4, 1, 3, 1], [3, 1, 1, 1, 4, 1], [4, 1, 1, 1, 3, 1], [2, 1, 1, 4, 1, 2], [2, 1, 1, 2, 1, 4],
  [2, 1, 1, 2, 3, 2], [2, 3, 3, 1, 1, 1],
];

const START_A = 103;
const START_C = 105;
const STOP = 106;
/** ผลรวมความคลาดเคลื่อน (หน่วยโมดูล) ต่อหนึ่งตัวอักษรที่ยอมรับ / ต่อหนึ่งแท่ง */
const MAX_TOTAL_VARIANCE = 2.2;
const MAX_ELEMENT_VARIANCE = 0.8;
/** ความกว้างตัวอักษรเปลี่ยนได้ไม่เกินเท่านี้จากตัวก่อนหน้า (มุมกล้องเอียงทำให้ค่อย ๆ เปลี่ยน) */
const MAX_WIDTH_DRIFT = 0.3;
const MAX_SYMBOLS = 48;

type Match = { code: number; width: number };

/** เทียบ 6 แท่งที่ตำแหน่ง i กับตารางรหัส → รหัสที่ใกล้สุด (ถ้าใกล้พอ) */
function matchSymbol(w: ArrayLike<number>, i: number, only?: (code: number) => boolean): Match | null {
  let total = 0;
  for (let k = 0; k < 6; k++) total += w[i + k];
  if (!(total > 0)) return null;
  const unit = total / 11;
  let best = -1;
  let bestDist = Infinity;
  for (let code = 0; code < CODE128_PATTERNS.length; code++) {
    if (only && !only(code)) continue;
    const p = CODE128_PATTERNS[code];
    let dist = 0;
    let ok = true;
    for (let k = 0; k < 6; k++) {
      const d = Math.abs(w[i + k] / unit - p[k]);
      if (d > MAX_ELEMENT_VARIANCE) {
        ok = false;
        break;
      }
      dist += d;
    }
    if (ok && dist < bestDist) {
      bestDist = dist;
      best = code;
    }
  }
  return best >= 0 && bestDist <= MAX_TOTAL_VARIANCE ? { code: best, width: total } : null;
}

/** แปลงลำดับรหัส (start … ข้อมูล … checksum) → ข้อความ */
export function code128Text(codes: readonly number[]): string | null {
  let set: 'A' | 'B' | 'C' = codes[0] === START_A ? 'A' : codes[0] === START_C ? 'C' : 'B';
  let shift = false;
  let out = '';
  for (let k = 1; k < codes.length - 1; k++) {
    const c = codes[k];
    const cur = shift ? (set === 'A' ? 'B' : 'A') : set;
    shift = false;
    if (cur === 'C') {
      if (c < 100) out += String(c).padStart(2, '0');
      else if (c === 100) set = 'B';
      else if (c === 101) set = 'A';
      else if (c !== 102) return null; // 102 = FNC1 ข้ามได้
      continue;
    }
    if (c < 96) {
      out += String.fromCharCode(cur === 'B' ? c + 32 : c < 64 ? c + 32 : c - 64);
    } else if (c === 98) shift = true;
    else if (c === 99) set = 'C';
    else if (cur === 'A' && c === 100) set = 'B';
    else if (cur === 'B' && c === 101) set = 'A';
    else if (c >= START_A) return null; // start/stop กลางข้อมูล = อ่านผิด
    // 96, 97, 102 และ FNC4 (A:101 / B:100) = ตัวควบคุม ไม่มีตัวอักษร
  }
  return out;
}

/** checksum ของ Code 128: (start + Σ ลำดับ × ค่า) mod 103 */
export function code128Checksum(codes: readonly number[]): number {
  let sum = codes[0];
  for (let k = 1; k < codes.length; k++) sum += k * codes[k];
  return sum % 103;
}

/** อ่านต่อจากตัวเริ่มที่ตำแหน่ง i จนเจอตัวหยุด */
function readFrom(w: ArrayLike<number>, i: number, start: Match): string | null {
  const n = w.length;
  const codes = [start.code];
  let unit = start.width / 11;
  let pos = i + 6;
  while (pos + 6 < n && codes.length <= MAX_SYMBOLS) {
    const m = matchSymbol(w, pos);
    if (!m) return null;
    const u = m.width / 11;
    if (Math.abs(u - unit) / unit > MAX_WIDTH_DRIFT) return null;
    if (m.code === STOP) {
      // บาร์ปิดท้ายของตัวหยุดกว้าง 2 โมดูล
      const bar = w[pos + 6] / u;
      if (bar < 1.2 || bar > 3) return null;
      if (codes.length < 3) return null; // ต้องมีข้อมูลอย่างน้อย 1 ตัว + checksum
      const data = codes.slice(0, -1);
      if (code128Checksum(data) !== codes[codes.length - 1]) return null;
      return code128Text(codes);
    }
    if (m.code >= START_A) return null;
    codes.push(m.code);
    unit = unit * 0.7 + u * 0.3;
    pos += 6;
  }
  return null;
}

/** อ่านจากความกว้างแท่งตามลำดับ (แท่งแรกมืดหรือสว่าง) — ลองทั้งสองทิศ (บัตรกลับหัว / กล้องกลับด้าน) */
export function decodeCode128Runs(widths: readonly number[], firstDark: boolean): string | null {
  const forward = (w: readonly number[], darkAt0: boolean): string | null => {
    for (let i = darkAt0 ? 0 : 1; i + 13 < w.length; i += 2) {
      const start = matchSymbol(w, i, (c) => c >= START_A && c <= START_C);
      if (!start) continue;
      const text = readFrom(w, i, start);
      if (text) return text;
    }
    return null;
  };
  const hit = forward(widths, firstDark);
  if (hit) return hit;
  const rev = [...widths].reverse();
  const lastDark = (widths.length - 1) % 2 === 0 ? firstDark : !firstDark;
  return forward(rev, lastDark);
}

/** ค่าต่ำสุด/สูงสุดในหน้าต่าง [i-r, i+r] แบบ O(n) */
function slidingExtrema(s: Float32Array, r: number, pickMax: boolean): Float32Array {
  const n = s.length;
  const out = new Float32Array(n);
  const dq = new Int32Array(n);
  let head = 0;
  let tail = 0;
  const better = (a: number, b: number) => (pickMax ? a >= b : a <= b);
  let next = 0;
  for (let i = 0; i < n; i++) {
    const hi = Math.min(n - 1, i + r);
    while (next <= hi) {
      while (tail > head && better(s[next], s[dq[tail - 1]])) tail--;
      dq[tail++] = next++;
    }
    while (dq[head] < i - r) head++;
    out[i] = s[dq[head]];
  }
  return out;
}

/**
 * เส้นความสว่าง (0–255) → ความกว้างแท่งมืด/สว่าง
 * ใช้ค่ากลางของ min/max ในหน้าต่างรอบ ๆ (ทนแสงไม่สม่ำเสมอ/แสงสะท้อนจอ) และหาขอบแบบละเอียดกว่าพิกเซล
 */
export function lineRuns(lum: ArrayLike<number>): { widths: number[]; firstDark: boolean } | null {
  const n = lum.length;
  if (n < 40) return null;
  const s = new Float32Array(n);
  let lo = 255;
  let hi = 0;
  for (let i = 0; i < n; i++) {
    const v = (lum[Math.max(0, i - 1)] + 2 * lum[i] + lum[Math.min(n - 1, i + 1)]) / 4;
    s[i] = v;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (hi - lo < 40) return null;
  const globalT = (lo + hi) / 2;
  const minLocal = Math.max(24, (hi - lo) * 0.25);
  const r = Math.max(6, Math.round(n / 48));
  const mn = slidingExtrema(s, r, false);
  const mx = slidingExtrema(s, r, true);
  const thr = new Float32Array(n);
  for (let i = 0; i < n; i++) thr[i] = mx[i] - mn[i] >= minLocal ? (mx[i] + mn[i]) / 2 : globalT;

  let prev = s[0] < thr[0];
  const firstDark = prev;
  const edges = [0];
  for (let i = 1; i < n; i++) {
    const d = s[i] < thr[i];
    if (d === prev) continue;
    const t = (thr[i - 1] + thr[i]) / 2;
    const a = s[i - 1];
    const b = s[i];
    const f = a === b ? 0.5 : Math.min(1, Math.max(0, (t - a) / (b - a)));
    edges.push(i - 1 + f);
    prev = d;
  }
  edges.push(n);
  const widths: number[] = [];
  for (let k = 1; k < edges.length; k++) widths.push(Math.max(0.01, edges[k] - edges[k - 1]));
  return { widths, firstDark };
}

export type RgbaImage = { data: ArrayLike<number>; width: number; height: number };

/**
 * หา Code 128 ในภาพ: ไล่เส้นแนวนอนและแนวตั้ง (เริ่มจากกลางภาพ) จนเจอผลที่ accept ยอมรับ
 * - phase (0–1) เลื่อนตำแหน่งเส้น — สลับค่าทีละเฟรมให้ครอบคลุมภาพมากขึ้น
 * - angle (องศา) เอียงเส้นสแกน — เส้นตรงอ่านได้เมื่อบัตรเอียงไม่เกิน ~8° สลับมุมทีละเฟรมเพื่ออ่านบัตรที่ถือเอียง
 */
export function decodeCode128FromImage(
  img: RgbaImage,
  {
    lines = 24,
    phase = 0.5,
    angle = 0,
    accept = () => true,
  }: { lines?: number; phase?: number; angle?: number; accept?: (text: string) => boolean } = {}
): string | null {
  const { data, width: w, height: h } = img;
  if (w < 40 || h < 40) return null;
  const lumAt = (x: number, y: number) => {
    const o = (y * w + x) * 4;
    return (data[o] * 77 + data[o + 1] * 150 + data[o + 2] * 29) / 256;
  };
  const slope = Math.tan((angle * Math.PI) / 180);
  // เรียงเส้นจากกลางออกไปขอบ (บัตรมักอยู่กลางกรอบ)
  const order = Array.from({ length: lines }, (_, k) => k).sort((a, b) => Math.abs(a - (lines - 1) / 2) - Math.abs(b - (lines - 1) / 2));
  const buf = new Float32Array(Math.max(w, h));
  const tryLine = (len: number) => {
    if (len < 40) return null;
    const runs = lineRuns(buf.subarray(0, len));
    if (!runs) return null;
    const text = decodeCode128Runs(runs.widths, runs.firstDark);
    return text && accept(text) ? text : null;
  };
  for (const k of order) {
    // แนวนอน: เส้นผ่าน (w/2, y) เอียงตาม slope — เก็บเฉพาะช่วงที่อยู่ในภาพ (เฉลี่ย 3 แถวลดสัญญาณรบกวน)
    const y0 = (h * (k + phase)) / lines;
    let len = 0;
    for (let x = 0; x < w; x++) {
      const y = Math.round(y0 + (x - w / 2) * slope);
      if (y < 1 || y > h - 2) {
        if (len) break;
        continue;
      }
      buf[len++] = (lumAt(x, y - 1) + lumAt(x, y) + lumAt(x, y + 1)) / 3;
    }
    const a = tryLine(len);
    if (a) return a;
    // แนวตั้ง (บัตรดิจิทัลบนมือถือมักหมุนบาร์โค้ดตั้ง)
    const x0 = (w * (k + phase)) / lines;
    len = 0;
    for (let y = 0; y < h; y++) {
      const x = Math.round(x0 - (y - h / 2) * slope);
      if (x < 1 || x > w - 2) {
        if (len) break;
        continue;
      }
      buf[len++] = (lumAt(x - 1, y) + lumAt(x, y) + lumAt(x + 1, y)) / 3;
    }
    const b = tryLine(len);
    if (b) return b;
  }
  return null;
}
