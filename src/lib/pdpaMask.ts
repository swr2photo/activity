/**
 * ปิดบังข้อมูลส่วนบุคคลบนจอสาธารณะ (เช่น จอตู้เช็กอินหน้างาน) ตาม PDPA
 * แสดงพอให้เจ้าของจำตัวเองได้ แต่คนอื่นที่มองจออ่านชื่อเต็ม/รหัสไม่ได้
 */

const TITLES = /^(นางสาว|นาง|นาย|ด\.ช\.|ด\.ญ\.|เด็กชาย|เด็กหญิง|mr\.?|mrs\.?|ms\.?|miss)\s*/i;
const DOT = '•';

const graphemes = (s: string): string[] => {
  const Seg = (Intl as unknown as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
  if (Seg) return Array.from(new Seg('th', { granularity: 'grapheme' }).segment(s), (x) => x.segment);
  return Array.from(s);
};

/** "นายสมชาย ใจดี" → "สม•••• ใ••" (ตัดคำนำหน้า เหลือ 2 ตัวแรกของชื่อ และ 1 ตัวแรกของนามสกุล) */
export function maskName(name: string | null | undefined): string {
  const clean = String(name ?? '').trim().replace(TITLES, '').trim();
  if (!clean) return '';
  const [first, ...rest] = clean.split(/\s+/);
  const f = graphemes(first);
  const keep = f.length <= 2 ? 1 : 2;
  const maskedFirst = f.slice(0, keep).join('') + DOT.repeat(Math.max(2, Math.min(5, f.length - keep)));
  const last = rest.join(' ');
  if (!last) return maskedFirst;
  const l = graphemes(last);
  return `${maskedFirst} ${l[0]}${DOT.repeat(Math.max(2, Math.min(4, l.length - 1)))}`;
}

/** "6710210317" → "6710••••17" */
export function maskStudentId(id: string | null | undefined): string | null {
  const s = String(id ?? '').trim();
  if (!s) return null;
  if (s.length <= 6) return `${s.slice(0, 2)}${DOT.repeat(Math.max(1, s.length - 2))}`;
  return `${s.slice(0, 4)}${DOT.repeat(s.length - 6)}${s.slice(-2)}`;
}

/** ปิดบังรหัสนักศึกษาที่อยู่ในข้อความ */
export function maskIdsInText(text: string): string {
  return String(text ?? '').replace(/\d{8,12}/g, (m) => maskStudentId(m) ?? m);
}
