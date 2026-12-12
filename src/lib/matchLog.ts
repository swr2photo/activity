/**
 * ประวัติการเปลี่ยนคู่พี่–น้อง (ย้อนกลับได้)
 * - บันทึกสภาพ "ก่อน/หลัง" เฉพาะน้องที่คู่เปลี่ยน ทุกครั้งที่สุ่ม / ล้าง / ย้าย / ลบ / ปรับสมดุล / คืนค่า
 * - ย้อนกลับได้เมื่อคู่เหล่านั้นยังไม่ถูกเปลี่ยนต่อหลังจากนั้น (กันทับงานที่ทำทีหลัง)
 */
import 'server-only';
import { getSql } from '@/lib/db';
import { ensureBuddyTables } from '@/lib/buddyScanStore';

export type PairSnapshot = {
  junior_app_id: number;
  senior_app_id: number;
  strategy: string;
  batch_id: string;
  published: boolean;
  reveal_name_at: string | null;
  found_at: string | null;
};

export type MatchLogAction = 'run_all' | 'run_unmatched' | 'clear' | 'edit' | 'delete' | 'rebalance' | 'restore' | 'undo' | 'import';

let ensured: Promise<void> | null = null;
function ensureMatchLogTable(): Promise<void> {
  ensured ??= (async () => {
    const sql = getSql();
    const [chk] = (await sql`select exists(select 1 from information_schema.tables where table_name = 'event_match_log') as ok`) as Array<{ ok: boolean }>;
    if (chk?.ok) return;
    await sql`
      create table if not exists event_match_log (
        id          bigserial primary key,
        event_key   text not null,
        action      text not null,
        actor       text,
        summary     text,
        before      jsonb not null default '[]'::jsonb,
        after       jsonb not null default '[]'::jsonb,
        created_at  timestamptz not null default now(),
        undone_at   timestamptz,
        undone_by   text
      )
    `;
    await sql`create index if not exists event_match_log_event_idx on event_match_log (event_key, id desc)`;
  })().catch((err) => {
    ensured = null;
    throw err;
  });
  return ensured;
}

/** สภาพคู่ปัจจุบันทั้งงาน (key = junior app id) */
export async function snapshotPairs(eventKey: string): Promise<Map<number, PairSnapshot>> {
  await ensureBuddyTables(); // คอลัมน์ found_at
  const rows = (await getSql()`
    select junior_app_id, senior_app_id, strategy, batch_id, published, reveal_name_at, found_at
    from event_matches where event_key = ${eventKey}
  `) as Array<Record<string, unknown>>;
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
  return new Map(
    rows.map((r) => [
      Number(r.junior_app_id),
      {
        junior_app_id: Number(r.junior_app_id),
        senior_app_id: Number(r.senior_app_id),
        strategy: String(r.strategy),
        batch_id: String(r.batch_id),
        published: Boolean(r.published),
        reveal_name_at: iso(r.reveal_name_at),
        found_at: iso(r.found_at),
      },
    ])
  );
}

const sameSenior = (a?: PairSnapshot, b?: PairSnapshot) => (a?.senior_app_id ?? null) === (b?.senior_app_id ?? null);

/** น้องที่คู่เปลี่ยน (มี/ไม่มีคู่ หรือเปลี่ยนพี่) */
export function diffPairs(before: Map<number, PairSnapshot>, after: Map<number, PairSnapshot>) {
  const ids = new Set([...before.keys(), ...after.keys()]);
  const b: PairSnapshot[] = [];
  const a: PairSnapshot[] = [];
  for (const id of ids) {
    if (sameSenior(before.get(id), after.get(id))) continue;
    if (before.has(id)) b.push(before.get(id)!);
    if (after.has(id)) a.push(after.get(id)!);
  }
  return { before: b, after: a, changed: ids.size ? [...ids].filter((id) => !sameSenior(before.get(id), after.get(id))).length : 0 };
}

/** ทำงานที่เปลี่ยนคู่ แล้วบันทึกประวัติ (บันทึกไม่สำเร็จไม่ทำให้งานหลักล้ม) */
export async function trackMatchChange<T>(
  eventKey: string,
  meta: { action: MatchLogAction; actor?: string | null; summary?: string },
  fn: () => Promise<T>
): Promise<T> {
  await ensureMatchLogTable();
  const before = await snapshotPairs(eventKey);
  const result = await fn();
  try {
    const after = await snapshotPairs(eventKey);
    const d = diffPairs(before, after);
    if (d.changed > 0) {
      await getSql()`
        insert into event_match_log (event_key, action, actor, summary, before, after)
        values (${eventKey}, ${meta.action}, ${meta.actor ?? null}, ${meta.summary ?? null},
                ${JSON.stringify(d.before)}::jsonb, ${JSON.stringify(d.after)}::jsonb)
      `;
    }
  } catch (err) {
    console.error('[matchLog] record failed', err);
  }
  return result;
}

export type MatchLogEntry = {
  id: number;
  action: MatchLogAction;
  actor: string | null;
  summary: string | null;
  changed: number;
  createdAt: string;
  undoneAt: string | null;
  undoneBy: string | null;
};

