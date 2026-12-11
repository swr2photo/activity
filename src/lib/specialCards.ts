/** บัตรพิเศษของงาน (ฝั่งเซิร์ฟเวอร์): ตาราง, ลายเซ็น QR, ข้อมูลบัตร */
import 'server-only';
import { createHmac, timingSafeEqual } from 'crypto';
import { getSql } from '@/lib/db';
import { getDynamicQrSecret } from '@/lib/dynamicQrToken';
import { DEFAULT_CARD_DESIGN, normalizeCardDesign, type CardDesign, type CardHolder } from '@/lib/eventCardDesign';
import { resolveUserPhotoMap } from '@/lib/userAvatarServer';
import {
  specialCardDesign,
  specialCardHolder,
  type SpecialCard,
  type SpecialCardType,
  type SpecialPersonInput,
} from '@/lib/specialCardDesign';

/* ───────────── ตาราง (สร้างเองครั้งแรก แบบเพิ่มอย่างเดียว) ───────────── */

let ensured: Promise<void> | null = null;
export function ensureSpecialCardTables(): Promise<void> {
  ensured ??= (async () => {
    const sql = getSql();
    const [chk] = (await sql`
      select count(*)::int as n from information_schema.tables
      where table_name in ('event_card_types', 'event_special_cards')
    `) as Array<{ n: number }>;
    if (Number(chk?.n) === 2) return;
    await sql`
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
      )
    `;
    await sql`create index if not exists event_card_types_event_idx on event_card_types (event_key, sort)`;
    await sql`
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
        created_at    timestamptz not null default now(),
        updated_at    timestamptz not null default now()
      )
    `;
    await sql`create index if not exists event_special_cards_event_idx on event_special_cards (event_key, type_id)`;
  })().catch((err) => {
    ensured = null;
    throw err;
  });
  return ensured;
}

/* ───────────── ลายเซ็น QR: "S<id>.<hmac>" (คนละรูปแบบกับบัตรผู้สมัคร "<appId>.<hmac>") ───────────── */

const sign = (id: number) => createHmac('sha256', getDynamicQrSecret()).update(`event-special-card:${id}`).digest('base64url').slice(0, 22);

export const makeSpecialCardToken = (id: number) => `S${id}.${sign(id)}`;

export function verifySpecialCardToken(token: string): number | null {
  const m = /^S(\d{1,12})\.([A-Za-z0-9_-]{22})$/.exec(token || '');
  if (!m) return null;
  const id = Number(m[1]);
  const a = Buffer.from(m[2]);
  const b = Buffer.from(sign(id));
  return a.length === b.length && timingSafeEqual(a, b) ? id : null;
}

/* ───────────── แปลงแถว ───────────── */

type TypeRow = Record<string, unknown>;
type CardRow = Record<string, unknown>;

export const mapSpecialType = (r: TypeRow): SpecialCardType => ({
  id: String(r.id),
  eventKey: String(r.event_key),
  label: String(r.label),
  title: String(r.title || ''),
  theme: String(r.theme) as SpecialCardType['theme'],
  bandColor: String(r.band_color),
  footerNote: String(r.footer_note || ''),
  showPhoto: Boolean(r.show_photo),
  showStudentId: Boolean(r.show_student_id),
  allowCheckin: Boolean(r.allow_checkin),
  sort: Number(r.sort) || 0,
});

export const mapSpecialCard = (r: CardRow): SpecialCard => ({
  id: Number(r.id),
  typeId: String(r.type_id),
  name: String(r.name),
  nickname: String(r.nickname || ''),
  position: String(r.position || ''),
  studentId: String(r.student_id || ''),
  email: String(r.email || ''),
  note: String(r.note || ''),
  revoked: Boolean(r.revoked),
  checkedInAt: r.checked_in_at ? new Date(r.checked_in_at as string).toISOString() : null,
  createdAt: new Date(r.created_at as string).toISOString(),
});

/* ───────────── อ่าน/เขียน ───────────── */

export async function listSpecialTypes(eventKey: string) {
  await ensureSpecialCardTables();
  const rows = await getSql()`select * from event_card_types where event_key = ${eventKey} order by sort, created_at`;
  return (rows as TypeRow[]).map(mapSpecialType);
}

export async function listSpecialCards(eventKey: string) {
  await ensureSpecialCardTables();
  const rows = await getSql()`select * from event_special_cards where event_key = ${eventKey} order by created_at, id`;
  return (rows as CardRow[]).map(mapSpecialCard);
}

export async function saveSpecialType(eventKey: string, id: string | null, t: Omit<SpecialCardType, 'id' | 'eventKey'>) {
  await ensureSpecialCardTables();
  const sql = getSql();
  const rows = id
    ? await sql`
        update event_card_types set label = ${t.label}, title = ${t.title}, theme = ${t.theme}, band_color = ${t.bandColor},
          footer_note = ${t.footerNote}, show_photo = ${t.showPhoto}, show_student_id = ${t.showStudentId},
          allow_checkin = ${t.allowCheckin}, sort = ${t.sort}, updated_at = now()
        where id = ${id} and event_key = ${eventKey}
        returning *
      `
    : await sql`
        insert into event_card_types (event_key, label, title, theme, band_color, footer_note, show_photo, show_student_id, allow_checkin, sort)
        values (${eventKey}, ${t.label}, ${t.title}, ${t.theme}, ${t.bandColor}, ${t.footerNote}, ${t.showPhoto}, ${t.showStudentId}, ${t.allowCheckin}, ${t.sort})
        returning *
      `;
  return rows[0] ? mapSpecialType(rows[0] as TypeRow) : null;
}

export async function deleteSpecialType(eventKey: string, id: string) {
  await ensureSpecialCardTables();
  const rows = await getSql()`delete from event_card_types where id = ${id} and event_key = ${eventKey} returning id`;
  return rows.length > 0;
}

