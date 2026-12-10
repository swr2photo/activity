/** บัตรเข้างาน (ฝั่งเซิร์ฟเวอร์): ลายเซ็น QR กันปลอม + ข้อมูลบัตรของผู้เข้าร่วม */
import 'server-only';
import { createHmac, timingSafeEqual } from 'crypto';
import { getSql } from '@/lib/db';
import { getDynamicQrSecret } from '@/lib/dynamicQrToken';
import { formatAnswerForDisplay } from '@/lib/surveyModel';
import {
  formatCardName,
  guessNicknameQuestionId,
  normalizeCardDesign,
  type CardContact,
  type CardDesign,
  type CardHolder,
} from '@/lib/eventCardDesign';
import { parseContactsFromAnswer } from '@/lib/contactLinks';
import type { SignupApplication, SignupForm } from '@/lib/signup';
import { buddyRoleLabel, pairLabels } from '@/lib/signupBuddy';
import { resolveEventPairKind } from '@/lib/eventMatch';
import { resolveUserPhotoMap, type AvatarLookupTarget } from '@/lib/userAvatarServer';

const sign = (appId: number) => createHmac('sha256', getDynamicQrSecret()).update(`event-card:${appId}`).digest('base64url').slice(0, 22);

/** token สำหรับ QR บนบัตร: "<appId>.<hmac>" — แก้เลขแล้วลายเซ็นไม่ตรง */
export const makeCardToken = (appId: number) => `${appId}.${sign(appId)}`;

export function verifyCardToken(token: string): number | null {
  const m = /^(\d{1,12})\.([A-Za-z0-9_-]{22})$/.exec(token || '');
  if (!m) return null;
  const appId = Number(m[1]);
  const a = Buffer.from(m[2]);
  const b = Buffer.from(sign(appId));
  return a.length === b.length && timingSafeEqual(a, b) ? appId : null;
}

/** แถวดีไซน์เฉพาะฟอร์มเก็บในตารางเดียวกันด้วยคีย์ "form:<uuid>" (ไม่ชนกับ event_key ที่เป็น slug) */
export const formCardKey = (formId: string) => `form:${formId}`;

/**
 * ดีไซน์บัตรของฟอร์ม: ใช้ของฟอร์มนี้ก่อน ถ้ายังไม่เคยตั้ง → ใช้ดีไซน์ร่วมเดิมของงาน (event_key)
 * (เดิมเก็บต่องาน ทำให้ฟอร์มน้องกับฟอร์มพี่แก้ทับกัน)
 */
export async function getCardDesign(
  form: { id: string; eventKey: string | null }
): Promise<{ enabled: boolean; design: CardDesign; source: 'form' | 'event' } | null> {
  const keys = [formCardKey(form.id), ...(form.eventKey ? [form.eventKey] : [])];
  const rows = (await getSql()`
    select event_key, design, enabled from event_card_designs where event_key = any(${keys})
  `) as Array<{ event_key: string; design: unknown; enabled: boolean }>;
  const row = rows.find((r) => r.event_key === keys[0]) ?? rows.find((r) => r.event_key === form.eventKey);
  if (!row) return null;
  return {
    enabled: Boolean(row.enabled),
    design: normalizeCardDesign(row.design),
    source: row.event_key === keys[0] ? 'form' : 'event',
  };
}