export async function listMatchLog(eventKey: string, limit = 30): Promise<MatchLogEntry[]> {
  await ensureMatchLogTable();
  const rows = (await getSql()`
    select id, action, actor, summary, created_at, undone_at, undone_by,
           greatest(jsonb_array_length(before), jsonb_array_length(after)) as changed
    from event_match_log where event_key = ${eventKey}
    order by id desc limit ${Math.min(100, Math.max(1, limit))}
  `) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: Number(r.id),
    action: String(r.action) as MatchLogAction,
    actor: r.actor ? String(r.actor) : null,
    summary: r.summary ? String(r.summary) : null,
    changed: Number(r.changed) || 0,
    createdAt: new Date(r.created_at as string).toISOString(),
    undoneAt: r.undone_at ? new Date(r.undone_at as string).toISOString() : null,
    undoneBy: r.undone_by ? String(r.undone_by) : null,
  }));
}

/** เขียนสภาพคู่ของน้องกลุ่มหนึ่งให้เป็นตาม target (ไม่มีใน target = ลบคู่) */
async function applyPairs(eventKey: string, juniorIds: number[], target: PairSnapshot[]) {
  const sql = getSql();
  const keep = new Set(target.map((t) => t.junior_app_id));
  const drop = juniorIds.filter((id) => !keep.has(id));
  const stmts = [];
  if (drop.length) stmts.push(sql`delete from event_matches where event_key = ${eventKey} and junior_app_id = any(${drop}::bigint[])`);
  if (target.length) {
    stmts.push(
      sql.query(
        `insert into event_matches (event_key, junior_app_id, senior_app_id, strategy, batch_id, published, reveal_name_at, found_at)
         select $1, t.j, t.s, t.strategy, t.batch, t.pub, t.rev, t.found
         from unnest($2::bigint[], $3::bigint[], $4::text[], $5::text[], $6::boolean[], $7::timestamptz[], $8::timestamptz[])
           as t(j, s, strategy, batch, pub, rev, found)
         on conflict (event_key, junior_app_id) do update
           set senior_app_id = excluded.senior_app_id, strategy = excluded.strategy, batch_id = excluded.batch_id,
               published = excluded.published, reveal_name_at = excluded.reveal_name_at, found_at = excluded.found_at`,
        [
          eventKey,
          target.map((t) => t.junior_app_id),
          target.map((t) => t.senior_app_id),
          target.map((t) => t.strategy),
          target.map((t) => t.batch_id),
          target.map((t) => t.published),
          target.map((t) => t.reveal_name_at),
          target.map((t) => t.found_at),
        ]
      )
    );
  }
  if (stmts.length) await sql.transaction(stmts);
}

/** ย้อนกลับรายการในประวัติ — ทำได้เมื่อคู่ที่เกี่ยวข้องยังเหมือนตอนหลังรายการนั้น */
export async function undoMatchChange(eventKey: string, logId: number, actor?: string | null) {
  await ensureMatchLogTable();
  const sql = getSql();
  const [log] = (await sql`
    select id, action, before, after, undone_at from event_match_log where id = ${logId} and event_key = ${eventKey}
  `) as Array<{ id: string; action: string; before: PairSnapshot[]; after: PairSnapshot[]; undone_at: string | null }>;
  if (!log) throw new Error('ไม่พบรายการนี้ในประวัติ');
  if (log.undone_at) throw new Error('รายการนี้ถูกย้อนกลับไปแล้ว');
  const juniorIds = Array.from(new Set([...log.before, ...log.after].map((p) => Number(p.junior_app_id))));
  const current = await snapshotPairs(eventKey);
  const expected = new Map(log.after.map((p) => [Number(p.junior_app_id), p]));
  const conflicts = juniorIds.filter((id) => !sameSenior(current.get(id), expected.get(id)));
  if (conflicts.length) {
    throw new Error(`คู่ของน้อง ${conflicts.length} คนถูกเปลี่ยนต่อหลังรายการนี้แล้ว — ย้อนกลับรายการที่ใหม่กว่าก่อน`);
  }
  // น้อง/พี่ที่ถูกยกเลิกการสมัครไปแล้ว ใส่คืนไม่ได้ (foreign key) — ข้ามคู่นั้น
  const ids = Array.from(new Set(log.before.flatMap((p) => [Number(p.junior_app_id), Number(p.senior_app_id)])));
  const alive = new Set(
    ids.length
      ? ((await sql`select id from signup_applications where id = any(${ids}::bigint[])`) as Array<{ id: string }>).map((r) => Number(r.id))
      : []
  );
  const target = log.before.filter((p) => alive.has(Number(p.junior_app_id)) && alive.has(Number(p.senior_app_id)));
  await trackMatchChange(eventKey, { action: 'undo', actor, summary: `ย้อนกลับรายการ #${log.id}` }, () => applyPairs(eventKey, juniorIds, target));
  await sql`update event_match_log set undone_at = now(), undone_by = ${actor ?? null} where id = ${logId}`;
  return { restored: target.length, skipped: log.before.length - target.length };
}

/** คืนคู่ตามรายการที่กำหนด (ใช้กู้คู่จากชีตรวมฉบับเก่า) — บันทึกเป็นประวัติ "restore" ย้อนกลับได้ */
export async function restorePairSeniors(
  eventKey: string,
  moves: Array<{ juniorAppId: number; seniorAppId: number }>,
  actor: string | null,
  summary: string
) {
  return trackMatchChange(eventKey, { action: 'restore', actor, summary }, async () => {
    if (!moves.length) return 0;
    await getSql().query(
      `update event_matches m set senior_app_id = t.s, found_at = null
       from unnest($1::bigint[], $2::bigint[]) as t(j, s)
       where m.event_key = $3 and m.junior_app_id = t.j`,
      [moves.map((m) => m.juniorAppId), moves.map((m) => m.seniorAppId), eventKey]
    );
    return moves.length;
  });
}
