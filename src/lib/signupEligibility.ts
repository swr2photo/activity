/**
 * ตรรกะตรวจสิทธิ์ผู้สมัครและสรุปเงื่อนไข (Pure TypeScript — ใช้ได้ทั้งฝั่งเซิร์ฟเวอร์และหน้าแอดมิน)
 *
 * รองรับการตั้งค่าละเอียด:
 * - โหมดหลัก: roster (รายชื่อที่นำเข้า), prefix (รหัสนักศึกษา/ชั้นปี), psu (บัญชี ม.อ.), anyone (ทุกคน)
 * - ตัวกรองย่อย: หลายรุ่น (cohorts), รหัสคณะ/วิทยาเขต (หลักที่ 3-6 ของรหัส ม.อ. เช่น 1021),
 *   ประเภทบัญชี ม.อ. (ทั้งหมด/นักศึกษา/บุคลากร), โดเมนอีเมลที่อนุญาต
 * - ข้อยกเว้น: allowList (อนุญาตพิเศษ), denyList (ไม่อนุญาต/บล็อก), ข้อความแจ้งเตือนกำหนดเอง
 */

export type Eligibility = 'roster' | 'prefix' | 'psu' | 'anyone';
export type PsuAccountType = 'all' | 'student' | 'staff';

export type EligibilityRules = {
  /** รุ่น (2 หลัก เช่น 66, 67) ที่อนุญาตเพิ่มเติม/หลายรุ่นในโหมด roster */
  cohorts?: number[];
  /** รหัสคณะ/วิทยาเขต (หลักที่ 3–6 ของรหัสนักศึกษา ม.อ. เช่น 1021 = คณะวิทยาศาสตร์) */
  facultyCodes?: string[];
  /** ประเภทบัญชี ม.อ. สำหรับโหมด psu */
  psuAccountType?: PsuAccountType;
  /** โดเมนอีเมลที่อนุญาตสำหรับโหมด anyone เช่น ['psu.ac.th', 'gmail.com'] */
  allowedDomains?: string[];
  /** รายการอนุญาตพิเศษ (รหัสนักศึกษา หรือ อีเมล) — สมัครได้แม้ไม่ตรงเงื่อนไขหลัก */
  allowList?: string[];
  /** รายการไม่อนุญาต/บล็อก (รหัสนักศึกษา หรือ อีเมล) — บล็อกแม้ตรงเงื่อนไขหลัก */
  denyList?: string[];
  /** รับเฉพาะคนใน allowList เท่านั้น (เลือกบุคคลเอง) */
  allowListOnly?: boolean;
  /** ข้อความแจ้งเตือนเมื่อไม่มีสิทธิ์สมัคร (เว้นว่าง = ใช้ข้อความอัตโนมัติ) */
  ineligibleMessage?: string;
};

/** กฎที่ปลอดภัยสำหรับส่งออกให้ฝั่งสาธารณะ (ไม่เปิดเผย allowList / denyList) */
export type PublicEligibilityRules = Pick<
  EligibilityRules,
  'cohorts' | 'facultyCodes' | 'psuAccountType' | 'allowedDomains' | 'allowListOnly'
>;

export type RosterLike = {
  studentId: string;
  cohort: number | null;
};

export const PSU_FACULTY_PRESETS: { code: string; label: string }[] = [
  { code: '1021', label: 'คณะวิทยาศาสตร์ (1021)' },
  { code: '1011', label: 'คณะวิศวกรรมศาสตร์ (1011)' },
  { code: '1051', label: 'คณะแพทยศาสตร์ (1051)' },
  { code: '1071', label: 'คณะเภสัชศาสตร์ (1071)' },
  { code: '1091', label: 'คณะวิทยาการจัดการ (1091)' },
];

const FACULTY_LABEL_MAP = new Map(PSU_FACULTY_PRESETS.map((p) => [p.code, p.label]));

/** แยกรายการรหัสนักศึกษาหรืออีเมลออกจากข้อความ (คั่นด้วยเว้นวรรค, จุลภาค หรือขึ้นบรรทัดใหม่) */
export function parseIdentifierTokens(raw: string): string[] {
  const tokens = raw
    .split(/[\s,;]+/)
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const t of tokens) {
    if ((/^\d{8,12}$/.test(t) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) && !seen.has(t)) {
      seen.add(t);
      unique.push(t);
    }
  }
  return unique;
}

