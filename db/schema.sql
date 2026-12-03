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

-- ═══════════════════════════════════════════════════════════════════
-- ตั้งค่าฟอร์มแบบละเอียด + ตอบรับเข้าร่วม (RSVP) + จับคู่สายรหัส/คำใบ้ + บัตรเข้างาน
-- ═══════════════════════════════════════════════════════════════════
alter table signup_forms drop constraint if exists signup_forms_eligibility_check;
alter table signup_forms add constraint signup_forms_eligibility_check
  check (eligibility in ('roster', 'prefix', 'psu', 'anyone'));

-- prefix = รหัสนักศึกษาขึ้นต้นด้วย (เช่น 68) ไม่ต้องมีรายชื่อ
alter table signup_forms add column if not exists id_prefixes       text[] not null default '{}';
-- งานเดียวกันใช้ event_key เดียวกัน (เช่น ฟอร์มน้อง + ฟอร์มพี่ของงานรับน้อง) → ใช้จับคู่และออกบัตร
alter table signup_forms add column if not exists event_key         text;
alter table signup_forms add column if not exists role              text not null default 'participant';
alter table signup_forms drop constraint if exists signup_forms_role_check;
alter table signup_forms add constraint signup_forms_role_check check (role in ('participant', 'junior', 'senior'));
-- ถามว่าจะเข้าร่วมหรือไม่ (ผู้ที่ไม่เข้าร่วมไม่ต้องตอบคำถามอื่น และไม่นับจำนวนรับ)
alter table signup_forms add column if not exists rsvp_enabled      boolean not null default false;
alter table signup_forms add column if not exists rsvp_question     text;
alter table signup_forms add column if not exists auto_approve      boolean not null default false;
alter table signup_forms add column if not exists show_count        boolean not null default true;
alter table signup_forms add column if not exists edit_until        timestamptz;
alter table signup_forms add column if not exists confirm_message   text;
alter table signup_forms add column if not exists accent            text not null default 'blue';
alter table signup_forms add column if not exists contact_info      text;
-- คำถามที่ใช้เป็น "คำใบ้" ให้น้องรหัส (เฉพาะฟอร์มรุ่นพี่)
alter table signup_forms add column if not exists clue_question_ids text[] not null default '{}';
-- ลิงก์ข้อมูลสดสำหรับ Google Sheets (=IMPORTDATA) — สุ่มใหม่/ปิดได้
alter table signup_forms add column if not exists export_token      text unique;
create index if not exists signup_forms_event_idx on signup_forms (event_key);

alter table signup_applications add column if not exists attending     boolean not null default true;
alter table signup_applications add column if not exists checked_in_at timestamptz;

-- ผลจับคู่ พี่รหัส ↔ น้องรหัส (หนึ่งน้องต่อหนึ่งพี่ / พี่หนึ่งคนอาจมีหลายน้อง)
create table if not exists event_matches (
  id              bigserial primary key,
  event_key       text not null,
  junior_app_id   bigint not null references signup_applications (id) on delete cascade,
  senior_app_id   bigint not null references signup_applications (id) on delete cascade,
  strategy        text not null,
  batch_id        text not null,
  published       boolean not null default false,
  reveal_name_at  timestamptz,
  created_at      timestamptz not null default now(),
  unique (event_key, junior_app_id)
);
create index if not exists event_matches_senior_idx on event_matches (event_key, senior_app_id);

-- ดีไซน์บัตรเข้างานต่อหนึ่งงาน
create table if not exists event_card_designs (
  event_key   text primary key,
  design      jsonb not null default '{}'::jsonb,
  enabled     boolean not null default false,
  updated_at  timestamptz not null default now()
);

insert into schema_migrations (version) values ('2026-12-02_event_rsvp_match_cards') on conflict do nothing;

-- ประกาศข่าวในระบบสมัคร — ส่งถึงทุกคน / ตามชั้นปี (รหัสขึ้นต้น) / ตามงาน (event_key) / ตามฟอร์ม
create table if not exists signup_announcements (
  id           bigserial primary key,
  title        text not null check (length(title) between 1 and 150),
  body         text,
  audience     text not null default 'all' check (audience in ('all', 'years', 'event', 'form')),
  id_prefixes  text[] not null default '{}',
  event_key    text,
  form_id      uuid references signup_forms (id) on delete cascade,
  pinned       boolean not null default false,
  published    boolean not null default true,
  created_by   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists signup_announcements_feed_idx on signup_announcements (published, pinned desc, created_at desc);

insert into schema_migrations (version) values ('2026-12-03_signup_announcements') on conflict do nothing;

-- รูปหัวฟอร์ม (เก็บแยกตาราง ไม่ให้ query ฟอร์มหนัก) — ย่อเป็น WebP ฝั่งเบราว์เซอร์ก่อนอัปโหลด
alter table signup_forms add column if not exists cover_version bigint;

create table if not exists signup_form_covers (
  form_id     uuid primary key references signup_forms (id) on delete cascade,
  mime        text not null check (mime in ('image/webp', 'image/jpeg', 'image/png')),
  data_b64    text not null,
  updated_at  timestamptz not null default now()
);

insert into schema_migrations (version) values ('2026-12-03_signup_form_covers') on conflict do nothing;

-- รายละเอียดงานแบบมีโครงสร้าง (วันเวลา / สถานที่ / การแต่งกาย / สิ่งที่ต้องเตรียม) — กรอกง่ายและแสดงผลเป็นระเบียบ
alter table signup_forms add column if not exists event_starts_at timestamptz;
alter table signup_forms add column if not exists event_ends_at timestamptz;
alter table signup_forms add column if not exists event_location text;
alter table signup_forms add column if not exists event_map_url text;
alter table signup_forms add column if not exists event_dress text;
alter table signup_forms add column if not exists event_bring text;

insert into schema_migrations (version) values ('2026-12-03_signup_event_details') on conflict do nothing;
