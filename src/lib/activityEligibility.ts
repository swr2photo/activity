/**
 * กฎกำหนดสิทธิ์การลงทะเบียนเข้าร่วมกิจกรรม (Activity Access Rules)
 * ฟังก์ชันบริสุทธิ์ — ใช้ร่วมกันได้ทั้งฝั่งเซิร์ฟเวอร์ หน้าเว็บ และ unit tests
 *
 * รองรับ:
 * - requirePreSignup: บังคับต้องสมัครเข้าร่วมงานล่วงหน้าไว้ก่อน (ผูกตามฟอร์มสมัคร หรือตามงาน eventKey หรืออัตโนมัติจากฟอร์มที่เชื่อมกับกิจกรรมนี้)
 * - requirePreSignupApproved: บังคับว่าใบสมัครล่วงหน้าต้องได้รับอนุมัติแล้วเท่านั้น
 * - audience: จำกัดกลุ่มผู้ใช้ ('all' | 'psu_student' | 'psu_all' | 'external')
 * - allowedPrefixes: จำกัดชั้นปี/รุ่นจากรหัสนักศึกษา (เช่น ['69', '68'])
 * - requireRoster: บังคับต้องมีชื่อในรายชื่อทะเบียนนักศึกษา (student_roster)
 * - allowList / denyList: ข้อยกเว้นรายบุคคล (รหัสนักศึกษาหรืออีเมล)
 */

export type ActivityAudience = 'all' | 'psu_student' | 'psu_all' | 'external';

export type ActivityAccessRules = {
  requirePreSignup: boolean;
  preSignupFormIds: string[];
  preSignupEventKey: string | null;
  requirePreSignupApproved: boolean;
  audience: ActivityAudience;
  allowedPrefixes: string[];
  requireRoster: boolean;
  allowList: string[];
  denyList: string[];
  /** รับเฉพาะคนใน allowList เท่านั้น (คนอื่นลงทะเบียนไม่ได้ แม้ตรงเงื่อนไขอื่น) */
  allowListOnly: boolean;
};

export type PublicActivityAccessRules = Omit<ActivityAccessRules, 'allowList' | 'denyList'>;

