// โหลดค่าจาก .env.local / .env (ถ้ามี) สำหรับสคริปต์ที่รันด้วย node โดยตรง
// สร้างไฟล์ได้ด้วย: vercel env pull .env.local
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export function loadEnv() {
  for (const name of ['.env.local', '.env']) {
    const file = resolve(process.cwd(), name);
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
      if (!m || process.env[m[1]] !== undefined) continue;
      let v = m[2];
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      process.env[m[1]] = v;
    }
  }
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.NEON_DATABASE_URL;
  if (!url) {
    console.error('ไม่พบ DATABASE_URL — เชื่อม Neon กับโปรเจกต์ใน Vercel แล้วรัน: vercel env pull .env.local');
    process.exit(1);
  }
  return url;
}
