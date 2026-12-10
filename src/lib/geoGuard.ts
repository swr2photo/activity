/** ระบบกันโกงตอนเช็กอินกิจกรรม (ฝั่งเซิร์ฟเวอร์): challenge ตรวจตำแหน่ง, อุปกรณ์, บันทึกเหตุการณ์น่าสงสัย */
import 'server-only';
import { createHmac, timingSafeEqual } from 'crypto';
import { getSql } from '@/lib/db';
import { getDynamicQrSecret } from '@/lib/dynamicQrToken';
import { CHALLENGE_TTL_MS, type GeoAssessment } from '@/lib/geoGuardCore';

const sign = (uid: string, code: string, iat: number) =>
  createHmac('sha256', getDynamicQrSecret()).update(`geo:${uid}:${code.toUpperCase()}:${iat}`).digest('base64url').slice(0, 24);

/** รหัสรอบตรวจตำแหน่ง: "<iat>.<hmac>" ผูกกับผู้ใช้ + กิจกรรม + เวลา (ใช้ได้ 5 นาที) */
export function issueGeoChallenge(uid: string, activityCode: string, now = Date.now()): string {
  return `${now}.${sign(uid, activityCode, now)}`;
}

/** คืนเวลาออก challenge (ms) เมื่อถูกต้องและยังไม่หมดอายุ ไม่งั้น null */
export function verifyGeoChallenge(token: unknown, uid: string, activityCode: string, now = Date.now()): number | null {
  const m = /^(\d{13})\.([A-Za-z0-9_-]{24})$/.exec(String(token || ''));
  if (!m) return null;
  const iat = Number(m[1]);
  if (iat > now + 5_000 || now - iat > CHALLENGE_TTL_MS) return null;
  const a = Buffer.from(m[2]);
  const b = Buffer.from(sign(uid, activityCode, iat));
  return a.length === b.length && timingSafeEqual(a, b) ? iat : null;
}

/** device id ที่เบราว์เซอร์สร้างไว้ (UUID ใน localStorage) */
export const cleanDeviceId = (v: unknown) => (typeof v === 'string' && /^[A-Za-z0-9-]{16,64}$/.test(v) ? v : null);
export const cleanFingerprint = (v: unknown) => (typeof v === 'string' && /^[a-f0-9]{16,64}$/.test(v) ? v : null);

let ensured: Promise<void> | null = null;
export function ensureCheckinSecurityTables(): Promise<void> {
  ensured ??= (async () => {
    const sql = getSql();
    // ตรวจจาก catalog ก่อน (ไม่ล็อกตาราง activity_records ซึ่งถูกเขียนถี่ช่วงเช็กอิน)
    const [chk] = (await sql`
      select (select count(*) from information_schema.columns
               where table_name = 'activity_records' and column_name in ('device_id', 'device_fp', 'geo_risk')) = 3
         and exists(select 1 from information_schema.tables where table_name = 'checkin_security_events') as ok
    `) as Array<{ ok: boolean }>;
    if (chk?.ok) return;
    await sql`alter table activity_records add column if not exists device_id text`;
    await sql`alter table activity_records add column if not exists device_fp text`;
    await sql`alter table activity_records add column if not exists geo_risk jsonb`;
    await sql`create index if not exists activity_records_device_idx on activity_records (activity_code, device_id)`;
    await sql`
      create table if not exists checkin_security_events (
        id             bigserial primary key,
        activity_code  text not null,
        user_id        text not null,
        code           text not null,
        detail         jsonb not null default '{}'::jsonb,
        ip_address     text not null default '',
        user_agent     text not null default '',
        created_at     timestamptz not null default now()
      )
    `;
    await sql`create index if not exists checkin_security_events_act_idx on checkin_security_events (activity_code, created_at desc)`;
  })().catch((err) => {
    ensured = null;
    throw err;
  });
  return ensured;
}

/** เครื่องนี้ (device id เดียวกัน) เพิ่งเช็กอินกิจกรรมนี้ด้วยบัญชีอื่นภายใน 24 ชม. หรือไม่ */
export async function isDeviceShared(activityCode: string, uid: string, deviceId: string | null): Promise<boolean> {
  if (!deviceId) return false;
  await ensureCheckinSecurityTables();
  const rows = await getSql()`
    select 1 from activity_records
    where upper(activity_code) = ${activityCode.toUpperCase()} and device_id = ${deviceId} and user_id <> ${uid}
      and updated_at > now() - interval '24 hours'
    limit 1
  `;
  return rows.length > 0;
}

/** สรุปผลตรวจสำหรับเก็บในบันทึกการเช็กอิน (ให้แอดมินตรวจย้อนหลัง) */
export function riskSummary(a: GeoAssessment | null, extra?: Record<string, unknown>) {
  return {
    verdict: a?.verdict ?? 'ok',
    score: a?.score ?? 0,
    flags: (a?.flags ?? []).map((f) => ({ code: f.code, weight: f.weight, note: f.note })),
    distance: a?.distance != null ? Math.round(a.distance) : null,
    accuracy: a?.fused?.acc ?? null,
    checkedAt: new Date().toISOString(),
    ...extra,
  };
}

export async function saveCheckinRisk(recordId: string, data: { deviceId: string | null; fingerprint: string | null; risk: unknown }) {
  await ensureCheckinSecurityTables();
  await getSql()`
    update activity_records
    set device_id = coalesce(${data.deviceId}, device_id),
        device_fp = coalesce(${data.fingerprint}, device_fp),
        geo_risk = ${JSON.stringify(data.risk)}::jsonb
    where id = ${recordId}
  `;
}

export async function logSecurityEvent(e: {
  activityCode: string;
  uid: string;
  code: string;
  detail: unknown;
  ip: string;
  userAgent: string;
}) {
  try {
    await ensureCheckinSecurityTables();
    await getSql()`
      insert into checkin_security_events (activity_code, user_id, code, detail, ip_address, user_agent)
      values (${e.activityCode}, ${e.uid}, ${e.code}, ${JSON.stringify(e.detail)}::jsonb, ${e.ip}, ${e.userAgent})
    `;
  } catch (err) {
    console.warn('[geoGuard] log failed', err instanceof Error ? err.message : err);
  }
}
