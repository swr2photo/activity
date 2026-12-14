/**
 * จับคู่สายรหัส + คำใบ้ (ฝั่งเซิร์ฟเวอร์) — อ่านผู้เข้าร่วมจาก Neon แล้วใช้อัลกอริทึมใน eventMatchCore
 */
import 'server-only';
import {
  ensureBuddyTables,
  getBuddyGameSettings,
  getBuddyScanSettings,
  getSeniorChoice,
  getSeniorChoices,
  getSeniorTracks,
  saveBuddyGameSettings,
} from '@/lib/buddyScanStore';
import { randomBytes, randomInt } from 'crypto';
import { getSql } from '@/lib/db';
import { formatAnswerForDisplay, type SurveyQuestion } from '@/lib/surveyModel';
import {
  cohortOf,
  computeMatches,
  filterParticipantsByCohorts,
  type MatchPerson,
  type MatchStrategy,
} from '@/lib/eventMatchCore';
import { mapForm, type SignupForm } from '@/lib/signup';
import { extractPersonExtras, mergeCsLocks, normalizePairKind, type PairKind } from '@/lib/signupBuddy';
import { absentRevealTime, isSeniorPlayingWithChoice, planRebalance, selfChoiceLock, seniorCohort, type SelfChoiceLock } from '@/lib/buddyGameCore';
import { resolveUserPhotoMap } from '@/lib/userAvatarServer';

const ACTIVE = `status not in ('cancelled', 'rejected') and attending`;

export { cohortOf };

/** เลือกรุ่นที่จะนำไปสุ่ม (null = ทุกรุ่น) */
export type CohortFilter = { juniorCohorts?: string[] | null; seniorCohorts?: string[] | null };

const pick = (list: MatchPerson[], allowed?: string[] | null) => filterParticipantsByCohorts(list, allowed);

/** ผู้เข้าร่วมที่จับคู่ได้ของงานนี้ แยกน้อง/พี่ */
export async function loadParticipants(eventKey: string) {
  const sql = getSql();
  const rows = (await sql.query(
    `select a.id, a.student_id, f.role
     from signup_applications a join signup_forms f on f.id = a.form_id
     where f.event_key = $1 and f.role in ('junior', 'senior') and a.${ACTIVE}`,
    [eventKey]
  )) as { id: string; student_id: string | null; role: 'junior' | 'senior' }[];
  const juniors: MatchPerson[] = [];
  const seniors: MatchPerson[] = [];
  for (const r of rows) (r.role === 'junior' ? juniors : seniors).push({ appId: Number(r.id), studentId: r.student_id });
  return { juniors, seniors };
}

/** ตรวจรูปแบบคำเรียกของงาน (หากฟอร์มพี่หรือน้องตั้งเป็นพี่ฉลาก → ถือว่างานนี้ใช้สายฉลาก) */
export async function resolveEventPairKind(eventKey: string | null): Promise<PairKind> {
  if (!eventKey) return 'code';
  const rows = (await getSql()`
    select form->>'pairKind' as pair_kind
    from signup_forms
    where event_key = ${eventKey} and role in ('junior', 'senior')
  `) as Array<{ pair_kind: string | null }>;
  return rows.some((r) => normalizePairKind(r.pair_kind) === 'raffle') ? 'raffle' : 'code';
}

export async function getMatchSummary(eventKey: string) {
  const sql = getSql();
  const [{ juniors, seniors }, [m], pairKind] = await Promise.all([
    loadParticipants(eventKey),
    sql`
      select count(*)::int as pairs, bool_or(published) as published, max(created_at) as created_at,
             max(strategy) as strategy, max(reveal_name_at) as reveal_name_at,
             count(distinct senior_app_id)::int as seniors_used
      from event_matches where event_key = ${eventKey}
    `,
    resolveEventPairKind(eventKey),
  ]);
  const matchedIds = new Set(
    ((await sql`select junior_app_id from event_matches where event_key = ${eventKey}`) as { junior_app_id: string }[]).map((r) =>
      Number(r.junior_app_id)
    )
  );
  const cohorts = (role: 'junior' | 'senior', list: MatchPerson[]) => {
    const map = new Map<string, number>();
    for (const p of list) map.set(cohortOf(p.studentId), (map.get(cohortOf(p.studentId)) ?? 0) + 1);
    return [...map.entries()].map(([cohort, count]) => ({ role, cohort, count })).sort((a, b) => b.cohort.localeCompare(a.cohort));
  };
  return {
    pairKind,
    juniors: juniors.length,
    seniors: seniors.length,
    cohorts: [...cohorts('junior', juniors), ...cohorts('senior', seniors)],
    pairs: m?.pairs ?? 0,
    seniorsUsed: m?.seniors_used ?? 0,
    unmatchedJuniors: juniors.filter((j) => !matchedIds.has(j.appId)).length,
    published: Boolean(m?.published),
    strategy: m?.strategy ?? null,
    createdAt: m?.created_at ? new Date(m.created_at).toISOString() : null,
    revealNameAt: m?.reveal_name_at ? new Date(m.reveal_name_at).toISOString() : null,
  };
}

