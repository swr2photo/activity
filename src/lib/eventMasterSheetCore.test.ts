import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMasterAppsScript,
  buildMasterWorkbook,
  extractSpreadsheetId,
  isManagedMasterTabName,
  resolveEffectiveClueQuestionIds,
  sheetToCsv,
  type MasterAppInput,
  type MasterFormInput,
} from './eventMasterSheetCore.ts';
import { DEFAULT_CLUE_WINDOW } from './signupBuddy.ts';

test('extractSpreadsheetId รองรับทั้ง URL เต็มและ ID ตรง ๆ', () => {
  assert.equal(
    extractSpreadsheetId(
      'https://docs.google.com/spreadsheets/d/1ZzNNwOY_fLWhXiKNJLDx8JIefhKNy1pSj2VmlQT3XzA/edit?gid=2080231390#gid=2080231390'
    ),
    '1ZzNNwOY_fLWhXiKNJLDx8JIefhKNy1pSj2VmlQT3XzA'
  );
  assert.equal(
    extractSpreadsheetId('1ZzNNwOY_fLWhXiKNJLDx8JIefhKNy1pSj2VmlQT3XzA'),
    '1ZzNNwOY_fLWhXiKNJLDx8JIefhKNy1pSj2VmlQT3XzA'
  );
  assert.equal(extractSpreadsheetId('https://example.com/not-a-sheet'), null);
  assert.equal(extractSpreadsheetId(''), null);
});

test('buildMasterWorkbook สร้างแท็บชีตรวมครบถ้วนและแยกชั้นปี/สายรหัส/รอสุ่ม/คำใบ้ถูกต้อง', () => {
  const juniorForm: MasterFormInput = {
    id: 'f-j',
    slug: 'rubnong-69',
    title: 'ฟอร์มน้องปี 1',
    role: 'junior',
    rsvpEnabled: true,
    clueQuestionIds: [],
    clueWindow: { ...DEFAULT_CLUE_WINDOW },
    questions: [
      { id: 'q_nick', type: 'text', question: 'ชื่อเล่น', required: true },
      { id: 'q_ig', type: 'text', question: 'Instagram', required: false },
    ],
  };
  const seniorForm: MasterFormInput = {
    id: 'f-s',
    slug: 'pee-68',
    title: 'ฟอร์มรุ่นพี่',
    role: 'senior',
    rsvpEnabled: true,
    clueQuestionIds: ['q_clue1'],
    clueWindow: { ...DEFAULT_CLUE_WINDOW, allowedPrefixes: ['68'] },
    questions: [
      { id: 'nickname', type: 'text', question: 'ชื่อเล่น', required: true },
      { id: 'q_contact', type: 'text', question: 'ช่องทางการติดต่อ', required: false },
      { id: 'q_clue1', type: 'text', question: 'คำใบ้ที่ 1', required: false },
    ],
  };

  const apps: MasterAppInput[] = [
    {
      id: 1,
      formId: 'f-j',
      studentId: '6910210001',
      email: '6910210001@psu.ac.th',
      title: 'นาย',
      firstName: 'กฤต',
      lastName: 'ทองศรี',
      answers: { q_nick: 'กฤต', q_ig: '@krit' },
      otherAnswers: {},
      status: 'approved',
      attending: true,
      checkedInAt: '2026-12-09T02:00:00Z',
      createdAt: '2026-12-01T02:00:00Z',
      updatedAt: '2026-12-01T02:00:00Z',
    },
    {
      id: 2,
      formId: 'f-j',
      studentId: '6910210002',
      email: '6910210002@psu.ac.th',
      title: 'นางสาว',
      firstName: 'ชลธิชา',
      lastName: 'คนขยัน',
      answers: { q_nick: 'มิ้น', q_ig: '@mint' },
      otherAnswers: {},
      status: 'approved',
      attending: true,
      checkedInAt: null,
      createdAt: '2026-12-08T02:00:00Z',
      updatedAt: '2026-12-08T02:00:00Z',
    },
    {
      id: 3,
      formId: 'f-j',
      studentId: '6910210003',
      email: '6910210003@psu.ac.th',
      title: 'นาย',
      firstName: 'ไม่ว่าง',
      lastName: 'ติดธุระ',
      answers: {},
      otherAnswers: {},
      status: 'approved',
      attending: false,
      checkedInAt: null,
      createdAt: '2026-12-02T02:00:00Z',
      updatedAt: '2026-12-02T02:00:00Z',
    },
    {
      id: 10,
      formId: 'f-s',
      studentId: '6810210010',
      email: '6810210010@psu.ac.th',
      title: 'นางสาว',
      firstName: 'วิสสุตา',
      lastName: 'พงษ์พรต',
      answers: { nickname: 'ฟ้า', q_contact: 'IG: fah', q_clue1: 'ชอบกินชาเขียว' },
      otherAnswers: {},
      status: 'approved',
      attending: true,
      checkedInAt: null,
      createdAt: '2026-12-01T03:00:00Z',
      updatedAt: '2026-12-01T03:00:00Z',
    },
    {
      id: 11,
      formId: 'f-s',
      studentId: '6710210099',
      email: '6710210099@psu.ac.th',
      title: 'นาย',
      firstName: 'รุ่นพี่ปีสาม',
      lastName: 'ช่วยงาน',
      answers: { nickname: 'บอส', q_contact: 'FB: boss' },
      otherAnswers: {},
      status: 'approved',
      attending: true,
      checkedInAt: null,
      createdAt: '2026-12-01T04:00:00Z',
      updatedAt: '2026-12-01T04:00:00Z',
    },
  ];

  const wb = buildMasterWorkbook({
    eventKey: 'rubnong-69',
    title: 'รับน้องปี 69',
    pairKind: 'raffle',
    forms: [juniorForm, seniorForm],
    applications: apps,
    pairs: [{ juniorAppId: 1, seniorAppId: 10, published: false, strategy: 'imported' }],
    now: new Date('2026-12-09T00:00:00Z'),
  });

  assert.equal(wb.summary.total, 5);
  assert.equal(wb.summary.attending, 4);
  assert.equal(wb.summary.declined, 1);
  assert.equal(wb.summary.checkedIn, 1);
  assert.equal(wb.summary.pairs, 1);
  assert.equal(wb.summary.unmatchedJuniors, 1);
  assert.equal(wb.summary.cluesFilled, 1);

  const tabNames = wb.sheets.map((s) => s.name);
  assert.deepEqual(tabNames, [
    'สรุปภาพรวม',
    'รวมทุกชั้นปี',
    'ปี 1 เข้าร่วม',
    'ปี 2 เข้าร่วม',
    'ปี 3 เข้าร่วม',
    'ไม่เข้าร่วม',
    'สุ่มสายฉลาก',
    'รอสุ่มจับคู่',
    'คำใบ้พี่ฉลาก',
  ]);

  // แท็บคำใบ้กรองเฉพาะปี 2 (allowedPrefixes: ['68']) ไม่เอาปี 3 ที่ไม่ได้กรอกมาปน
  const clueTab = wb.sheets.find((s) => s.name === 'คำใบ้พี่ฉลาก')!;
  assert.equal(clueTab.rows.length, 1);
  assert.equal(clueTab.rows[0][1], '6810210010');
  assert.equal(clueTab.rows[0][6], 'กรอกแล้ว');

  // แท็บรอสุ่มจับคู่มีเฉพาะน้องชลธิชา (id 2)
  const waitTab = wb.sheets.find((s) => s.name === 'รอสุ่มจับคู่')!;
  assert.equal(waitTab.rows.length, 1);
  assert.equal(waitTab.rows[0][1], '6910210002');

  // ไม่ได้ตั้งสาขา → ไม่มีคอลัมน์สาขา
  const pairTab = wb.sheets.find((s) => s.name === 'สุ่มสายฉลาก')!;
  assert.ok(!pairTab.headers.includes('สาขาพี่ฉลาก'));

  // ตั้งสาขา → คอลัมน์ "สาขา" ต่อท้ายแท็บผลจับคู่และคำใบ้ (คอลัมน์เดิมไม่เลื่อน)
  const wb2 = buildMasterWorkbook({
    eventKey: 'rubnong-69',
    title: 'รับน้องปี 69',
    pairKind: 'raffle',
    forms: [juniorForm, seniorForm],
    applications: apps,
    pairs: [{ juniorAppId: 1, seniorAppId: 10, published: false, strategy: 'imported' }],
    seniorTracks: { '6810210010': 'ICT' },
    now: new Date('2026-12-09T00:00:00Z'),
  });
  const pairTab2 = wb2.sheets.find((s) => s.name === 'สุ่มสายฉลาก')!;
  assert.equal(pairTab2.headers.at(-1), 'สาขาพี่ฉลาก');
  assert.deepEqual(pairTab2.headers.slice(0, -1), pairTab.headers);
  assert.equal(pairTab2.rows[0].at(-1), 'ICT');
  const clueTab2 = wb2.sheets.find((s) => s.name === 'คำใบ้พี่ฉลาก')!;
  assert.equal(clueTab2.headers.at(-1), 'สาขา');
  assert.equal(clueTab2.rows[0].at(-1), 'ICT');
});