/** ทำความสะอาดโดเมนอีเมล เช่น "@PSU.AC.TH" -> "psu.ac.th" */
export function normalizeDomainToken(raw: string): string | null {
  const cleaned = raw.trim().toLowerCase().replace(/^@+/, '');
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

/** ดึงรหัสนักศึกษา ม.อ. จากอีเมล @psu.ac.th */
export function extractPsuStudentId(email: string | undefined | null): string | null {
  const mail = String(email || '').trim().toLowerCase();
  if (!mail.endsWith('@psu.ac.th')) return null;
  const local = mail.slice(0, -'@psu.ac.th'.length);
  return /^\d{8,12}$/.test(local) ? local : null;
}

/** แปลงค่า raw ให้เป็น EligibilityRules ที่สะอาดและปลอดภัย */
export function normalizeEligibilityRules(raw: unknown): EligibilityRules {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const out: EligibilityRules = {};

  if (Array.isArray(obj.cohorts)) {
    const cohorts = Array.from(
      new Set(
        obj.cohorts
          .map((n) => Number(n))
          .filter((n) => Number.isInteger(n) && n >= 50 && n <= 99)
      )
    )
      .sort((a, b) => b - a)
      .slice(0, 12);
    if (cohorts.length > 0) out.cohorts = cohorts;
  }

  if (Array.isArray(obj.facultyCodes)) {
    const codes = Array.from(
      new Set(
        obj.facultyCodes
          .map((c) => String(c ?? '').trim())
          .filter((c) => /^\d{2,6}$/.test(c))
      )
    ).slice(0, 12);
    if (codes.length > 0) out.facultyCodes = codes;
  }

  if (obj.psuAccountType === 'student' || obj.psuAccountType === 'staff' || obj.psuAccountType === 'all') {
    if (obj.psuAccountType !== 'all') out.psuAccountType = obj.psuAccountType;
  }

  if (Array.isArray(obj.allowedDomains)) {
    const domains = Array.from(
      new Set(
        obj.allowedDomains
          .map((d) => normalizeDomainToken(String(d ?? '')))
          .filter((d): d is string => Boolean(d))
      )
    ).slice(0, 20);
    if (domains.length > 0) out.allowedDomains = domains;
  }

  if (Array.isArray(obj.allowList)) {
    const list = Array.from(
      new Set(
        obj.allowList
          .map((x) => String(x ?? '').trim().toLowerCase())
          .filter((t) => /^\d{8,12}$/.test(t) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t))
      )
    ).slice(0, 2000);
    if (list.length > 0) out.allowList = list;
  }

  if (Array.isArray(obj.denyList)) {
    const list = Array.from(
      new Set(
        obj.denyList
          .map((x) => String(x ?? '').trim().toLowerCase())
          .filter((t) => /^\d{8,12}$/.test(t) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t))
      )
    ).slice(0, 300);
    if (list.length > 0) out.denyList = list;
  }

  if (obj.allowListOnly === true) out.allowListOnly = true;

  if (typeof obj.ineligibleMessage === 'string') {
    const msg = obj.ineligibleMessage.trim().slice(0, 300);
    if (msg) out.ineligibleMessage = msg;
  }

  return out;
}

export function hasEligibilityRules(rules: EligibilityRules | undefined | null): boolean {
  return Boolean(rules && Object.keys(normalizeEligibilityRules(rules)).length > 0);
}

/** คัดเฉพาะฟิลด์สาธารณะ (ไม่ส่ง allowList / denyList ออกไปนอกระบบแอดมิน) */
export function publicEligibilityRules(rules: EligibilityRules | undefined | null): PublicEligibilityRules | undefined {
  const clean = normalizeEligibilityRules(rules);
  const pub: PublicEligibilityRules = {};
  if (clean.cohorts?.length) pub.cohorts = clean.cohorts;
  if (clean.facultyCodes?.length) pub.facultyCodes = clean.facultyCodes;
  if (clean.psuAccountType && clean.psuAccountType !== 'all') pub.psuAccountType = clean.psuAccountType;
  if (clean.allowedDomains?.length) pub.allowedDomains = clean.allowedDomains;
  if (clean.allowListOnly) pub.allowListOnly = true;
  return Object.keys(pub).length > 0 ? pub : undefined;
}

/** รุ่นที่มีผลจริงในโหมด roster (รวมทั้ง rules.cohorts และ cohort เดิม) */
export function getEffectiveRosterCohorts(cohort: number | null | undefined, rules?: EligibilityRules | null): number[] {
  if (rules?.cohorts && rules.cohorts.length > 0) return rules.cohorts;
  if (typeof cohort === 'number' && Number.isInteger(cohort) && cohort >= 50 && cohort <= 99) return [cohort];
  return [];
}