/**
 * สุ่มจับคู่ใหม่ทั้งงาน (ใช้ crypto.randomInt — สุ่มแบบเข้ารหัส คาดเดาไม่ได้)
 * mode = 'all' ล้างผลเดิมแล้วจับใหม่ทั้งหมด / 'unmatched' จับเฉพาะน้องที่ยังไม่มีพี่ (ใส่เพิ่มให้พี่ที่มีน้องน้อยที่สุดก่อน)
 */
/** น้อง → พี่ทุกคนที่เคยจับคู่ด้วย (คู่ปัจจุบัน + ประวัติการเปลี่ยนคู่) */
async function previousSeniorsOf(eventKey: string): Promise<Map<number, Set<number>>> {
  const sql = getSql();
  const out = new Map<number, Set<number>>();
  const add = (j: unknown, s: unknown) => {
    const jn = Number(j);
    const sn = Number(s);
    if (!Number.isFinite(jn) || !Number.isFinite(sn)) return;
    if (!out.has(jn)) out.set(jn, new Set());
    out.get(jn)!.add(sn);
  };
  for (const r of (await sql`select junior_app_id, senior_app_id from event_matches where event_key = ${eventKey}`) as Array<{
    junior_app_id: string;
    senior_app_id: string;
  }>) {
    add(r.junior_app_id, r.senior_app_id);
  }
  try {
    const hist = (await sql`
      select e->>'junior_app_id' as j, e->>'senior_app_id' as s
      from event_match_log l, jsonb_array_elements(l.before || l.after) e
      where l.event_key = ${eventKey}
    `) as Array<{ j: string; s: string }>;
    for (const r of hist) add(r.j, r.s);
  } catch {
    // ยังไม่มีตารางประวัติ → ใช้แค่คู่ปัจจุบัน
  }
  return out;
}

export async function runMatch(
  eventKey: string,
  strategy: MatchStrategy,
  suffixDigits: number,
  mode: 'all' | 'unmatched',
  filter: CohortFilter = {},
  opts: { avoidPrevious?: boolean } = {}
) {
  const sql = getSql();
  const [all, loadedGame, choices] = await Promise.all([loadParticipants(eventKey), getBuddyGameSettings(eventKey), getSeniorChoices(eventKey)]);
  let game = loadedGame;
  // เลือกชั้นปีพี่ตอนสุ่ม → จำเป็นค่าตั้ง "ชั้นปีที่ร่วมเล่น" ด้วย (ปรับสมดุลภายหลังจะไม่ดึงพี่ชั้นปีอื่นเข้ามา)
  const chosen = (filter.seniorCohorts ?? []).filter((c) => /^\d{2}$/.test(c));
  if (chosen.length && JSON.stringify([...chosen].sort()) !== JSON.stringify(game.playingCohorts)) {
    game = await saveBuddyGameSettings(eventKey, { ...game, playingCohorts: chosen });
  }
  const juniors = pick(all.juniors, filter.juniorCohorts);
  // พี่ที่แอดมินตั้งว่าไม่ร่วมเล่น หรือกด "ไม่เล่น" เอง ไม่ถูกสุ่มให้น้อง
  const seniors = pick(all.seniors, filter.seniorCohorts).filter((s) => isSeniorPlayingWithChoice(game, s.appId, s.studentId, choices.get(s.appId)));
  if (all.seniors.length === 0) throw new Error('ยังไม่มีรุ่นพี่ที่ตอบรับเข้าร่วม — จับคู่ไม่ได้');
  if (all.juniors.length === 0) throw new Error('ยังไม่มีน้องที่สมัครเข้าร่วม');
  if (seniors.length === 0) throw new Error('ไม่มีรุ่นพี่ที่ร่วมเล่นในชั้นปีที่เลือก — เลือกชั้นปีของพี่ หรือเปิดสิทธิ์ให้พี่ร่วมเล่นก่อน');
  if (juniors.length === 0) throw new Error('ไม่มีน้องในรุ่นที่เลือก');

  const batchId = randomBytes(6).toString('hex');
  let targets = juniors;
  let existingCounts: Map<number, number> | undefined;
  if (mode === 'unmatched') {
    const existing = (await sql`
      select junior_app_id, senior_app_id from event_matches where event_key = ${eventKey}
    `) as { junior_app_id: string; senior_app_id: string }[];
    const done = new Set(existing.map((r) => Number(r.junior_app_id)));
    targets = juniors.filter((j) => !done.has(j.appId));
    if (targets.length === 0) return { batchId, added: 0, stats: null };
    existingCounts = new Map<number, number>();
    for (const r of existing) {
      const sid = Number(r.senior_app_id);
      existingCounts.set(sid, (existingCounts.get(sid) ?? 0) + 1);
    }
  }

  // สุ่มใหม่ทั้งหมดแบบไม่ให้น้องได้พี่คนเดิม (คู่ปัจจุบัน + ทุกคู่ในประวัติการเปลี่ยนคู่) — กันกรณีน้องรู้คู่แล้ว
  const avoid = mode === 'all' && opts.avoidPrevious ? await previousSeniorsOf(eventKey) : undefined;

  const result = computeMatches(targets, seniors, strategy, {
    suffixDigits,
    rng: (n) => randomInt(n),
    existingCounts,
    avoid,
  });
  const [published] = (await sql`select bool_or(published) as p, max(reveal_name_at) as r from event_matches where event_key = ${eventKey}`) as {
    p: boolean | null;
    r: string | null;
  }[];

  const params = [
    result.pairs.map((p) => p.juniorAppId),
    result.pairs.map((p) => p.seniorAppId),
    eventKey,
    strategy,
    batchId,
    mode === 'unmatched' ? Boolean(published?.p) : false,
    mode === 'unmatched' ? published?.r ?? null : null,
  ];
  if (mode === 'all') {
    // ล้างและใส่ใหม่ใน transaction เดียว → ไม่มีช่วงที่ผลหายไปครึ่ง ๆ กลาง ๆ
    await sql.transaction([
      sql`delete from event_matches where event_key = ${eventKey}`,
      sql.query(
        `insert into event_matches (event_key, junior_app_id, senior_app_id, strategy, batch_id, published, reveal_name_at)
         select $3, j, s, $4, $5, $6, $7 from unnest($1::bigint[], $2::bigint[]) as t(j, s)`,
        params
      ),
    ]);
  } else {
    await sql.query(
      `insert into event_matches (event_key, junior_app_id, senior_app_id, strategy, batch_id, published, reveal_name_at)
       select $3, j, s, $4, $5, $6, $7 from unnest($1::bigint[], $2::bigint[]) as t(j, s)
       on conflict (event_key, junior_app_id) do nothing`,
      params
    );
  }
  return { batchId, added: result.pairs.length, stats: result.stats };
}

