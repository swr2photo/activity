import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dataUrlVersion, decodeDataUrl, isServableDataUrl, publicBannerUrl, publicHeroUrl } from './inlineMediaCore.ts';

const png = 'data:image/png;base64,iVBORw0KGgo=';

test('rewrites raster data URLs to cacheable links', () => {
  assert.equal(isServableDataUrl(png), true);
  assert.equal(isServableDataUrl('data:image/svg+xml;base64,PHN2Zz4='), false, 'SVG stays inline (can run script)');
  assert.equal(isServableDataUrl('https://x/y.png'), false);
  const v = dataUrlVersion(png);
  assert.match(v, /^[a-z0-9]{1,16}$/);
  assert.notEqual(v, dataUrlVersion(png + 'A'));
  assert.equal(publicBannerUrl('ABC 1', png), `/api/media/activity-banner/ABC%201/${v}`);
  assert.equal(publicHeroUrl(png), `/api/media/hero/${v}`);
  assert.equal(publicBannerUrl('ABC', 'https://x/y.png'), 'https://x/y.png');
  assert.equal(publicHeroUrl(undefined), undefined);
});

test('decodes data URLs', () => {
  assert.deepEqual(decodeDataUrl('data:image/jpg;base64,AAAA'), { mime: 'image/jpeg', base64: 'AAAA' });
  assert.equal(decodeDataUrl('data:image/png;base64,***'), null);
});