export const DEFAULT_ACTIVITY_ACCESS_RULES: ActivityAccessRules = {
  requirePreSignup: false,
  preSignupFormIds: [],
  preSignupEventKey: null,
  requirePreSignupApproved: false,
  audience: 'all',
  allowedPrefixes: [],
  requireRoster: false,
  allowList: [],
  denyList: [],
  allowListOnly: false,
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AUDIENCES: readonly ActivityAudience[] = ['all', 'psu_student', 'psu_all', 'external'];

function cleanStringList(raw: unknown, max: number, normalize: (s: string) => string, pattern?: RegExp): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const s = normalize(String(item ?? '').trim());
    if (!s || seen.has(s)) continue;
    if (pattern && !pattern.test(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

export function normalizeActivityAccessRules(raw: unknown): ActivityAccessRules {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_ACTIVITY_ACCESS_RULES };
  const r = raw as Record<string, unknown>;
  const audRaw = String(r.audience ?? 'all');
  const audience: ActivityAudience = (AUDIENCES as readonly string[]).includes(audRaw)
    ? (audRaw as ActivityAudience)
    : 'all';
  const eventKeyRaw = typeof r.preSignupEventKey === 'string' ? r.preSignupEventKey.trim().toLowerCase().slice(0, 60) : '';
  return {
    requirePreSignup: r.requirePreSignup === true,
    preSignupFormIds: cleanStringList(r.preSignupFormIds, 20, (s) => s.toLowerCase(), UUID_RE),
    preSignupEventKey: /^[a-z0-9][a-z0-9-]{0,59}$/.test(eventKeyRaw) ? eventKeyRaw : null,
    requirePreSignupApproved: r.requirePreSignupApproved === true,
    audience,
    allowedPrefixes: cleanStringList(r.allowedPrefixes, 20, (s) => s, /^\d{1,6}$/),
    requireRoster: r.requireRoster === true,
    allowList: cleanStringList(r.allowList, 2000, (s) => s.toLowerCase().slice(0, 160)),
    denyList: cleanStringList(r.denyList, 500, (s) => s.toLowerCase().slice(0, 160)),
    allowListOnly: r.allowListOnly === true,
  };
}

export function hasCustomActivityAccessRules(rules: ActivityAccessRules): boolean {
  return (
    rules.requirePreSignup ||
    rules.audience !== 'all' ||
    rules.allowedPrefixes.length > 0 ||
    rules.requireRoster ||
    rules.allowList.length > 0 ||
    rules.denyList.length > 0 ||
    rules.allowListOnly
  );
}

/** ตัด allowList/denyList ออกก่อนส่งกลับ API สาธารณะเพื่อไม่เปิดเผยข้อมูลส่วนบุคคล */
export function publicActivityAccessRules(raw: unknown): PublicActivityAccessRules {
  const r = normalizeActivityAccessRules(raw);
  return {
    requirePreSignup: r.requirePreSignup,
    preSignupFormIds: r.preSignupFormIds,
    preSignupEventKey: r.preSignupEventKey,
    requirePreSignupApproved: r.requirePreSignupApproved,
    audience: r.audience,
    allowedPrefixes: r.allowedPrefixes,
    requireRoster: r.requireRoster,
    allowListOnly: r.allowListOnly,
  };
}

/** แยกข้อความรายบรรทัด/คั่นจุลภาคเป็นรายการรหัสหรืออีเมล */
export function parseAccessIdentityList(text: string): string[] {
  return cleanStringList(
    text.split(/[\r\n,;]+/),
    500,
    (s) => s.toLowerCase().slice(0, 160)
  );
}

export function describeActivityAccessRules(
  rules: PublicActivityAccessRules | ActivityAccessRules,
  opts: { requiresUniversityLogin?: boolean; formTitles?: string[] } = {}
): string {
  const parts: string[] = [];

  if (rules.allowListOnly) parts.push('เฉพาะรายชื่อที่ผู้จัดกำหนด');

  if (rules.requirePreSignup) {
    const scope =
      opts.formTitles && opts.formTitles.length > 0
        ? ` (${opts.formTitles.slice(0, 2).join(', ')}${opts.formTitles.length > 2 ? ` +${opts.formTitles.length - 2}` : ''})`
        : rules.preSignupEventKey
          ? ` (งาน ${rules.preSignupEventKey})`
          : '';
    parts.push(
      rules.requirePreSignupApproved
        ? `เฉพาะผู้ที่สมัครเข้าร่วมงานล่วงหน้าและได้รับอนุมัติแล้ว${scope}`
        : `เฉพาะผู้ที่สมัครเข้าร่วมงานล่วงหน้าไว้แล้ว${scope}`
    );
  }

  if (rules.audience === 'psu_student') {
    parts.push('เฉพาะนักศึกษา ม.อ. (@psu.ac.th)');
  } else if (rules.audience === 'psu_all' || opts.requiresUniversityLogin) {
    parts.push('เฉพาะบัญชีมหาวิทยาลัย (@psu.ac.th)');
  } else if (rules.audience === 'external') {
    parts.push('เฉพาะบุคคลภายนอก');
  }

  if (rules.allowedPrefixes.length > 0) {
    parts.push(`รหัสนักศึกษาขึ้นต้นด้วย ${rules.allowedPrefixes.join(', ')}`);
  }

  if (rules.requireRoster) {
    parts.push('ต้องมีชื่อในรายชื่อทะเบียนนักศึกษา');
  }

  return parts.length > 0 ? parts.join(' · ') : 'เปิดให้ผู้เข้าร่วมทั่วไปลงทะเบียนได้';
}

export type PreSignupState = 'none' | 'declined' | 'rejected' | 'submitted' | 'approved';

export type EvaluateActivityAccessInput = {
  rules: ActivityAccessRules;
  requiresUniversityLogin?: boolean;
  email?: string | null;
  studentId?: string | null;
  inRoster?: boolean;
  preSignupState?: PreSignupState;
  targetFormTitles?: string[];
};

export type ActivityAccessVerdict = {
  eligible: boolean;
  code:
    | 'OK'
    | 'ALLOW_LIST'
    | 'DENY_LIST'
    | 'NOT_IN_ALLOW_LIST'
    | 'UNIVERSITY_ONLY'
    | 'PSU_STUDENT_ONLY'
    | 'EXTERNAL_ONLY'
    | 'PREFIX_MISMATCH'
    | 'NOT_IN_ROSTER'
    | 'PRE_SIGNUP_REQUIRED'
    | 'PRE_SIGNUP_DECLINED'
    | 'PRE_SIGNUP_REJECTED'
    | 'PRE_SIGNUP_NOT_APPROVED';
  reason: string | null;
  summary: string;
};

function matchesIdentityList(list: readonly string[], email: string, studentId: string): boolean {
  if (list.length === 0) return false;
  const set = new Set(list);
  if (email && set.has(email)) return true;
  if (studentId && set.has(studentId.toLowerCase())) return true;
  return false;
}

export function evaluateActivityAccess(input: EvaluateActivityAccessInput): ActivityAccessVerdict {
  const rules = normalizeActivityAccessRules(input.rules);
  const summary = describeActivityAccessRules(rules, {
    requiresUniversityLogin: input.requiresUniversityLogin,
    formTitles: input.targetFormTitles,
  });

  const email = String(input.email ?? '').trim().toLowerCase();
  const sidFromEmail = /^\d{8,12}@psu\.ac\.th$/.test(email) ? email.split('@')[0] : '';
  const studentId = String(input.studentId ?? '').trim() || sidFromEmail;
  const isPsuEmail = email.endsWith('@psu.ac.th');
  const isPsuStudent = Boolean(sidFromEmail);

  // 1) denyList มาก่อนเสมอ
  if (matchesIdentityList(rules.denyList, email, studentId)) {
    return {
      eligible: false,
      code: 'DENY_LIST',
      reason: 'บัญชีหรือรหัสนักศึกษานี้ไม่ได้รับอนุญาตให้ลงทะเบียนกิจกรรมนี้',
      summary,
    };
  }

  // 2) allowList อนุญาตเป็นกรณีพิเศษ (เช่น Walk-in / สต๊าฟ)
  if (matchesIdentityList(rules.allowList, email, studentId)) {
    return { eligible: true, code: 'ALLOW_LIST', reason: null, summary };
  }

  // 2.1) โหมดรับเฉพาะรายชื่อ: ไม่อยู่ในรายชื่อ = ลงทะเบียนไม่ได้
  if (rules.allowListOnly) {
    return {
      eligible: false,
      code: 'NOT_IN_ALLOW_LIST',
      reason: 'กิจกรรมนี้เปิดให้เฉพาะรายชื่อที่ผู้จัดกำหนดไว้ — ติดต่อผู้จัดหากคิดว่าควรมีชื่อของคุณ',
      summary,
    };
  }

  // 3) ตรวจกลุ่มผู้ใช้ (Audience / University Login)
  if (rules.audience === 'psu_student') {
    if (!isPsuStudent) {
      return {
        eligible: false,
        code: 'PSU_STUDENT_ONLY',
        reason: 'กิจกรรมนี้เปิดเฉพาะนักศึกษา ม.อ. ที่เข้าสู่ระบบด้วยบัญชีรหัสนักศึกษา @psu.ac.th เท่านั้น',
        summary,
      };
    }
  } else if (rules.audience === 'psu_all' || input.requiresUniversityLogin) {
    if (!isPsuEmail) {
      return {
        eligible: false,
        code: 'UNIVERSITY_ONLY',
        reason: 'กิจกรรมนี้จำกัดเฉพาะบัญชีมหาวิทยาลัย (@psu.ac.th) เท่านั้น',
        summary,
      };
    }
  } else if (rules.audience === 'external') {
    if (isPsuEmail) {
      return {
        eligible: false,
        code: 'EXTERNAL_ONLY',
        reason: 'กิจกรรมนี้เปิดเฉพาะบุคคลภายนอก (ไม่ใช่บัญชี @psu.ac.th)',
        summary,
      };
    }
  }

  // 4) ตรวจรหัสนักศึกษาตามชั้นปี/รุ่น (allowedPrefixes)
  if (rules.allowedPrefixes.length > 0) {
    if (!studentId || !rules.allowedPrefixes.some((p) => studentId.startsWith(p))) {
      return {
        eligible: false,
        code: 'PREFIX_MISMATCH',
        reason: `กิจกรรมนี้เปิดเฉพาะรหัสนักศึกษาที่ขึ้นต้นด้วย ${rules.allowedPrefixes.join(', ')} เท่านั้น`,
        summary,
      };
    }
  }

  // 5) ตรวจรายชื่อในทะเบียนนักศึกษา (student_roster)
  if (rules.requireRoster && !input.inRoster) {
    return {
      eligible: false,
      code: 'NOT_IN_ROSTER',
      reason: 'ไม่พบชื่อของคุณในรายชื่อนักศึกษาที่มีสิทธิ์เข้าร่วมกิจกรรมนี้',
      summary,
    };
  }

  // 6) ตรวจว่าต้องสมัครเข้าร่วมงานล่วงหน้ามาก่อนหรือไม่
  if (rules.requirePreSignup) {
    const state = input.preSignupState ?? 'none';
    if (state === 'none') {
      return {
        eligible: false,
        code: 'PRE_SIGNUP_REQUIRED',
        reason: 'กิจกรรมนี้สงวนสิทธิ์เฉพาะผู้ที่ลงทะเบียนสมัครเข้าร่วมงานล่วงหน้าไว้แล้วเท่านั้น',
        summary,
      };
    }
    if (state === 'declined') {
      return {
        eligible: false,
        code: 'PRE_SIGNUP_DECLINED',
        reason: 'คุณได้แจ้ง “ไม่เข้าร่วม” ไว้ในฟอร์มสมัครงาน — หากต้องการเข้าร่วมกรุณาเปลี่ยนสถานะเป็นเข้าร่วมก่อน',
        summary,
      };
    }
    if (state === 'rejected') {
      return {
        eligible: false,
        code: 'PRE_SIGNUP_REJECTED',
        reason: 'ใบสมัครเข้าร่วมงานของคุณไม่ผ่านการอนุมัติ จึงไม่สามารถลงทะเบียนกิจกรรมนี้ได้',
        summary,
      };
    }
    if (rules.requirePreSignupApproved && state !== 'approved') {
      return {
        eligible: false,
        code: 'PRE_SIGNUP_NOT_APPROVED',
        reason: 'ใบสมัครเข้าร่วมงานของคุณอยู่ระหว่างรอการอนุมัติ (กิจกรรมนี้รับเฉพาะผู้ที่ได้รับอนุมัติแล้ว)',
        summary,
      };
    }
  }

  return { eligible: true, code: 'OK', reason: null, summary };
}
