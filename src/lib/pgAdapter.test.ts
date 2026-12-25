import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { buildParameterizedQuery, createPgSql, isNeonUrl, pgSslFromUrl } from './pgAdapter.ts';

describe('pgAdapter pure helpers', () => {
  test('isNeonUrl identifies *.neon.tech only', () => {
    assert.equal(isNeonUrl('postgres://u:p@ep-cool-sun-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require'), true);
    assert.equal(isNeonUrl('postgresql://u:p@neon.tech/db'), true);
    assert.equal(isNeonUrl('postgres://web_abc:pw@db:5432/web_abc?sslmode=disable'), false);
    assert.equal(isNeonUrl('postgres://u:p@127.0.0.1:5432/app'), false);
    assert.equal(isNeonUrl('postgres://u:p@not-neon.tech/app'), false);
    assert.equal(isNeonUrl('not a url'), false);
  });

  test('pgSslFromUrl maps sslmode accurately', () => {
    assert.equal(pgSslFromUrl('postgres://u:p@db:5432/app?sslmode=disable'), false);
    assert.equal(pgSslFromUrl('postgres://u:p@db:5432/app'), false);
    assert.deepEqual(pgSslFromUrl('postgres://u:p@host:5432/app?sslmode=no-verify'), { rejectUnauthorized: false });
    assert.deepEqual(pgSslFromUrl('postgres://u:p@host:5432/app?sslmode=require'), { rejectUnauthorized: true });
    assert.deepEqual(pgSslFromUrl('postgres://u:p@host:5432/app?sslmode=verify-full'), { rejectUnauthorized: true });
  });

  test('buildParameterizedQuery converts template and supports unsafe', () => {
    const sql = createPgSql('postgres://u:p@db:5432/app?sslmode=disable', {
      pool: { query: async () => ({ rows: [] }), connect: async () => ({} as never), end: async () => {} } as never,
    });
    const fakeTag = (s: TemplateStringsArray, ...v: unknown[]) => buildParameterizedQuery(s, v);
    const built = fakeTag`select * from ${sql.unsafe('events')} where id = ${42} and title = ${'รับน้อง'}`;
    assert.equal(built.text, 'select * from events where id = $1 and title = $2');
    assert.deepEqual(built.values, [42, 'รับน้อง']);
  });
});

describe('pgAdapter lazy execution & retry policy (mock pool)', () => {
  test('queries are lazy until awaited or passed to transaction()', async () => {
    let calls = 0;
    const txQueries: string[] = [];
    const mockPool = {
      query: async () => {
        calls++;
        return { rows: [{ ok: 1 }], command: 'SELECT', rowCount: 1, fields: [] };
      },
      connect: async () => ({
        query: async (arg: string | { text: string; values?: unknown[] }) => {
          const text = typeof arg === 'string' ? arg : arg.text;
          txQueries.push(text);
          return { rows: [{ ok: text }], command: 'SELECT', rowCount: 1, fields: [] };
        },
        release: () => {},
      }),
      end: async () => {},
    };
    const sql = createPgSql('postgres://u:p@db:5432/app?sslmode=disable', { pool: mockPool as never, retries: 2, baseDelayMs: 1, log: () => {} });

    const q1 = sql`delete from t where id = ${1}`;
    const q2 = sql.query('insert into t values ($1) returning *', [2]);
    assert.equal(calls, 0, 'lazy query must NOT execute before await or transaction()');

    const res = await sql.transaction([q1, q2]);
    assert.equal(calls, 0, 'transaction must run on checked-out client, not pool.query');
    assert.equal(res.length, 2);
    assert.deepEqual(txQueries, ['BEGIN', 'delete from t where id = $1', 'insert into t values ($1) returning *', 'COMMIT']);

    const single = sql`select 1`;
    assert.equal(calls, 0);
    const [r1, r2] = await Promise.all([single, single]);
    assert.equal(calls, 1);
    assert.deepEqual(r1, [{ ok: 1 }]);
    assert.deepEqual(r2, [{ ok: 1 }]);
  });

  test('retry policy: retries reads on ECONNRESET/57P01, retries writes ONLY on pre-send ECONNREFUSED', async () => {
    let attempts = 0;
    let errCode = 'ECONNRESET';
    const mockPool = {
      query: async () => {
        attempts++;
        if (attempts < 3) throw Object.assign(new Error(errCode), { code: errCode });
        return { rows: [{ n: attempts }], command: 'SELECT', rowCount: 1, fields: [] };
      },
      connect: async () => ({} as never),
      end: async () => {},
    };
    const sql = createPgSql('postgres://u:p@db:5432/app?sslmode=disable', { pool: mockPool as never, retries: 2, baseDelayMs: 1, log: () => {} });

    attempts = 0;
    errCode = 'ECONNRESET';
    const rows = await sql`select 1`;
    assert.deepEqual(rows, [{ n: 3 }]);

    attempts = 0;
    errCode = '57P01';
    const rows2 = await sql`select 1`;
    assert.deepEqual(rows2, [{ n: 3 }]);

    attempts = 0;
    errCode = 'ECONNRESET';
    await assert.rejects(sql`insert into t values (${1})`, { code: 'ECONNRESET' });
    assert.equal(attempts, 1);

    attempts = 0;
    errCode = 'ECONNREFUSED';
    const rows3 = await sql`insert into t values (${1}) returning 1`;
    assert.deepEqual(rows3, [{ n: 3 }]);

    attempts = 0;
    errCode = '23505';
    await assert.rejects(sql`insert into t values (${1})`, { code: '23505' });
    assert.equal(attempts, 1);
  });
});

