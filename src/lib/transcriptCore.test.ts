import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFormalTranscriptRosterHtml,
  buildFormalTranscriptRosterWordDoc,
  createDefaultTranscriptConfig,
  matchPsuTranscriptNotificationText,
  parseBulkStudentIds,
  reconcileTranscriptParticipants,
} from './transcriptCore.ts';

test('reconcileTranscriptParticipants flags checkin_no_survey and survey_no_checkin and applies policies + admin overrides', () => {
  const cfg = createDefaultTranscriptConfig('RN69', { activityName: 'รับน้องปี 69', hasSurvey: true });
  cfg.hours = 6;
  cfg.checkinNoSurveyPolicy = 'review';
  cfg.surveyNoCheckinPolicy = 'deny';

  const { rows, summary } = reconcileTranscriptParticipants({
    config: cfg,
    checkins: [
      { userId: 'u1', studentId: '6910210001', firstName: 'สมชาย', lastName: 'ครบถ้วน', email: '6910210001@psu.ac.th', registeredAt: '2026-12-20T09:00:00Z' },
      { userId: 'u2', studentId: '6910210002', firstName: 'สมหญิง', lastName: 'ไม่ประเมิน', email: '6910210002@psu.ac.th', registeredAt: '2026-12-20T09:05:00Z' },
      { userId: 'u4', studentId: '6910210004', firstName: 'อนุมัติ', lastName: 'อนุโลม', email: '6910210004@psu.ac.th', registeredAt: '2026-12-20T09:10:00Z' },
    ],
    surveys: [
      // u1 มาจากชีตคำตอบที่นำเข้า (userId ต่าง แต่ studentId ตรง → ต้องรวมเป็นคนเดียวกัน!)
      { userId: 'sheet_sid:6910210001', studentId: '6910210001', userName: 'สมชาย ครบถ้วน', submittedAt: '2026-12-20T18:00:00Z', importedFromSheet: true },
      // u3 ทำแบบประเมินแต่ไม่เคยเช็กอิน
      { userId: 'u3', studentId: '6910210003', userName: 'ไม่เช็กอิน แต่ประเมิน', submittedAt: '2026-12-20T18:05:00Z' },
    ],
    entries: [
      {
        activityCode: 'RN69',
        personKey: 'sid:6910210004',
        userId: 'u4',
        studentId: '6910210004',
        email: '6910210004@psu.ac.th',
        fullName: 'อนุมัติ อนุโลม',
        department: 'วิทยาการคอมพิวเตอร์',
        adminDecision: 'approved',
        adminReason: 'ทำแบบประเมินกระดาษหน้างาน',
        decidedBy: 'admin@psu.ac.th',
        decidedAt: '2026-12-21T01:00:00Z',
        uniStatus: 'recorded',
        uniRecordedAt: '2026-12-21T02:00:00Z',
        uniUpdatedBy: 'admin@psu.ac.th',
        studentCheckStatus: 'confirmed',
        studentCheckedAt: '2026-12-21T03:00:00Z',
        studentCheckNote: 'ขึ้นแล้ว 6 ชม.',
      },
    ],
  });

  assert.equal(summary.total, 4);
  assert.equal(summary.completeCount, 1);
  assert.equal(summary.checkinNoSurveyCount, 2);
  assert.equal(summary.surveyNoCheckinCount, 1);
  assert.equal(summary.flaggedCount, 3);
  assert.equal(summary.approvedCount, 2); // u1 (complete) + u4 (manual override)
  assert.equal(summary.pendingCount, 1); // u2 (checkin_no_survey → review)
  assert.equal(summary.deniedCount, 1); // u3 (survey_no_checkin → deny)
  assert.equal(summary.recordedUniCount, 1);
  assert.equal(summary.studentConfirmedCount, 1);

  const r1 = rows.find((r) => r.studentId === '6910210001')!;
  assert.equal(r1.auditFlag, 'complete');
  assert.equal(r1.flagged, false);
  assert.equal(r1.effectiveDecision, 'approved');
  assert.equal(r1.surveyImportedFromSheet, true);

  const r2 = rows.find((r) => r.studentId === '6910210002')!;
  assert.equal(r2.auditFlag, 'checkin_no_survey');
  assert.equal(r2.flagged, true);
  assert.equal(r2.effectiveDecision, 'pending');

  const r3 = rows.find((r) => r.studentId === '6910210003')!;
  assert.equal(r3.auditFlag, 'survey_no_checkin');
  assert.equal(r3.flagged, true);
  assert.equal(r3.effectiveDecision, 'denied');

  const r4 = rows.find((r) => r.studentId === '6910210004')!;
  assert.equal(r4.auditFlag, 'checkin_no_survey');
  assert.equal(r4.effectiveDecision, 'approved');
  assert.equal(r4.uniStatus, 'recorded');
  assert.equal(r4.studentCheckStatus, 'confirmed');
});

