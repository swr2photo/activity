/** น้องสแกน QR บนบัตรเข้างานของพี่ → ยืนยันคู่ / เฉลย / เช็กอิน (ฝั่งเซิร์ฟเวอร์) */
import 'server-only';
import { getSql } from '@/lib/db';
import { verifyCardToken } from '@/lib/eventCard';
import { extractCardToken, scanLockedUntil, scanWindowOpen, wrongScansLeft } from '@/lib/buddyScanCore';
import { ensureBuddyTables, getBuddyScanSettings } from '@/lib/buddyScanStore';

export type BuddyScanResult =
  | {
      ok: true;
      already: boolean;
      foundAt: string;
      revealed: boolean;
      checkedIn: boolean;
      /** ฟอร์มที่ต้องแจ้งอัปเดตสด + ใบสมัครที่ต้อง sync ชีต/กิจกรรม (หลังเช็กอิน) */
      touchedFormIds: string[];
      checkedInAppIds: number[];
      juniorFormSlug: string;
    }
  | { ok: false; status: number; code: string; message: string; remaining?: number | null; retryAt?: string };

const fail = (status: number, code: string, message: string, extra?: { remaining?: number | null; retryAt?: string }) =>
  ({ ok: false, status, code, message, ...extra }) as const;

export async function scanBuddyBadge({ uid, text }: { uid: string; text: string }): Promise<BuddyScanResult> {
  const token = extractCardToken(text);
  const seniorAppId = token ? verifyCardToken(token) : null;
  if (!seniorAppId) return fail(400, 'NOT_A_BADGE', 'QR นี้ไม่ใช่บัตรเข้างานของพี่ ลองสแกน QR บนบัตรพี่อีกครั้ง');

  await ensureBuddyTables();
  const sql = getSql();

  const [senior] = (await sql`
    select a.id, a.form_id, a.attending, a.status, f.role, f.event_key
    from signup_applications a join signup_forms f on f.id = a.form_id
    where a.id = ${seniorAppId}
  `) as Array<{ id: number; form_id: string; attending: boolean; status: string; role: string; event_key: string | null }>;
  if (!senior || senior.role !== 'senior' || !senior.event_key) {
    return fail(400, 'NOT_SENIOR', 'บัตรนี้ไม่ใช่บัตรของพี่ในงานนี้ — ต้องสแกนบัตรของพี่ที่จับคู่กับคุณ');
  }
  const eventKey = senior.event_key;

  // ใบสมัครฝั่งน้องของผู้ใช้คนนี้ในงานเดียวกัน
  const [junior] = (await sql`
    select a.id, a.form_id, f.slug, f.event_starts_at, f.event_ends_at
    from signup_applications a join signup_forms f on f.id = a.form_id
    where f.event_key = ${eventKey} and f.role = 'junior' and a.firebase_uid = ${uid}
      and a.attending and a.status not in ('cancelled', 'rejected')
    order by a.created_at desc
    limit 1
  `) as Array<{ id: number; form_id: string; slug: string; event_starts_at: unknown; event_ends_at: unknown }>;
  if (!junior) return fail(403, 'NOT_JUNIOR', 'บัญชีนี้ไม่ได้สมัครเป็นน้องในงานนี้');

  const settings = await getBuddyScanSettings(eventKey);
  if (!settings.enabled) return fail(409, 'DISABLED', 'งานนี้ยังไม่เปิดให้สแกนบัตรตามหาพี่');

  const [match] = (await sql`
    select id, senior_app_id, published, found_at, reveal_name_at
    from event_matches where event_key = ${eventKey} and junior_app_id = ${junior.id}
  `) as Array<{ id: number; senior_app_id: number; published: boolean; found_at: unknown; reveal_name_at: unknown }>;
  if (!match?.published) return fail(409, 'NOT_PUBLISHED', 'ยังไม่ประกาศผลจับคู่ — รอประกาศก่อนแล้วค่อยสแกน');

  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
  const revealedByTime = !match.reveal_name_at || Date.now() >= Date.parse(String(iso(match.reveal_name_at)));

  if (match.found_at) {
    if (Number(match.senior_app_id) === seniorAppId) {
      return {
        ok: true,
        already: true,
        foundAt: iso(match.found_at)!,
        revealed: revealedByTime || settings.revealOnScan,
        checkedIn: settings.checkInOnScan,
        touchedFormIds: [],
        checkedInAppIds: [],
        juniorFormSlug: junior.slug,
      };
    }
  }

  if (settings.onlyDuringEvent && !scanWindowOpen(iso(junior.event_starts_at), iso(junior.event_ends_at))) {
    return fail(409, 'OUT_OF_WINDOW', 'สแกนตามหาพี่ได้เฉพาะช่วงวันงาน');
  }

  // กันการไล่สแกนบัตรพี่ทุกคน: สแกนผิดครบกำหนด → พักชั่วคราว
  const wrongRows = (await sql`
    select created_at from buddy_scan_attempts
    where junior_app_id = ${junior.id} and not ok and created_at > now() - make_interval(mins => ${settings.lockMinutes})
  `) as Array<{ created_at: unknown }>;
  const wrongAt = wrongRows.map((r) => Date.parse(String(iso(r.created_at))));
  const lockedUntil = scanLockedUntil(wrongAt, settings);
  if (lockedUntil) {
    return fail(429, 'LOCKED', 'สแกนผิดหลายครั้งเกินไป — พักสักครู่แล้วค่อยลองใหม่', { retryAt: new Date(lockedUntil).toISOString(), remaining: 0 });
  }

  if (Number(match.senior_app_id) !== seniorAppId) {
    await sql`
      insert into buddy_scan_attempts (event_key, junior_app_id, scanned_app_id, ok)
      values (${eventKey}, ${junior.id}, ${seniorAppId}, false)
    `;
    const left = wrongScansLeft([...wrongAt, Date.now()], settings);
    return fail(422, 'WRONG', 'ยังไม่ใช่พี่ของคุณ — อ่านคำใบ้อีกรอบแล้วตามหาต่อนะ!', { remaining: left });
  }

  // ✓ คู่ถูกต้อง
  const [found] = (await sql`
    update event_matches set found_at = coalesce(found_at, now())
    where id = ${match.id}
    returning found_at
  `) as Array<{ found_at: unknown }>;
  await sql`
    insert into buddy_scan_attempts (event_key, junior_app_id, scanned_app_id, ok)
    values (${eventKey}, ${junior.id}, ${seniorAppId}, true)
  `;

  let checkedInAppIds: number[] = [];
  // แจ้งหน้าของทั้งน้องและพี่ให้อัปเดตสด (พี่เห็นว่าน้องหาเจอแล้วทันที)
  const touched = new Set<string>([String(junior.form_id), String(senior.form_id)]);
  if (settings.checkInOnScan) {
    const rows = (await sql`
      update signup_applications set checked_in_at = coalesce(checked_in_at, now())
      where id = any(${[junior.id, seniorAppId]}::bigint[]) and attending and status not in ('cancelled', 'rejected')
      returning id, form_id
    `) as Array<{ id: number; form_id: string }>;
    checkedInAppIds = rows.map((r) => Number(r.id));
    rows.forEach((r) => touched.add(String(r.form_id)));
  }

  return {
    ok: true,
    already: false,
    foundAt: iso(found?.found_at) ?? new Date().toISOString(),
    revealed: revealedByTime || settings.revealOnScan,
    checkedIn: settings.checkInOnScan,
    touchedFormIds: [...touched],
    checkedInAppIds,
    juniorFormSlug: junior.slug,
  };
}
