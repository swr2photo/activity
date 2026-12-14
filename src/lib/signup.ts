/**
 * ระบบสมัครเข้าร่วมงาน (เช่น รับน้องปี 1 / รุ่นพี่ 68) — ตรรกะฝั่งเซิร์ฟเวอร์ (Neon)
 *
 * - แอดมินสร้างฟอร์ม + คำถามเพิ่มเติม (ใช้โครงสร้างเดียวกับแบบประเมิน) + ตั้งค่าละเอียด
 * - ผู้สมัครเข้าสู่ระบบแล้วกรอก — ตรวจสิทธิ์, ช่วงเวลา, จำนวนรับ, การตอบรับเข้าร่วม (RSVP) และความถูกต้องของคำตอบ
 */
import 'server-only';
import { getSql } from '@/lib/db';
import {
  normalizeQuestionType,
  validateSurveyQuestion,
  type SurveyAnswerValue,
  type SurveyQuestion,
  type SurveySection,
} from '@/lib/surveyModel';

import {
  describeEligibility,
  evaluateEligibility,
  extractPsuStudentId,
  hasEligibilityRules,
  normalizeEligibilityRules,
  publicEligibilityRules,
  type Eligibility,
  type EligibilityRules,
  type PublicEligibilityRules,
  type PsuAccountType,
} from '@/lib/signupEligibility';
import { normalizeSchedule, type ScheduleItem } from '@/lib/eventDetails';
import { normalizeLinkedActivityCode } from '@/lib/signupActivityLink';
import {
  canStudentSubmitClues,
  computeClueWindowStatus,
  hasCustomClueWindow,
  normalizeClueWindow,
  normalizePairKind,
  type ClueWindow,
  type ClueWindowStatus,
  type PairKind,
} from '@/lib/signupBuddy';

export type { Eligibility, EligibilityRules, PublicEligibilityRules, PsuAccountType, PairKind, ClueWindow, ClueWindowStatus };
export { canStudentSubmitClues, computeClueWindowStatus, normalizeClueWindow, normalizePairKind };
export type FormRole = 'participant' | 'junior' | 'senior';
export type SignupStatus = 'open' | 'upcoming' | 'closed' | 'full';
export type ApplicationStatus = 'submitted' | 'approved' | 'rejected' | 'cancelled';

export const ACCENTS = ['blue', 'teal', 'violet', 'rose', 'amber', 'emerald'] as const;
export type Accent = (typeof ACCENTS)[number];

export type SignupFormContent = { sections?: SurveySection[]; questions: SurveyQuestion[] };

export type SignupForm = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  isOpen: boolean;
  opensAt: string | null;
  closesAt: string | null;
  eligibility: Eligibility;
  cohort: number | null;
  idPrefixes: string[];
  eligibilityRules: EligibilityRules;
  capacity: number | null;
  allowEdit: boolean;
  editUntil: string | null;
  eventKey: string | null;
  role: FormRole;
  /** รูปแบบคำเรียกพี่–น้อง: 'code' = พี่รหัส/น้องรหัส, 'raffle' = พี่ฉลาก/น้องฉลาก */
  pairKind: PairKind;
  rsvpEnabled: boolean;
  rsvpQuestion: string | null;
  autoApprove: boolean;
  showCount: boolean;
  confirmMessage: string | null;
  accent: Accent;
  contactInfo: string | null;
  clueQuestionIds: string[];
  /** ช่วงเวลากรอกคำใบ้แยกจากฟอร์มรับสมัคร (เก็บใน form.clueWindow) */
  clueWindow: ClueWindow;
  /** รหัสกิจกรรมในระบบเช็กอิน/แบบประเมินที่เชื่อมกับฟอร์มนี้ (เก็บใน form.linkedActivityCode) */
  linkedActivityCode: string | null;
  exportToken: string | null;
  /** มีรูปหัวฟอร์ม → เวลาที่อัปโหลดล่าสุด (ใช้ทำ URL ที่ cache ได้) */
  coverVersion: number | null;
  /** รายละเอียดงานแบบมีโครงสร้าง */
  eventStartsAt: string | null;
  eventEndsAt: string | null;
  /** ตำแหน่งบนแผนที่ (ชื่อสถานที่/อาคารจากการค้นหาแผนที่) */
  eventLocation: string | null;
  /** ห้อง / จุดจัดงานจริง เช่น "ห้อง SC1102 ชั้น 1" — แยกจากตำแหน่งบนแผนที่ กันเข้าใจผิด */
  eventRoom: string | null;
  eventMapUrl: string | null;
  eventDress: string | null;
  eventBring: string | null;
  /** กำหนดการย่อย (เก็บใน form.schedule) */
  eventSchedule: ScheduleItem[];
  form: SignupFormContent;
  createdAt: string;
  updatedAt: string;
};

