import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEnv } from 'node:util';
import { parseServiceAccount } from './firebaseAdmin.ts';

const SAMPLE_SA = {
  type: 'service_account',
  project_id: 'webapp-78231',
  client_email: 'firebase-adminsdk@webapp-78231.iam.gserviceaccount.com',
  private_key: '-----BEGIN PRIVATE KEY-----\nLINE1\nLINE2\n-----END PRIVATE KEY-----\n',
};

const COMPACT_JSON = JSON.stringify(SAMPLE_SA);

test('parseServiceAccount parses raw compact JSON', () => {
  const sa = parseServiceAccount(COMPACT_JSON);
  assert.equal(sa.project_id, SAMPLE_SA.project_id);
  assert.equal(sa.client_email, SAMPLE_SA.client_email);
  assert.equal(sa.private_key, SAMPLE_SA.private_key);
});

test('parseServiceAccount parses Base64-encoded JSON', () => {
  const b64 = Buffer.from(COMPACT_JSON, 'utf8').toString('base64');
  const sa = parseServiceAccount(b64);
  assert.equal(sa.project_id, SAMPLE_SA.project_id);
  assert.equal(sa.client_email, SAMPLE_SA.client_email);
  assert.equal(sa.private_key, SAMPLE_SA.private_key);
});

test('parseServiceAccount parses double-quoted JSON.stringify output', () => {
  const doubleQuoted = JSON.stringify(COMPACT_JSON);
  const sa = parseServiceAccount(doubleQuoted);
  assert.equal(sa.project_id, SAMPLE_SA.project_id);
  assert.equal(sa.client_email, SAMPLE_SA.client_email);
  assert.equal(sa.private_key, SAMPLE_SA.private_key);
});

test('parseServiceAccount recovers from backslash-escaped JSON strings', () => {
  const escaped = JSON.stringify(COMPACT_JSON).slice(1, -1);
  assert.ok(escaped.startsWith('{\\"'));
  const sa = parseServiceAccount(escaped);
  assert.equal(sa.project_id, SAMPLE_SA.project_id);
  assert.equal(sa.client_email, SAMPLE_SA.client_email);
  assert.equal(sa.private_key, SAMPLE_SA.private_key);
});

test('Base64 service account survives node util.parseEnv round-trip losslessly', () => {
  const b64 = Buffer.from(COMPACT_JSON, 'utf8').toString('base64');
  const parsedEnv = parseEnv(`FIREBASE_SERVICE_ACCOUNT_KEY_JSON=${b64}\n`);
  const sa = parseServiceAccount(parsedEnv.FIREBASE_SERVICE_ACCOUNT_KEY_JSON);
  assert.equal(sa.project_id, SAMPLE_SA.project_id);
  assert.equal(sa.client_email, SAMPLE_SA.client_email);
  assert.equal(sa.private_key, SAMPLE_SA.private_key);
});

test('parseServiceAccount throws on missing or invalid payload', () => {
  assert.throws(() => parseServiceAccount(undefined), /missing/);
  assert.throws(() => parseServiceAccount('{"project_id":"only"}'), /Invalid service account/);
});
