import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDryRunPreview,
  buildExternalPrefillUrl,
  buildGoogleFormPostBody,
  buildSurveySheetAppsScript,
  compareExternalFormSchemas,
  convertExternalFieldsToSurvey,
  detectExternalFormProvider,
  extractSpreadsheetGid,
  hasExternalSurveyEnabled,
  heuristicMatchExternalFields,
  normalizeExternalFormUrls,
  normalizeSheetCellToSurveyValue,
  parseExternalResponseSheetRows,
  parseGoogleFormHtml,
  parseMicrosoftFormPayload,
  parsePastedFormText,
  parseSheetTimestamp,
  resolveExternalSubmissionValues,
  sanitizeSurveyConfigForPublic,
  validateExternalHttpUrl,
  type ExternalFormConfig,
} from './externalSurveyCore.ts';
import type { SurveyQuestion } from './surveyModel.ts';
import { getSurveyWindowStatus } from './surveyWindow.ts';

test('validateExternalHttpUrl rejects localhost and private IPs while accepting public HTTPS', () => {
  assert.equal(validateExternalHttpUrl('https://docs.google.com/forms/d/e/abc123/viewform').ok, true);
  assert.equal(validateExternalHttpUrl('https://forms.office.com/r/xyz987').ok, true);
  assert.equal(validateExternalHttpUrl('http://localhost:3000/form').ok, false);
  assert.equal(validateExternalHttpUrl('http://127.0.0.1/test').ok, false);
  assert.equal(validateExternalHttpUrl('http://169.254.169.254/latest/meta-data').ok, false);
  assert.equal(validateExternalHttpUrl('http://192.168.1.5/form').ok, false);
  assert.equal(validateExternalHttpUrl('javascript:alert(1)').ok, false);
});

test('detectExternalFormProvider and normalizeExternalFormUrls handle Google, Microsoft, Tally, Typeform, Jotform', () => {
  assert.equal(detectExternalFormProvider('https://forms.gle/abc123'), 'google_forms');
  assert.equal(detectExternalFormProvider('https://forms.office.com/r/abc123'), 'microsoft_forms');
  assert.equal(detectExternalFormProvider('https://forms.cloud.microsoft/r/abc123'), 'microsoft_forms');
  assert.equal(detectExternalFormProvider('https://tally.so/r/w7xyz'), 'tally');
  assert.equal(detectExternalFormProvider('https://foo.typeform.com/to/abc'), 'typeform');
  assert.equal(detectExternalFormProvider('https://form.jotform.com/240123456'), 'jotform');

  const g = normalizeExternalFormUrls('https://docs.google.com/forms/u/0/d/e/1FAIpQLSeTEST123/viewform?usp=sf_link');
  assert.equal(g.formUrl, 'https://docs.google.com/forms/d/e/1FAIpQLSeTEST123/viewform');
  assert.equal(g.submitUrl, 'https://docs.google.com/forms/d/e/1FAIpQLSeTEST123/formResponse');
  assert.equal(g.embedUrl, 'https://docs.google.com/forms/d/e/1FAIpQLSeTEST123/viewform?embedded=true');

  const ms = normalizeExternalFormUrls('https://forms.office.com/r/AbCdEf123');
  assert.equal(ms.embedUrl, 'https://forms.office.com/r/AbCdEf123?embed=true');
});

