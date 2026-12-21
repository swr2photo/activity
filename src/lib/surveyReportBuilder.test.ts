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

test('computeSurveyReportStats + formal monochrome HTML/Word builders produce standard official reports', () => {
  const questions: SurveyQuestion[] = [
    { id: 'q1', type: 'likert', question: 'ความพึงพอใจเนื้อหา', presentation: { shape: 'circle', levels: 5, startFrom: 1 } },
    { id: 'q2', type: 'single_select', question: 'ช่องทางทราบข่าว', options: ['IG', 'เพื่อน'] },
    { id: 'q3', type: 'number', question: 'จำนวนชั่วโมงที่คาดหวัง' },
    { id: 'q4', type: 'textarea', question: 'ข้อเสนอแนะ' },
  ];
  const responses = [
    { answers: { q1: '5', q2: 'IG', q3: '3', q4: 'จัดกิจกรรมดีมากครับ' } },
    { answers: { q1: '4', q2: 'IG', q3: '4', q4: 'อาหารอร่อย' } },
    { answers: { q1: '5', q2: 'เพื่อน', q3: '5', q4: '-' } },
  ];

  const stats = computeSurveyReportStats({
    activityName: 'รับน้องปี 69',
    activityCode: 'RN69',
    department: 'คณะวิทยาศาสตร์',
    totalAttendees: 4,
    questions,
    responses,
  });

  assert.equal(stats.totalResponses, 3);
  assert.equal(stats.responseRatePct, 75);
  assert.equal(stats.likertRows.length, 1);
  assert.equal(stats.likertRows[0].mean, 4.67);
  assert.equal(stats.likertRows[0].interpretation, 'มากที่สุด');
  assert.equal(stats.overallSd, 0.47);
  assert.equal(stats.choiceBlocks[0].items[0].label, 'IG');
  assert.equal(stats.choiceBlocks[0].items[0].count, 2);
  assert.equal(stats.numberRows.length, 1);
  assert.equal(stats.numberRows[0].mean, 4);
  assert.equal(stats.textBlocks[0].comments.length, 2); // '-' filtered out

  const html = buildSurveyReportHtml({
    activityName: 'รับน้องปี 69',
    activityCode: 'RN69',
    department: 'คณะวิทยาศาสตร์',
    location: 'อาคารเรียนรวม BSc',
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

  // โครงสร้างรายงานทางการและลำดับส่วน/ตารางที่เป็นระเบียบ
  assert.match(html, /รายงานสรุปผลการประเมินความพึงพอใจโครงการ\/กิจกรรม/);
  assert.match(html, /ส่วนที่ 1 ข้อมูลทั่วไปและภาพรวมการตอบแบบประเมิน/);
  assert.match(html, /ส่วนที่ 2 ผลการประเมินความพึงพอใจรายประเด็น/);
  assert.match(html, /ส่วนที่ 3 ผลการวิเคราะห์ข้อมูลแบบเลือกตอบ/);
  assert.match(html, /ส่วนที่ 4 ผลการวิเคราะห์ข้อมูลเชิงตัวเลข/);
  assert.match(html, /ส่วนที่ 5 ความคิดเห็นและข้อเสนอแนะเพิ่มเติมจากผู้เข้าร่วม/);
  assert.match(html, /ส่วนที่ 6 บทสรุปผลการประเมินและข้อเสนอแนะเชิงวิเคราะห์/);
  assert.match(html, /ตารางที่ 1/);
  assert.match(html, /ตารางที่ 2/);
  assert.match(html, /ลงชื่อ .* ผู้จัดทำรายงาน/);

  // ปลอดสีตกแต่ง กล่องการ์ด และกราฟสีที่ไม่จำเป็น
  assert.doesNotMatch(html, /#2563eb|#eef2ff|#1e3a5f|#1e293b|#e0e7ff/i);
  assert.doesNotMatch(html, /<svg /i);
  assert.doesNotMatch(html, /kpi-grid|ai-box|class="pill"/);
  assert.doesNotMatch(html, /qwen\/qwen4-max/);

  const doc = buildSurveyReportWordDoc({
    activityName: 'รับน้องปี 69',
    activityCode: 'RN69',
    department: 'คณะวิทยาศาสตร์',
    questions,
    responses,
  });
  assert.equal(doc.startsWith('\uFEFF'), true);
  assert.match(doc, /urn:schemas-microsoft-com:office:word/);
  assert.match(doc, /WordSection1/);
  assert.doesNotMatch(doc, /window\.print/);
});
