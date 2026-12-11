import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isReadOnlyBody, isReadOnlySql, makeRetryingFetch, shouldRetry } from './dbRetry.ts';

const netErr = (code: string) => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error(code), { code }) });

test('isReadOnlySql is conservative', () => {
  assert.equal(isReadOnlySql('select * from activities where id = $1'), true);
  assert.equal(isReadOnlySql('  -- note\n  WITH x AS (select 1) select * from x'), true);
  assert.equal(isReadOnlySql('(select 1) union (select 2)'), true);
  assert.equal(isReadOnlySql('insert into t values ($1)'), false);
  assert.equal(isReadOnlySql('with u as (update t set a = 1 returning *) select * from u'), false);
  assert.equal(isReadOnlySql("select nextval('seq')"), false);
  assert.equal(isReadOnlySql('explain analyze select 1'), false);
  assert.equal(isReadOnlySql('create table if not exists x (id int)'), false);
});

test('isReadOnlyBody reads single and batched requests', () => {
  assert.equal(isReadOnlyBody(JSON.stringify({ query: 'select 1', params: [] })), true);
  assert.equal(isReadOnlyBody(JSON.stringify({ queries: [{ query: 'select 1' }, { query: 'select 2' }] })), true);
  assert.equal(isReadOnlyBody(JSON.stringify({ queries: [{ query: 'select 1' }, { query: 'delete from t' }] })), false);
  assert.equal(isReadOnlyBody('not json'), false);
  assert.equal(isReadOnlyBody(undefined), false);
});

test('shouldRetry: writes only when the request never left', () => {
  assert.equal(shouldRetry({ error: netErr('ECONNREFUSED') }, false), 'retry');
  assert.equal(shouldRetry({ error: netErr('ECONNRESET') }, false), 'stop');
  assert.equal(shouldRetry({ error: netErr('ECONNRESET') }, true), 'retry');
  assert.equal(shouldRetry({ error: netErr('UND_ERR_SOCKET') }, true), 'retry');
  assert.equal(shouldRetry({ error: new Error('syntax error') }, true), 'stop');
  assert.equal(shouldRetry({ status: 503 }, true), 'retry');
  assert.equal(shouldRetry({ status: 503 }, false), 'stop');
  assert.equal(shouldRetry({ status: 400 }, true), 'stop');
});

test('makeRetryingFetch retries reads and gives up after the limit', async () => {
  let calls = 0;
  const flaky = (async () => {
    calls++;
    if (calls < 3) throw netErr('ECONNRESET');
    return new Response('ok', { status: 200 });
  }) as typeof fetch;
  const f = makeRetryingFetch(flaky, { retries: 2, baseDelayMs: 1, log: () => undefined });
  const res = await f('https://db', { method: 'POST', body: JSON.stringify({ query: 'select 1' }) });
  assert.equal(res.status, 200);
  assert.equal(calls, 3);

  calls = 0;
  await assert.rejects(f('https://db', { method: 'POST', body: JSON.stringify({ query: 'insert into t values (1)' }) }));
  assert.equal(calls, 1, 'a write that may have reached the server is not retried');

  let always = 0;
  const down = (async () => {
    always++;
    throw netErr('ECONNRESET');
  }) as typeof fetch;
  await assert.rejects(makeRetryingFetch(down, { retries: 2, baseDelayMs: 1, log: () => undefined })('https://db', { body: JSON.stringify({ query: 'select 1' }) }));
  assert.equal(always, 3, 'one try plus two retries');
});
