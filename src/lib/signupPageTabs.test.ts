import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSignupTabs, pickDefaultSignupTab, type SignupTabContext } from './signupPageTabs.ts';

const baseCtx: SignupTabContext = {
  isAuthenticated: true,
  authLoading: false,
  showForm: false,
  editing: false,
  hasActiveApp: true,
  attending: true,
  appStatus: 'approved',
  checkedIn: false,
  hasCard: true,
  cardPending: false,
  linkedActivityPhase: 'upcoming',
  hasMatchPublished: true,
  matchRole: 'senior',
  matchPairKind: 'raffle',
  matchJuniorsCount: 2,
  showSeparateClueBox: true,
  clueStatus: 'open',
  clueFilledCount: 1,
  hasDetailsOrContact: true,
  hasQuestions: true,
  isIneligible: false,
};

test('buildSignupTabs สร้างหัวปุ่มครบถ้วนสำหรับพี่ฉลากที่สมัครแล้วและกรอกคำใบ้แล้ว', () => {
  const tabs = buildSignupTabs(baseCtx);
  assert.deepEqual(
    tabs.map((t) => t.id),
    ['card', 'activity', 'match', 'clues', 'details', 'answers']
  );
  assert.equal(tabs.find((t) => t.id === 'activity')?.label, 'สถานะกิจกรรม');
  assert.equal(tabs.find((t) => t.id === 'match')?.label, 'น้องฉลากของฉัน');
  assert.equal(tabs.find((t) => t.id === 'match')?.badge, '2 คน');
  assert.equal(tabs.find((t) => t.id === 'clues')?.badge, 'กรอกแล้ว');
  assert.equal(pickDefaultSignupTab(tabs, baseCtx), 'card');
});

test('pickDefaultSignupTab โฟกัสแท็บคำใบ้เมื่อเปิดรับคำใบ้และพี่ยังไม่กรอก', () => {
  const ctx: SignupTabContext = { ...baseCtx, clueFilledCount: 0, clueStatus: 'open' };
  const tabs = buildSignupTabs(ctx);
  assert.equal(tabs.find((t) => t.id === 'clues')?.badge, 'ยังไม่กรอก');
  assert.equal(pickDefaultSignupTab(tabs, ctx), 'clues');
});

test('pickDefaultSignupTab โฟกัสแท็บกิจกรรมวันงานเมื่อเปิดลงทะเบียนหรือทำแบบประเมิน', () => {
  const ctxReg: SignupTabContext = { ...baseCtx, linkedActivityPhase: 'checkin_open' };
  const tabsReg = buildSignupTabs(ctxReg);
  assert.equal(pickDefaultSignupTab(tabsReg, ctxReg), 'activity');

  const ctxSurvey: SignupTabContext = { ...baseCtx, linkedActivityPhase: 'survey_open', clueFilledCount: 0 };
  const tabsSurvey = buildSignupTabs(ctxSurvey);
  assert.equal(pickDefaultSignupTab(tabsSurvey, ctxSurvey), 'activity');
});

test('buildSignupTabs แยกแท็บกรอกใบสมัครกับรายละเอียดงานเมื่อกำลังสมัครหรือแก้ไข', () => {
  const newCtx: SignupTabContext = {
    ...baseCtx,
    showForm: true,
    hasActiveApp: false,
    editing: false,
  };
  const newTabs = buildSignupTabs(newCtx);
  assert.deepEqual(
    newTabs.map((t) => t.id),
    ['form', 'details']
  );
  assert.equal(newTabs[0].label, 'กรอกใบสมัคร');
  assert.equal(pickDefaultSignupTab(newTabs, newCtx), 'form');

  const editCtx: SignupTabContext = { ...baseCtx, showForm: true, editing: true };
  const editTabs = buildSignupTabs(editCtx);
  assert.equal(editTabs[0].label, 'แก้ไขใบสมัคร');
  assert.equal(pickDefaultSignupTab(editTabs, editCtx), 'form');
});

test('buildSignupTabs สำหรับน้องฉลากและผู้ที่ยังไม่ล็อกอิน รวมถึงรองรับ requestedTab', () => {
  const juniorCtx: SignupTabContext = {
    ...baseCtx,
    matchRole: 'junior',
    showSeparateClueBox: false,
    checkedIn: true,
  };
  const juniorTabs = buildSignupTabs(juniorCtx);
  assert.deepEqual(
    juniorTabs.map((t) => t.id),
    ['card', 'activity', 'match', 'details', 'answers']
  );
  assert.equal(juniorTabs.find((t) => t.id === 'match')?.label, 'คำใบ้พี่ฉลาก');
  assert.equal(juniorTabs.find((t) => t.id === 'card')?.badge, 'เช็กอินแล้ว');
  assert.equal(pickDefaultSignupTab(juniorTabs, juniorCtx, 'details'), 'details');
  assert.equal(pickDefaultSignupTab(juniorTabs, juniorCtx, 'nonexistent'), 'card');

  const guestCtx: SignupTabContext = {
    ...baseCtx,
    isAuthenticated: false,
    hasActiveApp: false,
  };
  const guestTabs = buildSignupTabs(guestCtx);
  assert.deepEqual(
    guestTabs.map((t) => t.id),
    ['login', 'details']
  );
  assert.equal(pickDefaultSignupTab(guestTabs, guestCtx), 'login');
});

test('buildSignupTabs: senior play menu tab, badges and default focus', () => {
  const unanswered = { ...baseCtx, buddyPlay: { choice: null, lock: null } };
  const tabs = buildSignupTabs(unanswered);
  assert.deepEqual(
    tabs.map((t) => t.id),
    ['card', 'activity', 'play', 'match', 'clues', 'details', 'answers']
  );
  assert.equal(tabs.find((t) => t.id === 'play')?.badge, 'ยังไม่ตอบ');
  assert.equal(pickDefaultSignupTab(tabs, unanswered), 'play');

  const playing = { ...baseCtx, buddyPlay: { choice: true, lock: null } };
  assert.equal(buildSignupTabs(playing).find((t) => t.id === 'play')?.badge, 'เล่น');
  assert.equal(pickDefaultSignupTab(buildSignupTabs(playing), playing), 'card');

  const adminOff = { ...baseCtx, buddyPlay: { choice: null, lock: 'admin' } };
  assert.equal(buildSignupTabs(adminOff).find((t) => t.id === 'play')?.badge, 'ไม่ร่วมเล่น');
  assert.equal(pickDefaultSignupTab(buildSignupTabs(adminOff), adminOff), 'card');

  assert.ok(!buildSignupTabs({ ...baseCtx, buddyPlay: null }).some((t) => t.id === 'play'));
});
