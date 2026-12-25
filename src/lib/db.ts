/**
 * PostgreSQL client — รองรับทั้ง Neon (`*.neon.tech` ผ่าน HTTP driver) และ Postgres ทั่วไปผ่าน `pg` Pool
 * (เช่น Postgres ในฐานที่รันในเครื่องเดียวกับเว็บ)
 *
 * ตั้งค่าผ่าน env: DATABASE_URL (หรือ POSTGRES_URL / NEON_DATABASE_URL)
 * ฝั่งเซิร์ฟเวอร์เท่านั้น — ห้าม import จาก client component
 */
import 'server-only';
import { neon, neonConfig, type NeonQueryFunction } from '@neondatabase/serverless';
import { makeRetryingFetch } from '@/lib/dbRetry';
import { createPgSql, isNeonUrl } from '@/lib/pgAdapter';

// การเชื่อมต่อ Neon หลุดชั่วคราว (fetch failed / ECONNRESET / ETIMEDOUT) → ลองใหม่อัตโนมัติสูงสุด 2 ครั้ง
// คำสั่งเขียนลองใหม่เฉพาะเมื่อแน่ใจว่ายังไม่ถึงเซิร์ฟเวอร์ (กันข้อมูลซ้ำ) — ดู src/lib/dbRetry.ts
neonConfig.fetchFunction = makeRetryingFetch();

const globalForDb = globalThis as typeof globalThis & {
  __activitySqlUrl?: string;
  __activitySqlClient?: NeonQueryFunction<false, false>;
};

const connectionString = () =>
  process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.NEON_DATABASE_URL || '';

/** มีการตั้งค่าฐานข้อมูลแล้วหรือยัง (ใช้ตัดสินใจ fallback ระหว่างช่วงย้ายระบบ) */
export const isDbConfigured = () => Boolean(connectionString());

export class DbNotConfiguredError extends Error {
  constructor() {
    super('ยังไม่ได้ตั้งค่าฐานข้อมูล (DATABASE_URL)');
    this.name = 'DbNotConfiguredError';
  }
}

/** คืน tagged-template SQL ที่ใช้ได้ทั้งกับ Neon และ Postgres ทั่วไป: await sql`select * from t where id = ${id}` */
export function getSql(): NeonQueryFunction<false, false> {
  const url = connectionString();
  if (!url) throw new DbNotConfiguredError();
  if (!globalForDb.__activitySqlClient || globalForDb.__activitySqlUrl !== url) {
    globalForDb.__activitySqlClient = isNeonUrl(url) ? neon(url) : createPgSql(url);
    globalForDb.__activitySqlUrl = url;
  }
  return globalForDb.__activitySqlClient;
}