export async function setPublished(eventKey: string, published: boolean, revealNameAt: string | null) {
  await getSql()`
    update event_matches set published = ${published}, reveal_name_at = ${revealNameAt}
    where event_key = ${eventKey}
  `;
}

export async function clearMatches(eventKey: string) {
  await getSql()`delete from event_matches where event_key = ${eventKey}`;
}

/** รายชื่อพี่ที่เลือกได้ตอนแก้ไขคู่ (id + รหัส + ชื่อ) */
export async function listSeniorOptions(eventKey: string) {
  const rows = (await getSql().query(
    `select a.id, a.student_id, a.title, a.first_name, a.last_name
     from signup_applications a join signup_forms f on f.id = a.form_id
     where f.event_key = $1 and f.role = 'senior' and a.${ACTIVE}
     order by a.student_id`,
    [eventKey]
  )) as Array<{ id: string; student_id: string | null; title: string | null; first_name: string | null; last_name: string | null }>;
  return rows.map((r) => ({
    id: String(r.id),
    sid: r.student_id,
    name: `${r.title ?? ''}${r.first_name ?? ''} ${r.last_name ?? ''}`.trim(),
  }));
}

/** แก้ไขคู่รายคู่ — ย้ายน้องไปพี่อีกคน (คงสถานะประกาศ/เวลาเฉลยเดิมไว้) */
export async function updatePairSenior(eventKey: string, matchId: number, seniorAppId: number) {
  const sql = getSql();
  const [m] = (await sql`
    select id from event_matches where id = ${matchId} and event_key = ${eventKey}
  `) as { id: string }[];
  if (!m) throw new Error('ไม่พบคู่จับคู่นี้ — อาจถูกลบไปแล้ว');
  const [s] = (await sql.query(
    `select a.id from signup_applications a join signup_forms f on f.id = a.form_id
     where a.id = $1 and f.event_key = $2 and f.role = 'senior' and a.${ACTIVE}`,
    [seniorAppId, eventKey]
  )) as { id: string }[];
  if (!s) throw new Error('พี่ที่เลือกไม่ได้อยู่ในรายชื่อผู้เข้าร่วมของงานนี้');
  await sql`
    update event_matches set senior_app_id = ${seniorAppId}
    where id = ${matchId} and event_key = ${eventKey}
  `;
}

/** ลบคู่รายคู่ — น้องกลับไปสถานะ "ยังไม่มีพี่" (สุ่มเติมภายหลังได้) */
export async function deletePair(eventKey: string, matchId: number) {
  const rows = (await getSql()`
    delete from event_matches where id = ${matchId} and event_key = ${eventKey} returning id
  `) as { id: string }[];
  if (!rows.length) throw new Error('ไม่พบคู่จับคู่นี้ — อาจถูกลบไปแล้ว');
}

