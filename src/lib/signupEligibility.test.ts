import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  describeEligibility,
  evaluateEligibility,
  normalizeEligibilityRules,
  parseIdentifierTokens,
  publicEligibilityRules,
} from './signupEligibility.ts';

describe('signupEligibility', () => {
  it('evaluates prefix mode with multiple cohorts and faculty code filter', () => {
    const base = {
      eligibility: 'prefix' as const,
      idPrefixes: ['66', '67'],
      rules: { facultyCodes: ['1021'] },
    };

    assert.equal(evaluateEligibility({ ...base, email: '6710210123@psu.ac.th' }).eligible, true);
    assert.equal(evaluateEligibility({ ...base, email: '6610210999@psu.ac.th' }).eligible, true);
    assert.equal(evaluateEligibility({ ...base, email: '6710110123@psu.ac.th' }).eligible, false);
    assert.equal(evaluateEligibility({ ...base, email: '6810210123@psu.ac.th' }).eligible, false);
    assert.equal(evaluateEligibility({ ...base, email: 'someone@gmail.com' }).eligible, false);
  });

  it('supports allowList overrides and denyList precedence', () => {
    const cfg = {
      eligibility: 'prefix' as const,
      idPrefixes: ['68'],
      rules: {
        allowList: ['6510210001', 'advisor@psu.ac.th'],
        denyList: ['6810210999'],
        ineligibleMessage: 'ติดต่อสโมสรนักศึกษา',
      },
    };

    const allowedById = evaluateEligibility({ ...cfg, email: '6510210001@psu.ac.th' });
    assert.equal(allowedById.eligible, true);
    assert.equal(allowedById.matchedBy, 'allowlist');

    const allowedByEmail = evaluateEligibility({ ...cfg, email: 'advisor@psu.ac.th' });
    assert.equal(allowedByEmail.eligible, true);

    const denied = evaluateEligibility({ ...cfg, email: '6810210999@psu.ac.th' });
    assert.equal(denied.eligible, false);
    assert.equal(denied.matchedBy, 'denylist');
    assert.equal(denied.reason, 'ติดต่อสโมสรนักศึกษา');
  });

  it('distinguishes PSU student vs staff accounts and allowed domains', () => {
    const studentOnly = { eligibility: 'psu' as const, rules: { psuAccountType: 'student' as const, facultyCodes: ['1021'] } };
    assert.equal(evaluateEligibility({ ...studentOnly, email: '6910210001@psu.ac.th' }).eligible, true);
    assert.equal(evaluateEligibility({ ...studentOnly, email: 'staff.name@psu.ac.th' }).eligible, false);

    const staffOnly = { eligibility: 'psu' as const, rules: { psuAccountType: 'staff' as const } };
    assert.equal(evaluateEligibility({ ...staffOnly, email: 'staff.name@psu.ac.th' }).eligible, true);
    assert.equal(evaluateEligibility({ ...staffOnly, email: '6910210001@psu.ac.th' }).eligible, false);

    const domainsOnly = { eligibility: 'anyone' as const, rules: { allowedDomains: ['gmail.com', 'psu.ac.th'] } };
    assert.equal(evaluateEligibility({ ...domainsOnly, email: 'test@gmail.com' }).eligible, true);
    assert.equal(evaluateEligibility({ ...domainsOnly, email: 'test@email.psu.ac.th' }).eligible, true);
    assert.equal(evaluateEligibility({ ...domainsOnly, email: 'test@evilpsu.ac.th' }).eligible, false);
    assert.equal(evaluateEligibility({ ...domainsOnly, email: 'test@yahoo.com' }).eligible, false);
  });

  it('supports multi-cohort roster mode and strips private lists from public rules', () => {
    const rules = normalizeEligibilityRules({
      cohorts: [68, 69, 69, 12],
      facultyCodes: ['1021', 'bad'],
      allowList: ['6610210001'],
      denyList: ['6910210999'],
      ineligibleMessage: 'เฉพาะสมาชิก',
    });

    assert.deepEqual(rules.cohorts, [69, 68]);
    assert.deepEqual(rules.facultyCodes, ['1021']);

    const pub = publicEligibilityRules(rules);
    assert.deepEqual(pub, { cohorts: [69, 68], facultyCodes: ['1021'] });

    assert.equal(
      evaluateEligibility({
        eligibility: 'roster',
        rules,
        email: '6810210100@psu.ac.th',
        roster: { studentId: '6810210100', cohort: 68 },
      }).eligible,
      true
    );
    assert.equal(
      evaluateEligibility({
        eligibility: 'roster',
        rules,
        email: '6710210100@psu.ac.th',
        roster: { studentId: '6710210100', cohort: 67 },
      }).eligible,
      false
    );
    assert.match(describeEligibility({ eligibility: 'roster', rules }), /69, 68/);
    assert.deepEqual(parseIdentifierTokens('6810210001, A@PSU.AC.TH\ninvalid 6810210001'), [
      '6810210001',
      'a@psu.ac.th',
    ]);
  });
});

it('allowListOnly: form accepts only listed people', () => {
  const rules = { allowList: ['6710210317'], allowListOnly: true };
  assert.equal(evaluateEligibility({ eligibility: 'anyone', rules, email: '6710210317@psu.ac.th' }).eligible, true);
  assert.equal(evaluateEligibility({ eligibility: 'anyone', rules, email: '6710210318@psu.ac.th' }).eligible, false);
  assert.equal(normalizeEligibilityRules({ allowListOnly: 'yes' }).allowListOnly, undefined);
  assert.equal(publicEligibilityRules(rules)?.allowListOnly, true);
  assert.equal(describeEligibility({ eligibility: 'anyone', rules }), 'เฉพาะรายชื่อที่ผู้จัดกำหนด');
});
