/**
 * สแกนเช็กอินเข้างาน (ฝั่งเซิร์ฟเวอร์)
 * รับข้อความจาก QR/บาร์โค้ด → หาใบสมัคร → ตรวจสถานะ → ลงเวลาเช็กอินทันที (ครั้งเดียว)
 *
 * รูปแบบที่รองรับ
 *  - ลิงก์บนบัตรเข้างาน  https://…/card/<appId>.<sig>
 *  - token ของบัตรเปล่า ๆ  <appId>.<sig>
 *  - รหัสนักศึกษา (8–12 หลัก) หรืออีเมล @psu.ac.th — ต้องหาเจอในงานที่เลือก
 */
import 'server-only';
import { after } from 'next/server';
import { getSql } from '@/lib/db';
import { getCardDesign, makeCardToken, verifyCardToken } from '@/lib/eventCard';
import { loadSpecialCard, verifySpecialCardToken } from '@/lib/specialCards';
import { extractStudentId } from '@/lib/scan/studentCode';
import { guessNicknameQuestionId, ROLE_LABEL } from '@/lib/eventCardDesign';
import { formatAnswerForDisplay, type SurveyAnswerValue, type SurveyQuestion } from '@/lib/surveyModel';
import { getEventCsNumbers } from '@/lib/eventMatch';
import { publishRealtime, RealtimeChannel } from '@/lib/realtime';
import { getAdminDb, FieldValue, isFirebaseAdminConfigured } from '@/lib/firebaseAdmin';

export type CheckinScope = { formId?: string | null; eventKey?: string | null };

export type CheckinResultKind =
  | 'ok' // เช็กอินสำเร็จ (ครั้งแรก)
  | 'already' // เคยเช็กอินแล้ว
  | 'pending' // ใบสมัครยังไม่อนุมัติ (บัตรของงานนี้ต้องอนุมัติก่อน)
  | 'void' // ยกเลิก/ไม่ผ่าน/แจ้งไม่เข้าร่วม
  | 'wrong_event' // เป็นผู้สมัครของงานอื่น
  | 'multiple' // รหัสนี้สมัครหลายงาน — ต้องเลือกงานก่อน
  | 'special' // บัตรพิเศษ (STAFF ฯลฯ) ที่ไม่ต้องลงเวลา — ผ่านได้
  | 'not_found'; // อ่านไม่ออก / ไม่มีในระบบ

export type CheckinPerson = {
  appId: number;
  name: string;
  studentId: string | null;
  role: string;
  formId: string;
  formTitle: string;
  status: string;
};

export type CheckinResult = {
  kind: CheckinResultKind;
  message: string;
  person?: CheckinPerson;
  checkedInAt?: string | null;
  /** บัตรพิเศษที่ผูกกับใบสมัคร: ใบสมัครที่ถูกเช็กอินไปพร้อมกัน (ไว้ซิงก์ชีต/กิจกรรม) */
  linkedAppId?: number;
};

export type ParsedCode =
  | { kind: 'card'; appId: number }
  | { kind: 'special'; id: number }
  | { kind: 'student'; studentId: string }
  | { kind: 'invalid' };