/** รายการคู่ทั้งหมดสำหรับแอดมิน (ชื่อ + รหัส + ชื่อเล่นและช่องทางติดต่อของน้อง) */
export async function listPairs(eventKey: string) {
  const sql = getSql();
  const rows = (await sql`
    select m.id, m.published,
           j.id as junior_id, j.form_id as junior_form_id, j.student_id as junior_sid,
           j.title as junior_title, j.first_name as junior_first, j.last_name as junior_last,
           j.answers as junior_answers, j.other_answers as junior_other_answers, j.checked_in_at as junior_checked_in_at,
           s.id as senior_id, s.student_id as senior_sid, s.title as senior_title, s.first_name as senior_first, s.last_name as senior_last,
           s.checked_in_at as senior_checked_in_at
    from event_matches m
    join signup_applications j on j.id = m.junior_app_id
    join signup_applications s on s.id = m.senior_app_id
    where m.event_key = ${eventKey}
    order by s.student_id, j.student_id
  `) as Array<Record<string, any>>;
  const csNumbers = await getEventCsNumbers(eventKey);

  const juniorFormIds = Array.from(new Set(rows.map((r) => String(r.junior_form_id || '')).filter(Boolean)));
  const formsById = new Map<string, SignupForm>();
  if (juniorFormIds.length > 0) {
    const formRows = (await sql`select * from signup_forms where id = any(${juniorFormIds}::uuid[])`) as Array<Record<string, any>>;
    for (const fr of formRows) formsById.set(String(fr.id), mapForm(fr));
  }

  return rows.map((r) => {
    const jf = formsById.get(String(r.junior_form_id || ''));
    const extras = jf
      ? extractPersonExtras(jf.form.questions, r.junior_answers || {}, r.junior_other_answers || {})
      : { nickname: null, contacts: [] };
    return {
      id: r.id,
      published: r.published,
      junior_id: r.junior_id,
      junior_sid: r.junior_sid,
      junior_title: r.junior_title,
      junior_first: r.junior_first,
      junior_last: r.junior_last,
      junior_nickname: extras.nickname,
      junior_contacts: extras.contacts,
      junior_cs_no: csNumbers.get(Number(r.junior_id)) ?? null,
      /** เวลาเช็กอินเข้างาน (null = ยังไม่มา) */
      junior_checked_in_at: toIso(r.junior_checked_in_at),
      senior_checked_in_at: toIso(r.senior_checked_in_at),
      senior_id: r.senior_id,
      senior_sid: r.senior_sid,
      senior_title: r.senior_title,
      senior_first: r.senior_first,
      senior_last: r.senior_last,
    };
  });
}

const fullName = (t: string | null, f: string | null, l: string | null) => `${t ?? ''}${f ?? ''} ${l ?? ''}`.trim();
const toIso = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null);

/** คำใบ้จากคำตอบของพี่ตามคำถามที่ฟอร์มพี่กำหนดเป็นคำใบ้ */
function cluesOf(seniorForm: SignupForm, answers: Record<string, any>, other: Record<string, string>) {
  const qs: SurveyQuestion[] = seniorForm.form.questions.filter((q) => seniorForm.clueQuestionIds.includes(q.id));
  return qs
    .map((q) => ({ question: q.question, answer: formatAnswerForDisplay(q, answers[q.id], other[q.id]) }))
    .filter((c) => c.answer);
}

/**
 * ข้อมูลจับคู่ของผู้สมัครคนหนึ่ง (แสดงในหน้าของเขา) — เฉพาะเมื่อประกาศผลแล้ว
 * น้อง: เห็นคำใบ้ของพี่ (และชื่อ/ชื่อเล่น/ช่องทางติดต่อของพี่เมื่อถึงเวลาเฉลย)
 * พี่: เห็นรายชื่อน้องที่ได้ พร้อมชื่อเล่นและช่องทางการติดต่อ
 */
/**
 * เลขคิวเฉลยของน้องทั้งงาน (CS01, CS02 …) — น้องทุกคนที่จับคู่แล้วในงาน เรียงตามรหัสนักศึกษา
 * ใช้ตรงกันทั้งบัตรน้อง มุมมองพี่ และหน้าแอดมิน → วันงานเรียกขึ้นเฉลยตามคิวได้
 */
export async function getEventCsNumbers(eventKey: string): Promise<Map<number, number>> {
  const [raw, locks] = await Promise.all([
    getSql()`
      select j.id, j.student_id from event_matches m join signup_applications j on j.id = m.junior_app_id
      where m.event_key = ${eventKey}
    `,
    readCsLocks(eventKey),
  ]);
  const rows = raw as Array<{ id: number | string; student_id: string | null }>;
  return mergeCsLocks(
    rows.map((r) => ({ appId: Number(r.id), studentId: r.student_id ? String(r.student_id) : null })),
    locks
  );
}

/* ───────────── ล็อกเลข CS (เขียนลงป้ายชื่อแล้ว ไม่ให้เลขเลื่อน) ───────────── */

