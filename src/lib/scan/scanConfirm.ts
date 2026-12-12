/**
 * กันอ่านผิด: บาร์โค้ดเส้น (1D) อาจอ่านเพี้ยนได้ในภาพมัว/แสงน้อย → ต้องอ่านได้ค่าเดียวกันซ้ำก่อนส่ง
 * QR มีระบบแก้ข้อผิดพลาดในตัว → ส่งได้ทันทีตั้งแต่ครั้งแรก
 */

const MATRIX = /qr|datamatrix|aztec|pdf417|maxicode/i;

export const isMatrixFormat = (format: string | null | undefined) => !format || MATRIX.test(format.replace(/[\s_-]/g, ''));

export function createReadConfirmer({ need = 2, windowMs = 1500, now = () => Date.now() }: { need?: number; windowMs?: number; now?: () => number } = {}) {
  let last = '';
  let count = 0;
  let at = 0;
  /** คืนข้อความเมื่อยืนยันแล้ว (QR ทันที / บาร์โค้ดเส้นเมื่ออ่านตรงกันครบ need ครั้งภายใน windowMs) */
  return (text: string, format: string | null | undefined): string | null => {
    if (isMatrixFormat(format)) {
      last = '';
      count = 0;
      return text;
    }
    const t = now();
    if (text === last && t - at <= windowMs) count++;
    else count = 1;
    last = text;
    at = t;
    if (count >= need) {
      last = '';
      count = 0;
      return text;
    }
    return null;
  };
}
