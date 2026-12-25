/**
 * แจ้งเตือนผู้ใช้ (ฝั่งเซิร์ฟเวอร์): บันทึกลงกล่องแจ้งเตือนบนเว็บ + ส่งอีเมล (ถ้าตั้งค่า Workspace ไว้)
 * - กันซ้ำด้วย dedupe_key (unique) — เรียกซ้ำกี่ครั้งก็ส่งครั้งเดียว
 * - เหตุการณ์: สมัครงานแล้ว (+ บัตรเข้างาน/QR), ลงทะเบียนกิจกรรมแล้ว (+ เวลาเปิดแบบประเมิน),
 *   แบบประเมินเปิด / ใกล้ปิด (ผ่าน dispatchSurveyReminders), ส่งแบบประเมินแล้ว
 * - ปิดอีเมลทั้งระบบได้ด้วย NOTIFY_EMAIL_DISABLED=1 (การแจ้งเตือนบนเว็บยังทำงาน)
 */
import 'server-only';
import { createHash } from 'crypto';
import QRCode from 'qrcode';
import { getSql } from '@/lib/db';
import { getWorkspaceSenderIssue, sendMail, type InlineImage } from '@/lib/email';
import { publishRealtime } from '@/lib/realtime';
import { formatThai } from '@/lib/datetime';
import { getSurveyWindowStatus } from '@/lib/surveyWindow';
import { hasExternalSurveyEnabled } from '@/lib/externalSurveyCore';
import { missingSessions, requiredSurveySessions } from '@/lib/surveyAccess';
import { PRIMARY_PUBLIC_ORIGIN } from '@/lib/psuNetworkAccess';
import { eventWhenShort } from '@/lib/eventDetails';
import { buildCardHolder, getCardDesign } from '@/lib/eventCard';
import { ROLE_LABEL } from '@/lib/eventCardDesign';
import type { SignupApplication, SignupForm } from '@/lib/signup';
import * as T from '@/lib/emailTemplates';

/** ช่องเรียลไทม์ของผู้ใช้ (แฮช uid — ชื่อเอกสารใน Firestore ไม่เปิดเผย uid) */
export const userChannel = (uid: string) => `user-${createHash('sha256').update(`notif:${uid}`).digest('hex').slice(0, 24)}`;

const fmt = (d: Date | string | null | undefined) =>
  d ? formatThai(new Date(d), { dateStyle: 'medium', timeStyle: 'short' }) + ' น.' : null;
