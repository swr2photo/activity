import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  contactLabelOf,
  formatCardName,
  guessNicknameQuestionId,
  MAX_CARD_CONTACTS,
  normalizeCardDesign,
} from './eventCardDesign.ts';

test('formatCardName formats full, noTitle, first, and none styles', () => {
  assert.equal(formatCardName('full', 'นาย', 'สมชาย', 'ใจดี'), 'นายสมชาย ใจดี');
  assert.equal(formatCardName('noTitle', 'นาย', 'สมชาย', 'ใจดี'), 'สมชาย ใจดี');
  assert.equal(formatCardName('first', 'นาย', 'สมชาย', 'ใจดี'), 'สมชาย');
  assert.equal(formatCardName('none', 'นาย', 'สมชาย', 'ใจดี'), '');
  assert.equal(formatCardName('full', null, 'สมหญิง', ''), 'สมหญิง');
});

test('contactLabelOf inspects answer first then question text, falling back to ติดต่อ', () => {
  assert.equal(contactLabelOf('ช่องทางการติดต่อ เช่น instagram facebook', 'IG: @psuscc'), 'IG');
  assert.equal(contactLabelOf('ช่องทางการติดต่อ เช่น instagram facebook', 'FB: Somchai'), 'FB');
  assert.equal(contactLabelOf('ช่องทางการติดต่อ เช่น instagram facebook', 'Line: myline'), 'LINE');
  assert.equal(contactLabelOf('instagram user ', '@doralaikon_th'), 'IG');
  assert.equal(contactLabelOf('เบอร์โทรติดต่อ', '0812345678'), 'โทร');
  assert.equal(contactLabelOf('ช่องทางการติดต่อ เช่น instagram facebook', 'somchai_x'), 'ติดต่อ');
});

test('guessNicknameQuestionId resolves nickname question across different form schemas', () => {
  assert.equal(
    guessNicknameQuestionId([
      { id: 'q_1', type: 'text', question: 'ชื่อเล่น' },
      { id: 'nickname', type: 'text', question: 'ชื่อเล่นพี่' },
    ]),
    'nickname'
  );
  assert.equal(
    guessNicknameQuestionId([
      { id: 'q_mx3r96c2_1mr', type: 'text', question: 'ชื่อเล่น' },
      { id: 'q_mx3r9zy6_epz', type: 'text', question: 'instagram user ' },
    ]),
    'q_mx3r96c2_1mr'
  );
  assert.equal(
    guessNicknameQuestionId([{ id: 'q_area', type: 'textarea', question: 'ชื่อเล่น' }]),
    null
  );
});

test('normalizeCardDesign sanitizes nameStyle and deduplicates/caps contactQuestionIds', () => {
  const d = normalizeCardDesign({
    theme: 'ocean',
    nameStyle: 'noTitle',
    contactQuestionIds: ['q1', 'q1', 'q2', 'q3', ''],
  });
  assert.equal(d.theme, 'ocean');
  assert.equal(d.nameStyle, 'noTitle');
  assert.deepEqual(d.contactQuestionIds, ['q1', 'q2'].slice(0, MAX_CARD_CONTACTS));

  const fallback = normalizeCardDesign({ nameStyle: 'invalid_style' });
  assert.equal(fallback.nameStyle, 'full');
  assert.deepEqual(fallback.contactQuestionIds, []);
});

test('normalizeCardDesign defaults the realistic-card options for older saved designs', () => {
  const legacy = normalizeCardDesign({ theme: 'midnight', title: 'SCI WELCOME DAY' });
  assert.equal(legacy.showPhoto, true);
  assert.equal(legacy.view3d, true);
  assert.equal(legacy.finish, 'holo');
  assert.equal(legacy.lanyard, true);

  const custom = normalizeCardDesign({ showPhoto: false, view3d: false, finish: 'matte', lanyard: false });
  assert.equal(custom.showPhoto, false);
  assert.equal(custom.view3d, false);
  assert.equal(custom.finish, 'matte');
  assert.equal(custom.lanyard, false);

  assert.equal(normalizeCardDesign({ finish: 'chrome' }).finish, 'holo');
});