/** เลขที่ล็อกไว้ — ยังไม่เคยล็อก (ไม่มีตาราง) = ว่าง */
async function readCsLocks(eventKey: string): Promise<Map<number, number>> {
  try {
    const rows = (await getSql()`select junior_app_id, cs_no from event_cs_locks where event_key = ${eventKey}`) as Array<{
      junior_app_id: number | string;
      cs_no: number;
    }>;
    return new Map(rows.map((r) => [Number(r.junior_app_id), Number(r.cs_no)]));
  } catch {
    return new Map();
  }
}

let csLockTable: Promise<void> | null = null;
function ensureCsLockTable(): Promise<void> {
  csLockTable ??= (async () => {
    const sql = getSql();
    const [chk] = (await sql`select exists(select 1 from information_schema.tables where table_name = 'event_cs_locks') as ok`) as Array<{ ok: boolean }>;
    if (chk?.ok) return;
    await sql`
      create table if not exists event_cs_locks (
        event_key     text not null,
        junior_app_id bigint not null,
        cs_no         integer not null,
        locked_at     timestamptz not null default now(),
        primary key (event_key, junior_app_id)
      )
    `;
  })().catch((err) => {
    csLockTable = null;
    throw err;
  });
  return csLockTable;
}

export async function getCsLockStatus(eventKey: string): Promise<{ locked: number; lockedAt: string | null }> {
  try {
    const [r] = (await getSql()`
      select count(*)::int as n, min(locked_at) as at from event_cs_locks where event_key = ${eventKey}
    `) as Array<{ n: number; at: string | null }>;
    return { locked: Number(r?.n) || 0, lockedAt: r?.at ? new Date(r.at).toISOString() : null };
  } catch {
    return { locked: 0, lockedAt: null };
  }
}

/** ล็อกเลขปัจจุบันของน้องทุกคนที่จับคู่แล้ว (คนที่ล็อกไว้ก่อนคงเลขเดิม) */
export async function lockCsNumbers(eventKey: string) {
  await ensureCsLockTable();
  const current = await getEventCsNumbers(eventKey);
  if (!current.size) return getCsLockStatus(eventKey);
  await getSql()`
    insert into event_cs_locks (event_key, junior_app_id, cs_no)
    select ${eventKey}, x.app_id, x.cs_no
    from jsonb_to_recordset(${JSON.stringify([...current].map(([app_id, cs_no]) => ({ app_id, cs_no })))}::jsonb) as x(app_id bigint, cs_no int)
    on conflict (event_key, junior_app_id) do nothing
  `;
  return getCsLockStatus(eventKey);
}

export async function unlockCsNumbers(eventKey: string) {
  try {
    await getSql()`delete from event_cs_locks where event_key = ${eventKey}`;
  } catch {
    /* ไม่เคยล็อก */
  }
  return getCsLockStatus(eventKey);
}

/** สถานะเมนู "ยืนยันการเล่น" ของพี่คนหนึ่ง (หน้างานฝั่งพี่) */
export type SeniorPlayState = {
  choice: boolean | null;
  decidedAt: string | null;
  /** null = เปลี่ยนคำตอบได้ */
  lock: SelfChoiceLock | null;
  deadline: string | null;
  /** น้องที่ได้อยู่ตอนนี้ (ก่อนประกาศผลไม่บอกว่าใคร) */
  juniors: number;
  playingCohorts: string[];
};

export async function getSeniorPlayState(eventKey: string, app: { id: number; studentId: string | null }): Promise<SeniorPlayState> {
  const sql = getSql();
  const [game, mine, [m]] = await Promise.all([
    getBuddyGameSettings(eventKey),
    getSeniorChoice(eventKey, app.id),
    sql`
      select bool_or(published) as published, count(*) filter (where senior_app_id = ${app.id})::int as juniors
      from event_matches where event_key = ${eventKey}
    `.then((r) => r as Array<{ published: boolean | null; juniors: number }>),
  ]);
  return {
    choice: mine ? mine.playing : null,
    decidedAt: mine?.decidedAt ?? null,
    lock: selfChoiceLock(game, { appId: app.id, studentId: app.studentId, published: Boolean(m?.published) }),
    deadline: game.selfChoiceUntil,
    juniors: Number(m?.juniors ?? 0),
    playingCohorts: game.playingCohorts,
  };
}

