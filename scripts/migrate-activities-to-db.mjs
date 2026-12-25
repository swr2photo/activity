#!/usr/bin/env node
/**
 * สคริปต์ย้ายข้อมูลระบบกิจกรรมทั้งหมดจาก Firestore → Neon PostgreSQL (รันซ้ำได้แบบ idempotent)
 *
 * วิธีใช้งาน:
 *   1. ตั้งค่า DATABASE_URL และ FIREBASE_SERVICE_ACCOUNT_KEY_JSON (หรือ FIREBASE_SERVICE_ACCOUNT_KEY) ใน .env.local
 *   2. รัน `node scripts/db-setup.mjs` เพื่อสร้างตาราง
 *   3. รัน `npm run migrate:activities-db` (หรือเติม `--dry-run` เพื่อตรวจนับก่อนย้ายจริง)
 */
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { createScriptSql, loadEnv } from './_env.mjs';

const dryRun = process.argv.includes('--dry-run');
const databaseUrl = loadEnv();
const sql = createScriptSql(databaseUrl);

function initFirebaseAdmin() {
  if (getApps().length > 0) return getFirestore();
  const raw =
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY_JSON ||
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY ||
    process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw) {
    console.error(
      '❌ ไม่พบ FIREBASE_SERVICE_ACCOUNT_KEY_JSON ใน .env.local หรือ environment variables'
    );
    process.exit(1);
  }
  const parsed = JSON.parse(raw);
  if (typeof parsed.private_key === 'string') {
    parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
  }
  initializeApp({ credential: cert(parsed) });
  return getFirestore();
}

function toIsoOrNull(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString();
  if (typeof v?.toDate === 'function') {
    const d = v.toDate();
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof v === 'object' && typeof v.seconds === 'number') {
    return new Date(v.seconds * 1000).toISOString();
  }
  if (typeof v === 'object' && typeof v._seconds === 'number') {
    return new Date(v._seconds * 1000).toISOString();
  }
  if (typeof v === 'number' || typeof v === 'string') {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  return null;
}

/** แปลง Firestore Timestamps ซ้อนด้านในให้เป็น ISO string ก่อนเก็บเป็น JSONB */
function serializeDeep(val) {
  if (val == null) return val;
  if (typeof val?.toDate === 'function') return val.toDate().toISOString();
  if (val instanceof Date) return val.toISOString();
  if (Array.isArray(val)) return val.map(serializeDeep);
  if (typeof val === 'object') {
    if (typeof val.seconds === 'number' && typeof val.nanoseconds === 'number') {
      return new Date(val.seconds * 1000).toISOString();
    }
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (v === undefined || typeof v === 'function') continue;
      out[k] = serializeDeep(v);
    }
    return out;
  }
  return val;
}

const COLUMN_KEYS = new Set([
  'id', 'activityCode', 'activityName', 'description', 'location',
  'latitude', 'longitude', 'checkInRadius', 'userCode', 'qrUrl', 'qrCode',
  'startDateTime', 'endDateTime', 'isActive', 'maxParticipants', 'currentParticipants',
  'requiresUniversityLogin', 'singleUserMode', 'closeReason', 'department',
  'bannerUrl', 'bannerColor', 'bannerTintColor', 'bannerTintOpacity', 'bannerAspect',
  'dynamicQREnabled', 'dynamicQRBgUrl', 'dynamicQrBgUrl', 'dynamicToken',
  'previousDynamicToken', 'onsiteRegistrationPoint', 'customCode', 'linkEnabled',
  'linkStartAt', 'linkEndAt', 'clicksCount', 'sessions', 'surveyConfig',
  'files', 'attachedFiles', 'createdBy', 'createdAt', 'updatedAt',
]);

