import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  avatarMonogram,
  extractOgImageUrl,
  isAllowedAvatarImageUrl,
  normalizeDirectFacebookProfileUrl,
  pickAvatarSourceFromContacts,
} from './contactAvatar.ts';

test('pickAvatarSourceFromContacts เลือก IG handle และลิงก์โปรไฟล์ FB โดยตรงอย่างถูกต้อง', () => {
  const fromIg = pickAvatarSourceFromContacts([
    { label: 'FB', value: 'Weerachat Kaewkham', platform: 'fb', href: 'https://www.facebook.com/search/people/?q=Weerachat', copyValue: 'Weerachat Kaewkham' },
    { label: 'IG', value: '@doralaikon_th', platform: 'ig', href: 'https://www.instagram.com/doralaikon_th/', copyValue: 'doralaikon_th' },
  ]);
  assert.deepEqual(fromIg, {
    platform: 'ig',
    apiUrl: '/api/contact-avatar?platform=ig&handle=doralaikon_th',
    label: 'IG',
  });

  // FB search URL ไม่ใช่ลิงก์โปรไฟล์โดยตรง -> คืน null เพื่อ fallback เป็น monogram สวยงาม
  const onlyFbSearch = pickAvatarSourceFromContacts([
    { label: 'FB', value: 'Hanif Doloh', platform: 'fb', href: 'https://www.facebook.com/search/people/?q=Hanif%20Doloh', copyValue: 'Hanif Doloh' },
  ]);
  assert.equal(onlyFbSearch, null);

  // FB profile URL โดยตรง -> ใช้ดึงรูปได้
  const directFb = pickAvatarSourceFromContacts([
    { label: 'FB', value: 'psuscc', platform: 'fb', href: 'https://www.facebook.com/psuscc', copyValue: 'https://www.facebook.com/psuscc' },
  ]);
  assert.deepEqual(directFb, {
    platform: 'fb',
    apiUrl: '/api/contact-avatar?platform=fb&url=https%3A%2F%2Fwww.facebook.com%2Fpsuscc',
    label: 'FB',
  });
});

test('normalizeDirectFacebookProfileUrl และ isAllowedAvatarImageUrl ป้องกัน SSRF และโลโก้ทั่วไป', () => {
  assert.equal(normalizeDirectFacebookProfileUrl('https://www.facebook.com/psuscc/'), 'https://www.facebook.com/psuscc');
  assert.equal(normalizeDirectFacebookProfileUrl('https://m.facebook.com/profile.php?id=100012345678'), 'https://www.facebook.com/profile.php?id=100012345678');
  assert.equal(normalizeDirectFacebookProfileUrl('https://www.facebook.com/search/people/?q=test'), null);
  assert.equal(normalizeDirectFacebookProfileUrl('https://evil.example.com/psuscc'), null);

  assert.equal(isAllowedAvatarImageUrl('https://scontent.cdninstagram.com/v/t51.82787-19/12345_n.jpg'), true);
  assert.equal(isAllowedAvatarImageUrl('https://scontent.fhdy3-1.fna.fbcdn.net/v/t39.30808-1/999_n.jpg'), true);
  assert.equal(isAllowedAvatarImageUrl('https://static.cdninstagram.com/rsrc.php/v3/logo.png'), false);
  assert.equal(isAllowedAvatarImageUrl('http://127.0.0.1/secret.png'), false);
});

test('extractOgImageUrl และ avatarMonogram ทำงานถูกต้อง', () => {
  const html = '<head><meta property="og:image" content="https://scontent.cdninstagram.com/a.jpg?a=1&amp;b=2" /></head>';
  assert.equal(extractOgImageUrl(html), 'https://scontent.cdninstagram.com/a.jpg?a=1&b=2');
  assert.equal(avatarMonogram('เกม', 'นายวีรชาติ แก้วขำ'), 'เกม');
  assert.equal(avatarMonogram(null, 'นายวีรชาติ แก้วขำ'), 'วี');
  assert.equal(avatarMonogram(null, null), '?');
});
