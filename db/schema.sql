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

alter table student_roster add column if not exists faculty text;
alter table student_roster add column if not exists department text;
insert into schema_migrations (version) values ('2026-12-08_roster_department') on conflict do nothing;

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


-- ═══════════════════════════════════════════════════════════════════
-- ระยะที่ 2: ย้ายระบบกิจกรรมทั้งหมด + ตั้งค่าเว็บ + ยืนยันตัวตนสองชั้น (2FA) ลง Neon
-- ═══════════════════════════════════════════════════════════════════

-- กิจกรรมทั้งหมด (แทน Firestore: activityQRCodes / activities)
create table if not exists activities (
  id                         text primary key,
  activity_code              text not null unique,
  activity_name              text not null,
  description                text not null default '',
  location                   text not null default '',
  latitude                   double precision not null default 7.007373,
  longitude                  double precision not null default 100.4925,
  check_in_radius            integer not null default 100,
  user_code                  text not null default '',
  qr_url                     text not null default '',
  start_date_time            timestamptz,
  end_date_time              timestamptz,
  is_active                  boolean not null default true,
  max_participants           integer not null default 0,
  current_participants       integer not null default 0,
  requires_university_login  boolean not null default false,
  single_user_mode           boolean not null default false,
  close_reason               text not null default '',
  department                 text not null default 'science_faculty',
  banner_url                 text,
  banner_color               text,
  banner_tint_color          text,
  banner_tint_opacity        double precision,
  banner_aspect              text not null default 'cover',
  dynamic_qr_enabled         boolean not null default false,
  dynamic_qr_bg_url          text,
  dynamic_token              text,
  previous_dynamic_token     text,
  onsite_registration_point  text not null default '',
  custom_code                text unique,
  link_enabled               boolean not null default true,
  link_start_at              timestamptz,
  link_end_at                timestamptz,
  clicks_count               integer not null default 0,
  sessions                   jsonb not null default '[]'::jsonb,
  survey_config              jsonb,
  attached_files             jsonb not null default '[]'::jsonb,
  extra                      jsonb not null default '{}'::jsonb,
  created_by                 text,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now()
);

create index if not exists activities_start_idx on activities (start_date_time desc nulls last);
create index if not exists activities_updated_idx on activities (updated_at desc);
create index if not exists activities_dept_idx on activities (department);
create index if not exists activities_code_upper_idx on activities (upper(activity_code));
create index if not exists activities_custom_code_lower_idx on activities (lower(custom_code)) where custom_code is not null;

-- ประวัติการแก้ไขกิจกรรม (แทน activityQRCodes/{id}/versions)
create table if not exists activity_versions (
  id           bigserial primary key,
  activity_id  text not null references activities (id) on delete cascade,
  snapshot     jsonb not null,
  edited_by    text,
  edited_at    timestamptz not null default now()
);

create index if not exists activity_versions_act_idx on activity_versions (activity_id, edited_at desc);