export async function getMyMatch(appId: number, role: string, eventKey: string | null) {
  if (!eventKey || (role !== 'junior' && role !== 'senior')) return null;
  const sql = getSql();
  const [pairKind, scanSettings, game] = await Promise.all([
    resolveEventPairKind(eventKey),
    getBuddyScanSettings(eventKey),
    getBuddyGameSettings(eventKey),
  ]);
  // ส่งเฉพาะค่าที่หน้าเว็บต้องใช้แสดงปุ่ม/คำอธิบาย
  const scan = { enabled: scanSettings.enabled, revealOnScan: scanSettings.revealOnScan, checkInOnScan: scanSettings.checkInOnScan };

  if (role === 'junior') {
    const [m] = await sql`
      select m.published, m.reveal_name_at, m.found_at, s.id as senior_app_id, s.firebase_uid, s.email,
             s.title, s.first_name, s.last_name, s.student_id, s.checked_in_at as senior_checked_in_at,
             s.answers, s.other_answers, s.form_id
      from event_matches m
      join signup_applications s on s.id = m.senior_app_id
      where m.event_key = ${eventKey} and m.junior_app_id = ${appId}
    `;
    if (!m || !m.published) return { role, pairKind, published: false } as const;
    const foundAt = m.found_at ? new Date(m.found_at).toISOString() : null;
    // เฉลยเมื่อถึงเวลา หรือเมื่อน้องสแกนบัตรพี่ถูกแล้ว (ถ้างานตั้งให้เฉลยทันที)
    // พี่ที่ไม่ได้มาวันงาน (ไม่ได้เช็กอิน) → เฉลยให้น้องเมื่อถึงเวลาที่ตั้ง (จบงาน/เวลาที่กำหนด)
    const absentAt = !m.senior_checked_in_at ? absentRevealTime(game, (await getEventTimes(eventKey)).endsAt) : null;
    const revealedForAbsence = absentAt !== null && Date.now() >= absentAt;
    const revealed =
      !m.reveal_name_at || Date.now() >= Date.parse(m.reveal_name_at) || Boolean(foundAt && scanSettings.revealOnScan) || revealedForAbsence;
    const [formRows, photoMap] = await Promise.all([
      sql`select * from signup_forms where id = ${m.form_id}`,
      revealed
        ? resolveUserPhotoMap([
            {
              key: 'senior',
              firebaseUid: m.firebase_uid ? String(m.firebase_uid) : null,
              studentId: m.student_id ? String(m.student_id) : null,
              email: m.email ? String(m.email) : null,
            },
          ])
        : Promise.resolve(new Map<string, string | null>()),
    ]);
    const formRow = (formRows as Array<Record<string, any>>)[0];
    const seniorForm = formRow ? mapForm(formRow) : null;
    const seniorExtras =
      revealed && seniorForm
        ? extractPersonExtras(seniorForm.form.questions, m.answers || {}, m.other_answers || {}, seniorForm.clueQuestionIds)
        : { nickname: null, contacts: [] };
    return {
      role,
      pairKind,
      published: true,
      revealAt: m.reveal_name_at ? new Date(m.reveal_name_at).toISOString() : null,
      /** เฉลยเพราะพี่ไม่ได้มาวันงาน (แสดงข้อความอธิบายให้น้อง) */
      revealedForAbsence: revealedForAbsence && !(m.reveal_name_at && Date.now() >= Date.parse(m.reveal_name_at)),
      foundAt,
      scan,
      csNo: (await getEventCsNumbers(eventKey)).get(appId) ?? null,
      senior: {
        name: revealed ? fullName(m.title, m.first_name, m.last_name) : null,
        studentId: revealed ? m.student_id : null,
        nickname: revealed ? seniorExtras.nickname : null,
        photoUrl: revealed ? (photoMap.get('senior') ?? null) : null,
        contacts: revealed ? seniorExtras.contacts : [],
        clues: seniorForm ? cluesOf(seniorForm, m.answers || {}, m.other_answers || {}) : [],
        /** พี่เช็กอินเข้างานแล้วหรือยัง (บอกได้ก่อนเฉลย — ไม่เปิดเผยว่าเป็นใคร) */
        checkedInAt: toIso(m.senior_checked_in_at),
      },
    } as const;
  }

  const rows = (await sql`
    select m.published, m.found_at, j.id as junior_app_id, j.firebase_uid, j.email,
           j.title, j.first_name, j.last_name, j.student_id, j.checked_in_at,
           j.answers, j.other_answers, j.form_id
    from event_matches m join signup_applications j on j.id = m.junior_app_id
    where m.event_key = ${eventKey} and m.senior_app_id = ${appId}
    order by j.student_id
  `) as Array<Record<string, any>>;
  // พี่ดูน้องได้ก่อนประกาศผลให้น้อง เมื่อแอดมินเปิด "พี่ดูน้องก่อน" (น้องยังไม่เห็นคำใบ้)
  const early = rows.length > 0 && !rows[0].published;
  if (!rows.length || (early && !game.seniorEarlyView)) return { role, pairKind, published: false } as const;

  const juniorFormIds = Array.from(new Set(rows.map((r) => String(r.form_id || '')).filter(Boolean)));
  const formsById = new Map<string, SignupForm>();
  const [formRows, photoMap, csNumbers] = await Promise.all([
    juniorFormIds.length > 0
      ? sql`select * from signup_forms where id = any(${juniorFormIds}::uuid[])`
      : Promise.resolve([]),
    resolveUserPhotoMap(
      rows.map((r) => ({
        key: String(r.junior_app_id),
        firebaseUid: r.firebase_uid ? String(r.firebase_uid) : null,
        studentId: r.student_id ? String(r.student_id) : null,
        email: r.email ? String(r.email) : null,
      }))
    ),
    getEventCsNumbers(eventKey),
  ]);
  for (const fr of formRows as Array<Record<string, any>>) formsById.set(String(fr.id), mapForm(fr));

  return {
    role,
    pairKind,
    published: true,
    /** true = ยังไม่ประกาศผลให้น้อง (พี่เห็นก่อน) */
    early,
    scan,
    juniors: rows.map((r) => {
      const jf = formsById.get(String(r.form_id || ''));
      const extras = jf
        ? extractPersonExtras(jf.form.questions, r.answers || {}, r.other_answers || {})
        : { nickname: null, contacts: [] };
      return {
        name: fullName(r.title, r.first_name, r.last_name),
        studentId: r.student_id ? String(r.student_id) : null,
        nickname: extras.nickname,
        photoUrl: photoMap.get(String(r.junior_app_id)) ?? null,
        contacts: extras.contacts,
        foundAt: r.found_at ? new Date(r.found_at).toISOString() : null,
        /** น้องเช็กอินเข้างานแล้วหรือยัง */
        checkedInAt: toIso(r.checked_in_at),
        csNo: csNumbers.get(Number(r.junior_app_id)) ?? null,
      };
    })
      // เรียงตามคิวเฉลย (CS01 ก่อน) — พี่รู้ว่าน้องคนไหนจะถูกเรียกขึ้นก่อน
      .sort((a, b) => (a.csNo ?? Infinity) - (b.csNo ?? Infinity)),
  } as const;
}

