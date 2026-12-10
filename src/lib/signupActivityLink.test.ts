import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeLinkedActivitySummary, normalizeLinkedActivityCode } from './signupActivityLink.ts';

const baseActivity = {
  activityCode: 'RUBNONG69',
  activityName: 'กิจกรรมรับน้องปี 69',
  isActive: true,
  startDateTime: '2026-12-20T10:00:00.000Z',
  endDateTime: '2026-12-20T14:00:00.000Z',
  surveyConfig: {
    enabled: true,
    questions: [{ id: 'q1', type: 'rating', question: 'ความพึงพอใจ' }],
    openAt: '2026-12-20T13:30:00.000Z',
    closeAt: '2026-12-22T16:59:00.000Z',
  },
};

test('normalizeLinkedActivityCode จัดรูปแบบและจัดการค่าว่างถูกต้อง', () => {
  assert.equal(normalizeLinkedActivityCode(' ab12cd '), 'AB12CD');
  assert.equal(normalizeLinkedActivityCode(''), null);
  assert.equal(normalizeLinkedActivityCode(null), null);
});

test('ลำดับสถานะครบทุกขั้น: upcoming -> checkin_open -> checked_in -> survey_open -> completed', () => {
  // 1) ก่อนวันงาน
  const s1 = computeLinkedActivitySummary({
    ...baseActivity,
    now: new Date('2026-12-10T05:00:00.000Z'),
  });
  assert.equal(s1.phase, 'upcoming');
  assert.equal(s1.activityState, 'upcoming');
  assert.equal(s1.hasRegisteredActivity, false);

  // 2) ถึงวันงานและกิจกรรมเปิดอยู่ แต่ยังไม่เช็กอิน
  const s2 = computeLinkedActivitySummary({
    ...baseActivity,
    now: new Date('2026-12-20T10:30:00.000Z'),
  });
  assert.equal(s2.phase, 'checkin_open');
  assert.equal(s2.registerUrl, '/register?activity=RUBNONG69');

  // 3) เช็กอินแล้ว (ผ่านบัตรเข้างานหรือ /register) แต่ยังไม่ถึงเวลาเปิดแบบประเมิน
  const s3 = computeLinkedActivitySummary({
    ...baseActivity,
    signupCheckedInAt: '2026-12-20T10:35:00.000Z',
    now: new Date('2026-12-20T11:00:00.000Z'),
  });
  assert.equal(s3.phase, 'checked_in');
  assert.equal(s3.hasRegisteredActivity, true);
  assert.equal(s3.surveyStatus, 'not_started');

  // 4) ถึงเวลาเปิดแบบประเมินแล้ว และยังไม่ทำ
  const s4 = computeLinkedActivitySummary({
    ...baseActivity,
    activityRegisteredAt: '2026-12-20T10:35:00.000Z',
    now: new Date('2026-12-20T14:30:00.000Z'),
  });
  assert.equal(s4.phase, 'survey_open');
  assert.equal(s4.surveyStatus, 'open');

  // 5) ทำแบบประเมินเรียบร้อยแล้ว -> เสร็จสิ้นกิจกรรม
  const s5 = computeLinkedActivitySummary({
    ...baseActivity,
    activityRegisteredAt: '2026-12-20T10:35:00.000Z',
    surveySubmittedAt: '2026-12-20T15:00:00.000Z',
    now: new Date('2026-12-20T15:05:00.000Z'),
  });
  assert.equal(s5.phase, 'completed');
  assert.equal(s5.surveyCompleted, true);
});

test('สถานะสิ้นสุด (ended) ทั้งกรณีไม่เช็กอินจนจบงาน และกรณีเช็กอินแล้วแต่หมดเวลาทำแบบประเมิน', () => {
  const missed = computeLinkedActivitySummary({
    ...baseActivity,
    now: new Date('2026-12-21T00:00:00.000Z'),
  });
  assert.equal(missed.phase, 'ended');
  assert.equal(missed.activityState, 'ended');

  const expiredSurvey = computeLinkedActivitySummary({
    ...baseActivity,
    activityRegisteredAt: '2026-12-20T10:35:00.000Z',
    now: new Date('2026-12-25T00:00:00.000Z'),
  });
  assert.equal(expiredSurvey.phase, 'ended');
  assert.equal(expiredSurvey.surveyStatus, 'expired');
});

test('กิจกรรมที่ไม่มีแบบประเมิน: เข้าร่วมแล้วและจบงาน -> เสร็จสิ้นกิจกรรม (completed)', () => {
  const noSurvey = computeLinkedActivitySummary({
    ...baseActivity,
    surveyConfig: { enabled: false, questions: [] },
    signupCheckedInAt: '2026-12-20T10:35:00.000Z',
    now: new Date('2026-12-21T00:00:00.000Z'),
  });
  assert.equal(noSurvey.phase, 'completed');
  assert.equal(noSurvey.surveyEnabled, false);
});
