import test from 'node:test';
import assert from 'node:assert/strict';
import {
  base32Decode,
  base32Encode,
  buildOtpAuthUri,
  computeShouldPrompt2FA,
  consumeRecoveryCode,
  decryptMfaSecret,
  encryptMfaSecret,
  generateBase32Secret,
  generateEmailOtp,
  generateRecoveryCodes,
  generateTotp,
  hashOtpCode,
  hashRecoveryCode,
  signMfaSessionToken,
  verifyMfaSessionToken,
  verifyOtpHash,
  verifyTotp,
} from './mfaCore.ts';

test('Base32 encode/decode round-trips cleanly', () => {
  const input = Buffer.from('12345678901234567890', 'ascii');
  const b32 = base32Encode(input);
  assert.equal(b32, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.deepEqual(base32Decode(b32.toLowerCase()), input);
});

test('RFC 6238 TOTP test vector (SHA1, 6 digits) matches standard', () => {
  // Secret = "12345678901234567890" → Base32 GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ
  // At t = 59s, RFC 6238 SHA1 8-digit = 94287082 → 6-digit = 287082
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  const code = generateTotp(secret, 59_000, 30, 6);
  assert.equal(code, '287082');
  assert.equal(verifyTotp(secret, '287082', { nowMs: 59_000 }), true);
  // Within ±1 step window (t = 89s is counter 2 vs counter 1 at 59s)
  assert.equal(verifyTotp(secret, '287082', { nowMs: 89_000, windowSteps: 1 }), true);
  // Outside window (t = 120s is counter 4)
  assert.equal(verifyTotp(secret, '287082', { nowMs: 120_000, windowSteps: 1 }), false);
  assert.equal(verifyTotp(secret, '000000', { nowMs: 59_000 }), false);
});

test('buildOtpAuthUri produces valid otpauth URI', () => {
  const secret = generateBase32Secret();
  const uri = buildOtpAuthUri({
    issuer: 'PSU SCC Event',
    accountName: '6610210001@psu.ac.th',
    secret,
  });
  assert.ok(uri.startsWith('otpauth://totp/PSU%20SCC%20Event:6610210001%40psu.ac.th?'));
  assert.ok(uri.includes(`secret=${secret}`));
});

test('AES-256-GCM encrypt/decrypt secret round-trips and fails with wrong key', () => {
  const secret = generateBase32Secret();
  const enc = encryptMfaSecret(secret, 'master-key-alpha');
  assert.ok(enc.startsWith('v1:'));
  assert.equal(decryptMfaSecret(enc, 'master-key-alpha'), secret);
  assert.throws(() => decryptMfaSecret(enc, 'wrong-key'));
});

test('Email OTP generation & hash verification', () => {
  const code = generateEmailOtp();
  assert.match(code, /^\d{6}$/);
  const hash = hashOtpCode('uid-1', code, 'master-key');
  assert.equal(verifyOtpHash('uid-1', code, hash, 'master-key'), true);
  assert.equal(verifyOtpHash('uid-2', code, hash, 'master-key'), false);
  assert.equal(verifyOtpHash('uid-1', '999999', hash, 'master-key'), code === '999999');
});

test('Recovery codes consume once and cannot be reused', () => {
  const codes = generateRecoveryCodes(8);
  assert.equal(codes.length, 8);
  const hashes = codes.map((c) => hashRecoveryCode('uid-9', c, 'master'));
  const first = consumeRecoveryCode('uid-9', codes[2].toLowerCase().replace('-', ''), hashes, 'master');
  assert.equal(first.matched, true);
  assert.equal(first.remainingHashes.length, 7);

  const reuse = consumeRecoveryCode('uid-9', codes[2], first.remainingHashes, 'master');
  assert.equal(reuse.matched, false);
  assert.equal(reuse.remainingHashes.length, 7);
});

test('Signed 2FA session token binds to uid, authTime, and expiry', () => {
  const now = 1_700_000_000_000;
  const tok = signMfaSessionToken({ uid: 'u1', authTime: 1700000000, ttlSec: 600, nowMs: now }, 'secret');
  assert.equal(verifyMfaSessionToken(tok, { uid: 'u1', authTime: 1700000000, nowMs: now + 100_000 }, 'secret'), true);
  assert.equal(verifyMfaSessionToken(tok, { uid: 'u1', authTime: 1700000099, nowMs: now + 100_000 }, 'secret'), false);
  assert.equal(verifyMfaSessionToken(tok, { uid: 'u2', authTime: 1700000000, nowMs: now + 100_000 }, 'secret'), false);
  assert.equal(verifyMfaSessionToken(tok, { uid: 'u1', authTime: 1700000000, nowMs: now + 700_000 }, 'secret'), false);
});

test('computeShouldPrompt2FA honors enabled, dismissed, and snooze window', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');
  assert.equal(computeShouldPrompt2FA({ enabled: false, promptDismissed: false, nowMs: now }), true);
  assert.equal(computeShouldPrompt2FA({ enabled: true, promptDismissed: false, nowMs: now }), false);
  assert.equal(computeShouldPrompt2FA({ enabled: false, promptDismissed: true, nowMs: now }), false);
  assert.equal(
    computeShouldPrompt2FA({
      enabled: false,
      promptDismissed: false,
      promptSnoozedUntil: '2026-12-15T12:00:00Z',
      nowMs: now,
    }),
    false
  );
  assert.equal(
    computeShouldPrompt2FA({
      enabled: false,
      promptDismissed: false,
      promptSnoozedUntil: '2026-12-07T12:00:00Z',
      nowMs: now,
    }),
    true
  );
});