test('parseGoogleFormHtml parses FB_PUBLIC_LOAD_DATA_ items, grid rows, linear scales, and entry IDs', () => {
  const sampleData = [
    null,
    [
      'แบบประเมินกิจกรรมรับน้อง',
      [
        [1, 'รหัสนักศึกษา', 'กรอก 10 หลัก', 0, [[111111, null, 1]]],
        [2, 'ความพึงพอใจโดยรวม', null, 5, [[222222, [['1'], ['2'], ['3'], ['4'], ['5']], 1, ['น้อยที่สุด', 'มากที่สุด']]]],
        [3, 'ช่องทางที่ทราบข่าว', null, 4, [[333333, [['เพจสโมสร'], ['เพื่อนชวน'], ['', null, null, null, 1]], 0]]],
        [4, 'ส่วนที่ 2: ประเมินวิทยากร', null, 8, null],
        [
          5,
          'ประเมินรายด้าน',
          null,
          7,
          [
            [444441, [['ดีมาก'], ['ดี'], ['พอใช้']], 1, ['เนื้อหา']],
            [444442, [['ดีมาก'], ['ดี'], ['พอใช้']], 1, ['สถานที่']],
          ],
        ],
        [6, 'ข้อเสนอแนะเพิ่มเติม', null, 1, [[555555, null, 0]]],
      ],
      null,
      null,
      null,
      null,
      null,
      null,
      'แบบประเมินโครงการรับน้อง 69',
      null,
      [0, 0, 0, 0, 0, 0, 1],
    ],
  ];
  const html = `<html><body><script>var FB_PUBLIC_LOAD_DATA_ = ${JSON.stringify(sampleData)};</script></body></html>`;
  const parsed = parseGoogleFormHtml(html, 'https://docs.google.com/forms/d/e/1FAIpQLTest/viewform');

  assert.equal(parsed.title, 'แบบประเมินโครงการรับน้อง 69');
  assert.equal(parsed.requiresSignIn, false);
  assert.equal(parsed.fields.length, 6);
  assert.equal(parsed.fields[0].fieldId, 'entry.111111');
  assert.equal(parsed.fields[0].inferredType, 'text');
  assert.equal(parsed.fields[1].fieldId, 'entry.222222');
  assert.equal(parsed.fields[1].inferredType, 'likert');
  assert.deepEqual(parsed.fields[1].scaleLabels, ['น้อยที่สุด', '', '', '', 'มากที่สุด']);
  assert.equal(parsed.fields[2].inferredType, 'multiple_select');
  assert.equal(parsed.fields[2].allowOther, true);
  assert.equal(parsed.fields[3].fieldId, 'entry.444441');
  assert.equal(parsed.fields[3].sectionTitle, 'ส่วนที่ 2: ประเมินวิทยากร');
  assert.equal(parsed.fields[3].pageIndex, 1);
  assert.equal(parsed.fields[5].inferredType, 'textarea');
});

test('parseMicrosoftFormPayload parses choices, ratings, text, and matrix rows', () => {
  const payload = {
    title: 'ประเมินอบรม AI',
    description: 'แบบประเมินจาก Microsoft Forms',
    questions: [
      { id: 'r1', order: 1, type: 'Question.TextField', title: 'รหัสนักศึกษา', required: true, questionInfo: '{"Multiline":false}' },
      { id: 'r2', order: 2, type: 'Question.Rating', title: 'ความพึงพอใจโดยรวม', required: true, questionInfo: '{"Length":5}' },
      {
        id: 'r3',
        order: 3,
        type: 'Question.Choice',
        title: 'หัวข้อที่สนใจเพิ่มเติม',
        required: false,
        questionInfo: JSON.stringify({ ChoiceType: 2, AllowOtherAnswer: true, Choices: [{ Description: 'Web' }, { Description: 'AI' }] }),
      },
    ],
  };
  const parsed = parseMicrosoftFormPayload(payload);
  assert.equal(parsed.provider, 'microsoft_forms');
  assert.equal(parsed.fields.length, 3);
  assert.equal(parsed.fields[0].inferredType, 'text');
  assert.equal(parsed.fields[1].inferredType, 'likert');
  assert.equal(parsed.fields[2].inferredType, 'multiple_select');
  assert.equal(parsed.fields[2].allowOther, true);
});

