import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSeniorCheckinWorkbook,
  houseForCsNo,
  isSeniorCheckinSyncKey,
  seniorCheckinSyncKey,
  type SeniorCheckinJuniorInput,
} from './seniorCheckinSheetCore.ts';

test('seniorCheckinSyncKey round-trips and detects suffix', () => {
  assert.equal(seniorCheckinSyncKey('rubnong-69'), 'rubnong-69:senior-checkin');
  assert.equal(seniorCheckinSyncKey('rubnong-69:senior-checkin'), 'rubnong-69:senior-checkin');
  assert.equal(isSeniorCheckinSyncKey('rubnong-69:senior-checkin'), true);
  assert.equal(isSeniorCheckinSyncKey('rubnong-69'), false);
});

test('houseForCsNo maps CS ranges to the 6 houses accurately', () => {
  assert.equal(houseForCsNo(1).name, 'บ้าน 1 (แดง)');
  assert.equal(houseForCsNo(20).name, 'บ้าน 1 (แดง)');
  assert.equal(houseForCsNo(21).name, 'บ้าน 2 (น้ำเงิน)');
  assert.equal(houseForCsNo(40).name, 'บ้าน 2 (น้ำเงิน)');
  assert.equal(houseForCsNo(41).name, 'บ้าน 3 (เขียว)');
  assert.equal(houseForCsNo(61).name, 'บ้าน 4 (เหลือง)');
  assert.equal(houseForCsNo(81).name, 'บ้าน 5 (ส้ม)');
  assert.equal(houseForCsNo(101).name, 'บ้าน 6 (ม่วง)');
  assert.equal(houseForCsNo(122).name, 'บ้าน 6 (ม่วง)');
  assert.equal(houseForCsNo(null).name, '—');
});

test('buildSeniorCheckinWorkbook splits present/absent, sorts by CS, and includes no senior data', () => {
  const juniors: SeniorCheckinJuniorInput[] = [
    {
      csNo: 105,
      studentId: '6910210783',
      title: 'นาย',
      firstName: 'ณัฐกรณ์',
      lastName: 'สิริ',
      nickname: 'ฟิวส์',
      checkedInAt: null,
    },
    {
      csNo: 1,
      studentId: '6910210016',
      title: 'นาย',
      firstName: 'กฤตภาส',
      lastName: 'ทองศรี',
      nickname: 'กฤต',
      checkedInAt: '2026-12-20T10:15:30.000Z',
    },
    {
      csNo: 21,
      studentId: '6910210121',
      title: 'นาย',
      firstName: 'ณัฐพงศ์',
      lastName: 'ขาวนุ้ย',
      nickname: 'ณัฐ',
      checkedInAt: '2026-12-20T11:05:00.000Z',
    },
  ];

  const wb = buildSeniorCheckinWorkbook({ juniors, now: new Date('2026-12-20T11:30:00.000Z') });

  assert.equal(wb.total, 3);
  assert.equal(wb.presentCount, 2);
  assert.equal(wb.absentCount, 1);
  assert.equal(wb.tabs.absent.title, 'ยังไม่เช็กอิน (1)');
  assert.equal(wb.tabs.present.title, 'เช็กอินแล้ว (2)');
  assert.equal(wb.tabs.all.title, 'ทั้งหมดเรียงตาม CS (3)');

  // All tab sorted by CS ascending
  assert.equal(wb.tabs.all.rows[3][0], 'CS01');
  assert.equal(wb.tabs.all.rows[4][0], 'CS21');
  assert.equal(wb.tabs.all.rows[5][0], 'CS105');

  // Bangkok time formatting (UTC+7): 10:15:30Z -> 17:15:30 น.
  assert.equal(wb.tabs.present.rows[3][1], 'CS01');
  assert.equal(wb.tabs.present.rows[3][7], '17:15:30 น.');
  assert.equal(wb.tabs.absent.rows[3][1], 'CS105');
  assert.equal(wb.tabs.absent.rows[3][4], 'นายณัฐกรณ์ สิริ');

  // House summary counts: House 1 = 1/1, House 2 = 1/1, House 6 = 0/1
  const house1Row = wb.tabs.summary.rows.find((r) => r[0] === 'บ้าน 1 (แดง)');
  const house6Row = wb.tabs.summary.rows.find((r) => r[0] === 'บ้าน 6 (ม่วง)');
  assert.deepEqual(house1Row?.slice(2, 5), [1, 1, 0]);
  assert.deepEqual(house6Row?.slice(2, 5), [1, 0, 1]);
});

test('buildSeniorCheckinWorkbook handles zero absent juniors cleanly', () => {
  const wb = buildSeniorCheckinWorkbook({
    juniors: [
      {
        csNo: 1,
        studentId: '6910210016',
        title: 'นาย',
        firstName: 'กฤตภาส',
        lastName: 'ทองศรี',
        nickname: 'กฤต',
        checkedInAt: '2026-12-20T10:15:30.000Z',
      },
    ],
    now: new Date('2026-12-20T11:30:00.000Z'),
  });
  assert.equal(wb.tabs.absent.title, 'ยังไม่เช็กอิน (0)');
  assert.equal(wb.tabs.absent.rows.length, 4);
  assert.match(String(wb.tabs.absent.rows[3][4]), /เช็กอินครบทุกคนแล้ว/);
});
