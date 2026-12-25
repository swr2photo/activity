#!/usr/bin/env node
// สร้าง/อัปเดตตารางใน PostgreSQL ตาม db/schema.sql (รันซ้ำได้)
// ใช้: node scripts/db-setup.mjs
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createScriptSql } from './_env.mjs';

const sql = createScriptSql();
const text = readFileSync(resolve(process.cwd(), 'db/schema.sql'), 'utf8')
  .split(/\r?\n/)
  .filter((l) => !l.trim().startsWith('--'))
  .join('\n');

const statements = text
  .split(/;\s*(?:\n|$)/)
  .map((s) => s.trim())
  .filter(Boolean);

try {
  for (const stmt of statements) {
    await sql.query(stmt);
    console.log('✓', stmt.split('\n')[0].slice(0, 90));
  }
  const [{ count }] = await sql.query('select count(*)::int as count from student_roster');
  console.log(`\nเสร็จแล้ว — student_roster มี ${count} แถว`);
} finally {
  await sql.end();
}