test('parsePastedFormText parses Thai numbered questions, options, and scale hints', () => {
  const text = `
แบบประเมินกิจกรรมค่าย
1. รหัสนักศึกษา *
2. ระดับความพึงพอใจโดยรวม (1-5) *
3. ท่านรู้จักกิจกรรมนี้จากช่องทางใด
- Instagram
- Facebook
- อื่นๆ
4. ข้อเสนอแนะเพิ่มเติม
`;
  const parsed = parsePastedFormText(text, 'microsoft_forms');
  assert.equal(parsed.title, 'แบบประเมินกิจกรรมค่าย');
  assert.equal(parsed.fields.length, 4);
  assert.equal(parsed.fields[0].required, true);
  assert.equal(parsed.fields[1].inferredType, 'likert');
  assert.equal(parsed.fields[2].inferredType, 'single_select');
  assert.deepEqual(parsed.fields[2].options, ['Instagram', 'Facebook']);
  assert.equal(parsed.fields[2].allowOther, true);
  assert.equal(parsed.fields[3].inferredType, 'textarea');
});

test('convertExternalFieldsToSurvey auto-maps profile fields and creates survey questions for the rest', () => {
  const parsed = parsePastedFormText(`
1. รหัสนักศึกษา *
2. ความพึงพอใจต่อเนื้อหากิจกรรม (1-5) *
3. ข้อเสนอแนะเพิ่มเติม
`);
  const converted = convertExternalFieldsToSurvey(parsed.fields);
  assert.equal(converted.questions.length, 2);
  assert.equal(converted.mappings.length, 3);
  assert.equal(converted.mappings[0].source, 'profile');
  assert.equal(converted.mappings[0].profileField, 'studentId');
  assert.equal(converted.mappings[1].source, 'question');
  assert.equal(converted.mappings[1].questionId, converted.questions[0].id);
});

test('heuristicMatchExternalFields matches existing questions and maps likert 1..5 to Thai choice labels', () => {
  const existing: SurveyQuestion[] = [
    {
      id: 'q_sat',
      type: 'likert',
      question: 'ความพึงพอใจต่อกิจกรรมโดยรวม',
      presentation: { shape: 'star', levels: 5, startFrom: 1 },
    },
    { id: 'q_fb', type: 'textarea', question: 'ข้อเสนอแนะเพิ่มเติม' },
  ];
  const extFields = [
    { fieldId: 'entry.1', label: 'รหัสนักศึกษา', inferredType: 'text' as const },
    {
      fieldId: 'entry.2',
      label: 'ระดับความพึงพอใจต่อกิจกรรมโดยรวม',
      inferredType: 'single_select' as const,
      options: ['มากที่สุด', 'มาก', 'ปานกลาง', 'น้อย', 'น้อยที่สุด'],
    },
    { fieldId: 'entry.3', label: 'ข้อเสนอแนะเพิ่มเติม', inferredType: 'textarea' as const },
  ];
  const mappings = heuristicMatchExternalFields(extFields, existing);
  assert.equal(mappings[0].source, 'profile');
  assert.equal(mappings[0].profileField, 'studentId');
  assert.equal(mappings[1].source, 'question');
  assert.equal(mappings[1].questionId, 'q_sat');
  assert.equal(mappings[1].optionValueMap?.['5'], 'มากที่สุด');
  assert.equal(mappings[1].optionValueMap?.['1'], 'น้อยที่สุด');
  assert.equal(mappings[2].questionId, 'q_fb');
});