const pgUrl = process.env.ACTIVITY_TEST_PG_URL;
describe('pgAdapter against real PostgreSQL 18.7', { skip: pgUrl ? false : 'ACTIVITY_TEST_PG_URL not set' }, () => {
  test('tagged template, sql.query arrays/unnest, jsonb without double-encoding, transactions, rollback, error codes, and latency', async () => {
    const sql = createPgSql(pgUrl!, { max: 5, retries: 2, baseDelayMs: 5, log: () => {} });
    try {
      await sql`
        create table test_events (
          id bigserial primary key,
          event_key text unique not null,
          meta jsonb not null default '{}'::jsonb,
          tags text[] not null default '{}',
          score int not null check (score >= 0)
        )
      `;

      const payload = { title: 'รับน้อง 69', nested: { open: true, count: 3 } };
      const [inserted] = (await sql`
        insert into test_events (event_key, meta, tags, score)
        values (${'rubnong-69'}, ${JSON.stringify(payload)}::jsonb, ${['cs', 'year1']}, ${10})
        returning id, event_key, meta, tags, score
      `) as Array<{ id: string; event_key: string; meta: unknown; tags: string[]; score: number }>;
      assert.equal(typeof inserted.id, 'string');
      assert.deepEqual(inserted.meta, payload);
      assert.deepEqual(inserted.tags, ['cs', 'year1']);
      assert.equal(inserted.score, 10);

      const batch = (await sql.query(
        `insert into test_events (event_key, meta, score)
         select t.k, t.m::jsonb, t.s
         from unnest($1::text[], $2::text[], $3::int[]) as t(k, m, s)
         returning event_key, score`,
        [['ev-a', 'ev-b'], ['{"n":1}', '{"n":2}'], [20, 30]]
      )) as Array<{ event_key: string; score: number }>;
      assert.deepEqual(batch, [
        { event_key: 'ev-a', score: 20 },
        { event_key: 'ev-b', score: 30 },
      ]);

      const [, updatedRows] = await sql.transaction([
        sql`delete from test_events where event_key = ${'ev-a'}`,
        sql`update test_events set score = score + ${5} where event_key = ${'ev-b'} returning event_key, score`,
      ]);
      assert.deepEqual(updatedRows, [{ event_key: 'ev-b', score: 35 }]);

      const [countRes] = await sql.transaction((tx) => [tx`select count(*)::int as c from test_events`]);
      assert.deepEqual(countRes, [{ c: 2 }]);

      await assert.rejects(
        sql.transaction([
          sql`insert into test_events (event_key, score) values (${'should-rollback'}, ${1})`,
          sql`insert into test_events (event_key, score) values (${'rubnong-69'}, ${1})`,
        ]),
        (err: { code?: string }) => err.code === '23505'
      );
      const afterRollback = await sql`select event_key from test_events where event_key = ${'should-rollback'}`;
      assert.equal(afterRollback.length, 0);

      await assert.rejects(
        sql`insert into test_events (event_key, score) values (${'neg'}, ${-5})`,
        (err: { code?: string }) => err.code === '23514'
      );

      const chained = await sql`select 1 + 1 as two`.then((rows) => (rows[0] as { two: number }).two);
      assert.equal(chained, 2);
    } finally {
      await sql.end();
    }
  });
});