/** แปลงข้อความที่สแกนได้ → บัตร / รหัสนักศึกษา */
export function parseScanCode(raw: string): ParsedCode {
  const text = String(raw || '').trim();
  if (!text || text.length > 2048) return { kind: 'invalid' };

  // ลิงก์ /card/<token> (อาจมี query/hash ต่อท้าย)
  const m = /\/card\/([^/?#\s]+)/.exec(text);
  const token = m ? decodeURIComponent(m[1]) : text;
  const appId = verifyCardToken(token);
  if (appId) return { kind: 'card', appId };
  const specialId = verifySpecialCardToken(token);
  if (specialId) return { kind: 'special', id: specialId };

  // บาร์โค้ดบัตรนักศึกษา / พิมพ์รหัส — ทำความสะอาดที่เซิร์ฟเวอร์ (Code 39 *…*, ขีด, ตัวนำหน้า, เลข 0 เติมหน้า ฯลฯ)
  const studentId = extractStudentId(text);
  if (studentId) return { kind: 'student', studentId };
  return { kind: 'invalid' };
}

type Row = {
  id: string | number;
  form_id: string;
  student_id: string | null;
  title: string | null;
  first_name: string | null;
  last_name: string | null;
  status: string;
  attending: boolean;
  checked_in_at: string | Date | null;
  form_title: string;
  form_role: keyof typeof ROLE_LABEL;
  event_key: string | null;
};

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

const toPerson = (r: Row): CheckinPerson => ({
  appId: Number(r.id),
  name: `${r.title ?? ''}${r.first_name ?? ''} ${r.last_name ?? ''}`.trim() || '(ไม่ระบุชื่อ)',
  studentId: r.student_id,
  role: ROLE_LABEL[r.form_role] ?? 'ผู้เข้าร่วม',
  formId: r.form_id,
  formTitle: r.form_title,
  status: r.status,
});

const inScope = (r: Row, scope: CheckinScope) =>
  (!scope.formId || r.form_id === scope.formId) && (!scope.eventKey || r.event_key === scope.eventKey);

/** ใบสมัครที่ยังใช้เข้างานได้ (ไม่ยกเลิก/ไม่ถูกปฏิเสธ/ตอบรับเข้าร่วม) */
const usable = (r: Row) => r.attending && r.status !== 'cancelled' && r.status !== 'rejected';

async function loadByAppId(appId: number): Promise<Row | null> {
  const [row] = (await getSql()`
    select a.id, a.form_id, a.student_id, a.title, a.first_name, a.last_name, a.status, a.attending,
           a.checked_in_at, f.title as form_title, f.role as form_role, f.event_key
    from signup_applications a join signup_forms f on f.id = a.form_id
    where a.id = ${appId}
  `) as Row[];
  return row ?? null;
}

async function loadByStudentId(studentId: string, scope: CheckinScope): Promise<Row[]> {
  return (await getSql()`
    select a.id, a.form_id, a.student_id, a.title, a.first_name, a.last_name, a.status, a.attending,
           a.checked_in_at, f.title as form_title, f.role as form_role, f.event_key
    from signup_applications a join signup_forms f on f.id = a.form_id
    where a.student_id = ${studentId}
      and (${scope.formId ?? null}::uuid is null or a.form_id = ${scope.formId ?? null}::uuid)
      and (${scope.eventKey ?? null}::text is null or f.event_key = ${scope.eventKey ?? null})
    order by a.created_at desc
    limit 20
  `) as Row[];
}

type Actor = { uid: string; email?: string | null };

/**
 * แจ้งหน้าของคู่พี่–น้องฉลากให้โหลดใหม่ (เห็นว่าอีกฝ่ายมาถึงงานแล้วทันที)
 * ส่งเฉพาะช่องของฟอร์มอีกฝั่งที่จับคู่กับคนนี้ — ทำหลังตอบกลับ ไม่ทำให้การสแกนช้า
 */
function notifyBuddyPartners(appId: number) {
  after(async () => {
    try {
      const rows = (await getSql()`
        select distinct a.form_id
        from event_matches m
        join signup_applications a on a.id = case when m.junior_app_id = ${appId} then m.senior_app_id else m.junior_app_id end
        where m.junior_app_id = ${appId} or m.senior_app_id = ${appId}
      `) as Array<{ form_id: string }>;
      for (const r of rows) publishRealtime(RealtimeChannel.signupForm(r.form_id));
    } catch {
      /* ไม่มีตารางจับคู่ = ไม่ใช่งานพี่น้องฉลาก */
    }
  });
}

function audit(action: string, actor: Actor, meta: Record<string, unknown>) {
  if (!isFirebaseAdminConfigured()) return;
  after(async () => {
    try {
      await getAdminDb().collection('logs').add({
        action,
        meta,
        actorUid: actor.uid,
        actorEmail: actor.email ?? null,
        ua: 'server:checkin',
        at: FieldValue.serverTimestamp(),
      });
    } catch (err) {
      console.warn('[checkin] audit log failed', (err as Error)?.message || err);
    }
  });
}

/** สแกนแล้วเช็กอินทันที — ผลลัพธ์บอกเหตุผลเสมอ (ไม่ throw สำหรับกรณีปกติ) */
export async function scanCheckIn(
  code: string,
  scope: CheckinScope,
  actor: Actor,
  opts: { force?: boolean } = {}
): Promise<CheckinResult> {
  const parsed = parseScanCode(code);
  if (parsed.kind === 'invalid') {
    return { kind: 'not_found', message: 'อ่านได้ แต่ไม่ใช่บัตรเข้างานหรือรหัสนักศึกษาของระบบนี้' };
  }

  if (parsed.kind === 'special') return scanSpecialCard(parsed.id, scope, actor);

  let row: Row;
  if (parsed.kind === 'card') {
    const found = await loadByAppId(parsed.appId);
    if (!found) return { kind: 'not_found', message: 'ไม่พบบัตรนี้ในระบบ (อาจถูกลบไปแล้ว)' };
    row = found;
    if (!inScope(row, scope)) {
      return {
        kind: 'wrong_event',
        message: `บัตรนี้เป็นของงาน “${row.form_title}”`,
        person: toPerson(row),
        checkedInAt: iso(row.checked_in_at),
      };
    }
  } else {
    const rows = await loadByStudentId(parsed.studentId, scope);
    if (rows.length === 0) {
      return { kind: 'not_found', message: `ไม่พบรหัส ${parsed.studentId} ในรายชื่อผู้สมัครของงานที่เลือก` };
    }
    const candidates = rows.filter(usable);
    if (candidates.length > 1) {
      // ถ้ามีใบเดียวที่ยังไม่เช็กอิน → ใช้ใบนั้น นอกนั้นให้เลือกงานก่อน
      const notYet = candidates.filter((r) => !r.checked_in_at);
      if (notYet.length !== 1) {
        return {
          kind: 'multiple',
          message: `รหัส ${parsed.studentId} สมัครไว้ ${candidates.length} งาน — เลือกงานก่อนสแกน`,
          person: toPerson(candidates[0]),
        };
      }
      row = notYet[0];
    } else {
      row = candidates[0] ?? rows[0];
    }
  }

  const person = toPerson(row);

  if (row.status === 'cancelled') return { kind: 'void', message: 'ผู้สมัครยกเลิกการสมัครแล้ว', person };
  if (row.status === 'rejected') return { kind: 'void', message: 'ใบสมัครนี้ไม่ผ่านการอนุมัติ', person };
  if (!row.attending) return { kind: 'void', message: 'ผู้สมัครแจ้งว่าไม่เข้าร่วมงาน', person };

  if (row.checked_in_at) {
    return { kind: 'already', message: 'เช็กอินไปแล้ว', person, checkedInAt: iso(row.checked_in_at) };
  }

  if (!opts.force && row.status !== 'approved') {
    const design = await getCardDesign({ id: row.form_id, eventKey: row.event_key });
    if (design?.design.requireApproved) {
      return { kind: 'pending', message: 'ใบสมัครยังรอการอนุมัติ', person };
    }
  }

  const [updated] = (await getSql()`
    update signup_applications
    set checked_in_at = now()
    where id = ${person.appId} and checked_in_at is null
      and attending and status not in ('cancelled', 'rejected')
    returning checked_in_at
  `) as Array<{ checked_in_at: string }>;

  if (!updated) {
    // มีคนอื่นสแกนพร้อมกันพอดี → อ่านเวลาเดิมกลับมา
    const again = await loadByAppId(person.appId);
    return { kind: 'already', message: 'เช็กอินไปแล้ว', person, checkedInAt: iso(again?.checked_in_at) };
  }

  publishRealtime(RealtimeChannel.signupForm(person.formId));
  notifyBuddyPartners(person.appId);
  // บัตรพิเศษที่ผูกกับใบสมัครนี้ (เช่น STAFF) ถือว่าเข้างานแล้วด้วย — ไม่มีตาราง = ยังไม่เคยใช้บัตรพิเศษ
  await getSql()`
    update event_special_cards set checked_in_at = now(), updated_at = now()
    where app_id = ${person.appId} and checked_in_at is null and not revoked
      and type_id in (select id from event_card_types where allow_checkin)
  `.catch(() => undefined);
  audit('CHECKIN_SCAN', actor, {
    appId: person.appId,
    formId: person.formId,
    studentId: person.studentId,
    via: parsed.kind,
    forced: Boolean(opts.force),
  });
  return { kind: 'ok', message: 'เช็กอินสำเร็จ', person, checkedInAt: iso(updated.checked_in_at) };
}

/**
 * บัตรพิเศษ (STAFF/VIP …): ตรวจงาน + สถานะ แล้วลงเวลาเข้างานครั้งแรก (ถ้าประเภทนั้นให้ลงเวลา)
 * appId ในผลลัพธ์เป็นค่าลบ (-id) เพื่อไม่ชนกับใบสมัคร และใช้ยกเลิกเช็กอินได้
 */
async function scanSpecialCard(id: number, scope: CheckinScope, actor: Actor): Promise<CheckinResult> {
  const sc = await loadSpecialCard(id);
  if (!sc) return { kind: 'not_found', message: 'ไม่พบบัตรนี้ในระบบ (อาจถูกลบไปแล้ว)' };
  const label = sc.type.title && sc.type.title !== sc.type.label ? `${sc.type.label} · ${sc.type.title}` : sc.type.label;
  const person: CheckinPerson = {
    appId: -sc.card.id,
    name: sc.card.name,
    studentId: sc.card.studentId || null,
    role: label,
    formId: '',
    formTitle: sc.card.position ? `${label} · ${sc.card.position}` : label,
    status: 'special',
  };
  let scopeEvent = scope.eventKey ?? null;
  if (!scopeEvent && scope.formId) {
    const [f] = (await getSql()`select event_key from signup_forms where id = ${scope.formId}`) as Array<{ event_key: string | null }>;
    scopeEvent = f?.event_key ?? null;
    if (!scopeEvent) return { kind: 'wrong_event', message: `บัตร ${sc.type.label} นี้เป็นของงานอื่น`, person };
  }
  if (scopeEvent && scopeEvent !== sc.eventKey) {
    return { kind: 'wrong_event', message: `บัตร ${sc.type.label} นี้เป็นของงานอื่น`, person };
  }
  if (sc.card.revoked) return { kind: 'void', message: `บัตร ${sc.type.label} นี้ถูกยกเลิกแล้ว`, person };
  if (!sc.type.allowCheckin) {
    return { kind: 'special', message: `บัตร ${label} — ผ่านได้`, person, checkedInAt: sc.card.checkedInAt };
  }
  const sql = getSql();
  const [updated] = (await sql`
    update event_special_cards set checked_in_at = now(), updated_at = now()
    where id = ${sc.card.id} and checked_in_at is null and not revoked
    returning checked_in_at
  `) as Array<{ checked_in_at: string }>;
  // คนเดียวกันมีบัตรผู้สมัครในงานนี้ด้วย → เช็กอินใบสมัครไปพร้อมกัน (สแกนบัตรใดก็ได้)
  let linkedAppId: number | undefined;
  if (sc.card.appId) {
    const [app] = (await sql`
      update signup_applications set checked_in_at = now()
      where id = ${sc.card.appId} and checked_in_at is null and attending and status not in ('cancelled', 'rejected')
      returning form_id
    `) as Array<{ form_id: string }>;
    if (app) {
      linkedAppId = sc.card.appId;
      publishRealtime(RealtimeChannel.signupForm(app.form_id));
      notifyBuddyPartners(sc.card.appId);
    }
  }
  if (!updated && !linkedAppId) {
    return { kind: 'already', message: `บัตร ${sc.type.label} — เช็กอินไปแล้ว`, person, checkedInAt: sc.card.checkedInAt };
  }
  audit('CHECKIN_SCAN_SPECIAL', actor, { cardId: sc.card.id, eventKey: sc.eventKey, type: sc.type.label, linkedAppId: linkedAppId ?? null });
  return {
    kind: 'ok',
    message: `เช็กอินสำเร็จ (บัตร ${sc.type.label})`,
    person,
    checkedInAt: updated ? iso(updated.checked_in_at) : sc.card.checkedInAt,
    linkedAppId,
  };
}

/** ยกเลิกการเช็กอิน (กรณีสแกนผิดคน) — appId ติดลบ = บัตรพิเศษ */
export async function undoCheckIn(appId: number, actor: Actor): Promise<boolean> {
  if (appId < 0) {
    const rows = await getSql()`update event_special_cards set checked_in_at = null, updated_at = now() where id = ${-appId} and checked_in_at is not null returning id`;
    if (rows.length) audit('CHECKIN_UNDO_SPECIAL', actor, { cardId: -appId });
    return rows.length > 0;
  }
  const [row] = (await getSql()`
    update signup_applications set checked_in_at = null
    where id = ${appId} and checked_in_at is not null
    returning form_id, student_id
  `) as Array<{ form_id: string; student_id: string | null }>;
  if (!row) return false;
  publishRealtime(RealtimeChannel.signupForm(row.form_id));
  notifyBuddyPartners(appId);
  audit('CHECKIN_UNDO', actor, { appId, formId: row.form_id, studentId: row.student_id });
  return true;
}

export type CheckinEventOption = {
  formId: string;
  title: string;
  eventKey: string | null;
  role: string;
  isOpen: boolean;
  eventStartsAt: string | null;
  attending: number;
  checkedIn: number;
};

/** รายการงานให้เลือก + ตัวเลขผู้เข้าร่วม/เช็กอินแล้ว */
export async function listCheckinEvents(): Promise<CheckinEventOption[]> {
  type EventRow = {
    id: string;
    title: string;
    event_key: string | null;
    role: string;
    is_open: boolean;
    event_starts_at: string | null;
    attending: number;
    checked_in: number;
  };
  const rows = (await getSql()`
    select f.id, f.title, f.event_key, f.role, f.is_open, f.event_starts_at,
           count(a.id) filter (where a.attending and a.status not in ('cancelled', 'rejected'))::int as attending,
           count(a.checked_in_at)::int as checked_in
    from signup_forms f
    left join signup_applications a on a.form_id = f.id
    group by f.id
    order by coalesce(f.event_starts_at, f.created_at) desc
    limit 100
  `) as EventRow[];
  return rows.map((r) => ({
    formId: r.id,
    title: r.title,
    eventKey: r.event_key,
    role: ROLE_LABEL[r.role as keyof typeof ROLE_LABEL] ?? r.role,
    isOpen: Boolean(r.is_open),
    eventStartsAt: iso(r.event_starts_at),
    attending: Number(r.attending) || 0,
    checkedIn: Number(r.checked_in) || 0,
  }));
}

export type CheckinRecent = CheckinPerson & { checkedInAt: string };

/** สถิติ + เช็กอินล่าสุดของขอบเขตที่เลือก */
export async function checkinSummary(scope: CheckinScope) {
  const sql = getSql();
  const formId = scope.formId ?? null;
  const eventKey = scope.eventKey ?? null;
  const [stats] = (await sql`
    select count(*) filter (where a.attending and a.status not in ('cancelled', 'rejected'))::int as attending,
           count(a.checked_in_at)::int as checked_in
    from signup_applications a join signup_forms f on f.id = a.form_id
    where (${formId}::uuid is null or a.form_id = ${formId}::uuid)
      and (${eventKey}::text is null or f.event_key = ${eventKey})
  `) as Array<{ attending: number; checked_in: number }>;
  const recent = (await sql`
    select a.id, a.form_id, a.student_id, a.title, a.first_name, a.last_name, a.status, a.attending,
           a.checked_in_at, f.title as form_title, f.role as form_role, f.event_key
    from signup_applications a join signup_forms f on f.id = a.form_id
    where a.checked_in_at is not null
      and (${formId}::uuid is null or a.form_id = ${formId}::uuid)
      and (${eventKey}::text is null or f.event_key = ${eventKey})
    order by a.checked_in_at desc
    limit 15
  `) as Row[];
  return {
    attending: Number(stats?.attending) || 0,
    checkedIn: Number(stats?.checked_in) || 0,
    recent: recent.map((r) => ({ ...toPerson(r), checkedInAt: iso(r.checked_in_at)! })) as CheckinRecent[],
  };
}

export type CheckinRosterEntry = {
  appId: number;
  formId: string;
  formTitle: string;
  eventKey: string | null;
  role: string;
  roleKey: keyof typeof ROLE_LABEL;
  studentId: string | null;
  name: string;
  nickname: string | null;
  csNo: number | null;
  status: string;
  checkedInAt: string | null;
  /** รหัสสำหรับบาร์โค้ด Code 128: รหัสนักศึกษา 8–12 หลัก หรือ token บัตร (สำหรับผู้ไม่มีรหัสนักศึกษาตัวเลข) */
  scanCode: string;
};

/** รายชื่อผู้เข้าร่วมทั้งหมดในขอบเขตที่เลือก พร้อมรหัสสแกนเช็กอิน (ใช้พิมพ์ใบรายชื่อบาร์โค้ด) */
export async function listCheckinRoster(scope: CheckinScope): Promise<CheckinRosterEntry[]> {
  type RosterRow = Row & {
    answers: Record<string, SurveyAnswerValue> | null;
    other_answers: Record<string, string> | null;
    form_json: { questions?: SurveyQuestion[] } | null;
  };
  const sql = getSql();
  const formId = scope.formId ?? null;
  const eventKey = scope.eventKey ?? null;
  const rows = (await sql`
    select a.id, a.form_id, a.student_id, a.title, a.first_name, a.last_name, a.status, a.attending,
           a.checked_in_at, a.answers, a.other_answers,
           f.title as form_title, f.role as form_role, f.event_key, f.form as form_json
    from signup_applications a join signup_forms f on f.id = a.form_id
    where a.attending and a.status not in ('cancelled', 'rejected')
      and (${formId}::uuid is null or a.form_id = ${formId}::uuid)
      and (${eventKey}::text is null or f.event_key = ${eventKey})
    order by f.title asc, a.student_id asc nulls last, a.first_name asc, a.id asc
    limit 5000
  `) as RosterRow[];

  const eventKeys = Array.from(new Set(rows.map((r) => r.event_key).filter((k): k is string => Boolean(k))));
  const csByEvent = new Map<string, Map<number, number>>();
  await Promise.all(
    eventKeys.map(async (k) => {
      const m = await getEventCsNumbers(k).catch(() => new Map<number, number>());
      csByEvent.set(k, m);
    })
  );

  // เก็บคำถามชื่อเล่นต่อฟอร์มไว้ครั้งเดียว
  const nickQByForm = new Map<string, SurveyQuestion | null>();
  const getNickQ = (r: RosterRow) => {
    if (nickQByForm.has(r.form_id)) return nickQByForm.get(r.form_id)!;
    const qs = Array.isArray(r.form_json?.questions) ? r.form_json!.questions! : [];
    const qid = guessNicknameQuestionId(qs);
    const q = qid ? (qs.find((x) => x.id === qid) ?? null) : null;
    nickQByForm.set(r.form_id, q);
    return q;
  };

  const roleOrder: Record<string, number> = { junior: 0, senior: 1, participant: 2 };
  const entries: CheckinRosterEntry[] = rows.map((r) => {
    const appId = Number(r.id);
    const nickQ = getNickQ(r);
    const nickname = nickQ
      ? formatAnswerForDisplay(nickQ, r.answers?.[nickQ.id], r.other_answers?.[nickQ.id]).trim() || null
      : null;
    const csNo = r.event_key && r.form_role === 'junior' ? (csByEvent.get(r.event_key)?.get(appId) ?? null) : null;
    const numericSid = r.student_id ? extractStudentId(r.student_id) : null;
    return {
      appId,
      formId: r.form_id,
      formTitle: r.form_title,
      eventKey: r.event_key,
      role: ROLE_LABEL[r.form_role] ?? 'ผู้เข้าร่วม',
      roleKey: r.form_role,
      studentId: r.student_id,
      name: `${r.title ?? ''}${r.first_name ?? ''} ${r.last_name ?? ''}`.trim() || '(ไม่ระบุชื่อ)',
      nickname,
      csNo,
      status: r.status,
      checkedInAt: iso(r.checked_in_at),
      scanCode: numericSid ?? makeCardToken(appId),
    };
  });

  entries.sort((a, b) => {
    const ro = (roleOrder[a.roleKey] ?? 9) - (roleOrder[b.roleKey] ?? 9);
    if (ro !== 0) return ro;
    if (a.formTitle !== b.formTitle) return a.formTitle.localeCompare(b.formTitle, 'th');
    if (a.csNo != null || b.csNo != null) {
      const ca = a.csNo ?? Number.MAX_SAFE_INTEGER;
      const cb = b.csNo ?? Number.MAX_SAFE_INTEGER;
      if (ca !== cb) return ca - cb;
    }
    const sa = a.studentId ?? 'zzzzzzzzzz';
    const sb = b.studentId ?? 'zzzzzzzzzz';
    if (sa !== sb) return sa.localeCompare(sb);
    return a.name.localeCompare(b.name, 'th');
  });

  return entries;
}
