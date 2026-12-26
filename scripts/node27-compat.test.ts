/* eslint-disable no-prototype-builtins -- ทดสอบการเรียก headers.hasOwnProperty(...) ตรง ๆ ตามที่ Next.js 16 ใช้งาน */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { ensureHeadersHasOwnProperty } = require('./node27-compat.cjs');

test('ensureHeadersHasOwnProperty adds non-enumerable hasOwnProperty while preserving null prototype', () => {
  const headers = Object.create(null);
  headers['x-prerender-revalidate'] = '1';

  ensureHeadersHasOwnProperty(headers);

  assert.equal(Object.getPrototypeOf(headers), null);
  assert.equal(typeof headers.hasOwnProperty, 'function');
  assert.equal(headers.hasOwnProperty('x-prerender-revalidate'), true);
  assert.equal(headers.hasOwnProperty('x-missing'), false);
  assert.deepEqual(Object.keys(headers), ['x-prerender-revalidate']);
});

test('ensureHeadersHasOwnProperty safely replaces a hostile string hasOwnProperty header', () => {
  const headers = Object.create(null);
  headers.hasOwnProperty = 'spoofed';
  headers.host = 'event.psuscc.club';

  ensureHeadersHasOwnProperty(headers);

  assert.equal(Object.getPrototypeOf(headers), null);
  assert.equal(headers.hasOwnProperty('host'), true);
  assert.deepEqual(Object.keys(headers), ['host']);
});

test('patched http.Server guarantees req.headers.hasOwnProperty works on real HTTP requests', async () => {
  const server = http.createServer((req, res) => {
    const ok = typeof req.headers.hasOwnProperty === 'function' && req.headers.hasOwnProperty('host');
    const keys = Object.keys(req.headers);
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ ok, hasEnumLeak: keys.includes('hasOwnProperty') }));
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const r = await fetch(`http://127.0.0.1:${addr.port}/`);
    const body = (await r.json()) as { ok: boolean; hasEnumLeak: boolean };
    assert.equal(body.ok, true);
    assert.equal(body.hasEnumLeak, false);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