async function migrateActivities(db) {
  const snap = await db.collection('activityQRCodes').get();
  console.log(`\n📦 activities (activityQRCodes): พบ ${snap.size} เอกสาร`);
  let migrated = 0;
  let versionsCount = 0;
  const activityIdByCode = new Map();

  for (const docSnap of snap.docs) {
    const d = docSnap.data() || {};
    const code = String(d.activityCode || docSnap.id).trim();
    if (!code) continue;
    activityIdByCode.set(code.toUpperCase(), docSnap.id);

    const extra = {};
    for (const [k, v] of Object.entries(d)) {
      if (COLUMN_KEYS.has(k) || v === undefined) continue;
      extra[k] = serializeDeep(v);
    }

    const files = serializeDeep(Array.isArray(d.files) ? d.files : Array.isArray(d.attachedFiles) ? d.attachedFiles : []);
    const sessions = serializeDeep(Array.isArray(d.sessions) ? d.sessions : []);
    const surveyConfig = d.surveyConfig ? serializeDeep(d.surveyConfig) : null;
    const customCode = typeof d.customCode === 'string' && d.customCode.trim() ? d.customCode.trim().toLowerCase() : null;
    const bgUrl = d.dynamicQrBgUrl || d.dynamicQRBgUrl || null;

    if (!dryRun) {
      await sql`
        insert into activities (
          id, activity_code, activity_name, description, location,
          latitude, longitude, check_in_radius, user_code, qr_url,
          start_date_time, end_date_time, is_active, max_participants, current_participants,
          requires_university_login, single_user_mode, close_reason, department,
          banner_url, banner_color, banner_tint_color, banner_tint_opacity, banner_aspect,
          dynamic_qr_enabled, dynamic_qr_bg_url, dynamic_token, previous_dynamic_token,
          onsite_registration_point, custom_code, link_enabled, link_start_at, link_end_at,
          clicks_count, sessions, survey_config, attached_files, extra,
          created_by, created_at, updated_at
        ) values (
          ${docSnap.id},
          ${code},
          ${String(d.activityName || code)},
          ${String(d.description || '')},
          ${String(d.location || '')},
          ${Number.isFinite(Number(d.latitude)) ? Number(d.latitude) : 7.007373},
          ${Number.isFinite(Number(d.longitude)) ? Number(d.longitude) : 100.4925},
          ${Number.isFinite(Number(d.checkInRadius)) ? Math.round(Number(d.checkInRadius)) : 100},
          ${String(d.userCode || '')},
          ${String(d.qrUrl || d.qrCode || '')},
          ${toIsoOrNull(d.startDateTime)},
          ${toIsoOrNull(d.endDateTime)},
          ${d.isActive !== false},
          ${Number.isFinite(Number(d.maxParticipants)) ? Math.max(0, Math.round(Number(d.maxParticipants))) : 0},
          ${Number.isFinite(Number(d.currentParticipants)) ? Math.max(0, Math.round(Number(d.currentParticipants))) : 0},
          ${Boolean(d.requiresUniversityLogin)},
          ${Boolean(d.singleUserMode)},
          ${String(d.closeReason || '')},
          ${String(d.department || 'science_faculty')},
          ${d.bannerUrl ? String(d.bannerUrl) : null},
          ${d.bannerColor ? String(d.bannerColor) : null},
          ${d.bannerTintColor ? String(d.bannerTintColor) : null},
          ${d.bannerTintOpacity != null && Number.isFinite(Number(d.bannerTintOpacity)) ? Number(d.bannerTintOpacity) : null},
          ${d.bannerAspect === 'contain' ? 'contain' : 'cover'},
          ${Boolean(d.dynamicQREnabled)},
          ${bgUrl ? String(bgUrl) : null},
          ${d.dynamicToken ? String(d.dynamicToken) : null},
          ${d.previousDynamicToken ? String(d.previousDynamicToken) : null},
          ${String(d.onsiteRegistrationPoint || '')},
          ${customCode},
          ${d.linkEnabled !== false},
          ${toIsoOrNull(d.linkStartAt)},
          ${toIsoOrNull(d.linkEndAt)},
          ${Number.isFinite(Number(d.clicksCount)) ? Math.max(0, Math.round(Number(d.clicksCount))) : 0},
          ${JSON.stringify(sessions)}::jsonb,
          ${surveyConfig !== null ? JSON.stringify(surveyConfig) : null}::jsonb,
          ${JSON.stringify(files)}::jsonb,
          ${JSON.stringify(extra)}::jsonb,
          ${d.createdBy ? String(d.createdBy) : null},
          ${toIsoOrNull(d.createdAt) || new Date().toISOString()},
          ${toIsoOrNull(d.updatedAt) || new Date().toISOString()}
        )
        on conflict (id) do update set
          activity_name = excluded.activity_name,
          description = excluded.description,
          location = excluded.location,
          latitude = excluded.latitude,
          longitude = excluded.longitude,
          check_in_radius = excluded.check_in_radius,
          start_date_time = excluded.start_date_time,
          end_date_time = excluded.end_date_time,
          is_active = excluded.is_active,
          max_participants = excluded.max_participants,
          current_participants = excluded.current_participants,
          sessions = excluded.sessions,
          survey_config = excluded.survey_config,
          attached_files = excluded.attached_files,
          extra = excluded.extra,
          updated_at = excluded.updated_at
      `;
    }
    migrated++;

    // Subcollection: versions
    const verSnap = await docSnap.ref.collection('versions').get();
    for (const vDoc of verSnap.docs) {
      const vd = vDoc.data() || {};
      const payload = {
        __meta: {
          mode: String(vd.mode || 'edit'),
          label: String(vd.label || vd.activityName || ''),
          stateVersion: vd.stateVersion ?? null,
        },
        data: serializeDeep(vd.snapshot || {}),
      };
      if (!dryRun) {
        await sql`
          insert into activity_versions (activity_id, snapshot, edited_by, edited_at)
          values (
            ${docSnap.id},
            ${JSON.stringify(payload)}::jsonb,
            ${String(vd.savedBy || '')},
            ${toIsoOrNull(vd.savedAt) || new Date().toISOString()}
          )
        `;
      }
      versionsCount++;
    }
  }
  console.log(`  ✓ ย้ายกิจกรรม ${migrated} รายการ และประวัติเวอร์ชัน ${versionsCount} รายการ`);
  return activityIdByCode;
}

