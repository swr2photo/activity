import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseContactsFromAnswer, resolveContactLink } from './contactLinks.ts';

test('parseContactsFromAnswer แยก IG หลายรูปแบบและสร้างลิงก์ Instagram ที่สะอาด', () => {
  const q = 'instagram user ';

  assert.deepEqual(parseContactsFromAnswer(q, 'IG: sekiro_iz'), [
    {
      platform: 'ig',
      label: 'IG',
      value: '@sekiro_iz',
      copyValue: 'sekiro_iz',
      href: 'https://www.instagram.com/sekiro_iz/',
      actionLabel: 'เปิด Instagram @sekiro_iz',
    },
  ]);

  assert.equal(parseContactsFromAnswer(q, 'Ig mmil.il')[0].href, 'https://www.instagram.com/mmil.il/');
  assert.equal(parseContactsFromAnswer(q, 'Instagram: @kr_.1sh')[0].value, '@kr_.1sh');
  assert.equal(parseContactsFromAnswer(q, 'IG https.aphiiiiii')[0].href, 'https://www.instagram.com/https.aphiiiiii/');
  assert.equal(parseContactsFromAnswer(q, 'อจ. Pxabcdex')[0].href, 'https://www.instagram.com/Pxabcdex/');
  assert.equal(
    parseContactsFromAnswer(q, 'https://www.instagram.com/9thanz?gwpx=MTIwcmJyaDQ2aHNsdw%3D%3D&utm_source=qr')[0].href,
    'https://www.instagram.com/9thanz/'
  );
  assert.equal(parseContactsFromAnswer(q, 'doralaikon_th')[0].href, 'https://www.instagram.com/doralaikon_th/');

  // มีช่องว่างในชื่อภายใต้ป้าย IG → ไม่สร้าง URL พัง (href เป็น null ให้คัดลอกแทน)
  const spacedIg = parseContactsFromAnswer(q, 'IG : Wongsapat Leksiri');
  assert.equal(spacedIg[0].platform, 'ig');
  assert.equal(spacedIg[0].value, 'Wongsapat Leksiri');
  assert.equal(spacedIg[0].href, null);
});

test('parseContactsFromAnswer แยก Facebook และสร้างลิงก์ค้นหา/เปิดโปรไฟล์', () => {
  const q = 'ช่องทางการติดต่อ เช่น instagram facebook';

  const fb1 = parseContactsFromAnswer(q, 'Facebook : Hanif Doloh');
  assert.equal(fb1.length, 1);
  assert.equal(fb1[0].platform, 'fb');
  assert.equal(fb1[0].value, 'Hanif Doloh');
  assert.equal(fb1[0].href, 'https://www.facebook.com/search/people/?q=Hanif%20Doloh');

  const fb2 = parseContactsFromAnswer(q, 'เฟส อนวัช');
  assert.equal(fb2[0].platform, 'fb');
  assert.equal(fb2[0].value, 'อนวัช');
  assert.ok(fb2[0].href?.startsWith('https://www.facebook.com/search/people/?q='));

  const fb3 = parseContactsFromAnswer(q, 'Pemika Saeleng');
  assert.equal(fb3[0].platform, 'fb');
  assert.equal(fb3[0].value, 'Pemika Saeleng');

  const fbUrl = parseContactsFromAnswer(q, 'https://www.facebook.com/psuscc');
  assert.equal(fbUrl[0].platform, 'fb');
  assert.equal(fbUrl[0].href, 'https://www.facebook.com/psuscc');
});

test('parseContactsFromAnswer แยกหลายช่องทางในคำตอบเดียวได้ครบทุกช่อง', () => {
  const q = 'ช่องทางการติดต่อ เช่น instagram facebook';

  const both1 = parseContactsFromAnswer(q, 'Ig: Iqque_ab facebook : Iqque ab');
  assert.deepEqual(
    both1.map((x) => [x.platform, x.value, Boolean(x.href)]),
    [
      ['ig', '@Iqque_ab', true],
      ['fb', 'Iqque ab', true],
    ]
  );

  const both2 = parseContactsFromAnswer(q, 'FB : Pornpimon Soh,IG : pwpeiwxn');
  assert.deepEqual(
    both2.map((x) => [x.platform, x.value]),
    [
      ['fb', 'Pornpimon Soh'],
      ['ig', '@pwpeiwxn'],
    ]
  );

  const both3 = parseContactsFromAnswer(q, 'เฟส:ณัฏฐพนธ์ สักการะ จี:nuttaphon43210');
  assert.deepEqual(
    both3.map((x) => [x.platform, x.value]),
    [
      ['fb', 'ณัฏฐพนธ์ สักการะ'],
      ['ig', '@nuttaphon43210'],
    ]
  );

  const both4 = parseContactsFromAnswer(q, 'FB:Kanjana Butpin เบอร์:0634749179');
  assert.deepEqual(
    both4.map((x) => [x.platform, x.value, x.href]),
    [
      ['fb', 'Kanjana Butpin', 'https://www.facebook.com/search/people/?q=Kanjana%20Butpin'],
      ['phone', '063-474-9179', 'tel:0634749179'],
    ]
  );
});

test('parseContactsFromAnswer รองรับ LINE เบอร์โทร ข้ามค่าว่าง และ resolveContactLink รองรับข้อมูลเดิม', () => {
  assert.deepEqual(parseContactsFromAnswer('instagram user', '-'), []);

  const line = parseContactsFromAnswer('instagram user', 'Line ID : mqto');
  assert.equal(line[0].platform, 'line');
  assert.equal(line[0].value, 'mqto');
  assert.equal(line[0].href, 'https://line.me/ti/p/~mqto');

  const phone = parseContactsFromAnswer('instagram user', '0909158540');
  assert.equal(phone[0].platform, 'phone');
  assert.equal(phone[0].value, '090-915-8540');
  assert.equal(phone[0].href, 'tel:0909158540');

  const legacy = resolveContactLink({ label: 'IG', value: 'IG: @psuscc' });
  assert.equal(legacy[0].platform, 'ig');
  assert.equal(legacy[0].href, 'https://www.instagram.com/psuscc/');
});