test('sheetToCsv ป้องกัน CSV Injection และ buildMasterAppsScript ใส่ URL ครบ', () => {
  const csv = sheetToCsv({
    name: 'Test',
    banner: 'Test',
    accentHex: '#000000',
    headers: ['รหัส', 'สูตรอันตราย'],
    rows: [['6910210001', '=CMD()']],
  });
  assert.ok(csv.includes(`"'=CMD()"`));
  const script = buildMasterAppsScript('https://event.psuscc.club/api/event-export/abc123', 'ชีตรวมรับน้อง');
  assert.ok(script.includes("const MASTER_URL = 'https://event.psuscc.club/api/event-export/abc123';"));
  assert.ok(script.includes('function syncMasterSheet()'));
  assert.ok(script.includes('function setup()'));
});

test('isManagedMasterTabName แยกแท็บของระบบกับแท็บที่ผู้ใช้สร้างเองได้ถูกต้อง และตรวจจับคำใบ้อัตโนมัติได้', () => {
  assert.equal(isManagedMasterTabName('รอสุ่มจับคู่'), true);
  assert.equal(isManagedMasterTabName('ปี 2 เข้าร่วม'), true);
  assert.equal(isManagedMasterTabName('สุ่มสายฉลาก'), true);
  assert.equal(isManagedMasterTabName('คำตอบ-pee-67-68-0z1c'), true);
  assert.equal(isManagedMasterTabName('หมายเหตุทีมงาน'), false);
  assert.equal(isManagedMasterTabName('Budget 2026'), false);

  const detected = resolveEffectiveClueQuestionIds({
    role: 'senior',
    clueQuestionIds: [],
    questions: [
      { id: 'nickname', type: 'text', question: 'ชื่อเล่น', required: true, sectionId: 'general' },
      { id: 'q_clue', type: 'textarea', question: 'คำใบ้น้องฉลาก', required: true, sectionId: 'clues' },
    ],
  });
  assert.deepEqual(detected, ['q_clue']);
});