/** รหัสคณะตรงกับหลักที่ 3 เป็นต้นไปของรหัสนักศึกษา ม.อ. (เช่น 68[1021]0123) */
export function matchesFacultyCode(studentId: string | null | undefined, facultyCodes?: string[]): boolean {
  if (!facultyCodes || facultyCodes.length === 0) return true;
  if (!studentId || studentId.length < 6) return false;
  const body = studentId.slice(2);
  return facultyCodes.some((code) => body.startsWith(code));
}

function matchesIdentifierList(list: string[] | undefined, email: string, studentId: string | null): boolean {
  if (!list || list.length === 0) return false;
  if (email && list.includes(email)) return true;
  if (studentId && list.includes(studentId)) return true;
  return false;
}

export function evaluateEligibility(input: {
  eligibility: Eligibility;
  cohort?: number | null;
  idPrefixes?: string[];
  rules?: EligibilityRules | null;
  email: string | undefined | null;
  roster?: RosterLike | null;
}): { eligible: boolean; reason?: string; studentId: string | null; matchedBy?: 'allowlist' | 'denylist' | 'rule' } {
  const mail = String(input.email || '').trim().toLowerCase();
  const isPsu = mail.endsWith('@psu.ac.th');
  const studentId = extractPsuStudentId(mail);
  const rules = normalizeEligibilityRules(input.rules);
  const customReason = rules.ineligibleMessage;
  const reject = (defaultReason: string, matchedBy: 'denylist' | 'rule' = 'rule') => ({
    eligible: false,
    reason: customReason || defaultReason,
    studentId,
    matchedBy,
  });

  if (!mail) {
    return { eligible: false, reason: 'กรุณาเข้าสู่ระบบก่อนสมัคร', studentId: null, matchedBy: 'rule' };
  }

  // 1) Denylist มีลำดับความสำคัญสูงสุด
  if (matchesIdentifierList(rules.denyList, mail, studentId)) {
    return reject('บัญชีนี้ไม่ได้รับสิทธิ์ให้สมัครฟอร์มนี้', 'denylist');
  }

  // 2) Allowlist อนุญาตกรณีพิเศษแม้ไม่ตรงเงื่อนไขหลัก
  if (matchesIdentifierList(rules.allowList, mail, studentId)) {
    return { eligible: true, studentId, matchedBy: 'allowlist' };
  }

  // 2.1) โหมดรับเฉพาะรายชื่อที่กำหนด
  if (rules.allowListOnly) {
    return reject('ฟอร์มนี้เปิดให้เฉพาะรายชื่อที่ผู้จัดกำหนดไว้ — ติดต่อผู้จัดหากคิดว่าควรมีชื่อของคุณ');
  }

  const facultyText = rules.facultyCodes?.length
    ? ` (รหัสคณะ ${rules.facultyCodes.join(', ')})`
    : '';

  // 3) ตรวจตามโหมดหลัก
  if (input.eligibility === 'anyone') {
    if (rules.allowedDomains?.length) {
      const domain = mail.split('@')[1] || '';
      const ok = rules.allowedDomains.some((d) => domain === d || domain.endsWith(`.${d}`));
      if (!ok) {
        return reject(`ฟอร์มนี้รับเฉพาะอีเมลลงท้ายด้วย ${rules.allowedDomains.map((d) => `@${d}`).join(', ')}`);
      }
    }
    return { eligible: true, studentId, matchedBy: 'rule' };
  }

  if (input.eligibility === 'psu') {
    if (!isPsu) {
      return reject('ฟอร์มนี้รับเฉพาะบัญชีมหาวิทยาลัย (@psu.ac.th)');
    }
    const accountType = rules.psuAccountType ?? 'all';
    if (accountType === 'student') {
      if (!studentId) {
        return reject('ฟอร์มนี้รับเฉพาะบัญชีนักศึกษา ม.อ. (รหัสนักศึกษา@psu.ac.th)');
      }
      if (!matchesFacultyCode(studentId, rules.facultyCodes)) {
        return reject(`ฟอร์มนี้รับเฉพาะนักศึกษา ม.อ.${facultyText}`);
      }
    } else if (accountType === 'staff') {
      if (studentId) {
        return reject('ฟอร์มนี้รับเฉพาะบัญชีบุคลากรหรืออาจารย์ ม.อ. (@psu.ac.th)');
      }
    }
    return { eligible: true, studentId, matchedBy: 'rule' };
  }

  if (input.eligibility === 'prefix') {
    const prefixes =
      input.idPrefixes && input.idPrefixes.length > 0
        ? input.idPrefixes
        : input.cohort
          ? [String(input.cohort)]
          : [];
    if (!studentId) {
      return reject('กรุณาเข้าสู่ระบบด้วยบัญชี PSU (@psu.ac.th) ของนักศึกษา');
    }
    if (prefixes.length > 0 && !prefixes.some((p) => studentId.startsWith(p))) {
      return reject(`ฟอร์มนี้รับเฉพาะนักศึกษารหัส ${prefixes.join(', ')}${facultyText}`);
    }
    if (!matchesFacultyCode(studentId, rules.facultyCodes)) {
      return reject(`ฟอร์มนี้รับเฉพาะนักศึกษา${prefixes.length ? `รหัส ${prefixes.join(', ')}` : ''}${facultyText}`);
    }
    return { eligible: true, studentId, matchedBy: 'rule' };
  }

  // roster
  if (!input.roster) {
    return reject(
      isPsu
        ? 'ไม่พบรหัสนักศึกษาของคุณในรายชื่อผู้มีสิทธิ์สมัคร — ติดต่อผู้ดูแลหากคิดว่าเป็นความผิดพลาด'
        : 'กรุณาเข้าสู่ระบบด้วยบัญชี PSU (@psu.ac.th) ของนักศึกษา'
    );
  }
  const cohorts = getEffectiveRosterCohorts(input.cohort, rules);
  if (cohorts.length > 0 && (input.roster.cohort == null || !cohorts.includes(input.roster.cohort))) {
    return reject(`ฟอร์มนี้รับเฉพาะนักศึกษารหัส ${cohorts.join(', ')} ในรายชื่อ${facultyText}`);
  }
  if (input.idPrefixes && input.idPrefixes.length > 0 && (!studentId || !input.idPrefixes.some((p) => studentId.startsWith(p)))) {
    return reject(`ฟอร์มนี้รับเฉพาะนักศึกษารหัสขึ้นต้นด้วย ${input.idPrefixes.join(', ')} ในรายชื่อ`);
  }
  if (!matchesFacultyCode(input.roster.studentId || studentId, rules.facultyCodes)) {
    return reject(`ฟอร์มนี้รับเฉพาะนักศึกษาในรายชื่อ${facultyText}`);
  }
  return { eligible: true, studentId, matchedBy: 'rule' };
}