/* ───────────── เกมพี่ฉลาก: เวลา, สถานะพี่, ปรับสมดุล ───────────── */

/** เวลาเริ่ม/จบงาน (จากฟอร์มในงาน) — ไม่ได้ตั้งเวลาจบ → ใช้เวลาเริ่ม + 6 ชม. */
export async function getEventTimes(eventKey: string): Promise<{ startsAt: string | null; endsAt: string | null }> {
  const [r] = (await getSql()`
    select min(event_starts_at) as s, max(event_ends_at) as e from signup_forms where event_key = ${eventKey}
  `) as Array<{ s: string | null; e: string | null }>;
  const startsAt = r?.s ? new Date(r.s).toISOString() : null;
  const endsAt = r?.e ? new Date(r.e).toISOString() : startsAt ? new Date(Date.parse(startsAt) + 6 * 3600_000).toISOString() : null;
  return { startsAt, endsAt };
}

export type SeniorPlayStatus = {
  appId: number;
  name: string;
  studentId: string | null;
  juniors: number;
  found: number;
  /** ช่องคำใบ้ที่กรอกแล้ว / ทั้งหมด */
  cluesFilled: number;
  cluesTotal: number;
  checkedIn: boolean;
  playing: boolean;
  /** ชั้นปี (2 หลักแรกของรหัส) — '' = ไม่มีรหัส */
  cohort: string;
  /** สาขาที่แอดมินตั้งไว้ (เช่น ICT) — null = ไม่ได้ตั้ง */
  track: string | null;
  /** คำตอบของพี่เอง: true = ยืนยันเล่น / false = ขอไม่เล่น / null = ยังไม่ตอบ */
  selfChoice: boolean | null;
};

