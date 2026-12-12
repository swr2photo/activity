import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseVenueQr, venueQrMatches } from './venueQr.ts';

test('parseVenueQr reads short links and register links with a time token', () => {
  assert.deepEqual(parseVenueQr('https://event.psuscc.club/r/welcome69?dt=abc.123'), { code: 'WELCOME69', dt: 'abc.123' });
  assert.deepEqual(parseVenueQr('https://event.psuscc.club/register?activity=act01&dt=xyz'), { code: 'ACT01', dt: 'xyz' });
  assert.equal(parseVenueQr('https://event.psuscc.club/r/welcome69'), null); // โปสเตอร์ไม่มีรหัสเวลา
  assert.equal(parseVenueQr('https://event.psuscc.club/card/1.abc?dt=1'), null);
  assert.equal(parseVenueQr('not a url'), null);
  assert.equal(parseVenueQr('javascript:alert(1)'), null);
});

test('venueQrMatches compares activity code and custom short code', () => {
  const act = { activityCode: 'SCI-2569-01', customCode: 'welcome69' };
  assert.equal(venueQrMatches({ code: 'WELCOME69', dt: 'x' }, act), true);
  assert.equal(venueQrMatches({ code: 'SCI-2569-01', dt: 'x' }, act), true);
  assert.equal(venueQrMatches({ code: 'OTHER', dt: 'x' }, act), false);
});

test('parseVenueQr keeps the sub-activity id of a sub-activity QR', () => {
  assert.deepEqual(parseVenueQr('https://event.psuscc.club/r/welcome69?dt=abc.123&s=sess_1'), { code: 'WELCOME69', dt: 'abc.123', s: 'sess_1' });
  assert.deepEqual(parseVenueQr('https://event.psuscc.club/r/welcome69?dt=abc.123&s=%3Cx%3E'), { code: 'WELCOME69', dt: 'abc.123', s: 'x' });
});