const siteOrigin = (origin?: string | null) => (origin && /^https?:\/\//.test(origin) ? origin.replace(/\/$/, '') : PRIMARY_PUBLIC_ORIGIN);
const emailEnabled = () => process.env.NOTIFY_EMAIL_DISABLED !== '1' && !getWorkspaceSenderIssue();
const fullName = (t?: string | null, f?: string | null, l?: string | null) => `${t ?? ''}${f ?? ''} ${l ?? ''}`.trim() || null;

let ensured: Promise<void> | null = null;
export function ensureNotificationTables(): Promise<void> {
  ensured ??= (async () => {
    const sql = getSql();
    const [chk] = (await sql`
      select exists(select 1 from information_schema.tables where table_name = 'user_notifications') as ok
    `) as Array<{ ok: boolean }>;
    if (chk?.ok) return;
    await sql`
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
      )
    `;
    await sql`create index if not exists user_notifications_user_idx on user_notifications (user_id, created_at desc)`;
  })().catch((err) => {
    ensured = null;
    throw err;
  });
  return ensured;
}

type Mail = { subject: string; html: string; inlineImages?: InlineImage[] };
type NotifyInput = {
  uid: string;
  email?: string | null;
  kind: string;
  title: string;
  body: string;
  href?: string | null;
  dedupeKey: string;
  mail?: Mail | null;
};

/** บันทึกการแจ้งเตือน (ครั้งเดียวต่อ dedupeKey) แล้วส่งอีเมล — คืน true เมื่อเป็นรายการใหม่ */
export async function notifyUser(n: NotifyInput): Promise<boolean> {
  if (!n.uid || n.uid.startsWith('manual:')) return false;
  await ensureNotificationTables();
  const sql = getSql();
  const [row] = (await sql`
    insert into user_notifications (user_id, kind, title, body, href, dedupe_key)
    values (${n.uid}, ${n.kind}, ${n.title.slice(0, 200)}, ${n.body.slice(0, 600)}, ${n.href ?? null}, ${n.dedupeKey})
    on conflict (dedupe_key) do nothing
    returning id
  `) as Array<{ id: number }>;
  if (!row) return false;
  publishRealtime(userChannel(n.uid));
  const to = String(n.email || '').trim().toLowerCase();
  if (n.mail && /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(to) && emailEnabled()) {
    try {
      await sendMail({ to, ...n.mail });
      await sql`update user_notifications set emailed_at = now() where id = ${row.id}`;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('[userNotify] email failed', n.kind, msg);
      await sql`update user_notifications set email_error = ${msg.slice(0, 300)} where id = ${row.id}`.catch(() => undefined);
    }
  }
  return true;
}

export async function listUserNotifications(uid: string, limit = 30) {
  await ensureNotificationTables();
  const sql = getSql();
  const [items, [c]] = await Promise.all([
    sql`
      select id, kind, title, body, href, created_at, read_at from user_notifications
      where user_id = ${uid} order by created_at desc limit ${limit}
    `,
    sql`select count(*)::int as n from user_notifications where user_id = ${uid} and read_at is null`,
  ]);
  return {
    items: (items as Array<Record<string, unknown>>).map((r) => ({
      id: String(r.id),
      kind: String(r.kind),
      title: String(r.title),
      body: String(r.body || ''),
      href: r.href ? String(r.href) : null,
      at: new Date(r.created_at as string).getTime(),
      unread: !r.read_at,
    })),
    unread: Number(c?.n) || 0,
  };
}

export async function markAllNotificationsRead(uid: string) {
  await ensureNotificationTables();
  await getSql()`update user_notifications set read_at = now() where user_id = ${uid} and read_at is null`;
}

/* ───────────────────────── เหตุการณ์ ───────────────────────── */

/** สมัครงานแล้ว — แนบบัตรเข้างาน (QR) ถ้าฟอร์มเปิดบัตรไว้และออกบัตรได้แล้ว */
export async function notifySignupSubmitted(p: {
  uid: string;
  email: string | null;
  form: SignupForm;
  app: SignupApplication;
  origin?: string | null;
  /** approved = แอดมินเพิ่งอนุมัติ (ส่งบัตรเข้างานตามไป) */
  variant?: 'submitted' | 'approved';
}) {
  const { form, app } = p;
  const approved = p.variant === 'approved';
  if (!app.attending || app.status === 'cancelled') return;
  const origin = siteOrigin(p.origin);
  const cfg = await getCardDesign(form).catch(() => null);
  const holder = cfg?.enabled ? await buildCardHolder(form, app, cfg.design, origin).catch(() => null) : null;
  const statusText =
    app.status === 'approved'
      ? 'อนุมัติแล้ว'
      : holder
        ? 'ส่งใบสมัครแล้ว'
        : cfg?.enabled && cfg.design.requireApproved
          ? 'รอผู้จัดอนุมัติ — จะส่งบัตรเข้างานให้เมื่ออนุมัติ'
          : 'ส่งใบสมัครแล้ว รอผู้จัดตรวจสอบ';
  const pageUrl = `${origin}/signup/${encodeURIComponent(form.slug)}${holder ? '?tab=card' : ''}`;
  const name = fullName(app.title, app.firstName, app.lastName);
  const inlineImages: InlineImage[] = holder
    ? [
        {
          cid: 'card-qr',
          filename: `qr-${holder.serial}.png`,
          contentType: 'image/png',
          content: await QRCode.toBuffer(holder.verifyUrl, { width: 360, margin: 1, errorCorrectionLevel: 'M' }),
        },
      ]
    : [];
  const mail = T.signupSubmittedEmail({
    name,
    formTitle: form.title,
    when: eventWhenShort(form.eventStartsAt, form.eventEndsAt),
    room: form.eventRoom,
    location: form.eventLocation,
    statusText,
    card: holder ? { serial: holder.serial, nickname: holder.nickname, role: holder.roleLabel || ROLE_LABEL[holder.role] } : null,
    pageUrl,
  });
  await notifyUser({
    uid: p.uid,
    email: p.email,
    kind: approved ? 'signup_approved' : 'signup_submitted',
    title: approved ? `ใบสมัคร “${form.title}” ได้รับอนุมัติแล้ว` : `สมัคร “${form.title}” แล้ว`,
    body: holder ? `${statusText} · บัตรเข้างานพร้อมใช้` : statusText,
    href: `/signup/${form.slug}${holder ? '?tab=card' : ''}`,
    dedupeKey: `${approved ? 'signup_approved' : 'signup'}:${app.id}`,
    mail: {
      ...mail,
      subject: approved ? `ใบสมัคร “${form.title}” ได้รับอนุมัติแล้ว${holder ? ' — บัตรเข้างานของคุณ' : ''}` : mail.subject,
      inlineImages,
    },
  });
}

type ActivityRow = {
  activity_code: string;
  activity_name: string;
  end_date_time: unknown;
  sessions: unknown;
  survey_config: unknown;
};

function surveyWindowFor(act: ActivityRow, uid: string | null) {
  const cfg = (act.survey_config && typeof act.survey_config === 'object' ? act.survey_config : null) as Record<string, unknown> | null;
  if (!cfg) return null;
  return getSurveyWindowStatus({
    enabled: cfg.enabled === true,
    questionsLength: Array.isArray(cfg.questions) ? cfg.questions.length : 0,
    hasExternalForm: hasExternalSurveyEnabled(cfg),
    openAt: cfg.openAt,
    closeAt: cfg.closeAt,
    surveyOpenMinutes: typeof cfg.surveyOpenMinutes === 'number' ? cfg.surveyOpenMinutes : undefined,
    forceOpenUntil: cfg.forceOpenUntil,
    userForceOpenUntil:
      cfg.userForceOpenUntil && typeof cfg.userForceOpenUntil === 'object' ? (cfg.userForceOpenUntil as Record<string, unknown>) : null,
    userId: uid,
    endDateTime: act.end_date_time,
    sessions: Array.isArray(act.sessions) ? act.sessions : [],
  });
}

/** ลงทะเบียน/เช็กอินกิจกรรมแล้ว — บอกเวลาที่จะเปิดแบบประเมิน */
export async function notifyActivityRegistered(p: {
  uid: string;
  email: string | null;
  name: string | null;
  act: ActivityRow;
  sessionId?: string | null;
  sessionName?: string | null;
  origin?: string | null;
}) {
  const code = String(p.act.activity_code).toUpperCase();
  const win = surveyWindowFor(p.act, p.uid);
  const surveyOn = Boolean(win?.enabled);
  const pageUrl = `${siteOrigin(p.origin)}/register?activity=${encodeURIComponent(code)}`;
  const surveyOpen = surveyOn ? fmt(win!.openTime) : null;
  const surveyClose = surveyOn ? fmt(win!.closeTime) : null;
  await notifyUser({
    uid: p.uid,
    email: p.email,
    kind: 'activity_registered',
    title: `ลงทะเบียน “${p.act.activity_name}” แล้ว`,
    body: surveyOn
      ? win!.open
        ? 'แบบประเมินเปิดแล้ว ทำได้เลย'
        : `แบบประเมินจะเปิดเมื่อ ${surveyOpen ?? 'จบกิจกรรม'}`
      : p.sessionName
        ? `เช็กอินรอบ ${p.sessionName} แล้ว`
        : 'บันทึกการเข้าร่วมเรียบร้อย',
    href: `/register?activity=${encodeURIComponent(code)}`,
    dedupeKey: `actreg:${code}:${p.uid}:${p.sessionId || 'main'}`,
    mail: T.activityRegisteredEmail({
      name: p.name,
      activityName: p.act.activity_name,
      sessionName: p.sessionName ?? null,
      checkedInAt: fmt(new Date()) ?? '',
      surveyOpen,
      surveyClose,
      surveyOpenNow: Boolean(win?.open),
      pageUrl,
    }),
  });
}

/** ส่งแบบประเมินแล้ว */
export async function notifySurveyDone(p: { uid: string; email: string | null; name: string | null; code: string; activityName: string; origin?: string | null }) {
  const code = p.code.toUpperCase();
  await notifyUser({
    uid: p.uid,
    email: p.email,
    kind: 'survey_done',
    title: `ได้รับแบบประเมิน “${p.activityName}” แล้ว`,
    body: 'ขอบคุณที่ช่วยให้ความเห็น',
    href: '/my-history',
    dedupeKey: `survey_done:${code}:${p.uid}`,
    mail: T.surveyDoneEmail({ name: p.name, activityName: p.activityName, submittedAt: fmt(new Date()) ?? '', pageUrl: `${siteOrigin(p.origin)}/my-history` }),
  });
}

/**
 * แจ้งเตือนทำแบบประเมิน: กิจกรรมที่แบบประเมินเปิดอยู่ → ผู้ที่ลงทะเบียน (ครบรอบตามเงื่อนไข) แต่ยังไม่ได้ทำ
 * - เปิดใหม่ → "ทำแบบประเมินได้แล้ว" / เหลือไม่ถึง 12 ชม. → "ใกล้ปิดแล้ว" (อย่างละครั้งต่อคน)
 * - ทำทีละไม่เกิน limit คน (เรียกซ้ำได้ ไม่ส่งซ้ำ)
 */
export async function dispatchSurveyReminders({ limit = 60, origin }: { limit?: number; origin?: string | null } = {}) {
  await ensureNotificationTables();
  const sql = getSql();
  const acts = (await sql`
    select activity_code, activity_name, end_date_time, sessions, survey_config from activities
    where coalesce((survey_config->>'enabled')::boolean, false)
  `) as ActivityRow[];
  let sent = 0;
  for (const act of acts) {
    if (sent >= limit) break;
    const win = surveyWindowFor(act, null);
    if (!win?.open || !win.closeTime) continue;
    const code = String(act.activity_code).toUpperCase();
    const closingSoon = win.closeTime.getTime() - Date.now() < 12 * 3600_000;
    const prefix = closingSoon ? `survey_closing:${code}:` : `survey_open:${code}:`;
    const required = requiredSurveySessions(Array.isArray(act.sessions) ? act.sessions : [], act.survey_config);
    const people = (await sql`
      select r.user_id, r.email, r.name_title, r.first_name, r.last_name, r.checked_in_sessions
      from activity_records r
      where upper(r.activity_code) = ${code}
        and not exists (select 1 from survey_responses s where upper(s.activity_code) = ${code} and s.user_id = r.user_id)
        and not exists (select 1 from user_notifications n where n.dedupe_key = ${prefix} || r.user_id)
      limit ${limit - sent}
    `) as Array<{ user_id: string; email: string; name_title: string; first_name: string; last_name: string; checked_in_sessions: unknown }>;
    for (const r of people) {
      if (required.length && missingSessions(required, Array.isArray(r.checked_in_sessions) ? r.checked_in_sessions : []).length) continue;
      const name = fullName(r.name_title, r.first_name, r.last_name);
      const ok = await notifyUser({
        uid: r.user_id,
        email: r.email,
        kind: closingSoon ? 'survey_closing' : 'survey_open',
        title: closingSoon ? `แบบประเมิน “${act.activity_name}” ใกล้ปิดแล้ว` : `ทำแบบประเมิน “${act.activity_name}” ได้แล้ว`,
        body: `ทำได้ถึง ${fmt(win.closeTime)}`,
        href: `/register?activity=${encodeURIComponent(code)}`,
        dedupeKey: `${prefix}${r.user_id}`,
        mail: T.surveyOpenEmail({
          name,
          activityName: act.activity_name,
          closeAt: fmt(win.closeTime),
          closingSoon,
          pageUrl: `${siteOrigin(origin)}/register?activity=${encodeURIComponent(code)}`,
        }),
      }).catch(() => false);
      if (ok) sent++;
    }
  }
  return { sent };
}

let lastDispatch = 0;
/** เรียกจากคำขอทั่วไป (ไม่เกิน 1 ครั้ง/2 นาที/instance) — ส่งแจ้งเตือนแบบประเมินที่ถึงเวลาโดยไม่ต้องรอ cron รายวัน */
export function shouldDispatchNow(): boolean {
  // ส่งจาก production เท่านั้น — dev/preview ห้ามส่งอีเมลถึงผู้ใช้จริงจากเครื่องทดสอบ
  if (process.env.NODE_ENV !== 'production') return false;
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production') return false;
  const now = Date.now();
  if (now - lastDispatch < 120_000) return false;
  lastDispatch = now;
  return true;
}
