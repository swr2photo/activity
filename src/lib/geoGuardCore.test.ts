import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assessGeo, DEFAULT_GEO_GUARD, fuseSamples, normalizeGeoGuard, sanitizeSamples, type GeoSample } from './geoGuardCore.ts';

const target = { lat: 7.0069348, lng: 100.4977561, radius: 100 };
const now = 1_800_000_000_000;
// ค่าจริงจากโทรศัพท์: มีทศนิยมยาว ขยับเล็กน้อย ความแม่นยำต่างกัน
const real = (dt: number, dLat = 0, acc = 12): GeoSample => ({ lat: 7.00701234 + dLat, lng: 100.49781937 + dLat, acc, t: now - dt });
const base = { target, config: DEFAULT_GEO_GUARD, challengeIssuedAt: now - 20_000, serverNow: now, clientNow: now, clientTz: 'Asia/Bangkok' };

test('genuine multi-sample fix near the venue passes cleanly', () => {
  const r = assessGeo({ ...base, samples: [real(6000, 0.00002, 35), real(4000, -0.00001, 14), real(2000, 0.000005, 9)] });
  assert.equal(r.verdict, 'ok');
  assert.ok(r.distance! < 30);
  assert.equal(r.fused!.acc, 9);
});

test('fuseSamples ignores the inaccurate first fix', () => {
  const f = fuseSamples([
    { lat: 7.1, lng: 100.6, acc: 900, t: 1 },
    { lat: 7.00701, lng: 100.49782, acc: 10, t: 2 },
    { lat: 7.00702, lng: 100.49781, acc: 12, t: 3 },
  ])!;
  assert.ok(Math.abs(f.lat - 7.007015) < 0.00001);
  assert.equal(f.acc, 10);
});

test('replayed coordinates from before the challenge are blocked as stale', () => {
  const r = assessGeo({ ...base, samples: [real(600_000), real(598_000)] });
  assert.equal(r.verdict, 'block');
  assert.equal(r.code, 'LOCATION_STALE');
});

test('missing challenge is blocked, but clock skew on the phone is tolerated', () => {
  assert.equal(assessGeo({ ...base, challengeIssuedAt: null, samples: [real(1000)] }).code, 'LOCATION_STALE');
  // นาฬิกาเครื่องช้า 7 นาที แต่ค่าสดจริง
  const skew = 7 * 60_000;
  const r = assessGeo({ ...base, clientNow: now - skew, samples: [real(3000 + skew), real(1000 + skew)] });
  assert.equal(r.verdict, 'ok');
});

test('teleporting between samples is blocked as suspicious', () => {
  const r = assessGeo({ ...base, samples: [{ ...real(3000), lat: 13.7563, lng: 100.5018 }, real(1000)] });
  assert.equal(r.code, 'LOCATION_SUSPICIOUS');
  assert.ok(r.flags.some((f) => f.code === 'teleport'));
});

test('hand-typed perfect coordinates are flagged; strict mode blocks them', () => {
  const typed: GeoSample[] = [
    { lat: 7.0069, lng: 100.4978, acc: 0, t: now - 2000 },
    { lat: 7.0069, lng: 100.4978, acc: 0, t: now - 1000 },
  ];
  const std = assessGeo({ ...base, samples: typed });
  assert.equal(std.verdict, 'block'); // score 4 (acc_too_perfect + low_precision)
  const mild = assessGeo({ ...base, samples: [{ lat: 7.0069, lng: 100.4978, acc: 8, t: now - 1000 }] });
  assert.equal(mild.verdict, 'flag');
  const strict = assessGeo({ ...base, config: { ...DEFAULT_GEO_GUARD, level: 'strict' }, samples: [{ lat: 7.0069, lng: 100.4978, acc: 8, t: now - 1000 }] });
  assert.equal(strict.code, 'LOCATION_SUSPICIOUS');
});

test('one device checking in for another account is blocked', () => {
  const r = assessGeo({ ...base, deviceShared: true, samples: [real(2000), real(1000)] });
  assert.equal(r.code, 'LOCATION_SUSPICIOUS');
});

test('distance and accuracy rules still apply', () => {
  const far = assessGeo({ ...base, samples: [{ lat: 7.0105123, lng: 100.4977561, acc: 10, t: now - 1000 }] });
  assert.equal(far.code, 'OUT_OF_RANGE');
  const blurry = assessGeo({ ...base, samples: [{ ...real(1000), acc: 400 }] });
  assert.equal(blurry.code, 'ACCURACY_TOO_LOW');
  assert.equal(assessGeo({ ...base, samples: [] }).code, 'LOCATION_REQUIRED');
});

test('off level only checks distance', () => {
  const r = assessGeo({ ...base, config: { ...DEFAULT_GEO_GUARD, level: 'off' }, challengeIssuedAt: null, deviceShared: true, samples: [real(1000)] });
  assert.equal(r.verdict, 'ok');
});

test('sanitizeSamples drops junk and normalizeGeoGuard clamps', () => {
  const s = sanitizeSamples([{ lat: 'x' }, { lat: 7, lng: 100, acc: 5, t: 2 }, { lat: 95, lng: 1, acc: 1, t: 1 }, null]);
  assert.equal(s.length, 1);
  assert.deepEqual(normalizeGeoGuard({ level: 'bogus', maxAccuracyM: 5 }), { level: 'standard', qrFallback: true, maxAccuracyM: 20 });
});
