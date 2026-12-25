// โหลดค่าจาก .env.local / .env (ถ้ามี) และสร้างตัวเชื่อมต่อ PostgreSQL (`pg`) สำหรับสคริปต์ node
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Pool } from 'pg';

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
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) {
    console.error('ไม่พบ DATABASE_URL — กรุณาตั้งค่า DATABASE_URL ใน .env.local หรือ .env');
    process.exit(1);
  }
  return url;
}

function sslFromUrl(url) {
  try {
    const mode = new URL(url).searchParams.get('sslmode')?.toLowerCase();
    if (!mode || mode === 'disable') return false;
    if (mode === 'no-verify' || mode === 'allow' || mode === 'prefer') return { rejectUnauthorized: false };
    return { rejectUnauthorized: true };
  } catch {
    return false;
  }
}

function stripSslMode(url) {
  try {
    const u = new URL(url);
    u.searchParams.delete('sslmode');
    return u.toString();
  } catch {
    return url;
  }
}

/** สร้าง tagged-template + .query() client บน pg.Pool สำหรับสคริปต์ในโฟลเดอร์ scripts/ */
export function createScriptSql(url = loadEnv()) {
  const pool = new Pool({
    connectionString: stripSslMode(url),
    ssl: sslFromUrl(url),
    max: 4,
    allowExitOnIdle: true,
  });
  const tag = async (strings, ...values) => {
    let text = strings[0] ?? '';
    for (let i = 0; i < values.length; i++) {
      text += `$${i + 1}${strings[i + 1] ?? ''}`;
    }
    const res = await pool.query(text, values);
    return res.rows;
  };
  tag.query = async (text, params = []) => {
    const res = await pool.query(text, params);
    return res.rows;
  };
  tag.end = () => pool.end();
  return tag;
}
