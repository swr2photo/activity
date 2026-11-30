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

-- ═══════════════════════════════════════════════════════════════════
-- ระบบสมัครเข้าร่วมงาน (เช่น รับน้องปี 1) — ฟอร์มที่แอดมินกำหนดคำถามเพิ่มเองได้
-- ═══════════════════════════════════════════════════════════════════
create table if not exists signup_forms (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,39}$'),
  title        text not null,
  description  text,
  is_open      boolean not null default false,
  opens_at     timestamptz,
  closes_at    timestamptz,
  -- roster = เฉพาะนักศึกษาในรายชื่อ (student_roster) ตามรุ่น / psu = บัญชี @psu.ac.th ทุกคน / anyone = ทุกคนที่เข้าสู่ระบบ
  eligibility  text not null default 'roster' check (eligibility in ('roster', 'psu', 'anyone')),
  cohort       smallint,
  capacity     integer check (capacity is null or capacity > 0),
  allow_edit   boolean not null default true,
  -- คำถามเพิ่มเติม (โครงสร้างเดียวกับแบบประเมิน: { sections, questions })
  form         jsonb not null default '{"questions": []}'::jsonb,
  created_by   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists signup_applications (
  id             bigserial primary key,
  form_id        uuid not null references signup_forms (id) on delete cascade,
  firebase_uid   text not null,
  student_id     text,
  email          text,
  title          text,
  first_name     text,
  last_name      text,
  answers        jsonb not null default '{}'::jsonb,
  other_answers  jsonb not null default '{}'::jsonb,
  status         text not null default 'submitted' check (status in ('submitted', 'approved', 'rejected', 'cancelled')),
  admin_note     text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (form_id, firebase_uid)
);

create index if not exists signup_applications_form_idx on signup_applications (form_id, created_at desc);
create index if not exists signup_applications_student_idx on signup_applications (form_id, student_id);

insert into schema_migrations (version) values ('2026-12-01_signup_forms') on conflict do nothing;
