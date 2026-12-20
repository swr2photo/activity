/**
 * ตัวเข้ารหัสและสร้างบาร์โค้ด Code 128 (SVG เวกเตอร์ — ไม่พึ่งไลบรารีภายนอก)
 * - ใช้ตาราง CODE128_PATTERNS และ code128Checksum ร่วมกับตัวอ่าน code128Loose
 * - เลือก Code 128C อัตโนมัติสำหรับรหัสนักศึกษา (ตัวเลขล้วน เช่น 6910210016 → กว้างแค่ 90 โมดูล สแกนติดง่ายมาก)
 * - รองรับ ASCII ที่พิมพ์ได้ทุกตัว (เช่น token บัตร <appId>.<sig> สำหรับผู้สมัครที่ไม่มีรหัสนักศึกษา 8–12 หลัก)
 * - วาดด้วย SVG <path fill="#000000"> จึงพิมพ์เป็นสีดำคมชัดเสมอ แม้เบราว์เซอร์ไม่ได้ติ๊ก "Background graphics"
 */
import { CODE128_PATTERNS, code128Checksum } from './code128Loose.ts';

const START_B = 104;
const START_C = 105;
const CODE_C = 99;
const CODE_B = 100;
const STOP = 106;

/** นับจำนวนตัวเลข 0–9 ติดต่อกันตั้งแต่ตำแหน่ง start */
function countDigits(s: string, start: number): number {
  let n = 0;
  while (start + n < s.length) {
    const ch = s.charCodeAt(start + n);
    if (ch < 48 || ch > 57) break;
    n++;
  }
  return n;
}

/**
 * แปลงข้อความ ASCII (0x20–0x7E) → ลำดับรหัส Code 128 (รวม start, ข้อมูล, checksum และ stop)
 * คืน null เมื่อข้อความว่างหรือมีอักขระนอกช่วงที่ Code 128B/C รองรับ
 */
export function encodeCode128Codes(raw: string): number[] | null {
  const text = String(raw ?? '');
  if (!text || text.length > 80) return null;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 32 || c > 126) return null;
  }

  const codes: number[] = [];
  let i = 0;
  const leadingDigits = countDigits(text, 0);
  // ถ้าเริ่มด้วยตัวเลขคู่ >= 4 หลัก หรือเป็นตัวเลขล้วน 2 หลัก → ใช้ Code C ตั้งแต่ต้น
  let mode: 'B' | 'C' =
    leadingDigits === text.length && leadingDigits >= 2 && leadingDigits % 2 === 0
      ? 'C'
      : leadingDigits >= 4
        ? 'C'
        : 'B';
  codes.push(mode === 'C' ? START_C : START_B);

  while (i < text.length) {
    if (mode === 'C') {
      const remDigits = countDigits(text, i);
      if (remDigits >= 2) {
        codes.push(Number(text.slice(i, i + 2)));
        i += 2;
      } else {
        codes.push(CODE_B);
        mode = 'B';
      }
    } else {
      const remDigits = countDigits(text, i);
      // สลับเข้า Code C เมื่อคุ้มค่า: 4+ หลักท้ายข้อความ หรือ 6+ หลักกลางข้อความ
      const atEnd = i + remDigits === text.length;
      if ((atEnd && remDigits >= 4 && remDigits % 2 === 0) || remDigits >= 6) {
        if (remDigits % 2 === 1) {
          // เขียนตัวแรกใน B เพื่อให้ส่วนที่เหลือเป็นเลขคู่
          codes.push(text.charCodeAt(i) - 32);
          i++;
        }
        codes.push(CODE_C);
        mode = 'C';
      } else {
        codes.push(text.charCodeAt(i) - 32);
        i++;
      }
    }
  }

  const check = code128Checksum(codes);
  codes.push(check, STOP);
  return codes;
}

/** แปลงข้อความ → อาร์เรย์ความกว้างแท่งสลับ มืด/สว่าง (เริ่มด้วยแท่งมืด จบด้วยแท่งมืด 2 โมดูลของตัวหยุด) */
export function encodeCode128Runs(text: string): number[] | null {
  const codes = encodeCode128Codes(text);
  if (!codes) return null;
  const widths: number[] = [];
  for (const c of codes) {
    const p = CODE128_PATTERNS[c];
    if (!p) return null;
    for (let k = 0; k < 6; k++) widths.push(p[k]);
  }
  widths.push(2); // บาร์ปิดท้ายตัวหยุด (2 โมดูล)
  return widths;
}