export type SignupApplication = {
  id: number;
  formId: string;
  studentId: string | null;
  email: string | null;
  title: string | null;
  firstName: string | null;
  lastName: string | null;
  answers: Record<string, SurveyAnswerValue>;
  otherAnswers: Record<string, string>;
  status: ApplicationStatus;
  attending: boolean;
  adminNote: string | null;
  checkedInAt: string | null;
  createdAt: string;
  updatedAt: string;
};

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

export const mapForm = (r: any): SignupForm => ({
  id: r.id,
  slug: r.slug,
  title: r.title,
  description: r.description,
  isOpen: r.is_open,
  opensAt: iso(r.opens_at),
  closesAt: iso(r.closes_at),
  eligibility: r.eligibility,
  cohort: r.cohort,
  idPrefixes: r.id_prefixes ?? [],
  eligibilityRules: normalizeEligibilityRules(r.form?.eligibilityRules),
  capacity: r.capacity,
  allowEdit: r.allow_edit,
  editUntil: iso(r.edit_until),
  eventKey: r.event_key ?? null,
  role: r.role ?? 'participant',
  pairKind: normalizePairKind(r.form?.pairKind),
  rsvpEnabled: Boolean(r.rsvp_enabled),
  rsvpQuestion: r.rsvp_question ?? null,
  autoApprove: Boolean(r.auto_approve),
  showCount: r.show_count !== false,
  confirmMessage: r.confirm_message ?? null,
  accent: (ACCENTS as readonly string[]).includes(r.accent) ? r.accent : 'blue',
  contactInfo: r.contact_info ?? null,
  clueQuestionIds: r.clue_question_ids ?? [],
  clueWindow: normalizeClueWindow(r.form?.clueWindow),
  linkedActivityCode: normalizeLinkedActivityCode(r.form?.linkedActivityCode),
  exportToken: r.export_token ?? null,
  coverVersion: r.cover_version != null ? Number(r.cover_version) : null,
  eventStartsAt: iso(r.event_starts_at),
  eventEndsAt: iso(r.event_ends_at),
  eventLocation: r.event_location ?? null,
  eventRoom: r.event_room ?? null,
  eventMapUrl: r.event_map_url ?? null,
  eventDress: r.event_dress ?? null,
  eventBring: r.event_bring ?? null,
  eventSchedule: normalizeSchedule(r.form?.schedule),
  form: normalizeFormContent(r.form),
  createdAt: iso(r.created_at)!,
  updatedAt: iso(r.updated_at)!,
});

export const mapApplication = (r: any): SignupApplication => ({
  id: Number(r.id),
  formId: r.form_id,
  studentId: r.student_id,
  email: r.email,
  title: r.title,
  firstName: r.first_name,
  lastName: r.last_name,
  answers: r.answers || {},
  otherAnswers: r.other_answers || {},
  status: r.status,
  attending: r.attending !== false,
  adminNote: r.admin_note,
  checkedInAt: iso(r.checked_in_at),
  createdAt: iso(r.created_at)!,
  updatedAt: iso(r.updated_at)!,
});

/** URL รูปหัวฟอร์ม (null = ไม่มีรูป) — ใส่ version ท้าย URL ให้ cache ได้ยาว */
export const coverUrlOf = (slug: string, version: number | null | undefined) =>
  version ? `/api/signup-cover/${slug}?v=${version}` : null;

