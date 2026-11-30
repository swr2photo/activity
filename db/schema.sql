-- ═══════════════════════════════════════════════════════════════════
-- Neon (Postgres) schema — ระยะที่ 1 ของการย้ายจาก Firestore
-- รันซ้ำได้ (idempotent): node scripts/db-setup.mjs
-- ═══════════════════════════════════════════════════════════════════

-- รายชื่อนักศึกษาจากทะเบียน/ผู้สอน (เช่น นักศึกษาปี 1 รหัส 69)
-- ใช้จับคู่ตอนนักศึกษาเข้าสู่ระบบด้วยบัญชี PSU (เติมชื่อ/กลุ่มอัตโนมัติ) และดูว่าใครยังไม่เข้าระบบ
create table if not exists student_roster (
  student_id     text primary key check (student_id ~ '^[0-9]{8,12}$'),
  title          text,
  first_name     text not null,
  last_name      text not null default '',
  cohort         smallint,                -- ปีที่เข้า (2 หลักแรกของรหัส) เช่น 69
  course_code    text,                    -- รายวิชาต้นทาง เช่น 344-182
  course_name    text,
  group_no       smallint,                -- กลุ่มเรียน/กลุ่มกิจกรรม
  source         text,                    -- ไฟล์ที่นำเข้า
  firebase_uid   text unique,             -- ผูกกับบัญชีเมื่อเข้าสู่ระบบครั้งแรก
  email          text,
  linked_at      timestamptz,
  last_login_at  timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists student_roster_cohort_idx on student_roster (cohort);
create index if not exists student_roster_course_group_idx on student_roster (course_code, group_no);
create index if not exists student_roster_unlinked_idx on student_roster (cohort) where firebase_uid is null;

-- เวอร์ชันของ schema (ไว้ติดตามการย้ายระยะถัดไป)
create table if not exists schema_migrations (
  version    text primary key,
  applied_at timestamptz not null default now()
);
insert into schema_migrations (version) values ('2026-12-01_phase1_roster') on conflict do nothing;