test('resolveExternalSubmissionValues + buildExternalPrefillUrl + buildGoogleFormPostBody work end to end', () => {
  const questions: SurveyQuestion[] = [
    { id: 'q1', type: 'likert', question: 'ความพึงพอใจ' },
    { id: 'q2', type: 'multiple_select', question: 'ช่องทาง', options: ['IG', 'FB'], allowOther: true },
  ];
  const extCfg: ExternalFormConfig = {
    enabled: true,
    provider: 'google_forms',
    mode: 'mirror',
    formUrl: 'https://docs.google.com/forms/d/e/1FAIpQLTest/viewform',
    submitUrl: 'https://docs.google.com/forms/d/e/1FAIpQLTest/formResponse',
    fields: [
      { fieldId: 'entry.10', label: 'รหัสนักศึกษา', inferredType: 'text', pageIndex: 0 },
      { fieldId: 'entry.20', label: 'ความพึงพอใจ', inferredType: 'single_select', pageIndex: 0 },
      { fieldId: 'entry.30', label: 'ช่องทาง', inferredType: 'multiple_select', pageIndex: 1 },
    ],
    mappings: [
      { externalFieldId: 'entry.10', externalLabel: 'รหัสนักศึกษา', source: 'profile', profileField: 'studentId' },
      {
        externalFieldId: 'entry.20',
        externalLabel: 'ความพึงพอใจ',
        source: 'question',
        questionId: 'q1',
        optionValueMap: { '5': 'มากที่สุด' },
      },
      { externalFieldId: 'entry.30', externalLabel: 'ช่องทาง', source: 'question', questionId: 'q2' },
    ],
  };

  const entries = resolveExternalSubmissionValues({
    externalForm: extCfg,
    questions,
    answers: { q1: '5', q2: ['IG', '__other__'] },
    otherAnswers: { q2: 'ป้ายหน้าคณะ' },
    profile: { studentId: '6910210016' },
  });

  const prefill = buildExternalPrefillUrl(extCfg, entries);
  assert.equal(prefill.supportsPrefill, true);
  assert.match(prefill.url, /usp=pp_url/);
  assert.match(prefill.url, /entry\.10=6910210016/);
  assert.match(prefill.url, /entry\.30=__other_option__/);

  const body = buildGoogleFormPostBody(entries, extCfg.fields);
  assert.equal(body.get('entry.10'), '6910210016');
  assert.equal(body.get('entry.20'), 'มากที่สุด');
  assert.deepEqual(body.getAll('entry.30'), ['IG', '__other_option__']);
  assert.equal(body.get('entry.30.other_option_response'), 'ป้ายหน้าคณะ');
  assert.equal(body.get('pageHistory'), '0,1');
});

test('sanitizeSurveyConfigForPublic strips completionCode and getSurveyWindowStatus allows external direct_gate', () => {
  const cfg: { enabled: boolean; questions: never[]; externalForm: ExternalFormConfig } = {
    enabled: true,
    questions: [],
    externalForm: {
      enabled: true,
      provider: 'microsoft_forms',
      mode: 'direct_gate',
      formUrl: 'https://forms.office.com/r/abc',
      completionCode: 'PSU2026',
    },
  };
  assert.equal(hasExternalSurveyEnabled(cfg), true);

  const pub = sanitizeSurveyConfigForPublic(cfg);
  assert.equal(pub.externalForm.completionCode, undefined);
  assert.equal(pub.externalForm.hasCompletionCode, true);

  const win = getSurveyWindowStatus({
    enabled: true,
    questionsLength: 0,
    hasExternalForm: hasExternalSurveyEnabled(cfg),
    openAt: '2026-12-20T00:00:00.000Z',
    closeAt: '2026-12-22T00:00:00.000Z',
    now: new Date('2026-12-21T00:00:00.000Z'),
  });
  assert.equal(win.enabled, true);
  assert.equal(win.open, true);
});

