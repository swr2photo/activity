import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_HERO_IMAGE,
  isOptimizableNextImage,
  normalizeHeroCoverSettings,
  resolveHeroCover,
  sanitizeMediaUrl,
} from './heroCover.ts';

test('sanitizeMediaUrl accepts safe local, https, and data image URLs and rejects unsafe schemes', () => {
  assert.equal(sanitizeMediaUrl('/hero-cover.jpg'), '/hero-cover.jpg');
  assert.equal(sanitizeMediaUrl('//evil.example/x.jpg'), undefined);
  assert.equal(sanitizeMediaUrl('https://cdn.example.com/cover.mp4'), 'https://cdn.example.com/cover.mp4');
  assert.equal(sanitizeMediaUrl('javascript:alert(1)'), undefined);
  assert.equal(sanitizeMediaUrl('data:image/svg+xml;base64,PHN2Zz4=' , { allowDataImage: true }), undefined);
  assert.equal(
    sanitizeMediaUrl('data:image/webp;base64,UklGRh4AAABXRUJQVlA4', { allowDataImage: true }),
    'data:image/webp;base64,UklGRh4AAABXRUJQVlA4'
  );
  assert.equal(
    sanitizeMediaUrl('data:image/webp;base64,UklGRh4AAABXRUJQVlA4', { allowDataImage: false }),
    undefined
  );
});

test('resolveHeroCover falls back to default hero image when unset', () => {
  const resolved = resolveHeroCover(null);
  assert.equal(resolved.mode, 'image');
  assert.equal(resolved.imageUrl, DEFAULT_HERO_IMAGE);
  assert.equal(resolved.posterUrl, DEFAULT_HERO_IMAGE);
  assert.equal(resolved.overlay, 'medium');
  assert.equal(resolved.position, 'center');
});

test('resolveHeroCover honors custom image and video settings', () => {
  const img = resolveHeroCover({
    type: 'image',
    imageUrl: 'https://firebasestorage.googleapis.com/v0/b/test/o/hero.webp',
    overlay: 'strong',
    position: 'top',
  });
  assert.equal(img.mode, 'image');
  assert.equal(img.imageUrl, 'https://firebasestorage.googleapis.com/v0/b/test/o/hero.webp');
  assert.equal(img.overlay, 'strong');
  assert.equal(img.position, 'top');

  const vid = resolveHeroCover({
    type: 'video',
    videoUrl: 'https://cdn.example.com/campus.mp4',
    posterUrl: '',
    overlay: 'light',
    position: 'bottom',
  });
  assert.equal(vid.mode, 'video');
  assert.equal(vid.videoUrl, 'https://cdn.example.com/campus.mp4');
  assert.equal(vid.posterUrl, DEFAULT_HERO_IMAGE);
  assert.equal(vid.overlay, 'light');
  assert.equal(vid.position, 'bottom');
});

test('resolveHeroCover falls back cleanly if video mode has invalid URL', () => {
  const broken = resolveHeroCover({
    type: 'video',
    videoUrl: 'javascript:alert(1)',
  });
  assert.equal(broken.mode, 'image');
  assert.equal(broken.imageUrl, DEFAULT_HERO_IMAGE);
});

test('resolveHeroCover respects env fallback when settings are default', () => {
  const fromEnv = resolveHeroCover(normalizeHeroCoverSettings({ type: 'default' }), {
    videoUrl: 'https://www.psu.ac.th/img/vdo/PSU-4-06-02-2025.mp4',
    posterUrl: '/custom-poster.jpg',
  });
  assert.equal(fromEnv.mode, 'video');
  assert.equal(fromEnv.videoUrl, 'https://www.psu.ac.th/img/vdo/PSU-4-06-02-2025.mp4');
  assert.equal(fromEnv.posterUrl, '/custom-poster.jpg');
});

test('isOptimizableNextImage distinguishes configured hosts from arbitrary external URLs', () => {
  assert.equal(isOptimizableNextImage('/hero-cover.jpg'), true);
  assert.equal(
    isOptimizableNextImage('https://firebasestorage.googleapis.com/v0/b/x/o/y.webp'),
    true
  );
  assert.equal(isOptimizableNextImage('https://images.unsplash.com/photo-123'), false);
  assert.equal(isOptimizableNextImage('data:image/webp;base64,AAAA'), false);
});
