/**
 * จัดหน้าพิมพ์บัตรบนกระดาษ A4 (หน่วยมิลลิเมตร) — ใช้ในหน้าพิมพ์บัตรของแอดมิน
 * บัตรมีสัดส่วนเดียวกับภาพบัตร 640×1000 (กว้าง:สูง = 0.64)
 */

export const CARD_RATIO = 640 / 1000;
export const A4 = { w: 210, h: 297 };
const MARGIN = 5;
const GAP = 4;

export type PrintSizeId = 'cr80' | 'md' | 'lg';
export const PRINT_SIZES: Record<PrintSizeId, { label: string; hint: string; w: number }> = {
  cr80: { label: 'มาตรฐาน 54 × 84 มม.', hint: 'ขนาดบัตรประชาชน/บัตรนักศึกษา ใส่ซองบัตรทั่วไปได้', w: 54 },
  md: { label: 'กลาง 64 × 100 มม.', hint: 'ป้ายคล้องคอทั่วไป อ่านชื่อจากระยะไกลได้', w: 64 },
  lg: { label: 'ใหญ่ 76 × 119 มม.', hint: 'ป้ายงานใหญ่ เห็นชัดมาก', w: 76 },
};

export type SheetGrid = {
  cardW: number;
  cardH: number;
  cols: number;
  rows: number;
  perPage: number;
  /** มุมซ้ายบนของตารางบัตร (จัดกึ่งกลางหน้า) */
  originX: number;
  originY: number;
  gap: number;
};

/** ตารางบัตรบนหน้า A4 ของขนาดที่เลือก (จัดกึ่งกลาง เว้นขอบอย่างน้อย 5 มม. ระยะห่าง 4 มม. ไว้ตัด) */
export function sheetGrid(size: PrintSizeId): SheetGrid {
  const cardW = PRINT_SIZES[size].w;
  const cardH = Math.round((cardW / CARD_RATIO) * 100) / 100;
  const cols = Math.max(1, Math.floor((A4.w - MARGIN * 2 + GAP) / (cardW + GAP)));
  const rows = Math.max(1, Math.floor((A4.h - MARGIN * 2 + GAP) / (cardH + GAP)));
  const usedW = cols * cardW + (cols - 1) * GAP;
  const usedH = rows * cardH + (rows - 1) * GAP;
  return {
    cardW,
    cardH,
    cols,
    rows,
    perPage: cols * rows,
    originX: Math.round(((A4.w - usedW) / 2) * 100) / 100,
    originY: Math.round(((A4.h - usedH) / 2) * 100) / 100,
    gap: GAP,
  };
}

/** แบ่งรายการเป็นหน้า ๆ */
export function paginate<T>(items: T[], perPage: number): T[][] {
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += perPage) pages.push(items.slice(i, i + perPage));
  return pages;
}

/**
 * ลำดับบัตรด้านหลังสำหรับพิมพ์สองหน้า (กลับกระดาษตามขอบยาว):
 * แต่ละแถวสลับซ้าย-ขวา ให้หลังบัตรตรงกับหน้าบัตรใบเดียวกันพอดี (ช่องว่างเป็น null)
 */
export function backOrder<T>(page: T[], cols: number): Array<T | null> {
  const out: Array<T | null> = [];
  for (let r = 0; r * cols < page.length; r++) {
    const row: Array<T | null> = page.slice(r * cols, r * cols + cols);
    while (row.length < cols) row.push(null);
    out.push(...row.reverse());
  }
  return out;
}

/** ความละเอียดภาพบัตรที่ ~300 dpi ตามขนาดพิมพ์ (เทียบกับภาพต้นแบบกว้าง 640px) */
export function printScale(size: PrintSizeId, dpi = 300): number {
  const px = (PRINT_SIZES[size].w / 25.4) * dpi;
  return Math.max(1, Math.round((px / 640) * 100) / 100);
}