/** ข้อมูลฟอร์มที่เปิดเผยต่อผู้สมัคร (ไม่ส่ง exportToken / ข้อมูลภายใน) */
export const publicForm = (f: SignupForm) => ({
  slug: f.slug,
  title: f.title,
  description: f.description,
  opensAt: f.opensAt,
  closesAt: f.closesAt,
  eligibility: f.eligibility,
  cohort: f.cohort,
  idPrefixes: f.idPrefixes,
  eligibilityRules: publicEligibilityRules(f.eligibilityRules),
  eligibilitySummary: describeEligibility({
    eligibility: f.eligibility,
    cohort: f.cohort,
    idPrefixes: f.idPrefixes,
    rules: f.eligibilityRules,
  }),
  capacity: f.capacity,
  allowEdit: f.allowEdit,
  editUntil: f.editUntil,
  role: f.role,
  pairKind: f.pairKind,
  clueQuestionIds: f.clueQuestionIds,
  clueWindow: f.clueWindow,
  linkedActivityCode: f.linkedActivityCode,
  rsvpEnabled: f.rsvpEnabled,
  rsvpQuestion: f.rsvpQuestion,
  showCount: f.showCount,
  confirmMessage: f.confirmMessage,
  accent: f.accent,
  contactInfo: f.contactInfo,
  coverUrl: coverUrlOf(f.slug, f.coverVersion),
  eventStartsAt: f.eventStartsAt,
  eventEndsAt: f.eventEndsAt,
  eventLocation: f.eventLocation,
  eventRoom: f.eventRoom,
  eventMapUrl: f.eventMapUrl,
  eventDress: f.eventDress,
  eventBring: f.eventBring,
  eventSchedule: f.eventSchedule,
  form: f.form,
});

/** ทำความสะอาดโครงสร้างคำถามที่แอดมินส่งมา (กันข้อมูลแปลก/ใหญ่เกิน) */
export function normalizeFormContent(raw: unknown): SignupFormContent {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const questions = Array.isArray(obj.questions) ? (obj.questions as SurveyQuestion[]) : [];
  const sections = Array.isArray(obj.sections) ? (obj.sections as SurveySection[]) : undefined;
  const posInt = (v: unknown, max: number) => {
    const n = Number(v);
    return Number.isInteger(n) && n > 0 ? Math.min(n, max) : undefined;
  };
  return {
    sections: sections?.slice(0, 20),
    questions: questions
      .filter((q) => q && typeof q.id === 'string' && typeof q.question === 'string')
      .slice(0, 80)
      .map((q) => {
        const cleaned: SurveyQuestion = {
          ...q,
          question: String(q.question).slice(0, 500),
          options: Array.isArray(q.options) ? q.options.slice(0, 50).map((o) => String(o).slice(0, 200)) : q.options,
        };
        if (q.description !== undefined) {
          const d = String(q.description).trim().slice(0, 300);
          if (d) cleaned.description = d;
          else delete cleaned.description;
        }
        if (q.placeholder !== undefined) {
          const p = String(q.placeholder).trim().slice(0, 160);
          if (p) cleaned.placeholder = p;
          else delete cleaned.placeholder;
        }
        if (q.width !== 'half') delete cleaned.width;
        if (q.optionLayout !== 'list' && q.optionLayout !== 'grid') delete cleaned.optionLayout;
        const minLen = posInt(q.minLength, 2000);
        const maxLen = posInt(q.maxLength, 2000);
        const minSel = posInt(q.minSelect, 50);
        const maxSel = posInt(q.maxSelect, 50);
        if (minLen !== undefined) cleaned.minLength = minLen;
        else delete cleaned.minLength;
        if (maxLen !== undefined) cleaned.maxLength = maxLen;
        else delete cleaned.maxLength;
        if (minSel !== undefined) cleaned.minSelect = minSel;
        else delete cleaned.minSelect;
        if (maxSel !== undefined) cleaned.maxSelect = maxSel;
        else delete cleaned.maxSelect;
        return cleaned;
      }),
  };
}