async function migrateRecords(db, activityIdByCode) {
  const snap = await db.collection('activityRecords').get();
  console.log(`\n📦 activity_records: พบ ${snap.size} เอกสาร`);
  let count = 0;

  for (const docSnap of snap.docs) {
    const d = docSnap.data() || {};
    const code = String(d.activityCode || '').trim();
    if (!code) continue;
    const actId = d.activityDocId || activityIdByCode.get(code.toUpperCase()) || null;
    const userId = String(d.userId || d.uid || d.microsoftId || 'unknown');
    const loc = d.location && typeof d.location === 'object' ? d.location : {};
    const checkedInSessions = Array.isArray(d.checkedInSessions)
      ? d.checkedInSessions.map(String)
      : d.sessionId
        ? [String(d.sessionId)]
        : [];
    const sessionsDetails = serializeDeep(Array.isArray(d.sessionsDetails) ? d.sessionsDetails : []);

    if (!dryRun) {
      await sql`
        insert into activity_records (
          id, activity_id, activity_code, activity_name, activity_department,
          user_id, email, microsoft_id, student_id, name_title, first_name, last_name,
          faculty, department, degree, user_type, institution_name,
          location_lat, location_lng, ip_address, user_agent, user_code,
          transcript_saved, session_id, session_name, checked_in_sessions, sessions_details,
          registered_at, updated_at
        ) values (
          ${docSnap.id},
          ${actId},
          ${code},
          ${String(d.activityName || code)},
          ${String(d.activityDepartment || 'science_faculty')},
          ${userId},
          ${String(d.email || '')},
          ${d.microsoftId ? String(d.microsoftId) : userId},
          ${String(d.studentId || '')},
          ${String(d.nameTitle || '')},
          ${String(d.firstName || '')},
          ${String(d.lastName || '')},
          ${String(d.faculty || '')},
          ${String(d.department || '')},
          ${String(d.degree || '')},
          ${String(d.userType || 'university')},
          ${String(d.institutionName || '')},
          ${Number.isFinite(Number(loc.latitude)) ? Number(loc.latitude) : 0},
          ${Number.isFinite(Number(loc.longitude)) ? Number(loc.longitude) : 0},
          ${String(d.ipAddress || '')},
          ${String(d.userAgent || '')},
          ${String(d.userCode || '')},
          ${d.transcriptSaved !== false},
          ${d.sessionId ? String(d.sessionId) : null},
          ${d.sessionName ? String(d.sessionName) : null},
          ${checkedInSessions}::text[],
          ${JSON.stringify(sessionsDetails)}::jsonb,
          ${toIsoOrNull(d.timestamp) || new Date().toISOString()},
          ${toIsoOrNull(d.updatedAt) || toIsoOrNull(d.timestamp) || new Date().toISOString()}
        )
        on conflict (id) do nothing
      `;
    }
    count++;
  }
  console.log(`  ✓ ย้ายบันทึกผู้เข้าร่วม ${count} รายการ`);
}

