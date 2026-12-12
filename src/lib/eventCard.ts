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
import { getEventCsNumbers, resolveEventPairKind } from '@/lib/eventMatch';
import { getBuddyGameSettings } from '@/lib/buddyScanStore';
import { showCsOnCard } from '@/lib/buddyGameCore';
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

/** ชื่อเล่น + ช่องทางติดต่อบนบัตร (จากคำตอบในฟอร์ม) */
function cardTextBits(form: SignupForm, app: SignupApplication, design: CardDesign): { nickname: string | null; contacts: CardContact[] } {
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
  return { nickname, contacts };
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
  const { nickname, contacts } = cardTextBits(form, app, design);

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

  // เลขคิวเฉลย CS บนบัตรน้อง: ลำดับทั้งงาน (CS01, CS02 …) ตรงกับที่พี่และแอดมินเห็น
  // แสดงเมื่อไรตามค่าตั้งของงาน (ไม่แสดง / หลังประกาศผล / ทันทีที่จับคู่) — บัตรพี่ไม่แสดงเลข CS
  if (form.role === 'junior' && form.eventKey) {
    const [[r], game] = await Promise.all([
      getSql()`select published from event_matches m where m.event_key = ${form.eventKey} and m.junior_app_id = ${app.id}`,
      getBuddyGameSettings(form.eventKey),
    ]);
    if (showCsOnCard(game, Boolean(r), Boolean(r?.published))) csIndex = (await getEventCsNumbers(form.eventKey)).get(app.id) ?? null;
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

/**
 * บัตรของผู้สมัครทั้งฟอร์มในครั้งเดียว (สำหรับพิมพ์บัตร) — ใช้คิวรีรวม ไม่ใช่ทีละคน
 * ignoreApproval = สร้างบัตรให้คนที่ยังรออนุมัติด้วย (แอดมินเลือกพิมพ์เองได้)
 */
export async function buildCardHoldersBatch(
  form: SignupForm,
  apps: SignupApplication[],
  design: CardDesign,
  origin: string,
  { ignoreApproval = false, photoTargets }: { ignoreApproval?: boolean; photoTargets?: Map<number, PhotoTarget> } = {}
): Promise<Map<number, CardHolder>> {
  const usable = apps.filter(
    (a) => a.attending && a.status !== 'cancelled' && a.status !== 'rejected' && (ignoreApproval || !design.requireApproved || a.status === 'approved')
  );
  const out = new Map<number, CardHolder>();
  if (!usable.length) return out;
  const ids = usable.map((a) => a.id);
  const sql = getSql();
  const effectivePairKind = form.pairKind === 'raffle' ? 'raffle' : await resolveEventPairKind(form.eventKey);
  const labels = pairLabels(effectivePairKind);

  const seniorCounts = new Map<number, number>();
  const juniorPublished = new Set<number>();
  if (form.eventKey && form.role === 'senior' && design.showPair) {
    const rows = (await sql`
      select senior_app_id, count(*)::int as n, bool_or(published) as p from event_matches
      where event_key = ${form.eventKey} and senior_app_id = any(${ids}::bigint[]) group by senior_app_id
    `) as Array<{ senior_app_id: number | string; n: number; p: boolean }>;
    for (const r of rows) if (r.p && r.n) seniorCounts.set(Number(r.senior_app_id), Number(r.n));
  }
  // เลข CS บนบัตรน้อง ตามค่าตั้งของงาน
  const juniorCs = new Set<number>();
  if (form.eventKey && form.role === 'junior') {
    const [rows, game] = await Promise.all([
      sql`
        select junior_app_id, published from event_matches where event_key = ${form.eventKey} and junior_app_id = any(${ids}::bigint[])
      ` as unknown as Promise<Array<{ junior_app_id: number | string; published: boolean }>>,
      getBuddyGameSettings(form.eventKey),
    ]);
    for (const r of rows) {
      if (r.published) juniorPublished.add(Number(r.junior_app_id));
      if (showCsOnCard(game, true, Boolean(r.published))) juniorCs.add(Number(r.junior_app_id));
    }
  }
  const cs = form.role === 'junior' && form.eventKey && juniorCs.size ? await getEventCsNumbers(form.eventKey) : new Map<number, number>();

  // รูปทั้งชุดในคำขอเดียว
  const photos = new Map<number, string | null>();
  if (design.showPhoto && photoTargets?.size) {
    const map = await resolveUserPhotoMap(
      usable.filter((a) => photoTargets.has(a.id)).map((a) => ({ key: String(a.id), ...photoTargets.get(a.id)! }))
    ).catch(() => new Map<string, string | null>());
    for (const a of usable) {
      const src = map.get(String(a.id));
      photos.set(a.id, src ? `/api/card-photo/${makeCardToken(a.id)}?v=${shortHash(src)}` : null);
    }
  }

  for (const app of usable) {
    const { nickname, contacts } = cardTextBits(form, app, design);
    let pairLabel: string | null = null;
    if (design.showPair && form.eventKey) {
      if (form.role === 'senior' && seniorCounts.has(app.id)) pairLabel = `${labels.senior}ของน้อง ${seniorCounts.get(app.id)} คน`;
      if (form.role === 'junior' && juniorPublished.has(app.id)) pairLabel = `มี${labels.senior}แล้ว — ตามหาให้เจอ!`;
    }
    const token = makeCardToken(app.id);
    out.set(app.id, {
      name: formatCardName(design.nameStyle, app.title, app.firstName, app.lastName),
      nickname,
      contacts,
      studentId: app.studentId,
      role: form.role,
      roleLabel: buddyRoleLabel(form.role, effectivePairKind),
      pairLabel,
      verifyUrl: `${origin}/card/${token}`,
      serial: `${form.slug.slice(0, 6).toUpperCase()}-${String(app.id).padStart(5, '0')}`,
      csIndex: juniorCs.has(app.id) ? (cs.get(app.id) ?? null) : null,
      photoUrl: photos.get(app.id) ?? null,
    });
  }
  return out;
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