test('compareExternalFormSchemas detects removed fields, label changes, and broken option mappings', () => {
  const savedFields = [
    { fieldId: 'entry.1', label: 'รหัสนักศึกษา', inferredType: 'text' as const, required: true },
    { fieldId: 'entry.2', label: 'ความพึงพอใจ', inferredType: 'single_select' as const, options: ['ดีมาก', 'ดี'] },
  ];
  const savedMappings = [
    { externalFieldId: 'entry.1', externalLabel: 'รหัสนักศึกษา', source: 'profile' as const, profileField: 'studentId' as const },
    { externalFieldId: 'entry.2', externalLabel: 'ความพึงพอใจ', source: 'question' as const, questionId: 'q1', optionValueMap: { '5': 'ดีมาก' } },
  ];
  const liveFields = [
    { fieldId: 'entry.2', label: 'ระดับความพึงพอใจใหม่', inferredType: 'single_select' as const, options: ['มากที่สุด', 'ดี'] },
    { fieldId: 'entry.3', label: 'ข้อเสนอแนะ', inferredType: 'textarea' as const },
  ];

  const drift = compareExternalFormSchemas(savedFields, savedMappings, liveFields);
  assert.equal(drift.hasDrift, true);
  assert.equal(drift.addedFields.length, 1);
  assert.equal(drift.removedFields.length, 1);
  assert.equal(drift.changedLabels.length, 1);
  assert.equal(drift.changedOptions.length, 1);
  assert.equal(drift.brokenMappings.length, 2);
});

test('buildDryRunPreview generates sample prefill URL and detects unmapped required fields', () => {
  const questions: SurveyQuestion[] = [
    { id: 'q1', type: 'likert', question: 'ความพึงพอใจ', presentation: { shape: 'circle', levels: 5, startFrom: 1 } },
  ];
  const extCfg: ExternalFormConfig = {
    enabled: true,
    provider: 'google_forms',
    mode: 'mirror',
    formUrl: 'https://docs.google.com/forms/d/e/1FAIpQLTest/viewform',
    fields: [
      { fieldId: 'entry.10', label: 'ความพึงพอใจ', inferredType: 'likert', required: true },
      { fieldId: 'entry.20', label: 'คำถามจำเป็นที่ยังไม่แมป', inferredType: 'text', required: true },
    ],
    mappings: [
      { externalFieldId: 'entry.10', externalLabel: 'ความพึงพอใจ', source: 'question', questionId: 'q1' },
      { externalFieldId: 'entry.20', externalLabel: 'คำถามจำเป็นที่ยังไม่แมป', source: 'skip' },
    ],
  };

  const dry = buildDryRunPreview(extCfg, questions);
  assert.equal(dry.supportsPrefill, true);
  assert.match(dry.prefillUrl, /entry\.10=5/);
  assert.equal(dry.unmappedRequiredFields.length, 1);
  assert.equal(dry.unmappedRequiredFields[0].fieldId, 'entry.20');
});

test('parseGoogleFormHtml flags closed Google Forms cleanly', () => {
  const closedHtml = '<html><body><div>แบบฟอร์มนี้ไม่รับคำตอบแล้ว — No longer accepting responses</div></body></html>';
  const parsed = parseGoogleFormHtml(closedHtml, 'https://docs.google.com/forms/d/e/closed/viewform');
  assert.equal(parsed.isClosed, true);
  assert.equal(parsed.fields.length, 0);
  assert.match(parsed.warnings[0], /ปิดรับคำตอบแล้ว/);
});