-- บันทึกการลงทะเบียน/เช็กอินกิจกรรม (แทน Firestore: activityRecords)
create table if not exists activity_records (
  id                   text primary key,
  activity_id          text references activities (id) on delete set null,
  activity_code        text not null,
  activity_name        text not null,
  activity_department  text not null default 'science_faculty',
  user_id              text not null,
  email                text not null default '',
  microsoft_id         text,
  student_id           text not null default '',
  name_title           text not null default '',
  first_name           text not null default '',
  last_name            text not null default '',
  faculty              text not null default '',
  department           text not null default '',
  degree               text not null default '',
  user_type            text not null default 'university',
  institution_name     text not null default '',
  location_lat         double precision not null default 0,
  location_lng         double precision not null default 0,
  ip_address           text not null default '',
  user_agent           text not null default '',
  user_code            text not null default '',
  transcript_saved     boolean not null default true,
  session_id           text,
  session_name         text,
  checked_in_sessions  text[] not null default '{}',
  sessions_details     jsonb not null default '[]'::jsonb,
  registered_at        timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create index if not exists activity_records_code_idx on activity_records (upper(activity_code), registered_at desc);
create index if not exists activity_records_user_idx on activity_records (user_id, registered_at desc);
create index if not exists activity_records_student_idx on activity_records (student_id, registered_at desc) where student_id <> '';
create index if not exists activity_records_dept_idx on activity_records (activity_department, registered_at desc);
create index if not exists activity_records_time_idx on activity_records (registered_at desc);

-- สิทธิ์จองกิจกรรมแบบผู้ใช้เดียว (แทน Firestore: activityClaims)
create table if not exists activity_claims (
  activity_code  text primary key,
  uid            text not null,
  email          text not null,
  claimed_at     timestamptz not null default now()
);

-- คำตอบแบบประเมินหลังจบกิจกรรม (แทน Firestore: surveyResponses)
create table if not exists survey_responses (
  id             text primary key,
  activity_id    text references activities (id) on delete set null,
  activity_code  text not null,
  activity_name  text not null default '',
  user_id        text not null,
  email          text not null default '',
  student_id     text not null default '',
  user_name      text not null default '',
  answers        jsonb not null default '{}'::jsonb,
  other_answers  jsonb not null default '{}'::jsonb,
  meta           jsonb not null default '{}'::jsonb,
  submitted_at   timestamptz not null default now(),
  unique (activity_code, user_id)
);

create index if not exists survey_responses_code_idx on survey_responses (upper(activity_code), submitted_at desc);
create index if not exists survey_responses_user_idx on survey_responses (user_id, submitted_at desc);

-- ลิงก์ย่อทั่วไป + สถิติการคลิก (แทน Firestore: customShortLinks & shortLinkVisits)
create table if not exists custom_short_links (
  id                    text primary key,
  custom_code           text not null unique,
  target_url            text not null,
  title                 text not null default '',
  department            text not null default 'science_faculty',
  link_enabled          boolean not null default true,
  link_start_at         timestamptz,
  link_end_at           timestamptz,
  ad_enabled            boolean not null default false,
  ad_title              text not null default '',
  ad_message            text not null default '',
  ad_image_url          text not null default '',
  ad_countdown_seconds  integer not null default 5,
  ad_button_text        text not null default '',
  clicks_count          integer not null default 0,
  created_by            text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create index if not exists custom_short_links_lower_idx on custom_short_links (lower(custom_code));

create table if not exists short_link_visits (
  id          bigserial primary key,
  link_id     text not null,
  code        text not null,
  type        text not null check (type in ('activity', 'general')),
  ip          text not null default '',
  user_agent  text not null default '',
  browser     text not null default 'Unknown',
  os          text not null default 'Unknown',
  device      text not null default 'Desktop',
  country     text not null default 'Unknown',
  province    text not null default 'Unknown',
  city        text not null default 'Unknown',
  visited_at  timestamptz not null default now()
);

create index if not exists short_link_visits_link_idx on short_link_visits (link_id, visited_at desc);
create index if not exists short_link_visits_code_idx on short_link_visits (code, visited_at desc);

-- การตั้งค่าเว็บไซต์ส่วนกลาง (แทน Firestore: systemSettings/global — ปกเว็บ, ช่องทางล็อกอิน, Maintenance, แบนเนอร์)
create table if not exists site_settings (
  key         text primary key,
  value       jsonb not null default '{}'::jsonb,
  updated_by  text,
  updated_at  timestamptz not null default now()
);

insert into schema_migrations (version) values ('2026-12-08_phase2_activities_db') on conflict do nothing;

-- ═══════════════════════════════════════════════════════════════════
-- ระบบยืนยันตัวตนสองชั้น (2FA — แอป Authenticator TOTP + Email OTP + ถามทีหลังได้)
-- ═══════════════════════════════════════════════════════════════════
create table if not exists user_mfa (
  firebase_uid          text primary key,
  email                 text not null default '',
  enabled               boolean not null default false,
  method                text not null default 'none' check (method in ('none', 'totp', 'email', 'both')),
  totp_secret_enc       text,
  pending_secret_enc    text,
  recovery_hashes       text[] not null default '{}',
  prompt_snoozed_until  timestamptz,
  prompt_dismissed      boolean not null default false,
  enabled_at            timestamptz,
  last_verified_at      timestamptz,
  updated_at            timestamptz not null default now()
);

create table if not exists user_mfa_challenges (
  id           bigserial primary key,
  firebase_uid text not null,
  channel      text not null check (channel in ('email_setup', 'email_login')),
  code_hash    text not null,
  attempts     smallint not null default 0,
  expires_at   timestamptz not null,
  consumed_at  timestamptz,
  created_at   timestamptz not null default now()
);

create index if not exists user_mfa_challenges_uid_idx on user_mfa_challenges (firebase_uid, channel, created_at desc);

create table if not exists user_mfa_trusted_devices (
  id           text primary key,
  firebase_uid text not null,
  token_hash   text not null unique,
  label        text not null default '',
  expires_at   timestamptz not null,
  created_at   timestamptz not null default now()
);

create index if not exists user_mfa_trusted_uid_idx on user_mfa_trusted_devices (firebase_uid, expires_at desc);

insert into schema_migrations (version) values ('2026-12-08_user_mfa_2fa') on conflict do nothing;

-- ═══════════════════════════════════════════════════════════════════
-- ชีตรวม Google Sheets ต่อหนึ่งงาน (สร้างและอัปเดตอัตโนมัติในไฟล์เดียว ไม่ต้องสร้างใหม่ทุกครั้ง)
-- ═══════════════════════════════════════════════════════════════════
create table if not exists event_sheet_syncs (
  event_key         text primary key,
  export_token      text not null unique,
  spreadsheet_id    text,
  spreadsheet_url   text,
  sheet_title       text,
  auto_sync         boolean not null default true,
  last_synced_at    timestamptz,
  last_sync_status  text,
  last_sync_error   text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

insert into schema_migrations (version) values ('2026-12-09_event_sheet_syncs') on conflict do nothing;

-- ═══════════════════════════════════════════════════════════════════
-- สแกนตามหาพี่ (น้องสแกน QR บนบัตรพี่ → ยืนยันคู่/เฉลย/เช็กอิน) — โค้ดสร้างให้อัตโนมัติด้วย (buddyScanStore.ts)
-- ═══════════════════════════════════════════════════════════════════
alter table event_matches add column if not exists found_at timestamptz;

create table if not exists event_buddy_settings (
  event_key   text primary key,
  settings    jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);

create table if not exists buddy_scan_attempts (
  id              bigserial primary key,
  event_key       text not null,
  junior_app_id   bigint not null,
  scanned_app_id  bigint,
  ok              boolean not null,
  created_at      timestamptz not null default now()
);
create index if not exists buddy_scan_attempts_junior_idx on buddy_scan_attempts (junior_app_id, created_at desc);

-- ═══════════════════════════════════════════════════════════════════
-- กันโกงตอนเช็กอินกิจกรรม (อุปกรณ์ + ผลตรวจพิกัด + เหตุการณ์น่าสงสัย) — โค้ดสร้างให้อัตโนมัติด้วย (geoGuard.ts)
-- ═══════════════════════════════════════════════════════════════════
alter table activity_records add column if not exists device_id text;
alter table activity_records add column if not exists device_fp text;
alter table activity_records add column if not exists geo_risk jsonb;
create index if not exists activity_records_device_idx on activity_records (activity_code, device_id);

create table if not exists checkin_security_events (
  id             bigserial primary key,
  activity_code  text not null,
  user_id        text not null,
  code           text not null,
  detail         jsonb not null default '{}'::jsonb,
  ip_address     text not null default '',
  user_agent     text not null default '',
  created_at     timestamptz not null default now()
);
create index if not exists checkin_security_events_act_idx on checkin_security_events (activity_code, created_at desc);

insert into schema_migrations (version) values ('2026-12-11_buddy_scan_checkin_guard') on conflict do nothing;

-- การแจ้งเตือนผู้ใช้ (กระดิ่งบนเว็บ + อีเมล) — ระบบสร้างเองครั้งแรกที่ใช้งานด้วย (src/lib/userNotify.ts)
create table if not exists user_notifications (
  id           bigserial primary key,
  user_id      text not null,
  kind         text not null,
  title        text not null,
  body         text not null default '',
  href         text,
  dedupe_key   text unique,
  created_at   timestamptz not null default now(),
  read_at      timestamptz,
  emailed_at   timestamptz,
  email_error  text
);
create index if not exists user_notifications_user_idx on user_notifications (user_id, created_at desc);

-- บัตรพิเศษของงาน (STAFF, VIP …) — ระบบสร้างเองครั้งแรกที่ใช้งานด้วย (src/lib/specialCards.ts)
create table if not exists event_card_types (
  id              uuid primary key default gen_random_uuid(),
  event_key       text not null,
  label           text not null,
  title           text not null default '',
  theme           text not null default 'midnight',
  band_color      text not null default '#dc2626',
  footer_note     text not null default '',
  show_photo      boolean not null default true,
  show_student_id boolean not null default false,
  allow_checkin   boolean not null default true,
  sort            integer not null default 0,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
alter table event_card_types add column if not exists style jsonb not null default '{}'::jsonb;
create index if not exists event_card_types_event_idx on event_card_types (event_key, sort);

-- รูปลายกำหนดเองของประเภทบัตรพิเศษ (เสิร์ฟที่ /api/card-art/<type_id>)
create table if not exists event_card_type_art (
  type_id    uuid primary key references event_card_types (id) on delete cascade,
  mime       text not null,
  data_b64   text not null,
  updated_at timestamptz not null default now()
);

create table if not exists event_special_cards (
  id            bigserial primary key,
  type_id       uuid not null references event_card_types (id) on delete cascade,
  event_key     text not null,
  name          text not null,
  nickname      text not null default '',
  position      text not null default '',
  student_id    text not null default '',
  email         text not null default '',
  note          text not null default '',
  revoked       boolean not null default false,
  checked_in_at timestamptz,
  app_id        bigint,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
alter table event_special_cards add column if not exists app_id bigint;
create index if not exists event_special_cards_event_idx on event_special_cards (event_key, type_id);
create index if not exists event_special_cards_app_idx on event_special_cards (app_id) where app_id is not null;

-- รูปโปรไฟล์ที่แอดมินอัปโหลดให้บัตรพิเศษแต่ละใบ (ใช้ก่อนรูปจากบัญชีผู้ใช้)
create table if not exists event_special_card_photos (
  card_id    bigint primary key references event_special_cards (id) on delete cascade,
  mime       text not null,
  data_b64   text not null,
  updated_at timestamptz not null default now()
);

-- เลขคิว CS ที่ล็อกไว้ (เขียนลงป้ายชื่อน้องแล้ว ไม่ให้เลขเลื่อน) — src/lib/eventMatch.ts
create table if not exists event_cs_locks (
  event_key     text not null,
  junior_app_id bigint not null,
  cs_no         integer not null,
  locked_at     timestamptz not null default now(),
  primary key (event_key, junior_app_id)
);

-- 2026-12-14: แยก "ห้อง / จุดจัดกิจกรรม" ออกจากตำแหน่งบนแผนที่ (location ใช้ตรวจ GPS / หมุดแผนที่)
alter table activities add column if not exists venue_room text;
alter table signup_forms add column if not exists event_room text;
insert into schema_migrations (version) values ('2026-12-14_venue_room') on conflict do nothing;

-- 2026-12-21: ระบบตรวจสอบความถูกต้องและจัดการทรานสคริปต์กิจกรรม (Activity Transcript)
create table if not exists activity_transcript_configs (
  activity_code            text primary key,
  enabled                  boolean not null default true,
  require_checkin          boolean not null default true,
  require_survey           boolean not null default true,
  checkin_no_survey_policy text not null default 'review'
                           check (checkin_no_survey_policy in ('review', 'approve', 'deny')),
  survey_no_checkin_policy text not null default 'deny'
                           check (survey_no_checkin_policy in ('review', 'approve', 'deny')),
  transcript_title         text not null default '',
  transcript_code          text not null default '',
  transcript_category      text not null default '',
  academic_term            text not null default '',
  hours                    double precision not null default 0,
  batch_status             text not null default 'draft'
                           check (batch_status in ('draft', 'submitted', 'recorded')),
  submitted_to_uni_at      timestamptz,
  recorded_by_uni_at       timestamptz,
  note                     text not null default '',
  updated_by               text,
  updated_at               timestamptz not null default now()
);

create table if not exists activity_transcript_entries (
  activity_code        text not null,
  person_key           text not null,
  user_id              text not null default '',
  student_id           text not null default '',
  email                text not null default '',
  full_name            text not null default '',
  department           text not null default '',
  admin_decision       text not null default 'auto'
                       check (admin_decision in ('auto', 'approved', 'denied')),
  admin_reason         text not null default '',
  decided_by           text,
  decided_at           timestamptz,
  uni_status           text not null default 'not_submitted'
                       check (uni_status in ('not_submitted', 'submitted', 'recorded')),
  uni_recorded_at      timestamptz,
  uni_updated_by       text,
  student_check_status text not null default 'unchecked'
                       check (student_check_status in ('unchecked', 'confirmed', 'missing')),
  student_checked_at   timestamptz,
  student_check_note   text not null default '',
  updated_at           timestamptz not null default now(),
  primary key (activity_code, person_key)
);

create index if not exists activity_transcript_entries_sid_idx
  on activity_transcript_entries (student_id) where student_id <> '';
create index if not exists activity_transcript_entries_uid_idx
  on activity_transcript_entries (user_id) where user_id <> '';
create index if not exists activity_transcript_entries_act_uni_idx
  on activity_transcript_entries (activity_code, uni_status);

insert into schema_migrations (version) values ('2026-12-21_activity_transcript') on conflict do nothing;
