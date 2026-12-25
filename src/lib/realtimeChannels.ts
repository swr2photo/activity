/**
 * ชื่อช่องสัญญาณเรียลไทม์และตัวตรวจสอบ (ใช้ร่วมกันได้ทั้งฝั่ง client และ server)
 * สัญญาณมีเพียงเลขเวอร์ชัน (ไม่มีข้อมูลส่วนตัว) เพื่อให้หน้าเว็บดึงข้อมูลใหม่จาก API ทันทีเมื่อมีการเปลี่ยนแปลง
 */

export const REALTIME_COLLECTION = 'realtimeSignals';

export const RealtimeChannel = {
  /** รายการฟอร์มสมัคร (สร้าง/ลบ/เปิด-ปิด/จำนวนผู้สมัคร) — แบนเนอร์หน้าแรก + รายการฟอร์มของแอดมิน */
  signupForms: 'signup-forms',
  /** ฟอร์มเดียว: ใบสมัคร, ตั้งค่า, ผลจับคู่, บัตร/เช็กอิน */
  signupForm: (formId: string) => `signup-form-${formId}`,
  /** รายชื่อนักศึกษา (เพิ่ม/แก้/ลบ และการเข้าระบบครั้งแรก) */
  roster: 'roster',
  /** กิจกรรม (แอดมินสร้าง/แก้/ลบ) — หน้ากิจกรรมและหน้าลงทะเบียนโหลดใหม่ทันที */
  activities: 'activities',
  /** ผู้ลงทะเบียนของกิจกรรมเดียว — จอ QR หน้างานอัปเดตรายชื่อทันที */
  activityRecords: (code: string) => `activity-records-${code.toUpperCase().replace(/[^A-Z0-9_-]/g, '_')}`,
  /** รายชื่อ/สิทธิ์แอดมินทั้งหมด */
  adminUsers: 'admin-users',
  /** โปรไฟล์/สถานะของแอดมินรายบุคคล (เช่น อัปเดตโปรไฟล์หรือปิดการใช้งานทันที) */
  adminUser: (uid: string) => `admin-user-${String(uid || '').replace(/[^a-zA-Z0-9_-]/g, '_')}`,
  /** บันทึกการใช้งานแอดมิน (Audit Logs) */
  adminLogs: 'admin-logs',
  /** การแจ้งเตือนระบบของแอดมิน */
  adminNotifications: 'admin-notifications',
} as const;

const CHANNEL_RE = /^[a-zA-Z0-9_-]{1,96}$/;

export function isValidRealtimeChannel(channel: string): boolean {
  return CHANNEL_RE.test(channel);
}

export function parseRealtimeChannelsParam(raw: string | null | undefined, max = 24): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(',')) {
    const ch = part.trim();
    if (!ch || seen.has(ch) || !isValidRealtimeChannel(ch)) continue;
    seen.add(ch);
    out.push(ch);
    if (out.length >= max) break;
  }
  return out;
}