test('matchPsuTranscriptNotificationText matches pasted PSU Transcript notifications by code and Thai title', () => {
  const pasted = [
    'การแจ้งเตือนระบบทรานสคริปต์กิจกรรม ม.อ.',
    'ได้รับการบันทึกชั่วโมงกิจกรรม โครงการรับน้องใหม่ ประจำปีการศึกษา 2569 (6 ชั่วโมง) แล้ว',
    'บันทึกข้อมูลรหัสโครงการ SC69-012 อบรมความปลอดภัยห้องปฏิบัติการ เรียบร้อย',
  ].join('\n');

  const matches = matchPsuTranscriptNotificationText(pasted, [
    { activityCode: 'RN69', activityName: 'โครงการรับน้องใหม่ ประจำปีการศึกษา 2569' },
    { activityCode: 'LAB69', activityName: 'อบรมแล็บ', transcriptCode: 'SC69-012' },
    { activityCode: 'OTHER', activityName: 'ค่ายอาสาพัฒนาชนบท' },
  ]);

  assert.equal(matches.length, 2);
  assert.equal(matches[0].activityCode, 'RN69');
  assert.equal(matches[1].activityCode, 'LAB69');
  assert.equal(matches[1].matchedBy, 'transcript_code');
});

test('parseBulkStudentIds and formal monochrome roster export work cleanly', () => {
  const ids = parseBulkStudentIds('6910210001, 6910210002\nนายสมชาย 6910210001 6810210999');
  assert.deepEqual(ids, ['6910210001', '6910210002', '6810210999']);

  const cfg = createDefaultTranscriptConfig('RN69', { activityName: 'รับน้องปี 69' });
  cfg.hours = 6;
  const { rows } = reconcileTranscriptParticipants({
    config: cfg,
    checkins: [{ userId: 'u1', studentId: '6910210001', firstName: 'สมชาย', lastName: 'ใจดี' }],
    surveys: [{ userId: 'u1', studentId: '6910210001', userName: 'สมชาย ใจดี' }],
    entries: [],
  });

  const html = buildFormalTranscriptRosterHtml({
    activityName: 'รับน้องปี 69',
    activityCode: 'RN69',
    department: 'คณะวิทยาศาสตร์',
    config: cfg,
    rows,
  });
  assert.match(html, /บัญชีรายชื่อนักศึกษาผู้มีสิทธิ์บันทึกทรานสคริปต์กิจกรรม/);
  assert.match(html, /6910210001/);
  assert.doesNotMatch(html, /#2563eb|#eef2ff/i);

  const doc = buildFormalTranscriptRosterWordDoc({
    activityName: 'รับน้องปี 69',
    activityCode: 'RN69',
    config: cfg,
    rows,
  });
  assert.equal(doc.startsWith('\uFEFF'), true);
  assert.match(doc, /urn:schemas-microsoft-com:office:word/);
});
