/**
 * Neon (serverless Postgres) — ฐานข้อมูลใหม่ที่ทยอยย้ายข้อมูลมาจาก Firestore ทีละส่วน
 *
 * ใช้ HTTP driver ของ Neon (@neondatabase/serverless) เหมาะกับ serverless function:
 * ไม่มี connection pool ค้าง, เรียกครั้งเดียวจบ
 *
 * ตั้งค่า: เชื่อม Neon ผ่าน Vercel (Storage → Neon) จะได้ env DATABASE_URL อัตโนมัติ
 * ฝั่งเซิร์ฟเวอร์เท่านั้น — ห้าม import จาก client component
 */
import 'server-only';
import { neon, type NeonQueryFunction } from '@neondatabase/serverless';

let client: NeonQueryFunction<false, false> | null = null;

const connectionString = () =>
  process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.NEON_DATABASE_URL || '';

/** มีการตั้งค่า Neon แล้วหรือยัง (ใช้ตัดสินใจ fallback ระหว่างช่วงย้ายระบบ) */
export const isDbConfigured = () => Boolean(connectionString());

export class DbNotConfiguredError extends Error {
  constructor() {
    super('ยังไม่ได้ตั้งค่าฐานข้อมูล Neon (DATABASE_URL)');
    this.name = 'DbNotConfiguredError';
  }
}

/** คืน tagged-template SQL ของ Neon: await sql`select * from t where id = ${id}` (ปลอดภัยจาก SQL injection) */
export function getSql(): NeonQueryFunction<false, false> {
  const url = connectionString();
  if (!url) throw new DbNotConfiguredError();
  if (!client) client = neon(url);
  return client;
}
