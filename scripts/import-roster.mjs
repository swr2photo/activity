#!/usr/bin/env node
/**
 * นำเข้ารายชื่อนักศึกษาจากไฟล์ Excel เข้า Neon (ตาราง student_roster)
 *
 * ใช้:
 *   node scripts/import-roster.mjs "C:\path\สมาชิกกลุ่ม.xlsx"            # นำเข้าจริง
 *   node scripts/import-roster.mjs "C:\path\สมาชิกกลุ่ม.xlsx" --dry-run  # ดูผลการแยกข้อมูลก่อน
 *
 * รูปแบบไฟล์: มีหัวตาราง "รหัสนักศึกษา" | "ชื่อ - นามสกุล" | "กลุ่ม"/"กลุ่มที่"
 * แถวบนสุดอาจมีชื่อวิชา เช่น "344-182 - ทักษะการสื่อสารทางเทคโนโลยี"
 * นำเข้าซ้ำได้: อัปเดตชื่อ/กลุ่มตามไฟล์ล่าสุด แต่ไม่แตะข้อมูลการผูกบัญชี (firebase_uid, linked_at)
 *
 * ไฟล์รายชื่อเป็นข้อมูลส่วนบุคคล — อย่าคัดลอกเข้า repository
 */
import XLSX from 'xlsx';
import { basename } from 'node:path';
import { neon } from '@neondatabase/serverless';
import { loadEnv } from './_env.mjs';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const dryRun = args.includes('--dry-run');
if (!file) {
  console.error('ระบุไฟล์ Excel: node scripts/import-roster.mjs <file.xlsx> [--dry-run]');
  process.exit(1);
}

const TITLE_MAP = [
  [/^(นางสาว|น\.ส\.|นส\.?)\s*/, 'นางสาว'],
  [/^(นาย)\s*/, 'นาย'],
  [/^(นาง)\s*/, 'นาง'],
  [/^(เด็กชาย|ด\.ช\.)\s*/, 'เด็กชาย'],
  [/^(เด็กหญิง|ด\.ญ\.)\s*/, 'เด็กหญิง'],
];

/** "นาย กรภัทร์ รัตนแก้วมณี" → { title: "นาย", first: "กรภัทร์", last: "รัตนแก้วมณี" } */
export function parseThaiName(raw) {
  let s = String(raw || '').replace(/\s+/g, ' ').trim();
  let title = null;
  for (const [re, t] of TITLE_MAP) {
    if (re.test(s)) {
      title = t;
      s = s.replace(re, '').trim();
      break;
    }
  }
  const [first, ...rest] = s.split(' ');
  return { title, first: first || '', last: rest.join(' ') };
}

const wb = XLSX.readFile(file);
const ws = wb.Sheets[wb.SheetNames[0]];
const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });

// ชื่อวิชาจากแถวบน (ถ้ามี) เช่น "344-182 - ทักษะการสื่อสารทางเทคโนโลยี"
let courseCode = null;
let courseName = null;
for (const r of rows.slice(0, 5)) {
  for (const c of r) {
    const m = String(c).match(/^\s*(\d{3}-\d{3})\s*-\s*(.+)$/);
    if (m) {
      courseCode = m[1];
      courseName = m[2].trim();
    }
  }
}

const headerIdx = rows.findIndex((r) => r.some((c) => String(c).includes('รหัสนักศึกษา')));
if (headerIdx < 0) {
  console.error('ไม่พบหัวตาราง "รหัสนักศึกษา" ในชีตแรก');
  process.exit(1);
}
const header = rows[headerIdx].map((c) => String(c).trim());
const col = {
  id: header.findIndex((h) => h.includes('รหัสนักศึกษา')),
  name: header.findIndex((h) => h.includes('ชื่อ')),
  group: header.findIndex((h) => h.startsWith('กลุ่ม')),
};

const records = [];
const problems = [];
for (const r of rows.slice(headerIdx + 1)) {
  const id = String(r[col.id] ?? '').trim();
  if (!id) continue;
  if (!/^\d{8,12}$/.test(id)) {
    problems.push(`รหัสไม่ถูกต้อง: "${id}"`);
    continue;
  }
  const { title, first, last } = parseThaiName(r[col.name]);
  if (!first) problems.push(`${id}: ไม่มีชื่อ`);
  const group = col.group >= 0 ? Number.parseInt(String(r[col.group]), 10) : NaN;
  records.push({
    id,
    title,
    first,
    last,
    cohort: Number(id.slice(0, 2)),
    group: Number.isFinite(group) ? group : null,
  });
}

// กันรหัสซ้ำในไฟล์
const unique = new Map(records.map((r) => [r.id, r]));
console.log(`ไฟล์: ${basename(file)} | วิชา: ${courseCode ?? '-'} ${courseName ?? ''}`);
console.log(`พบ ${records.length} แถว (ไม่ซ้ำ ${unique.size} คน) | ปัญหา ${problems.length} รายการ`);
problems.slice(0, 10).forEach((p) => console.log('  !', p));
const byCohort = {};
for (const r of unique.values()) byCohort[r.cohort] = (byCohort[r.cohort] || 0) + 1;
console.log('แยกตามรุ่น:', byCohort);
console.log('ตัวอย่าง:', [...unique.values()].slice(0, 3).map((r) => `${r.id} ${r.title ?? ''}${r.first} ${r.last} (กลุ่ม ${r.group ?? '-'})`));

if (dryRun) {
  console.log('\n--dry-run: ยังไม่ได้เขียนลงฐานข้อมูล');
  process.exit(0);
}

const sql = neon(loadEnv());
const list = [...unique.values()];
const source = basename(file);
// upsert ทั้งชุดในคำสั่งเดียวด้วย unnest — อัปเดตชื่อ/กลุ่ม แต่ไม่แตะข้อมูลการผูกบัญชี
const result = await sql.query(
  `insert into student_roster (student_id, title, first_name, last_name, cohort, course_code, course_name, group_no, source)
   select id, title, first_name, last_name, cohort, $6, $7, group_no, $8
   from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::smallint[], $9::smallint[])
     as t(id, title, first_name, last_name, cohort, group_no)
   on conflict (student_id) do update set
     title = excluded.title,
     first_name = excluded.first_name,
     last_name = excluded.last_name,
     cohort = excluded.cohort,
     course_code = excluded.course_code,
     course_name = excluded.course_name,
     group_no = excluded.group_no,
     source = excluded.source,
     updated_at = now()
   returning (xmax = 0) as inserted`,
  [
    list.map((r) => r.id),
    list.map((r) => r.title),
    list.map((r) => r.first),
    list.map((r) => r.last),
    list.map((r) => r.cohort),
    courseCode,
    courseName,
    source,
    list.map((r) => r.group),
  ]
);
const inserted = result.filter((r) => r.inserted).length;
console.log(`\n✓ นำเข้าแล้ว: เพิ่มใหม่ ${inserted} คน, อัปเดต ${result.length - inserted} คน`);
