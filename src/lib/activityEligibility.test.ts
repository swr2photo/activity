import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ACTIVITY_ACCESS_RULES,
  describeActivityAccessRules,
  evaluateActivityAccess,
  normalizeActivityAccessRules,
  parseAccessIdentityList,
  publicActivityAccessRules,
} from './activityEligibility.ts';

test('normalizeActivityAccessRules และ publicActivityAccessRules จัดการข้อมูลและซ่อนรายชื่อส่วนตัว', () => {
  const norm = normalizeActivityAccessRules({
    requirePreSignup: true,
    preSignupFormIds: ['895b4550-2e07-475b-97ad-03d2cdbd9b76', 'invalid-id'],
    preSignupEventKey: 'RubNong-69',
    requirePreSignupApproved: true,
    audience: 'psu_student',
    allowedPrefixes: ['69', '68', 'abc'],
    requireRoster: true,
    allowList: ['6910210001', 'VIP@PSU.AC.TH'],
    denyList: ['6910210999'],
  });
  assert.deepEqual(norm.preSignupFormIds, ['895b4550-2e07-475b-97ad-03d2cdbd9b76']);
  assert.equal(norm.preSignupEventKey, 'rubnong-69');
  assert.deepEqual(norm.allowedPrefixes, ['69', '68']);
  assert.deepEqual(norm.allowList, ['6910210001', 'vip@psu.ac.th']);

  const pub = publicActivityAccessRules(norm) as Record<string, unknown>;
  assert.equal('allowList' in pub, false);
  assert.equal('denyList' in pub, false);
  assert.equal(pub.requirePreSignup, true);
});

test('evaluateActivityAccess: บังคับสมัครล่วงหน้า (requirePreSignup) แยกสถานะครบถ้วน', () => {
  const rules = {
    ...DEFAULT_ACTIVITY_ACCESS_RULES,
    requirePreSignup: true,
    requirePreSignupApproved: true,
  };

  assert.equal(
    evaluateActivityAccess({ rules, email: '6910210001@psu.ac.th', preSignupState: 'none' }).code,
    'PRE_SIGNUP_REQUIRED'
  );
  assert.equal(
    evaluateActivityAccess({ rules, email: '6910210001@psu.ac.th', preSignupState: 'declined' }).code,
    'PRE_SIGNUP_DECLINED'
  );
  assert.equal(
    evaluateActivityAccess({ rules, email: '6910210001@psu.ac.th', preSignupState: 'rejected' }).code,
    'PRE_SIGNUP_REJECTED'
  );
  assert.equal(
    evaluateActivityAccess({ rules, email: '6910210001@psu.ac.th', preSignupState: 'submitted' }).code,
    'PRE_SIGNUP_NOT_APPROVED'
  );
  assert.equal(
    evaluateActivityAccess({ rules, email: '6910210001@psu.ac.th', preSignupState: 'approved' }).eligible,
    true
  );

  // ปิด requirePreSignupApproved -> แค่ submitted ก็ผ่าน
  const relaxed = { ...rules, requirePreSignupApproved: false };
  assert.equal(
    evaluateActivityAccess({ rules: relaxed, email: '6910210001@psu.ac.th', preSignupState: 'submitted' }).eligible,
    true
  );
});

test('evaluateActivityAccess: ตรวจ audience, allowedPrefixes, requireRoster และ allowList/denyList', () => {
  const rules = {
    ...DEFAULT_ACTIVITY_ACCESS_RULES,
    audience: 'psu_student' as const,
    allowedPrefixes: ['69', '68'],
    requireRoster: true,
    requirePreSignup: true,
    allowList: ['6710210317'],
    denyList: ['6910210999'],
  };

  // denyList ชนะทุกอย่าง
  assert.equal(
    evaluateActivityAccess({
      rules,
      email: '6910210999@psu.ac.th',
      inRoster: true,
      preSignupState: 'approved',
    }).code,
    'DENY_LIST'
  );

  // allowList ผ่านเป็นกรณีพิเศษแม้เป็นรหัส 67 และไม่ได้สมัครล่วงหน้า
  const vip = evaluateActivityAccess({
    rules,
    email: '6710210317@psu.ac.th',
    inRoster: false,
    preSignupState: 'none',
  });
  assert.equal(vip.eligible, true);
  assert.equal(vip.code, 'ALLOW_LIST');

  // รหัส 66 ไม่อยู่ใน allowedPrefixes
  assert.equal(
    evaluateActivityAccess({
      rules,
      email: '6610210001@psu.ac.th',
      inRoster: true,
      preSignupState: 'approved',
    }).code,
    'PREFIX_MISMATCH'
  );

  // ไม่มีชื่อใน roster
  assert.equal(
    evaluateActivityAccess({
      rules,
      email: '6910210001@psu.ac.th',
      inRoster: false,
      preSignupState: 'approved',
    }).code,
    'NOT_IN_ROSTER'
  );

  // บุคลากรไม่ใช่รหัสนักศึกษา
  assert.equal(
    evaluateActivityAccess({
      rules,
      email: 'staff@psu.ac.th',
      inRoster: true,
      preSignupState: 'approved',
    }).code,
    'PSU_STUDENT_ONLY'
  );
});

test('describeActivityAccessRules และ parseAccessIdentityList ทำงานถูกต้อง', () => {
  assert.deepEqual(parseAccessIdentityList('6910210001\n6810210002, Test@PSU.AC.TH'), [
    '6910210001',
    '6810210002',
    'test@psu.ac.th',
  ]);
  const desc = describeActivityAccessRules(
    {
      ...DEFAULT_ACTIVITY_ACCESS_RULES,
      requirePreSignup: true,
      allowedPrefixes: ['69', '68'],
    },
    { formTitles: ['รับน้องปี 1'] }
  );
  assert.ok(desc.includes('เฉพาะผู้ที่สมัครเข้าร่วมงานล่วงหน้าไว้แล้ว (รับน้องปี 1)'));
  assert.ok(desc.includes('69, 68'));
});

test('allowListOnly: only listed people may register', () => {
  const rules = { allowList: ['6710210317', 'guest@gmail.com'], allowListOnly: true };
  assert.equal(evaluateActivityAccess({ rules, email: '6710210317@psu.ac.th' } as never).eligible, true);
  assert.equal(evaluateActivityAccess({ rules, email: 'guest@gmail.com' } as never).eligible, true);
  const out = evaluateActivityAccess({ rules, email: '6710210318@psu.ac.th' } as never);
  assert.equal(out.eligible, false);
  assert.equal(out.code, 'NOT_IN_ALLOW_LIST');
  // deny list still wins
  const both = { ...rules, denyList: ['6710210317'] };
  assert.equal(evaluateActivityAccess({ rules: both, email: '6710210317@psu.ac.th' } as never).code, 'DENY_LIST');
  // public rules keep the flag but not the list
  const pub = publicActivityAccessRules(rules) as Record<string, unknown>;
  assert.equal(pub.allowListOnly, true);
  assert.equal('allowList' in pub, false);
});
