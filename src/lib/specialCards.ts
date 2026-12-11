/** บัตรพิเศษของงาน (ฝั่งเซิร์ฟเวอร์): ตาราง, ลายเซ็น QR, ข้อมูลบัตร */
import 'server-only';
import { createHmac, timingSafeEqual } from 'crypto';
import { getSql } from '@/lib/db';
import { getDynamicQrSecret } from '@/lib/dynamicQrToken';
import { DEFAULT_CARD_DESIGN, guessNicknameQuestionId, normalizeCardDesign, type CardDesign, type CardHolder } from '@/lib/eventCardDesign';
import { resolveUserPhotoMap } from '@/lib/userAvatarServer';
import {
  normalizeSpecialStyle,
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
      select (select count(*) from information_schema.tables
               where table_name in ('event_card_types', 'event_special_cards', 'event_card_type_art', 'event_special_card_photos'))::int as n,
             exists(select 1 from information_schema.columns where table_name = 'event_special_cards' and column_name = 'app_id') as has_app,
             exists(select 1 from information_schema.columns where table_name = 'event_card_types' and column_name = 'style') as has_style
    `) as Array<{ n: number; has_app: boolean; has_style: boolean }>;
    if (Number(chk?.n) === 4 && chk?.has_app && chk?.has_style) return;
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
        style           jsonb not null default '{}'::jsonb,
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
        app_id        bigint,
        created_at    timestamptz not null default now(),
        updated_at    timestamptz not null default now()
      )
    `;
    // ตารางจากเวอร์ชันก่อนยังไม่มีคอลัมน์เชื่อมใบสมัคร (เพิ่มอย่างเดียว ตารางเล็ก ล็อกสั้นมาก)
    if (!chk?.has_app) await sql`alter table event_special_cards add column if not exists app_id bigint`;
    if (!chk?.has_style) await sql`alter table event_card_types add column if not exists style jsonb not null default '{}'::jsonb`;
    // รูปลายกำหนดเองของประเภทบัตร (เก็บใน DB แบบเดียวกับรูปหัวฟอร์ม — เสิร์ฟจากโดเมนเดียวกัน วาดลง canvas ได้)
    // รูปโปรไฟล์ที่แอดมินอัปโหลดให้บัตรพิเศษแต่ละใบ (ใช้ก่อนรูปจากบัญชีผู้ใช้)
    await sql`
      create table if not exists event_special_card_photos (
        card_id    bigint primary key references event_special_cards (id) on delete cascade,
        mime       text not null,
        data_b64   text not null,
        updated_at timestamptz not null default now()
      )
    `;
    await sql`
      create table if not exists event_card_type_art (
        type_id    uuid primary key references event_card_types (id) on delete cascade,
        mime       text not null,
        data_b64   text not null,
        updated_at timestamptz not null default now()
      )
    `;
    await sql`create index if not exists event_special_cards_event_idx on event_special_cards (event_key, type_id)`;
    await sql`create index if not exists event_special_cards_app_idx on event_special_cards (app_id) where app_id is not null`;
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
  style: normalizeSpecialStyle(r.style),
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
  appId: r.app_id ? Number(r.app_id) : null,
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
  // เลขเวอร์ชันรูปลายตั้งจากการอัปโหลดเท่านั้น — คงค่าที่เก็บไว้
  const styleOf = (imageVersion: number | null) => JSON.stringify({ ...t.style, imageVersion });
  let rows;
  if (id) {
    const [cur] = (await sql`select style from event_card_types where id = ${id} and event_key = ${eventKey}`) as Array<{ style: unknown }>;
    if (!cur) return null;
    rows = await sql`
      update event_card_types set label = ${t.label}, title = ${t.title}, theme = ${t.theme}, band_color = ${t.bandColor},
        footer_note = ${t.footerNote}, show_photo = ${t.showPhoto}, show_student_id = ${t.showStudentId},
        allow_checkin = ${t.allowCheckin}, sort = ${t.sort}, style = ${styleOf(normalizeSpecialStyle(cur.style).imageVersion)}::jsonb,
        updated_at = now()
      where id = ${id} and event_key = ${eventKey}
      returning *
    `;
  } else {
    rows = await sql`
      insert into event_card_types (event_key, label, title, theme, band_color, footer_note, show_photo, show_student_id, allow_checkin, sort, style)
      values (${eventKey}, ${t.label}, ${t.title}, ${t.theme}, ${t.bandColor}, ${t.footerNote}, ${t.showPhoto}, ${t.showStudentId}, ${t.allowCheckin}, ${t.sort}, ${styleOf(null)}::jsonb)
      returning *
    `;
  }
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
  // เชื่อมกับใบสมัครในงานนี้: ใช้ที่เลือกมา (ต้องอยู่ในงานนี้จริง) ไม่งั้นหาจากรหัสนักศึกษา
  const rows = await sql`
    insert into event_special_cards (type_id, event_key, name, nickname, position, student_id, email, note, app_id)
    select ${typeId}::uuid, ${eventKey}, p.name, p.nickname, p.position, p.student_id, p.email, p.note,
           coalesce(
             (select a.id from signup_applications a join signup_forms f on f.id = a.form_id
               where f.event_key = ${eventKey} and a.id = p.app_id),
             (select a.id from signup_applications a join signup_forms f on f.id = a.form_id
               where f.event_key = ${eventKey} and p.student_id <> '' and a.student_id = p.student_id
                 and a.status not in ('cancelled', 'rejected')
               order by a.attending desc, a.created_at desc limit 1)
           )
    from jsonb_to_recordset(${JSON.stringify(
      people.map((p) => ({
        name: p.name,
        nickname: p.nickname,
        position: p.position,
        student_id: p.studentId,
        email: p.email,
        note: p.note,
        app_id: p.appId ?? null,
      }))
    )}::jsonb) as p(name text, nickname text, position text, student_id text, email text, note text, app_id bigint)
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
      revoked = ${patch.revoked ?? c.revoked},
      app_id = case
        when ${patch.studentId ?? null}::text is null or ${patch.studentId ?? ''} = ${c.studentId} then app_id
        else (select a.id from signup_applications a join signup_forms f on f.id = a.form_id
               where f.event_key = ${eventKey} and ${patch.studentId ?? ''} <> '' and a.student_id = ${patch.studentId ?? ''}
                 and a.status not in ('cancelled', 'rejected')
               order by a.attending desc, a.created_at desc limit 1)
      end,
      updated_at = now()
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
           t.show_photo, t.show_student_id, t.allow_checkin, t.sort, t.style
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

/* ───────────── รูปลายกำหนดเองของประเภทบัตร ───────────── */

const ART_MAX_BYTES = 900 * 1024;

/** บันทึกรูปลาย (data:image/webp|jpeg|png;base64) แล้วเลื่อนเลขเวอร์ชัน — คืนประเภทที่อัปเดตแล้ว */
export async function saveSpecialArt(eventKey: string, typeId: string, dataUrl: string) {
  await ensureSpecialCardTables();
  const m = /^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
  if (!m) throw new Error('รองรับเฉพาะรูป WebP / JPEG / PNG');
  if (Buffer.from(m[2], 'base64').length > ART_MAX_BYTES) throw new Error('รูปใหญ่เกินไป (สูงสุด ~900KB หลังย่อ)');
  const sql = getSql();
  const [t] = await sql`select id from event_card_types where id = ${typeId} and event_key = ${eventKey}`;
  if (!t) return null;
  const version = Date.now();
  const [, rows] = await sql.transaction([
    sql`
      insert into event_card_type_art (type_id, mime, data_b64, updated_at) values (${typeId}, ${m[1]}, ${m[2]}, now())
      on conflict (type_id) do update set mime = excluded.mime, data_b64 = excluded.data_b64, updated_at = now()
    `,
    sql`
      update event_card_types set style = style || jsonb_build_object('imageVersion', ${version}::bigint), updated_at = now()
      where id = ${typeId} returning *
    `,
  ]);
  const row = (rows as TypeRow[])[0];
  return row ? mapSpecialType(row) : null;
}

export async function deleteSpecialArt(eventKey: string, typeId: string) {
  await ensureSpecialCardTables();
  const sql = getSql();
  const [, rows] = await sql.transaction([
    sql`delete from event_card_type_art where type_id = ${typeId}`,
    sql`
      update event_card_types set style = style - 'imageVersion', updated_at = now()
      where id = ${typeId} and event_key = ${eventKey} returning *
    `,
  ]);
  return (rows as TypeRow[]).length > 0;
}

/** อ่านรูปลาย (เสิร์ฟสาธารณะ — เป็นลวดลายตกแต่ง ไม่ใช่ข้อมูลส่วนตัว) */
export async function getSpecialArt(typeId: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
  try {
    const [r] = (await getSql()`select mime, data_b64 from event_card_type_art where type_id = ${typeId}`) as Array<{ mime: string; data_b64: string }>;
    return r ? { bytes: new Uint8Array(Buffer.from(r.data_b64, 'base64')), mime: r.mime } : null;
  } catch {
    return null;
  }
}

/* ───────────── ดึงรายชื่อในระบบ / บัตรของผู้เข้าร่วม ───────────── */

export type PersonCandidate = {
  source: 'applicant' | 'roster';
  appId: number | null;
  name: string;
  nickname: string;
  studentId: string;
  email: string;
  /** ฟอร์ม/บทบาทในงานนี้ เช่น "รับน้อง 69 · พี่รหัส" */
  detail: string;
};

/**
 * ค้นหาคนที่อยู่ในระบบเพื่อออกบัตรพิเศษ: ผู้สมัครของงานนี้ก่อน แล้วจึงรายชื่อนักศึกษาทั้งหมด
 * (ชื่อเล่นดึงจากคำตอบในฟอร์มให้อัตโนมัติ)
 */
export async function searchEventPeople(eventKey: string, q: string): Promise<PersonCandidate[]> {
  const term = q.trim().slice(0, 60);
  const like = `%${term.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  const sql = getSql();
  const [apps, roster] = await Promise.all([
    sql`
      select a.id, a.student_id, a.email, a.first_name, a.last_name, a.answers, a.other_answers, a.status, a.attending,
             f.title as form_title, f.role as form_role, f.form as form_def
      from signup_applications a join signup_forms f on f.id = a.form_id
      where f.event_key = ${eventKey} and a.status not in ('cancelled', 'rejected')
        and (${term} = '' or a.first_name ilike ${like} or a.last_name ilike ${like}
             or (a.first_name || ' ' || a.last_name) ilike ${like} or a.student_id ilike ${like} or a.email ilike ${like})
      order by a.first_name, a.last_name
      limit 40
    `,
    term.length >= 2
      ? sql`
          select r.student_id, r.first_name, r.last_name from student_roster r
          where r.first_name ilike ${like} or r.last_name ilike ${like}
             or (r.first_name || ' ' || r.last_name) ilike ${like} or r.student_id ilike ${like}
          order by r.student_id
          limit 20
        `.catch(() => [])
      : Promise.resolve([]),
  ]);
  const ROLE: Record<string, string> = { participant: 'ผู้เข้าร่วม', junior: 'น้อง', senior: 'พี่' };
  const out: PersonCandidate[] = (apps as Array<Record<string, unknown>>).map((r) => {
    const def = (r.form_def && typeof r.form_def === 'object' ? r.form_def : {}) as { questions?: Array<{ id: string; type: string; question: string }> };
    const qid = guessNicknameQuestionId(def.questions ?? []);
    const answers = (r.answers && typeof r.answers === 'object' ? r.answers : {}) as Record<string, unknown>;
    const nick = qid && typeof answers[qid] === 'string' ? String(answers[qid]).trim().slice(0, 30) : '';
    return {
      source: 'applicant',
      appId: Number(r.id),
      name: `${r.first_name ?? ''} ${r.last_name ?? ''}`.trim(),
      nickname: nick,
      studentId: r.student_id ? String(r.student_id) : '',
      email: r.email ? String(r.email) : '',
      detail: `${String(r.form_title)} · ${ROLE[String(r.form_role)] ?? String(r.form_role)}${r.attending ? '' : ' · ไม่เข้าร่วม'}`,
    };
  });
  const seen = new Set(out.map((p) => p.studentId).filter(Boolean));
  for (const r of roster as Array<Record<string, unknown>>) {
    const sid = String(r.student_id || '');
    if (!sid || seen.has(sid)) continue;
    out.push({
      source: 'roster',
      appId: null,
      name: `${r.first_name ?? ''} ${r.last_name ?? ''}`.trim(),
      nickname: '',
      studentId: sid,
      email: '',
      detail: 'รายชื่อนักศึกษา (ยังไม่ได้สมัครงานนี้)',
    });
  }
  return out;
}

/**
 * บัตรพิเศษของผู้เข้าร่วมคนนี้ในงานนี้ (ผูกกับใบสมัคร หรือรหัสนักศึกษา/อีเมลตรงกัน)
 * ใช้ในหน้าสมัครให้ผู้ใช้เลือกบัตรที่จะสแกน — ไม่สร้างตาราง (ยังไม่มีบัตรพิเศษ = ว่าง)
 */
export async function listMySpecialCards(
  eventKey: string,
  who: { appId: number | null; studentId: string | null; email: string | null }
): Promise<Array<{ card: SpecialCard; type: SpecialCardType }>> {
  try {
    const rows = (await getSql()`
      select c.*, t.id as t_id, t.event_key as t_event_key, t.label, t.title, t.theme, t.band_color, t.footer_note,
             t.show_photo, t.show_student_id, t.allow_checkin, t.sort, t.style
      from event_special_cards c join event_card_types t on t.id = c.type_id
      where c.event_key = ${eventKey} and not c.revoked
        and ((${who.appId ?? 0}::bigint > 0 and c.app_id = ${who.appId ?? 0}::bigint)
             or (${who.studentId ?? ''} <> '' and c.student_id = ${who.studentId ?? ''})
             or (${(who.email ?? '').toLowerCase()} <> '' and c.email = ${(who.email ?? '').toLowerCase()}))
      order by t.sort, c.id
      limit 5
    `) as Array<Record<string, unknown>>;
    return rows.map((r) => ({ card: mapSpecialCard(r), type: mapSpecialType({ ...r, id: r.t_id, event_key: r.t_event_key }) }));
  } catch {
    return [];
  }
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
/**
 * URL รูปบนบัตรพิเศษ (ผ่าน /api/card-photo/<token>):
 * รูปที่แอดมินอัปโหลดให้ใช้ก่อน ไม่มี → รูปจากบัญชีผู้ใช้ (รหัสนักศึกษา/อีเมล)
 */
export async function specialPhotoUrls(cards: SpecialCard[], types: Map<string, SpecialCardType>) {
  const withPhoto = cards.filter((c) => types.get(c.typeId)?.showPhoto);
  const uploaded = await uploadedPhotoVersions(withPhoto.map((c) => c.id));
  const targets = withPhoto
    .filter((c) => !uploaded.has(c.id) && (c.studentId || c.email))
    .map((c) => ({ key: String(c.id), studentId: c.studentId || null, email: c.email || null, firebaseUid: null }));
  const map = targets.length ? await resolveUserPhotoMap(targets).catch(() => new Map<string, string | null>()) : new Map<string, string | null>();
  const out = new Map<number, string | null>();
  for (const c of cards) {
    const up = uploaded.get(c.id);
    const src = map.get(String(c.id));
    const v = up ? `u${up}` : src ? createHmac('sha256', 'card-photo').update(src).digest('base64url').slice(0, 10) : null;
    out.set(c.id, v && types.get(c.typeId)?.showPhoto ? `/api/card-photo/${makeSpecialCardToken(c.id)}?v=${v}` : null);
  }
  return out;
}

/** รูปที่อัปโหลดไว้ (card id → เวลาแก้ล่าสุด) — ยังไม่มีตาราง = ยังไม่เคยอัปโหลด */
async function uploadedPhotoVersions(ids: number[]): Promise<Map<number, number>> {
  if (!ids.length) return new Map();
  try {
    const rows = (await getSql()`
      select card_id, (extract(epoch from updated_at) * 1000)::bigint as v from event_special_card_photos where card_id = any(${ids}::bigint[])
    `) as Array<{ card_id: number | string; v: number | string }>;
    return new Map(rows.map((r) => [Number(r.card_id), Number(r.v)]));
  } catch {
    return new Map();
  }
}

const PHOTO_MAX_BYTES = 600 * 1024;

/** อัปโหลด/เปลี่ยนรูปโปรไฟล์ของบัตรพิเศษ (data:image/webp|jpeg|png;base64) */
export async function saveSpecialCardPhoto(eventKey: string, cardId: number, dataUrl: string) {
  await ensureSpecialCardTables();
  const m = /^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
  if (!m) throw new Error('รองรับเฉพาะรูป WebP / JPEG / PNG');
  if (Buffer.from(m[2], 'base64').length > PHOTO_MAX_BYTES) throw new Error('รูปใหญ่เกินไป (สูงสุด ~600KB หลังย่อ)');
  const sql = getSql();
  const [c] = await sql`select id from event_special_cards where id = ${cardId} and event_key = ${eventKey}`;
  if (!c) return false;
  await sql`
    insert into event_special_card_photos (card_id, mime, data_b64, updated_at) values (${cardId}, ${m[1]}, ${m[2]}, now())
    on conflict (card_id) do update set mime = excluded.mime, data_b64 = excluded.data_b64, updated_at = now()
  `;
  return true;
}

export async function deleteSpecialCardPhoto(eventKey: string, cardId: number) {
  await ensureSpecialCardTables();
  const rows = await getSql()`
    delete from event_special_card_photos p using event_special_cards c
    where p.card_id = c.id and c.id = ${cardId} and c.event_key = ${eventKey}
    returning p.card_id
  `;
  return rows.length > 0;
}

/** รูปที่อัปโหลดให้บัตรใบนี้ (null = ไม่มี) */
export async function getSpecialCardPhoto(cardId: number): Promise<{ bytes: Uint8Array; type: string } | null> {
  try {
    const [r] = (await getSql()`select mime, data_b64 from event_special_card_photos where card_id = ${cardId}`) as Array<{ mime: string; data_b64: string }>;
    return r ? { bytes: new Uint8Array(Buffer.from(r.data_b64, 'base64')), type: r.mime } : null;
  } catch {
    return null;
  }
}

export function buildSpecialHolder(card: SpecialCard, type: SpecialCardType, origin: string, photoUrl: string | null): CardHolder {
  return specialCardHolder(card, type, { verifyUrl: `${origin}/card/${makeSpecialCardToken(card.id)}`, photoUrl });
}

export { specialCardDesign };