async function migrateClaims(db) {
  const snap = await db.collection('activityClaims').get();
  console.log(`\n📦 activity_claims: พบ ${snap.size} เอกสาร`);
  if (!dryRun) {
    for (const docSnap of snap.docs) {
      const d = docSnap.data() || {};
      await sql`
        insert into activity_claims (activity_code, uid, email, claimed_at)
        values (
          ${docSnap.id},
          ${String(d.uid || '')},
          ${String(d.email || '')},
          ${toIsoOrNull(d.claimedAt) || new Date().toISOString()}
        )
        on conflict (activity_code) do nothing
      `;
    }
  }
  console.log(`  ✓ ย้าย activity_claims ${snap.size} รายการ`);
}

async function migrateSurveys(db, activityIdByCode) {
  const snap = await db.collection('surveyResponses').get();
  console.log(`\n📦 survey_responses: พบ ${snap.size} เอกสาร`);
  let count = 0;

  for (const docSnap of snap.docs) {
    const d = docSnap.data() || {};
    const code = String(d.activityCode || '').trim();
    const userId = String(d.userId || '').trim();
    if (!code || !userId) continue;
    const actId = d.activityDocId || activityIdByCode.get(code.toUpperCase()) || null;
    const userName = [d.firstName, d.lastName].filter(Boolean).join(' ').trim() || String(d.userName || '');
    const meta = serializeDeep({
      firstName: d.firstName || '',
      lastName: d.lastName || '',
      department: d.department || '',
      email: d.email || '',
    });

    if (!dryRun) {
      await sql`
        insert into survey_responses (
          id, activity_id, activity_code, activity_name,
          user_id, email, student_id, user_name,
          answers, other_answers, meta, submitted_at
        ) values (
          ${docSnap.id},
          ${actId},
          ${code},
          ${String(d.activityName || '')},
          ${userId},
          ${String(d.email || '')},
          ${String(d.studentId || '')},
          ${userName},
          ${JSON.stringify(serializeDeep(d.answers || {}))}::jsonb,
          ${JSON.stringify(serializeDeep(d.otherAnswers || {}))}::jsonb,
          ${JSON.stringify(meta)}::jsonb,
          ${toIsoOrNull(d.timestamp) || new Date().toISOString()}
        )
        on conflict (activity_code, user_id) do nothing
      `;
    }
    count++;
  }
  console.log(`  ✓ ย้ายผลแบบประเมิน ${count} รายการ`);
}

