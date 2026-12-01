/** บัตรเข้างาน (ฝั่งเซิร์ฟเวอร์): ลายเซ็น QR กันปลอม + ข้อมูลบัตรของผู้เข้าร่วม */
import 'server-only';
import { createHmac, timingSafeEqual } from 'crypto';
import { getSql } from '@/lib/db';
import { getDynamicQrSecret } from '@/lib/dynamicQrToken';
import { formatAnswerForDisplay } from '@/lib/surveyModel';
import { normalizeCardDesign, type CardDesign, type CardHolder } from '@/lib/eventCardDesign';
import type { SignupApplication, SignupForm } from '@/lib/signup';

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

export async function getCardDesign(eventKey: string | null): Promise<{ enabled: boolean; design: CardDesign } | null> {
  if (!eventKey) return null;
  const [row] = await getSql()`select design, enabled from event_card_designs where event_key = ${eventKey}`;
  return row ? { enabled: Boolean(row.enabled), design: normalizeCardDesign(row.design) } : null;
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

  let nickname: string | null = null;
  if (design.nicknameQuestionId) {
    const q = form.form.questions.find((x) => x.id === design.nicknameQuestionId);
    if (q) nickname = formatAnswerForDisplay(q, app.answers[q.id], app.otherAnswers[q.id]) || null;
  }

  let pairLabel: string | null = null;
  if (design.showPair && form.eventKey && (form.role === 'junior' || form.role === 'senior')) {
    const sql = getSql();
    if (form.role === 'senior') {
      const [r] = await sql`
        select count(*)::int as n, bool_or(published) as p from event_matches
        where event_key = ${form.eventKey} and senior_app_id = ${app.id}
      `;
      if (r?.p && r.n) pairLabel = `พี่รหัสของน้อง ${r.n} คน`;
    } else {
      const [r] = await sql`select published from event_matches where event_key = ${form.eventKey} and junior_app_id = ${app.id}`;
      if (r?.published) pairLabel = 'มีพี่รหัสแล้ว — ตามหาให้เจอ!';
    }
  }

  const token = makeCardToken(app.id);
  return {
    name: `${app.title ?? ''}${app.firstName ?? ''} ${app.lastName ?? ''}`.trim(),
    nickname,
    studentId: app.studentId,
    role: form.role,
    pairLabel,
    verifyUrl: `${origin}/card/${token}`,
    serial: `${form.slug.slice(0, 6).toUpperCase()}-${String(app.id).padStart(5, '0')}`,
  };
}
