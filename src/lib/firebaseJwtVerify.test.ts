import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  decodeFirestoreRestFields,
  verifyFirebaseJwtWithCerts,
} from './firebaseJwtVerify.ts';

function createTestKeyPair() {
  return crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
}

function signTestJwt(
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
  privateKeyPem: string
): string {
  const h = Buffer.from(JSON.stringify(header)).toString('base64url');
  const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${h}.${p}`);
  signer.end();
  const sig = signer.sign(privateKeyPem).toString('base64url');
  return `${h}.${p}.${sig}`;
}

test('verifyFirebaseJwtWithCerts verifies valid RS256 Firebase token and extracts claims', () => {
  const { publicKey, privateKey } = createTestKeyPair();
  const nowSec = 1_796_733_000;
  const tok = signTestJwt(
    { alg: 'RS256', kid: 'kid-1', typ: 'JWT' },
    {
      aud: 'webapp-78231',
      iss: 'https://securetoken.google.com/webapp-78231',
      sub: 'uid-abc-123',
      iat: nowSec - 30,
      exp: nowSec + 3600,
      auth_time: nowSec - 30,
      email: '6610210001@psu.ac.th',
      email_verified: true,
      firebase: { sign_in_provider: 'microsoft.com' },
      role: 'super_admin',
      isActive: true,
    },
    privateKey
  );

  const decoded = verifyFirebaseJwtWithCerts(
    tok,
    { 'kid-1': publicKey },
    { projectId: 'webapp-78231', nowMs: nowSec * 1000 }
  );
  assert.equal(decoded.uid, 'uid-abc-123');
  assert.equal(decoded.email, '6610210001@psu.ac.th');
  assert.equal(decoded.role, 'super_admin');
});

test('verifyFirebaseJwtWithCerts rejects tampered, expired, wrong-aud, or unknown-kid tokens', () => {
  const { publicKey, privateKey } = createTestKeyPair();
  const other = createTestKeyPair();
  const nowSec = 1_796_733_000;
  const basePayload = {
    aud: 'webapp-78231',
    iss: 'https://securetoken.google.com/webapp-78231',
    sub: 'uid-1',
    iat: nowSec - 30,
    exp: nowSec + 3600,
    auth_time: nowSec - 30,
  };

  // Tampered signature (signed with wrong private key)
  const wrongSig = signTestJwt({ alg: 'RS256', kid: 'kid-1' }, basePayload, other.privateKey);
  assert.throws(() =>
    verifyFirebaseJwtWithCerts(wrongSig, { 'kid-1': publicKey }, { projectId: 'webapp-78231', nowMs: nowSec * 1000 })
  );

  // Expired
  const expired = signTestJwt(
    { alg: 'RS256', kid: 'kid-1' },
    { ...basePayload, exp: nowSec - 120 },
    privateKey
  );
  assert.throws(() =>
    verifyFirebaseJwtWithCerts(expired, { 'kid-1': publicKey }, { projectId: 'webapp-78231', nowMs: nowSec * 1000 })
  );

  // Wrong audience
  const wrongAud = signTestJwt(
    { alg: 'RS256', kid: 'kid-1' },
    { ...basePayload, aud: 'other-project' },
    privateKey
  );
  assert.throws(() =>
    verifyFirebaseJwtWithCerts(wrongAud, { 'kid-1': publicKey }, { projectId: 'webapp-78231', nowMs: nowSec * 1000 })
  );

  // Unknown kid throws UNKNOWN_KID for refresh trigger
  const unknownKid = signTestJwt({ alg: 'RS256', kid: 'kid-999' }, basePayload, privateKey);
  assert.throws(
    () => verifyFirebaseJwtWithCerts(unknownKid, { 'kid-1': publicKey }, { projectId: 'webapp-78231', nowMs: nowSec * 1000 }),
    /UNKNOWN_KID/
  );
});

test('decodeFirestoreRestFields decodes nested Firestore REST documents', () => {
  const decoded = decodeFirestoreRestFields({
    role: { stringValue: 'super_admin' },
    department: { stringValue: 'all' },
    isActive: { booleanValue: true },
    permissions: {
      arrayValue: {
        values: [{ stringValue: 'manage_activities' }, { stringValue: 'system_settings' }],
      },
    },
  });
  assert.deepEqual(decoded, {
    role: 'super_admin',
    department: 'all',
    isActive: true,
    permissions: ['manage_activities', 'system_settings'],
  });
});