/** พี่ทุกคนในงาน: จำนวนน้อง, คำใบ้ที่กรอก, เช็กอินแล้วหรือยัง, ร่วมเล่นหรือไม่ */
export async function listSeniorPlayStatus(eventKey: string): Promise<SeniorPlayStatus[]> {
  const sql = getSql();
  const [rows, counts, game, tracks, choices] = await Promise.all([
    sql.query(
      `select a.id, a.student_id, a.title, a.first_name, a.last_name, a.answers, a.other_answers, a.checked_in_at, a.form_id
       from signup_applications a join signup_forms f on f.id = a.form_id
       where f.event_key = $1 and f.role = 'senior' and a.${ACTIVE}
       order by a.student_id`,
      [eventKey]
    ).then(
      (r) =>
        r as Array<{
          id: string;
          student_id: string | null;
          title: string | null;
          first_name: string | null;
          last_name: string | null;
          answers: unknown;
          other_answers: unknown;
          checked_in_at: string | null;
          form_id: string;
        }>
    ),
    sql`
      select senior_app_id, count(*)::int as n, count(found_at)::int as found from event_matches
      where event_key = ${eventKey} group by senior_app_id
    `.then((r) => r as Array<{ senior_app_id: string; n: number; found: number }>),
    getBuddyGameSettings(eventKey),
    getSeniorTracks(eventKey),
    getSeniorChoices(eventKey),
  ]);
  const formIds = Array.from(new Set(rows.map((r) => String(r.form_id))));
  const forms = new Map<string, SignupForm>();
  if (formIds.length) {
    for (const fr of (await sql`select * from signup_forms where id = any(${formIds}::uuid[])`) as Parameters<typeof mapForm>[0][]) {
      forms.set(String(fr.id), mapForm(fr));
    }
  }
  const byId = new Map(counts.map((c) => [Number(c.senior_app_id), c]));
  // (ร่วมเล่น = ไม่ถูกตั้งว่าไม่เล่น และอยู่ในชั้นปีที่เปิดให้เล่น)
  return rows.map((r) => {
    const f = forms.get(String(r.form_id));
    const clueIds = f?.clueQuestionIds ?? [];
    const answers = (r.answers && typeof r.answers === 'object' ? r.answers : {}) as Record<string, unknown>;
    const other = (r.other_answers && typeof r.other_answers === 'object' ? r.other_answers : {}) as Record<string, unknown>;
    const filled = clueIds.filter((id) => {
      const v = answers[id];
      return (Array.isArray(v) ? v.length > 0 : String(v ?? '').trim() !== '') || String(other[id] ?? '').trim() !== '';
    }).length;
    const c = byId.get(Number(r.id));
    return {
      appId: Number(r.id),
      name: fullName(r.title, r.first_name, r.last_name),
      studentId: r.student_id ? String(r.student_id) : null,
      juniors: c?.n ?? 0,
      found: c?.found ?? 0,
      cluesFilled: filled,
      cluesTotal: clueIds.length,
      checkedIn: Boolean(r.checked_in_at),
      playing: isSeniorPlayingWithChoice(game, Number(r.id), r.student_id ? String(r.student_id) : null, choices.get(Number(r.id))),
      cohort: seniorCohort(r.student_id ? String(r.student_id) : null),
      track: (r.student_id && tracks[String(r.student_id)]) || null,
      selfChoice: choices.has(Number(r.id)) ? choices.get(Number(r.id))! : null,
    };
  });
}

/**
 * ปรับสมดุลคู่: ย้ายน้องออกจากพี่ที่ไม่ร่วมเล่น แล้วกระจายจากพี่ที่มีหลายคนไปพี่ที่ยังไม่มี/มีน้อย
 * dryRun = ดูแผนก่อน (ไม่บันทึก) — moveFound = ย้ายคู่ที่เจอกันแล้วได้ด้วย (ปกติไม่ย้าย)
 */
export async function rebalanceMatches(eventKey: string, { dryRun = true, moveFound = false }: { dryRun?: boolean; moveFound?: boolean } = {}) {
  const sql = getSql();
  await ensureBuddyTables();
  const [pairs, status] = await Promise.all([
    sql`select id, junior_app_id, senior_app_id, found_at from event_matches where event_key = ${eventKey}`.then(
      (r) => r as Array<{ id: string; junior_app_id: string; senior_app_id: string; found_at: string | null }>
    ),
    listSeniorPlayStatus(eventKey),
  ]);
  const playing = status.filter((s) => s.playing).map((s) => s.appId);
  const plan = planRebalance(
    pairs.map((p) => ({ matchId: Number(p.id), juniorAppId: Number(p.junior_app_id), seniorAppId: Number(p.senior_app_id), found: Boolean(p.found_at) })),
    playing,
    { moveFound, rng: (n) => randomInt(n) }
  );
  if (!dryRun && plan.moves.length) {
    await sql.query(
      `update event_matches m set senior_app_id = t.s, found_at = null
       from unnest($1::bigint[], $2::bigint[]) as t(id, s)
       where m.id = t.id and m.event_key = $3`,
      [plan.moves.map((m) => m.matchId), plan.moves.map((m) => m.toSenior), eventKey]
    );
  }
  const names = new Map(status.map((s) => [s.appId, `${s.name}${s.studentId ? ` (${s.studentId})` : ''}`]));
  const juniorIds = plan.moves.map((m) => m.juniorAppId);
  const juniorNames = new Map<number, string>();
  if (juniorIds.length) {
    const jr = (await sql`
      select id, title, first_name, last_name, student_id from signup_applications where id = any(${juniorIds}::bigint[])
    `) as Array<{ id: string; title: string | null; first_name: string | null; last_name: string | null; student_id: string | null }>;
    for (const r of jr) {
      juniorNames.set(Number(r.id), `${fullName(r.title, r.first_name, r.last_name)}${r.student_id ? ` (${r.student_id})` : ''}`);
    }
  }
  return {
    applied: !dryRun && plan.moves.length > 0,
    before: plan.before,
    after: plan.after,
    stuck: plan.stuck,
    playing: playing.length,
    moves: plan.moves.map((m) => ({
      ...m,
      junior: juniorNames.get(m.juniorAppId) ?? String(m.juniorAppId),
      from: names.get(m.fromSenior) ?? `พี่ #${m.fromSenior}`,
      to: names.get(m.toSenior) ?? `พี่ #${m.toSenior}`,
    })),
  };
}