/** รวมโครงสร้างคำถาม + กฎผู้มีสิทธิ์ละเอียด + รูปแบบพี่ฉลาก/เวลาคำใบ้ลงคอลัมน์ form (JSONB) เดิมโดยไม่ต้อง migrate ตาราง */
export function packFormJson(
  content: SignupFormContent,
  rules?: EligibilityRules | null,
  schedule?: unknown,
  extras?: { pairKind?: PairKind | null; clueWindow?: ClueWindow | null; linkedActivityCode?: string | null }
): string {
  const cleanRules = normalizeEligibilityRules(rules);
  const cleanSchedule = normalizeSchedule(schedule);
  const pairKind = normalizePairKind(extras?.pairKind);
  const clueWindow = normalizeClueWindow(extras?.clueWindow);
  const linkedActivityCode = normalizeLinkedActivityCode(extras?.linkedActivityCode);
  return JSON.stringify({
    ...content,
    ...(hasEligibilityRules(cleanRules) ? { eligibilityRules: cleanRules } : {}),
    ...(cleanSchedule.length ? { schedule: cleanSchedule } : {}),
    ...(pairKind === 'raffle' ? { pairKind } : {}),
    ...(hasCustomClueWindow(clueWindow) ? { clueWindow } : {}),
    ...(linkedActivityCode ? { linkedActivityCode } : {}),
  });
}

/** สถานะการรับสมัคร ณ ตอนนี้ (นับเฉพาะผู้ที่เข้าร่วม) */
export function computeStatus(form: SignupForm, attendingCount: number, now = Date.now()): SignupStatus {
  if (!form.isOpen) return 'closed';
  if (form.opensAt && now < Date.parse(form.opensAt)) return 'upcoming';
  if (form.closesAt && now > Date.parse(form.closesAt)) return 'closed';
  if (form.capacity && attendingCount >= form.capacity) return 'full';
  return 'open';
}

/** แก้ไขคำตอบได้ไหม (ตามตั้งค่า allow_edit + edit_until + สถานะฟอร์ม) */
export function canEditNow(form: SignupForm, status: SignupStatus, now = Date.now()): boolean {
  if (!form.allowEdit) return false;
  if (form.editUntil) return now <= Date.parse(form.editUntil);
  return status === 'open' || status === 'full';
}

export async function getFormBySlug(slug: string): Promise<SignupForm | null> {
  const rows = await getSql()`select * from signup_forms where slug = ${slug} limit 1`;
  return rows[0] ? mapForm(rows[0]) : null;
}

/** จำนวนผู้สมัครที่ยังไม่ยกเลิก แยก เข้าร่วม / ไม่เข้าร่วม */
export async function countActive(formId: string): Promise<{ attending: number; declined: number }> {
  const [r] = await getSql()`
    select count(*) filter (where attending)::int as attending,
           count(*) filter (where not attending)::int as declined
    from signup_applications where form_id = ${formId} and status <> 'cancelled'
  `;
  return { attending: r?.attending ?? 0, declined: r?.declined ?? 0 };
}

export type RosterPerson = { studentId: string; title: string | null; firstName: string; lastName: string; cohort: number | null };

/** ตรวจสิทธิ์สมัครจากอีเมลที่ยืนยันแล้วใน ID token (ไม่เชื่อรหัสที่ client ส่งมา) */
export async function checkEligibility(
  form: SignupForm,
  email: string | undefined
): Promise<{ eligible: boolean; reason?: string; studentId: string | null; roster: RosterPerson | null }> {
  const studentId = extractPsuStudentId(email);
  const roster = await findRosterPerson(studentId);
  return eligibilityWithRoster(form, email, roster);
}

/** หาข้อมูลนักศึกษาในรายชื่อ (student_roster) จากรหัสนักศึกษา */
export async function findRosterPerson(studentId: string | null | undefined): Promise<RosterPerson | null> {
  if (!studentId) return null;
  const rows = await getSql()`
    select student_id, title, first_name, last_name, cohort from student_roster where student_id = ${studentId} limit 1
  `;
  if (!rows[0]) return null;
  return {
    studentId: rows[0].student_id,
    title: rows[0].title,
    firstName: rows[0].first_name,
    lastName: rows[0].last_name,
    cohort: rows[0].cohort,
  };
}