/** ข้อมูลบนบัตรของผู้สมัคร (null = ยังไม่มีบัตร เช่น ไม่เข้าร่วม/ยกเลิก/รออนุมัติ) */
export async function buildCardHolder(
  form: SignupForm,
  app: SignupApplication,
  design: CardDesign,
  origin: string
): Promise<CardHolder | null> {
  if (!app.attending || app.status === 'cancelled' || app.status === 'rejected') return null;
  if (design.requireApproved && app.status !== 'approved') return null;

  const questions = form.form.questions;
  let nickname: string | null = null;
  if (design.nicknameQuestionId) {
    // ดีไซน์ร่วมเดิมอาจชี้ไปคำถามของอีกฟอร์ม → หาคำถามชื่อเล่นของฟอร์มนี้แทน
    const qid = questions.some((x) => x.id === design.nicknameQuestionId)
      ? design.nicknameQuestionId
      : guessNicknameQuestionId(questions);
    const q = qid ? questions.find((x) => x.id === qid) : undefined;
    if (q) nickname = formatAnswerForDisplay(q, app.answers[q.id], app.otherAnswers[q.id]) || null;
  }

  const contacts: CardContact[] = [];
  for (const id of design.contactQuestionIds) {
    const q = questions.find((x) => x.id === id);
    if (!q) continue;
    const raw = (formatAnswerForDisplay(q, app.answers[q.id], app.otherAnswers[q.id]) || '').trim();
    if (!raw) continue;
    for (const c of parseContactsFromAnswer(q.question, raw)) {
      contacts.push({
        label: c.label,
        value: c.value,
        platform: c.platform,
        href: c.href,
        copyValue: c.copyValue,
      });
      if (contacts.length >= 2) break;
    }
    if (contacts.length >= 2) break;
  }

  const effectivePairKind =
    form.pairKind === 'raffle' ? 'raffle' : await resolveEventPairKind(form.eventKey);
  const labels = pairLabels(effectivePairKind);

  let pairLabel: string | null = null;
  let csIndex: number | null = null;
  if (design.showPair && form.eventKey && (form.role === 'junior' || form.role === 'senior')) {
    const sql = getSql();
    if (form.role === 'senior') {
      const [r] = await sql`
        select count(*)::int as n, bool_or(published) as p from event_matches
        where event_key = ${form.eventKey} and senior_app_id = ${app.id}
      `;
      if (r?.p && r.n) pairLabel = `${labels.senior}ของน้อง ${r.n} คน`;
    } else {
      const [r] = await sql`select published from event_matches where event_key = ${form.eventKey} and junior_app_id = ${app.id}`;
      if (r?.published) pairLabel = `มี${labels.senior}แล้ว — ตามหาให้เจอ!`;
    }
  }

  // เลขลำดับ CS บนบัตรน้อง: นับจากลิสต์น้องของพี่คนเดียวกัน เรียงตามรหัสนักศึกษา
  // (สูตรเดียวกับมุมมองพี่ใน getMyMatch → เลขตรงกันเสมอ) ต้องเผยแพร่ผลจับคู่แล้วเท่านั้น
  if (form.role === 'junior' && form.eventKey) {
    const sql = getSql();
    const [r] = await sql`
      select m.senior_app_id from event_matches m
      where m.event_key = ${form.eventKey} and m.junior_app_id = ${app.id} and m.published
    `;
    if (r?.senior_app_id != null) {
      const siblings = (await sql`
        select j.id from event_matches m join signup_applications j on j.id = m.junior_app_id
        where m.event_key = ${form.eventKey} and m.senior_app_id = ${r.senior_app_id}
        order by j.student_id
      `) as Array<{ id: number }>;
      const pos = siblings.findIndex((s) => Number(s.id) === app.id);
      if (pos >= 0) csIndex = pos + 1;
    }
  }

  const token = makeCardToken(app.id);
  return {
    name: formatCardName(design.nameStyle, app.title, app.firstName, app.lastName),
    nickname,
    contacts,
    studentId: app.studentId,
    role: form.role,
    roleLabel: buddyRoleLabel(form.role, effectivePairKind),
    pairLabel,
    verifyUrl: `${origin}/card/${token}`,
    serial: `${form.slug.slice(0, 6).toUpperCase()}-${String(app.id).padStart(5, '0')}`,
    csIndex,
  };
}

type PhotoTarget = Omit<AvatarLookupTarget, 'key'>;

/** รูปโปรไฟล์ต้นทางของผู้ถือบัตร (URL https / data:) — null เมื่อไม่มีรูป */
export async function resolveCardPhotoSource(target: PhotoTarget): Promise<string | null> {
  const map = await resolveUserPhotoMap([{ key: 'holder', ...target }]).catch(() => new Map<string, string | null>());
  return map.get('holder') ?? null;
}

const shortHash = (s: string) => createHmac('sha256', 'card-photo').update(s).digest('base64url').slice(0, 10);

/**
 * URL รูปบนบัตร — ผ่าน /api/card-photo/<token> (โดเมนเดียวกัน จึงวาดลง canvas / Three.js ได้โดยไม่ติด CORS)
 * ?v= เปลี่ยนตามรูปต้นทาง → เปลี่ยนรูปโปรไฟล์แล้วบัตรได้รูปใหม่ทันที
 */
export async function resolveCardPhotoUrl(design: CardDesign, appId: number, target: PhotoTarget): Promise<string | null> {
  if (!design.showPhoto) return null;
  const src = await resolveCardPhotoSource(target);
  return src ? `/api/card-photo/${makeCardToken(appId)}?v=${shortHash(src)}` : null;
}

const PHOTO_HOSTS = [/^firebasestorage\.googleapis\.com$/, /^storage\.googleapis\.com$/, /^lh\d\.googleusercontent\.com$/];
const PHOTO_TYPES = /^image\/(jpeg|png|webp|gif)$/;
const MAX_PHOTO_BYTES = 1_500_000;

/** ดึงไบต์รูปจากต้นทางที่อนุญาตเท่านั้น (กัน SSRF) — ไม่รับ SVG/HTML */
export async function fetchCardPhotoBytes(src: string): Promise<{ bytes: Uint8Array; type: string } | null> {
  const data = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(src);
  if (data) {
    const bytes = Buffer.from(data[2], 'base64');
    return bytes.length && bytes.length <= MAX_PHOTO_BYTES ? { bytes: new Uint8Array(bytes), type: data[1] } : null;
  }
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || !PHOTO_HOSTS.some((re) => re.test(url.hostname))) return null;
  const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(5000) }).catch(() => null);
  if (!res?.ok) return null;
  const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!PHOTO_TYPES.test(type)) return null;
  const buf = new Uint8Array(await res.arrayBuffer());
  return buf.length && buf.length <= MAX_PHOTO_BYTES ? { bytes: buf, type } : null;
}