export async function addSpecialCards(eventKey: string, typeId: string, people: SpecialPersonInput[]) {
  await ensureSpecialCardTables();
  const sql = getSql();
  const [type] = await sql`select id from event_card_types where id = ${typeId} and event_key = ${eventKey}`;
  if (!type || !people.length) return [];
  const rows = await sql`
    insert into event_special_cards (type_id, event_key, name, nickname, position, student_id, email, note)
    select ${typeId}::uuid, ${eventKey}, p.name, p.nickname, p.position, p.student_id, p.email, p.note
    from jsonb_to_recordset(${JSON.stringify(
      people.map((p) => ({ name: p.name, nickname: p.nickname, position: p.position, student_id: p.studentId, email: p.email, note: p.note }))
    )}::jsonb) as p(name text, nickname text, position text, student_id text, email text, note text)
    returning *
  `;
  return (rows as CardRow[]).map(mapSpecialCard);
}

export async function updateSpecialCard(
  eventKey: string,
  id: number,
  patch: Partial<SpecialPersonInput> & { typeId?: string; revoked?: boolean }
) {
  await ensureSpecialCardTables();
  const sql = getSql();
  const [cur] = await sql`select * from event_special_cards where id = ${id} and event_key = ${eventKey}`;
  if (!cur) return null;
  const c = mapSpecialCard(cur as CardRow);
  let typeId = c.typeId;
  if (patch.typeId && patch.typeId !== c.typeId) {
    const [t] = await sql`select id from event_card_types where id = ${patch.typeId} and event_key = ${eventKey}`;
    if (t) typeId = patch.typeId;
  }
  const [row] = await sql`
    update event_special_cards set
      type_id = ${typeId}::uuid,
      name = ${patch.name ?? c.name}, nickname = ${patch.nickname ?? c.nickname}, position = ${patch.position ?? c.position},
      student_id = ${patch.studentId ?? c.studentId}, email = ${patch.email ?? c.email}, note = ${patch.note ?? c.note},
      revoked = ${patch.revoked ?? c.revoked}, updated_at = now()
    where id = ${id} and event_key = ${eventKey}
    returning *
  `;
  return row ? mapSpecialCard(row as CardRow) : null;
}

export async function deleteSpecialCard(eventKey: string, id: number) {
  await ensureSpecialCardTables();
  const rows = await getSql()`delete from event_special_cards where id = ${id} and event_key = ${eventKey} returning id`;
  return rows.length > 0;
}

/** บัตร + ประเภท จาก id (ใช้ตอนสแกน/เปิดลิงก์บนบัตร) */
export async function loadSpecialCard(id: number): Promise<{ card: SpecialCard; type: SpecialCardType; eventKey: string } | null> {
  await ensureSpecialCardTables();
  const [row] = await getSql()`
    select c.*, t.id as t_id, t.event_key as t_event_key, t.label, t.title, t.theme, t.band_color, t.footer_note,
           t.show_photo, t.show_student_id, t.allow_checkin, t.sort
    from event_special_cards c join event_card_types t on t.id = c.type_id
    where c.id = ${id}
  `;
  if (!row) return null;
  const r = row as Record<string, unknown>;
  return {
    card: mapSpecialCard(r),
    type: mapSpecialType({ ...r, id: r.t_id, event_key: r.t_event_key }),
    eventKey: String(r.event_key),
  };
}

/* ───────────── ดีไซน์ + ข้อมูลบนบัตร ───────────── */

/**
 * ดีไซน์ฐานของบัตรพิเศษ = บัตรของงานนี้ (หัวบัตร วันที่ สถานที่ ลวดลาย)
 * ใช้ดีไซน์ร่วมของงานก่อน ไม่มี → ดีไซน์ของฟอร์มในงานที่แก้ล่าสุด → ค่าเริ่มต้น
 */
export async function getEventBaseDesign(eventKey: string): Promise<CardDesign> {
  const [row] = (await getSql()`
    select d.design from event_card_designs d
    where d.event_key = ${eventKey}
       or d.event_key in (select 'form:' || f.id::text from signup_forms f where f.event_key = ${eventKey})
    order by (d.event_key = ${eventKey}) desc, d.updated_at desc
    limit 1
  `) as Array<{ design: unknown }>;
  return row ? normalizeCardDesign(row.design) : DEFAULT_CARD_DESIGN;
}

/** รูปโปรไฟล์จากรหัสนักศึกษา/อีเมล (ทีละหลายใบ) → URL ผ่าน /api/card-photo/<token> */
export async function specialPhotoUrls(cards: SpecialCard[], types: Map<string, SpecialCardType>) {
  const targets = cards
    .filter((c) => types.get(c.typeId)?.showPhoto && (c.studentId || c.email))
    .map((c) => ({ key: String(c.id), studentId: c.studentId || null, email: c.email || null, firebaseUid: null }));
  const map = targets.length ? await resolveUserPhotoMap(targets).catch(() => new Map<string, string | null>()) : new Map<string, string | null>();
  const out = new Map<number, string | null>();
  for (const c of cards) {
    const src = map.get(String(c.id));
    out.set(c.id, src ? `/api/card-photo/${makeSpecialCardToken(c.id)}?v=${createHmac('sha256', 'card-photo').update(src).digest('base64url').slice(0, 10)}` : null);
  }
  return out;
}

export function buildSpecialHolder(card: SpecialCard, type: SpecialCardType, origin: string, photoUrl: string | null): CardHolder {
  return specialCardHolder(card, type, { verifyUrl: `${origin}/card/${makeSpecialCardToken(card.id)}`, photoUrl });
}

export { specialCardDesign };