export type Code128SvgOptions = {
  /** ความสูงของแท่งบาร์โค้ดในหน่วยพิกเซล (ค่าเริ่มต้น 40) */
  barHeight?: number;
  /** ขอบขาวซ้าย-ขวา (quiet zone) ในหน่วยโมดูล — มาตรฐาน ISO 15417 กำหนดอย่างน้อย 10 โมดูล */
  quietModules?: number;
  /** ขอบขาวบน-ล่างในหน่วยพิกเซล (ค่าเริ่มต้น 3) */
  padY?: number;
  /** ข้อความใต้บาร์โค้ด (false = ไม่แสดง, undefined = แสดงค่าที่เข้ารหัส) */
  label?: string | false;
  /** class CSS บนแท็ก <svg> */
  className?: string;
  /** ความกว้างสูงสุดที่แนะนำ (CSS width) — ไม่ตั้ง = ขยายตามกล่องแม่ */
  style?: string;
};

const escXml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** สร้างข้อมูล path ของแท่งบาร์โค้ด (ไม่พึ่ง DOM — ใช้ได้ทั้ง SSR, React และหน้าพิมพ์ HTML) */
export function buildCode128Geometry(
  text: string,
  opts: Pick<Code128SvgOptions, 'barHeight' | 'quietModules' | 'padY' | 'label'> = {}
): {
  viewWidth: number;
  viewHeight: number;
  barHeight: number;
  padY: number;
  pathD: string;
  labelText: string | null;
  fontSize: number;
  labelY: number;
} | null {
  const runs = encodeCode128Runs(text);
  if (!runs) return null;

  const quiet = Math.max(4, Math.floor(opts.quietModules ?? 10));
  const barHeight = Math.max(16, Math.round(opts.barHeight ?? 40));
  const padY = Math.max(1, Math.round(opts.padY ?? 3));
  const labelText = opts.label === false ? null : (opts.label ?? text);

  let x = quiet;
  const parts: string[] = [];
  for (let i = 0; i < runs.length; i++) {
    const w = runs[i];
    if (i % 2 === 0) {
      parts.push(`M${x} ${padY}h${w}v${barHeight}h-${w}z`);
    }
    x += w;
  }
  const viewWidth = x + quiet;
  // ปรับขนาดตัวหนังสือให้พอดีความกว้างบาร์โค้ดในระบบพิกัดโมดูล
  const fontSize = labelText ? Math.max(8, Math.min(12, Math.round(viewWidth / Math.max(labelText.length, 10) * 1.15))) : 0;
  const labelGap = labelText ? 2 : 0;
  const labelY = padY + barHeight + labelGap + fontSize * 0.88;
  const viewHeight = labelText ? Math.ceil(padY + barHeight + labelGap + fontSize + padY) : barHeight + padY * 2;

  return {
    viewWidth,
    viewHeight,
    barHeight,
    padY,
    pathD: parts.join(''),
    labelText,
    fontSize,
    labelY: Math.round(labelY * 10) / 10,
  };
}

/** สร้างสตริง HTML <svg> ของบาร์โค้ด Code 128 (พร้อม quiet zone และสีดำล้วนสำหรับพิมพ์) */
export function code128SvgString(text: string, opts: Code128SvgOptions = {}): string {
  const g = buildCode128Geometry(text, opts);
  if (!g) return '';
  const cls = opts.className ? ` class="${escXml(opts.className)}"` : '';
  const st = opts.style ? ` style="${escXml(opts.style)}"` : '';
  const aria = escXml(`บาร์โค้ด ${g.labelText || text}`);
  const labelEl = g.labelText
    ? `<text x="${g.viewWidth / 2}" y="${g.labelY}" text-anchor="middle" fill="#0f172a" font-family="ui-monospace,SFMono-Regular,Consolas,monospace" font-size="${g.fontSize}" font-weight="700" letter-spacing="0.4">${escXml(g.labelText)}</text>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${g.viewWidth} ${g.viewHeight}" preserveAspectRatio="xMidYMid meet" shape-rendering="crispEdges" role="img" aria-label="${aria}"${cls}${st}><rect width="${g.viewWidth}" height="${g.viewHeight}" fill="#ffffff"/><path d="${g.pathD}" fill="#000000"/>${labelEl}</svg>`;
}