/** ตรวจสิทธิ์สมัครเมื่อมีข้อมูลรายชื่ออยู่แล้ว (ใช้ตรวจหลายฟอร์มพร้อมกันโดยไม่ query ซ้ำ) */
export function eligibilityWithRoster(
  form: SignupForm,
  email: string | undefined,
  roster: RosterPerson | null
): { eligible: boolean; reason?: string; studentId: string | null; roster: RosterPerson | null } {
  const verdict = evaluateEligibility({
    eligibility: form.eligibility,
    cohort: form.cohort,
    idPrefixes: form.idPrefixes,
    rules: form.eligibilityRules,
    email,
    roster,
  });

  return {
    eligible: verdict.eligible,
    reason: verdict.reason,
    studentId: verdict.studentId,
    roster,
  };
}

const MAX_TEXT = 2000;

/**
 * ตรวจและทำความสะอาดคำตอบตามคำถามที่แอดมินตั้งไว้ — คืน error ข้อแรกที่พบ
 * attending = false (ตอบว่าไม่เข้าร่วม) → ไม่บังคับตอบคำถามอื่น
 */
export function validateAnswers(
  form: SignupForm,
  rawAnswers: unknown,
  rawOther: unknown,
  attending = true,
  opts?: { excludeQuestionIds?: readonly string[]; onlyQuestionIds?: readonly string[] }
): { ok: true; answers: Record<string, SurveyAnswerValue>; other: Record<string, string> } | { ok: false; error: string; questionId?: string } {
  const answersIn = (rawAnswers && typeof rawAnswers === 'object' ? rawAnswers : {}) as Record<string, unknown>;
  const otherIn = (rawOther && typeof rawOther === 'object' ? rawOther : {}) as Record<string, unknown>;
  const answers: Record<string, SurveyAnswerValue> = {};
  const other: Record<string, string> = {};
  const excluded = opts?.excludeQuestionIds ? new Set(opts.excludeQuestionIds) : null;
  const only = opts?.onlyQuestionIds ? new Set(opts.onlyQuestionIds) : null;

  for (const q of form.form.questions) {
    if (excluded?.has(q.id)) continue;
    if (only && !only.has(q.id)) continue;
    const v = answersIn[q.id];
    let value: SurveyAnswerValue | undefined;
    if (Array.isArray(v)) value = v.map((x) => String(x).slice(0, MAX_TEXT)).slice(0, 50);
    else if (v !== undefined && v !== null && String(v).trim() !== '') value = String(v).slice(0, MAX_TEXT);
    const o = otherIn[q.id] !== undefined ? String(otherIn[q.id]).slice(0, MAX_TEXT) : undefined;

    const canonical = normalizeQuestionType(q.type);
    if (value !== undefined && ['single_select', 'dropdown', 'multiple_select'].includes(canonical) && q.options?.length) {
      const allowed = new Set([...q.options, 'other', 'none']);
      const list = Array.isArray(value) ? value : [value];
      if (list.some((x) => !allowed.has(x))) return { ok: false, error: `ตัวเลือกของ "${q.question}" ไม่ถูกต้อง`, questionId: q.id };
    }

    const err = validateSurveyQuestion(attending ? q : { ...q, required: false }, value, o);
    if (err) return { ok: false, error: err, questionId: q.id };
    if (value !== undefined) answers[q.id] = value;
    if (o) other[q.id] = o;
  }
  return { ok: true, answers, other };
}

/** ตรวจเฉพาะคำตอบของคำถามคำใบ้ (clueQuestionIds) */
export function validateClueAnswers(
  form: SignupForm,
  rawAnswers: unknown,
  rawOther: unknown
) {
  return validateAnswers(form, rawAnswers, rawOther, true, { onlyQuestionIds: form.clueQuestionIds });
}

/** ตรวจชื่อผู้สมัครที่ส่งมาเอง (กรณีไม่ได้อยู่ในรายชื่อ) */
export function cleanProfile(raw: unknown): { title: string | null; firstName: string; lastName: string } | null {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const firstName = String(p.firstName ?? '').trim().slice(0, 100);
  const lastName = String(p.lastName ?? '').trim().slice(0, 100);
  const title = String(p.title ?? '').trim().slice(0, 30) || null;
  if (!firstName || !lastName) return null;
  return { title, firstName, lastName };
}

export const slugifyEventKey = (s: unknown): string | null => {
  const v = String(s ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  return v.length >= 3 ? v : null;
};
