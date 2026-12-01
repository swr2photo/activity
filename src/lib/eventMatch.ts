/**
 * จับคู่สายรหัส + คำใบ้ (ฝั่งเซิร์ฟเวอร์) — อ่านผู้เข้าร่วมจาก Neon แล้วใช้อัลกอริทึมใน eventMatchCore
 */
import 'server-only';
import { randomBytes, randomInt } from 'crypto';
import { getSql } from '@/lib/db';
import { formatAnswerForDisplay, type SurveyQuestion } from '@/lib/surveyModel';
import { computeMatches, type MatchStrategy, type MatchPerson } from '@/lib/eventMatchCore';
import { mapForm, type SignupForm } from '@/lib/signup';

const ACTIVE = `status not in ('cancelled', 'rejected') and attending`;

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

export async function getMatchSummary(eventKey: string) {
  const sql = getSql();
  const [{ juniors, seniors }, [m]] = await Promise.all([
    loadParticipants(eventKey),
    sql`
      select count(*)::int as pairs, bool_or(published) as published, max(created_at) as created_at,
             max(strategy) as strategy, max(reveal_name_at) as reveal_name_at,
             count(distinct senior_app_id)::int as seniors_used
      from event_matches where event_key = ${eventKey}
    `,
  ]);
  const matchedIds = new Set(
    ((await sql`select junior_app_id from event_matches where event_key = ${eventKey}`) as { junior_app_id: string }[]).map((r) =>
      Number(r.junior_app_id)
    )
  );
  return {
    juniors: juniors.length,
    seniors: seniors.length,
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
export async function runMatch(eventKey: string, strategy: MatchStrategy, suffixDigits: number, mode: 'all' | 'unmatched') {
  const sql = getSql();
  const { juniors, seniors } = await loadParticipants(eventKey);
  if (seniors.length === 0) throw new Error('ยังไม่มีรุ่นพี่ที่ตอบรับเข้าร่วม — จับคู่ไม่ได้');
  if (juniors.length === 0) throw new Error('ยังไม่มีน้องที่สมัครเข้าร่วม');

  const batchId = randomBytes(6).toString('hex');
  let targets = juniors;
  if (mode === 'unmatched') {
    const existing = (await sql`select junior_app_id from event_matches where event_key = ${eventKey}`) as { junior_app_id: string }[];
    const done = new Set(existing.map((r) => Number(r.junior_app_id)));
    targets = juniors.filter((j) => !done.has(j.appId));
    if (targets.length === 0) return { batchId, added: 0, stats: null };
  }

  const result = computeMatches(targets, seniors, strategy, { suffixDigits, rng: (n) => randomInt(n) });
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

/** รายการคู่ทั้งหมดสำหรับแอดมิน (ชื่อ + รหัส) */
export async function listPairs(eventKey: string) {
  return getSql()`
    select m.id, m.published,
           j.id as junior_id, j.student_id as junior_sid, j.title as junior_title, j.first_name as junior_first, j.last_name as junior_last,
           s.id as senior_id, s.student_id as senior_sid, s.title as senior_title, s.first_name as senior_first, s.last_name as senior_last
    from event_matches m
    join signup_applications j on j.id = m.junior_app_id
    join signup_applications s on s.id = m.senior_app_id
    where m.event_key = ${eventKey}
    order by s.student_id, j.student_id
  `;
}

const fullName = (t: string | null, f: string | null, l: string | null) => `${t ?? ''}${f ?? ''} ${l ?? ''}`.trim();

/** คำใบ้จากคำตอบของพี่ตามคำถามที่ฟอร์มพี่กำหนดเป็นคำใบ้ */
function cluesOf(seniorForm: SignupForm, answers: Record<string, any>, other: Record<string, string>) {
  const qs: SurveyQuestion[] = seniorForm.form.questions.filter((q) => seniorForm.clueQuestionIds.includes(q.id));
  return qs
    .map((q) => ({ question: q.question, answer: formatAnswerForDisplay(q, answers[q.id], other[q.id]) }))
    .filter((c) => c.answer);
}

/**
 * ข้อมูลจับคู่ของผู้สมัครคนหนึ่ง (แสดงในหน้าของเขา) — เฉพาะเมื่อประกาศผลแล้ว
 * น้อง: เห็นคำใบ้ของพี่ (และชื่อพี่เมื่อถึงเวลาเฉลย) / พี่: เห็นรายชื่อน้องรหัส
 */
export async function getMyMatch(appId: number, role: string, eventKey: string | null) {
  if (!eventKey || (role !== 'junior' && role !== 'senior')) return null;
  const sql = getSql();
  if (role === 'junior') {
    const [m] = await sql`
      select m.published, m.reveal_name_at, s.title, s.first_name, s.last_name, s.student_id,
             s.answers, s.other_answers, s.form_id
      from event_matches m
      join signup_applications s on s.id = m.senior_app_id
      where m.event_key = ${eventKey} and m.junior_app_id = ${appId}
    `;
    if (!m || !m.published) return { role, published: false } as const;
    const [formRow] = await sql`select * from signup_forms where id = ${m.form_id}`;
    const revealed = !m.reveal_name_at || Date.now() >= Date.parse(m.reveal_name_at);
    return {
      role,
      published: true,
      revealAt: m.reveal_name_at ? new Date(m.reveal_name_at).toISOString() : null,
      senior: {
        name: revealed ? fullName(m.title, m.first_name, m.last_name) : null,
        studentId: revealed ? m.student_id : null,
        clues: formRow ? cluesOf(mapForm(formRow), m.answers || {}, m.other_answers || {}) : [],
      },
    } as const;
  }
  const rows = await sql`
    select m.published, j.title, j.first_name, j.last_name, j.student_id
    from event_matches m join signup_applications j on j.id = m.junior_app_id
    where m.event_key = ${eventKey} and m.senior_app_id = ${appId}
    order by j.student_id
  `;
  if (!rows.length || !rows[0].published) return { role, published: false } as const;
  return {
    role,
    published: true,
    juniors: rows.map((r: any) => ({ name: fullName(r.title, r.first_name, r.last_name), studentId: r.student_id })),
  } as const;
}
