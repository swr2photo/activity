/**
 * PostgreSQL client — เชื่อมต่อฐานข้อมูล PostgreSQL ผ่าน `pg` Pool โดยตรง
 *
 * ตั้งค่าผ่าน env: DATABASE_URL (หรือ POSTGRES_URL)
 * ฝั่งเซิร์ฟเวอร์เท่านั้น — ห้าม import จาก client component
 */
import 'server-only';
import { createPgSql, type PgSqlClient } from '@/lib/pgAdapter';

const globalForDb = globalThis as typeof globalThis & {
  __activitySqlUrl?: string;
  __activitySqlClient?: PgSqlClient;
};

const connectionString = () => process.env.DATABASE_URL || process.env.POSTGRES_URL || '';

/** มีการตั้งค่าฐานข้อมูลแล้วหรือยัง */
export const isDbConfigured = () => Boolean(connectionString());

export class DbNotConfiguredError extends Error {
  constructor() {
    super('ยังไม่ได้ตั้งค่าฐานข้อมูล (DATABASE_URL)');
    this.name = 'DbNotConfiguredError';
  }
}

/** คืน tagged-template SQL client ของ PostgreSQL: await sql`select * from t where id = ${id}` */
export function getSql(): PgSqlClient {
  const url = connectionString();
  if (!url) throw new DbNotConfiguredError();
  if (!globalForDb.__activitySqlClient || globalForDb.__activitySqlUrl !== url) {
    globalForDb.__activitySqlClient = createPgSql(url);
    globalForDb.__activitySqlUrl = url;
  }
  return globalForDb.__activitySqlClient;
}
