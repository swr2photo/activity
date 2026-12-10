import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LOGIN_PROVIDERS,
  getLoginProvidersHint,
  normalizeLoginProviders,
  resolveAvailableLoginProviders,
} from './loginProviders.ts';

test('normalizeLoginProviders defaults to both providers enabled', () => {
  assert.deepEqual(normalizeLoginProviders(undefined), DEFAULT_LOGIN_PROVIDERS);
  assert.deepEqual(normalizeLoginProviders(null), DEFAULT_LOGIN_PROVIDERS);
  assert.deepEqual(normalizeLoginProviders({}), DEFAULT_LOGIN_PROVIDERS);
});

test('normalizeLoginProviders honors single-provider selections and prevents disabling both', () => {
  assert.deepEqual(normalizeLoginProviders({ microsoft: true, google: false }), {
    microsoft: true,
    google: false,
  });
  assert.deepEqual(normalizeLoginProviders({ microsoft: false, google: true }), {
    microsoft: false,
    google: true,
  });
  // กันปิดพร้อมกันทั้งสองช่องทาง
  assert.deepEqual(normalizeLoginProviders({ microsoft: false, google: false }), {
    microsoft: true,
    google: false,
  });
});

test('resolveAvailableLoginProviders preserves admin provider choices everywhere', () => {
  assert.deepEqual(resolveAvailableLoginProviders({ microsoft: true, google: true }), {
    microsoft: true,
    google: true,
  });
  assert.deepEqual(resolveAvailableLoginProviders({ microsoft: false, google: true }), {
    microsoft: false,
    google: true,
  });
  assert.deepEqual(resolveAvailableLoginProviders({ microsoft: true, google: false }), {
    microsoft: true,
    google: false,
  });
});

test('getLoginProvidersHint produces tailored Thai guidance for both normal and university-only flows', () => {
  assert.match(getLoginProvidersHint({ microsoft: true, google: true }), /Microsoft.*Google/);
  assert.match(
    getLoginProvidersHint({ microsoft: true, google: true }, { universityOnly: true }),
    /@psu\.ac\.th.*Microsoft.*Google/
  );
  assert.match(getLoginProvidersHint({ microsoft: true, google: false }), /Microsoft/);
  assert.doesNotMatch(getLoginProvidersHint({ microsoft: true, google: false }), /Google/);
  assert.match(getLoginProvidersHint({ microsoft: false, google: true }), /Google/);
  assert.doesNotMatch(getLoginProvidersHint({ microsoft: false, google: true }), /Microsoft/);
});