test('parseExternalResponseSheetRows infers Likert, choice, multi-select, text, and normalizes Thai values + BE timestamps', () => {
  const headers = [
    'ประทับเวลา',
    'ที่อยู่อีเมล',
    'รหัสนักศึกษา',
    'ชื่อ-นามสกุล',
    'ความพึงพอใจโดยรวม',
    'ความพึงพอใจด้านสถานที่',
    'ช่องทางที่ทราบข่าว',
    'ข้อเสนอแนะเพิ่มเติม',
  ];
  const rows = [
    ['20/12/2569 18:15:00', '6910210016@psu.ac.th', '6910210016', 'นายกฤตภาส ทองศรี', '5', 'มากที่สุด', 'Instagram, เพื่อนชวน', 'กิจกรรมสนุกมากครับ อยากให้จัดอีกในปีหน้า'],
    ['20/12/2569 18:16:30', '6910210019@psu.ac.th', '6910210019', 'นายกฤษนัย ศรีสุวรรณ', '4', 'มาก', 'Instagram', 'อาหารอร่อยและวิทยากรอธิบายเข้าใจง่ายมากครับ'],
    ['20/12/2569 18:18:00', '6910210020@psu.ac.th', '6910210020', 'นางสาวกวินทิพย์ ใจสบาย', '5', 'มากที่สุด', 'เพื่อนชวน', 'ดีมากครับ'],
  ];

  const parsed = parseExternalResponseSheetRows(headers, rows);
  assert.equal(parsed.rowCount, 3);
  assert.equal(parsed.fields.length, 4);
  assert.equal(parsed.fields[0].inferredType, 'likert');
  assert.equal(parsed.fields[1].inferredType, 'likert');
  assert.equal(parsed.fields[2].inferredType, 'multiple_select');
  assert.equal(parsed.fields[3].inferredType, 'textarea');

  assert.equal(normalizeSheetCellToSurveyValue('มากที่สุด', { type: 'likert' }), '5');
  assert.equal(normalizeSheetCellToSurveyValue('4 - มาก', { type: 'likert' }), '4');
  assert.deepEqual(normalizeSheetCellToSurveyValue('Instagram, เพื่อนชวน', { type: 'multiple_select' }), ['Instagram', 'เพื่อนชวน']);

  const ts = parseSheetTimestamp('20/12/2569 18:15:00');
  assert.ok(ts);
  assert.equal(ts.getUTCFullYear(), 2026);
  assert.equal(ts.getUTCMonth(), 11);
  assert.equal(ts.getUTCDate(), 20);
});

test('extractSpreadsheetGid extracts tab gid from query or hash and sanitizeSurveyConfigForPublic strips webhook secret', () => {
  assert.equal(
    extractSpreadsheetGid(
      'https://docs.google.com/spreadsheets/d/1SBGV5JfapW3w-vwHjHvQ0n37htme0m5r9ljlQpQpe98/edit?gid=1895653869#gid=1895653869'
    ),
    1895653869
  );
  assert.equal(
    extractSpreadsheetGid('https://docs.google.com/spreadsheets/d/abc123/edit#gid=0'),
    0
  );
  assert.equal(
    extractSpreadsheetGid('https://docs.google.com/spreadsheets/d/abc123/edit'),
    null
  );

  const cfg: { enabled: boolean; questions: never[]; externalForm: ExternalFormConfig } = {
    enabled: false,
    questions: [],
    externalForm: {
      enabled: false,
      provider: 'google_forms',
      mode: 'direct_gate',
      formUrl: '',
      responseSheetUrl: 'https://docs.google.com/spreadsheets/d/abc123/edit?gid=42',
      sheetWebhookSecret: 'super-secret-token-xyz',
      lastSheetFingerprint: 'sha256-deadbeef',
      autoSyncSheet: true,
    },
  };
  const pub = sanitizeSurveyConfigForPublic(cfg);
  assert.equal(pub.externalForm.responseSheetUrl, undefined);
  assert.equal(pub.externalForm.sheetWebhookSecret, undefined);
  assert.equal(pub.externalForm.lastSheetFingerprint, undefined);
  assert.equal(pub.externalForm.hasResponseSheet, true);
  assert.equal(pub.externalForm.hasSheetWebhook, true);

  const script = buildSurveySheetAppsScript({
    webhookUrl: 'https://event.psuscc.club/api/webhooks/survey-sheet',
    activityCode: 'act69',
    secret: 'tok_123',
  });
  assert.match(script, /https:\/\/event\.psuscc\.club\/api\/webhooks\/survey-sheet/);
  assert.match(script, /"ACT69"/);
  assert.match(script, /"tok_123"/);
  assert.match(script, /onFormSubmit\(\)/);
  assert.match(script, /onChange\(\)/);
});