/** ข้อความสรุปสั้น ๆ ว่าใครสมัครฟอร์มนี้ได้ (แสดงบนการ์ดฟอร์มและหน้าแอดมิน) */
export function describeEligibility(input: {
  eligibility: Eligibility;
  cohort?: number | null;
  idPrefixes?: string[];
  rules?: PublicEligibilityRules | EligibilityRules | null;
}): string {
  const rules = input.rules || {};
  if (rules.allowListOnly) return 'เฉพาะรายชื่อที่ผู้จัดกำหนด';
  const facultySuffix = rules.facultyCodes?.length
    ? ` · ${rules.facultyCodes.map((c) => FACULTY_LABEL_MAP.get(c) || `รหัสคณะ ${c}`).join(', ')}`
    : '';

  switch (input.eligibility) {
    case 'roster': {
      const cohorts = getEffectiveRosterCohorts(input.cohort, rules);
      const base = cohorts.length
        ? `นักศึกษารหัส ${cohorts.join(', ')} ในรายชื่อ`
        : 'นักศึกษาในรายชื่อที่นำเข้า';
      const prefixPart = input.idPrefixes?.length ? ` (ขึ้นต้น ${input.idPrefixes.join(', ')})` : '';
      return `${base}${prefixPart}${facultySuffix}`;
    }
    case 'prefix': {
      const prefixes = input.idPrefixes?.length
        ? input.idPrefixes
        : input.cohort
          ? [String(input.cohort)]
          : [];
      const base = prefixes.length
        ? `นักศึกษารหัสขึ้นต้น ${prefixes.join(', ')}`
        : 'นักศึกษาตามรหัสที่กำหนด';
      return `${base}${facultySuffix}`;
    }
    case 'psu': {
      const acc = rules.psuAccountType ?? 'all';
      if (acc === 'student') return `เฉพาะนักศึกษา ม.อ. (@psu.ac.th)${facultySuffix}`;
      if (acc === 'staff') return 'เฉพาะบุคลากร/อาจารย์ ม.อ. (@psu.ac.th)';
      return 'บัญชี ม.อ. (@psu.ac.th) ทุกคน';
    }
    default: {
      if (rules.allowedDomains?.length) {
        return `อีเมล ${rules.allowedDomains.map((d) => `@${d}`).join(', ')}`;
      }
      return 'ทุกคนที่เข้าสู่ระบบ';
    }
  }
}
