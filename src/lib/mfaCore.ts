import crypto from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // ตัด O/0/I/1/L กันสับสน

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (let i = 0; i < buf.length; i++) {
    value = (value << 8) | buf[i];
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateBase32Secret(byteLength = 20): string {
  return base32Encode(crypto.randomBytes(byteLength));
}

export function buildOtpAuthUri(params: {
  issuer: string;
  accountName: string;
  secret: string;
  periodSec?: number;
  digits?: number;
}): string {
  const issuer = params.issuer.trim() || 'PSU SCC Event';
  const account = params.accountName.trim() || 'user';
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  const qs = new URLSearchParams({
    secret: params.secret.toUpperCase().replace(/[^A-Z2-7]/g, ''),
    issuer,
    algorithm: 'SHA1',
    digits: String(params.digits ?? 6),
    period: String(params.periodSec ?? 30),
  });
  return `otpauth://totp/${label}?${qs.toString()}`;
}

export function generateTotp(
  secretBase32: string,
  nowMs = Date.now(),
  periodSec = 30,
  digits = 6
): string {
  const key = base32Decode(secretBase32);
  const counter = Math.floor(nowMs / 1000 / periodSec);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  const mod = 10 ** digits;
  return String(binary % mod).padStart(digits, '0');
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

export function verifyTotp(
  secretBase32: string,
  rawCode: string,
  opts: { nowMs?: number; windowSteps?: number; periodSec?: number; digits?: number } = {}
): boolean {
  const digits = opts.digits ?? 6;
  const code = String(rawCode || '').replace(/\s|-/g, '');
  if (!new RegExp(`^\\d{${digits}}$`).test(code)) return false;

  const nowMs = opts.nowMs ?? Date.now();
  const windowSteps = opts.windowSteps ?? 1;
  const periodSec = opts.periodSec ?? 30;

  let ok = false;
  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const expected = generateTotp(secretBase32, nowMs + delta * periodSec * 1000, periodSec, digits);
    if (timingSafeEqualStr(code, expected)) {
      ok = true;
    }
  }
  return ok;
}

/* ==================== AES-256-GCM Secret Encryption ==================== */

function deriveAesKey(masterSecret: string): Buffer {
  return crypto.createHash('sha256').update(`scc-mfa-aes:${masterSecret}`).digest();
}

export function encryptMfaSecret(plaintext: string, masterSecret: string): string {
  const key = deriveAesKey(masterSecret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${ct.toString('base64url')}`;
}

export function decryptMfaSecret(encoded: string, masterSecret: string): string {
  const parts = String(encoded || '').split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Invalid encrypted MFA secret format');
  }
  const [, ivB64, tagB64, ctB64] = parts;
  const key = deriveAesKey(masterSecret);
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(ivB64, 'base64url')
  );
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  const pt = Buffer.concat([
    decipher.update(Buffer.from(ctB64, 'base64url')),
    decipher.final(),
  ]);
  return pt.toString('utf8');
}

/* ==================== Email OTP ==================== */

export function generateEmailOtp(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

export function hashOtpCode(uid: string, code: string, masterSecret: string): string {
  const clean = String(code || '').replace(/\s|-/g, '');
  return crypto
    .createHmac('sha256', `scc-mfa-otp:${masterSecret}`)
    .update(`${uid}:${clean}`)
    .digest('hex');
}

export function verifyOtpHash(
  uid: string,
  code: string,
  expectedHash: string,
  masterSecret: string
): boolean {
  const clean = String(code || '').replace(/\s|-/g, '');
  if (!/^\d{6}$/.test(clean) || !expectedHash) return false;
  const actual = hashOtpCode(uid, clean, masterSecret);
  return timingSafeEqualStr(actual, expectedHash);
}

/* ==================== Recovery Backup Codes ==================== */

export function generateRecoveryCodes(count = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    let raw = '';
    for (let j = 0; j < 8; j++) {
      raw += RECOVERY_ALPHABET[crypto.randomInt(0, RECOVERY_ALPHABET.length)];
    }
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4)}`);
  }
  return codes;
}

export function normalizeRecoveryCode(input: string): string {
  return String(input || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

export function hashRecoveryCode(uid: string, code: string, masterSecret: string): string {
  const norm = normalizeRecoveryCode(code);
  return crypto
    .createHmac('sha256', `scc-mfa-rec:${masterSecret}`)
    .update(`${uid}:${norm}`)
    .digest('hex');
}

export function consumeRecoveryCode(
  uid: string,
  inputCode: string,
  storedHashes: string[],
  masterSecret: string
): { matched: boolean; remainingHashes: string[] } {
  const norm = normalizeRecoveryCode(inputCode);
  if (norm.length < 6 || !Array.isArray(storedHashes) || storedHashes.length === 0) {
    return { matched: false, remainingHashes: storedHashes || [] };
  }
  const target = hashRecoveryCode(uid, norm, masterSecret);
  let matchedIdx = -1;
  for (let i = 0; i < storedHashes.length; i++) {
    if (timingSafeEqualStr(storedHashes[i], target)) {
      matchedIdx = i;
    }
  }
  if (matchedIdx === -1) {
    return { matched: false, remainingHashes: storedHashes };
  }
  return {
    matched: true,
    remainingHashes: storedHashes.filter((_, idx) => idx !== matchedIdx),
  };
}

/* ==================== Signed 2FA Session Cookie & Trusted Device ==================== */

export function signMfaSessionToken(
  params: { uid: string; authTime: number; ttlSec?: number; nowMs?: number },
  masterSecret: string
): string {
  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  const exp = nowSec + (params.ttlSec ?? 12 * 60 * 60);
  const payload = Buffer.from(
    JSON.stringify({ uid: params.uid, authTime: Number(params.authTime || 0), exp }),
    'utf8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', `scc-mfa-sess:${masterSecret}`)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyMfaSessionToken(
  token: string | undefined | null,
  expected: { uid: string; authTime: number; nowMs?: number },
  masterSecret: string
): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', `scc-mfa-sess:${masterSecret}`)
    .update(payload)
    .digest('base64url');
  if (!timingSafeEqualStr(sig, expectedSig)) return false;

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid?: string;
      authTime?: number;
      exp?: number;
    };
    const nowSec = Math.floor((expected.nowMs ?? Date.now()) / 1000);
    if (parsed.uid !== expected.uid) return false;
    if (Number(parsed.authTime || 0) !== Number(expected.authTime || 0)) return false;
    if (!parsed.exp || parsed.exp <= nowSec) return false;
    return true;
  } catch {
    return false;
  }
}

export function generateTrustedDeviceToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashTrustedDeviceToken(token: string, masterSecret: string): string {
  return crypto
    .createHmac('sha256', `scc-mfa-dev:${masterSecret}`)
    .update(token)
    .digest('hex');
}

/* ==================== Prompt Eligibility ==================== */

export function computeShouldPrompt2FA(input: {
  enabled: boolean;
  promptDismissed: boolean;
  promptSnoozedUntil?: string | Date | null;
  nowMs?: number;
}): boolean {
  if (input.enabled) return false;
  if (input.promptDismissed) return false;
  const nowMs = input.nowMs ?? Date.now();
  if (input.promptSnoozedUntil) {
    const snoozeMs =
      input.promptSnoozedUntil instanceof Date
        ? input.promptSnoozedUntil.getTime()
        : Date.parse(String(input.promptSnoozedUntil));
    if (Number.isFinite(snoozeMs) && snoozeMs > nowMs) return false;
  }
  return true;
}