async function migrateShortLinks(db) {
  const snap = await db.collection('customShortLinks').get();
  console.log(`\n📦 custom_short_links: พบ ${snap.size} เอกสาร`);
  for (const docSnap of snap.docs) {
    const d = docSnap.data() || {};
    const code = String(d.customCode || '').trim();
    const targetUrl = String(d.targetUrl || '').trim();
    if (!code || !targetUrl) continue;
    if (!dryRun) {
      await sql`
        insert into custom_short_links (
          id, custom_code, target_url, title, department,
          link_enabled, link_start_at, link_end_at,
          ad_enabled, ad_title, ad_message, ad_image_url, ad_countdown_seconds, ad_button_text,
          clicks_count, created_by, created_at, updated_at
        ) values (
          ${docSnap.id},
          ${code},
          ${targetUrl},
          ${String(d.title || '')},
          ${String(d.department || 'science_faculty')},
          ${d.linkEnabled !== false},
          ${toIsoOrNull(d.linkStartAt)},
          ${toIsoOrNull(d.linkEndAt)},
          ${Boolean(d.adEnabled)},
          ${String(d.adTitle || '')},
          ${String(d.adMessage || '')},
          ${String(d.adImageUrl || '')},
          ${Number.isFinite(Number(d.adCountdownSeconds)) ? Math.round(Number(d.adCountdownSeconds)) : 5},
          ${String(d.adButtonText || '')},
          ${Number.isFinite(Number(d.clicksCount)) ? Math.max(0, Math.round(Number(d.clicksCount))) : 0},
          ${d.createdBy ? String(d.createdBy) : null},
          ${toIsoOrNull(d.createdAt) || new Date().toISOString()},
          ${toIsoOrNull(d.updatedAt) || new Date().toISOString()}
        )
        on conflict (id) do update set
          target_url = excluded.target_url,
          clicks_count = greatest(custom_short_links.clicks_count, excluded.clicks_count),
          updated_at = excluded.updated_at
      `;
    }
  }
  console.log(`  ✓ ย้ายลิงก์ย่อ ${snap.size} รายการ`);

  const visitsSnap = await db.collection('shortLinkVisits').get();
  console.log(`\n📦 short_link_visits: พบ ${visitsSnap.size} เอกสาร`);
  if (!dryRun) {
    for (const vDoc of visitsSnap.docs) {
      const d = vDoc.data() || {};
      await sql`
        insert into short_link_visits (
          link_id, code, type, ip, user_agent, browser, os, device,
          country, province, city, visited_at
        ) values (
          ${String(d.linkId || '')},
          ${String(d.code || '')},
          ${d.type === 'general' ? 'general' : 'activity'},
          ${String(d.ip || '')},
          ${String(d.userAgent || '')},
          ${String(d.browser || 'Unknown')},
          ${String(d.os || 'Unknown')},
          ${String(d.device || 'Desktop')},
          ${String(d.country || 'Unknown')},
          ${String(d.province || 'Unknown')},
          ${String(d.city || 'Unknown')},
          ${toIsoOrNull(d.timestamp) || new Date().toISOString()}
        )
      `;
    }
  }
  console.log(`  ✓ ย้ายสถิติการคลิก ${visitsSnap.size} รายการ`);
}

async function migrateSiteSettings(db) {
  const docSnap = await db.collection('systemSettings').doc('global').get();
  console.log(`\n📦 site_settings (systemSettings/global): ${docSnap.exists ? 'พบข้อมูล' : 'ไม่พบ'}`);
  if (docSnap.exists && !dryRun) {
    const value = serializeDeep(docSnap.data() || {});
    await sql`
      insert into site_settings (key, value, updated_by, updated_at)
      values ('global', ${JSON.stringify(value)}::jsonb, 'firestore-migration', now())
      on conflict (key) do update set
        value = excluded.value,
        updated_by = excluded.updated_by,
        updated_at = now()
    `;
    console.log('  ✓ ย้ายการตั้งค่าเว็บส่วนกลางเรียบร้อย');
  }
}

async function main() {
  console.log(dryRun ? '🔎 โหมด DRY RUN (ไม่เขียนข้อมูลลงฐานข้อมูล)' : '🚀 เริ่มย้ายข้อมูลระบบกิจกรรม Firestore → PostgreSQL');
  const db = initFirebaseAdmin();
  const idMap = await migrateActivities(db);
  await migrateRecords(db, idMap);
  await migrateClaims(db);
  await migrateSurveys(db, idMap);
  await migrateShortLinks(db);
  await migrateSiteSettings(db);

  if (!dryRun) {
    // ซิงค์ยอดผู้เข้าร่วมจริงจาก activity_records ให้ตรงกับตาราง activities
    await sql`
      update activities a
         set current_participants = greatest(
           a.current_participants,
           coalesce((select count(*)::int from activity_records r where upper(r.activity_code) = upper(a.activity_code)), 0)
         )
    `;
    console.log('\n✅ ซิงค์ยอดผู้เข้าร่วมและย้ายข้อมูลเสร็จสมบูรณ์!');
  } else {
    console.log('\n✅ จบการตรวจสอบ DRY RUN');
  }
}

main()
  .catch((err) => {
    console.error('❌ Migration ล้มเหลว:', err);
    process.exitCode = 1;
  })
  .finally(() => sql.end());
