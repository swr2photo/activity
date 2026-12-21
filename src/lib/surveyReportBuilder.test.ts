import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSurveyReportHtml,
  buildSurveyReportWordDoc,
  computeSurveyReportStats,
  interpretLikertMean,
} from './surveyReportBuilder.ts';
import type { SurveyQuestion } from './surveyModel.ts';

test('interpretLikertMean uses standard Thai 5-level rubric', () => {
  assert.equal(interpretLikertMean(4.65), 'มากที่สุด');
  assert.equal(interpretLikertMean(4.0), 'มาก');
  assert.equal(interpretLikertMean(3.1), 'ปานกลาง');
  assert.equal(interpretLikertMean(2.0), 'น้อย');
  assert.equal(interpretLikertMean(1.2), 'น้อยที่สุด');
});

test('computeSurveyReportStats + HTML/Word builders produce accurate metrics and charts', () => {
  const questions: SurveyQuestion[] = [
    { id: 'q1', type: 'likert', question: 'ความพึงพอใจเนื้อหา', presentation: { shape: 'circle', levels: 5, startFrom: 1 } },
    { id: 'q2', type: 'single_select', question: 'ช่องทางทราบข่าว', options: ['IG', 'เพื่อน'] },
    { id: 'q3', type: 'textarea', question: 'ข้อเสนอแนะ' },
  ];
  const responses = [
    { answers: { q1: '5', q2: 'IG', q3: 'จัดกิจกรรมดีมากครับ' } },
    { answers: { q1: '4', q2: 'IG', q3: 'อาหารอร่อย' } },
    { answers: { q1: '5', q2: 'เพื่อน', q3: '-' } },
  ];

  const stats = computeSurveyReportStats({
    activityName: 'รับน้องปี 69',
    activityCode: 'RN69',
    totalAttendees: 4,
    questions,
    responses,
  });

  assert.equal(stats.totalResponses, 3);
  assert.equal(stats.responseRatePct, 75);
  assert.equal(stats.likertRows.length, 1);
  assert.equal(stats.likertRows[0].mean, 4.67);
  assert.equal(stats.likertRows[0].interpretation, 'มากที่สุด');
  assert.equal(stats.choiceBlocks[0].items[0].label, 'IG');
  assert.equal(stats.choiceBlocks[0].items[0].count, 2);
  assert.equal(stats.textBlocks[0].comments.length, 2); // '-' filtered out

  const html = buildSurveyReportHtml({
    activityName: 'รับน้องปี 69',
    activityCode: 'RN69',
    totalAttendees: 4,
    questions,
    responses,
    aiSummary: {
      headline: 'ภาพรวมดีเยี่ยม',
      executiveSummary: 'ผู้เข้าร่วมพึงพอใจมากที่สุด',
      strengths: ['เนื้อหาดี'],
      improvements: ['เพิ่มเวลา'],
      actionItems: ['เตรียมไมค์เพิ่ม'],
      model: 'qwen/qwen4-max',
    },
  });
  assert.match(html, /รายงานสรุปผลแบบประเมินโครงการ/);
  assert.match(html, /<svg /);
  assert.match(html, /qwen\/qwen4-max/);

  const doc = buildSurveyReportWordDoc({
    activityName: 'รับน้องปี 69',
    activityCode: 'RN69',
    questions,
    responses,
  });
  assert.equal(doc.startsWith('\uFEFF'), true);
  assert.match(doc, /urn:schemas-microsoft-com:office:word/);
});
