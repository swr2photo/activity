import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  googleCalendarUrl,
  hasEventDetails,
  mapEmbedUrl,
  mapLinkUrl,
  venueLabel,
} from './eventDetails.ts';
import { signupSubmittedEmail } from './emailTemplates.ts';

test('venueLabel แสดงห้องจัดกิจกรรมก่อนตามด้วยตำแหน่งบนแผนที่ และไม่ซ้ำซ้อน', () => {
  assert.equal(venueLabel('ห้อง SC1102 ชั้น 1', 'อาคาร BSc 4'), 'ห้อง SC1102 ชั้น 1 · อาคาร BSc 4');
  assert.equal(venueLabel('ห้อง SC1102', null), 'ห้อง SC1102');
  assert.equal(venueLabel(null, 'อาคาร BSc 4'), 'อาคาร BSc 4');
  assert.equal(venueLabel('   ', '   '), null);
  assert.equal(venueLabel('ห้อง SC1102 อาคาร BSc 4', 'อาคาร BSc 4'), 'ห้อง SC1102 อาคาร BSc 4');
  assert.equal(venueLabel('ห้อง SC1102', 'อาคาร BSc 4 ห้อง SC1102'), 'อาคาร BSc 4 ห้อง SC1102');
  assert.equal(venueLabel('อาคาร BSc 4', 'อาคาร BSc 4'), 'อาคาร BSc 4');
});

test('hasEventDetails นับ eventRoom เป็นรายละเอียดงานได้แม้ไม่ได้กรอกตำแหน่งบนแผนที่', () => {
  assert.equal(hasEventDetails({ eventRoom: 'ห้อง SC1102 ชั้น 1' }), true);
  assert.equal(hasEventDetails({ eventLocation: 'อาคาร BSc 4' }), true);
  assert.equal(hasEventDetails({ eventLocation: null, eventRoom: null, description: '   ' }), false);
});

test('googleCalendarUrl ใช้ venueLabel รวมห้องและตำแหน่งบนแผนที่', () => {
  const url = googleCalendarUrl({
    title: 'ค่ายรับน้อง',
    eventStartsAt: '2026-12-20T02:00:00.000Z',
    eventEndsAt: '2026-12-20T05:00:00.000Z',
    eventRoom: 'ห้อง SC1102 ชั้น 1',
    eventLocation: 'อาคาร BSc 4',
  });
  assert.ok(url);
  const loc = new URL(url).searchParams.get('location');
  assert.equal(loc, 'ห้อง SC1102 ชั้น 1 · อาคาร BSc 4');
});

test('mapEmbedUrl และ mapLinkUrl ยึดตำแหน่งบนแผนที่ / พิกัดเป็นหลัก', () => {
  assert.equal(
    mapEmbedUrl('อาคาร BSc 4', 'https://www.google.com/maps/search/?api=1&query=7.0085,100.4987'),
    'https://www.google.com/maps?q=7.0085%2C100.4987&z=16&hl=th&output=embed'
  );
  assert.equal(
    mapLinkUrl('อาคาร BSc 4', null),
    'https://www.google.com/maps/search/?api=1&query=%E0%B8%AD%E0%B8%B2%E0%B8%84%E0%B8%B2%E0%B8%A3%20BSc%204'
  );
});

test('signupSubmittedEmail แยกบรรทัดห้องจัดกิจกรรมกับตำแหน่งบนแผนที่เมื่อกรอกทั้งคู่', () => {
  const both = signupSubmittedEmail({
    name: 'สมชาย ใจดี',
    formTitle: 'ค่ายวิทย์',
    when: 'อา. 20 ธ.ค. 69 · 09:00–12:00 น.',
    room: 'ห้อง SC1102 ชั้น 1',
    location: 'อาคาร BSc 4',
    statusText: 'ส่งใบสมัครแล้ว',
    card: null,
    pageUrl: 'https://example.com/signup/camp',
  });
  assert.match(both.html, /ห้อง \/ จุดจัดกิจกรรม/);
  assert.match(both.html, /ห้อง SC1102 ชั้น 1/);
  assert.match(both.html, /ตำแหน่งบนแผนที่/);
  assert.match(both.html, /อาคาร BSc 4/);

  const legacyOnly = signupSubmittedEmail({
    name: 'สมชาย ใจดี',
    formTitle: 'ค่ายวิทย์',
    when: null,
    room: null,
    location: 'อาคาร BSc 4',
    statusText: 'ส่งใบสมัครแล้ว',
    card: null,
    pageUrl: 'https://example.com/signup/camp',
  });
  assert.match(legacyOnly.html, /สถานที่/);
  assert.match(legacyOnly.html, /อาคาร BSc 4/);
  assert.doesNotMatch(legacyOnly.html, /ตำแหน่งบนแผนที่/);
});
