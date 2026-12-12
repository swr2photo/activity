import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveScanTarget } from './scanTarget.ts';

const O = 'https://event.psuscc.club';

test('venue QR keeps time token and sub-activity', () => {
  assert.deepEqual(resolveScanTarget('https://event.psuscc.club/r/act01?dt=abc12345&s=s1', O), { href: `${O}/r/ACT01?dt=abc12345&s=s1` });
});

test('own-site links open, other sites are refused', () => {
  assert.deepEqual(resolveScanTarget('https://event.psuscc.club/signup/rubnong-69', O), { href: `${O}/signup/rubnong-69` });
  assert.deepEqual(resolveScanTarget('http://localhost:3000/card/12.abc', 'http://localhost:3000'), { href: 'http://localhost:3000/card/12.abc' });
  assert.ok('error' in resolveScanTarget('https://evil.example/r/ACT01', O));
  assert.ok('error' in resolveScanTarget('https://event.psuscc.club/admin', O));
  assert.ok('error' in resolveScanTarget('javascript:alert(1)', O));
});

test('plain activity codes go to the short link', () => {
  assert.deepEqual(resolveScanTarget('welcome69', O), { href: `${O}/r/WELCOME69` });
  assert.ok('error' in resolveScanTarget('hello world', O));
});
