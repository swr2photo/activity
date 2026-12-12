/**
 * แปลงข้อความจากบาร์โค้ด/การพิมพ์ → รหัสนักศึกษา (ฝั่งเซิร์ฟเวอร์ใช้ก่อนค้นในระบบ — ลดการสแกนแล้ว "ไม่พบ")
 * รองรับ: Code 39 แบบมี * หัวท้าย, ช่องว่าง/ขีด, ตัวอักษรนำหน้า (S, ID:), EAN-13 ที่เติม 0 ข้างหน้า, อีเมล @psu.ac.th
 * กำกวม (มีตัวเลขหลายชุด) → null ไม่เดา
 */
export function extractStudentId(raw: string): string | null {
  // ตัดอักขระควบคุมจากเครื่องอ่านบางรุ่น (GS, CR)
  const text = Array.from(String(raw || ''))
    .filter((ch) => {
      const c = ch.charCodeAt(0);
      return c >= 32 && c !== 127;
    })
    .join('')
    .trim();
  if (!text || text.length > 64 || /^https?:\/\//i.test(text)) return null;

  const email = /^(\d{8,12})@psu\.ac\.th$/i.exec(text);
  if (email) return email[1];

  const compact = text.replace(/^\*+|\*+$/g, '').replace(/[\s\-_.]/g, '');
  if (/^\d{8,12}$/.test(compact)) return compact;
  // EAN-13/ITF ที่เติม 0 ข้างหน้าให้ครบหลัก
  if (/^0+\d{8,12}$/.test(compact)) {
    const trimmed = compact.replace(/^0+/, '');
    if (/^\d{8,12}$/.test(trimmed)) return trimmed;
  }
  // ตัวอักษรนำ/ตามหลัง เช่น S6710210317, ID:6710210317 — ต้องมีตัวเลขชุดเดียวเท่านั้น
  const runs = compact.match(/\d+/g) ?? [];
  const ids = runs.filter((r) => r.length >= 8 && r.length <= 12);
  if (ids.length === 1 && runs.filter((r) => r.length >= 4).length === 1) return ids[0];
  return null;
}
