/**
 * ระบบสมัครเข้าร่วมงาน (เช่น รับน้องปี 1) — ตรรกะฝั่งเซิร์ฟเวอร์ (Neon)
 *
 * - แอดมินสร้างฟอร์ม + คำถามเพิ่มเติม (ใช้โครงสร้างเดียวกับแบบประเมิน)
 * - ผู้สมัครเข้าสู่ระบบแล้วกรอก — ตรวจสิทธิ์ (รายชื่อ/บัญชี PSU/ทุกคน), ช่วงเวลา, จำนวนรับ, และความถูกต้องของคำตอบ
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

export type Eligibility = 'roster' | 'psu' | 'anyone';
export type SignupStatus = 'open' | 'upcoming' | 'closed' | 'full';
export type ApplicationStatus = 'submitted' | 'approved' | 'rejected' | 'cancelled';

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
  capacity: number | null;
  allowEdit: boolean;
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
  adminNote: string | null;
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
  capacity: r.capacity,
  allowEdit: r.allow_edit,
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
  adminNote: r.admin_note,
  createdAt: iso(r.created_at)!,
  updatedAt: iso(r.updated_at)!,
});

/** ทำความสะอาดโครงสร้างคำถามที่แอดมินส่งมา (กันข้อมูลแปลก/ใหญ่เกิน) */
export function normalizeFormContent(raw: unknown): SignupFormContent {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const questions = Array.isArray(obj.questions) ? (obj.questions as SurveyQuestion[]) : [];
  const sections = Array.isArray(obj.sections) ? (obj.sections as SurveySection[]) : undefined;
  return {
    sections: sections?.slice(0, 20),
    questions: questions
      .filter((q) => q && typeof q.id === 'string' && typeof q.question === 'string')
      .slice(0, 80)
      .map((q) => ({
        ...q,
        question: String(q.question).slice(0, 500),
        options: Array.isArray(q.options) ? q.options.slice(0, 50).map((o) => String(o).slice(0, 200)) : q.options,
      })),
  };
}

/** สถานะการรับสมัคร ณ ตอนนี้ */
export function computeStatus(form: SignupForm, activeCount: number, now = Date.now()): SignupStatus {
  if (!form.isOpen) return 'closed';
  if (form.opensAt && now < Date.parse(form.opensAt)) return 'upcoming';
  if (form.closesAt && now > Date.parse(form.closesAt)) return 'closed';
  if (form.capacity && activeCount >= form.capacity) return 'full';
  return 'open';
}

export async function getFormBySlug(slug: string): Promise<SignupForm | null> {
  const rows = await getSql()`select * from signup_forms where slug = ${slug} limit 1`;
  return rows[0] ? mapForm(rows[0]) : null;
}

export async function countActive(formId: string): Promise<number> {
  const [r] = await getSql()`
    select count(*)::int as n from signup_applications where form_id = ${formId} and status <> 'cancelled'
  `;
  return r?.n ?? 0;
}

export type RosterPerson = { studentId: string; title: string | null; firstName: string; lastName: string; cohort: number | null };

/** ตรวจสิทธิ์สมัครจากอีเมลที่ยืนยันแล้วใน ID token (ไม่เชื่อรหัสที่ client ส่งมา) */
export async function checkEligibility(
  form: SignupForm,
  email: string | undefined
): Promise<{ eligible: boolean; reason?: string; studentId: string | null; roster: RosterPerson | null }> {
  const mail = String(email || '').toLowerCase();
  const isPsu = mail.endsWith('@psu.ac.th');
  const studentId = isPsu && /^\d{8,12}@/.test(mail) ? mail.split('@')[0] : null;

  let roster: RosterPerson | null = null;
  if (studentId) {
    const rows = await getSql()`
      select student_id, title, first_name, last_name, cohort from student_roster where student_id = ${studentId} limit 1
    `;
    if (rows[0]) {
      roster = {
        studentId: rows[0].student_id,
        title: rows[0].title,
        firstName: rows[0].first_name,
        lastName: rows[0].last_name,
        cohort: rows[0].cohort,
      };
    }
  }

  if (form.eligibility === 'anyone') return { eligible: true, studentId, roster };
  if (form.eligibility === 'psu') {
    return isPsu
      ? { eligible: true, studentId, roster }
      : { eligible: false, reason: 'ฟอร์มนี้รับเฉพาะบัญชีมหาวิทยาลัย (@psu.ac.th)', studentId, roster };
  }
  // roster
  if (!roster) {
    return {
      eligible: false,
      reason: isPsu
        ? 'ไม่พบรหัสนักศึกษาของคุณในรายชื่อผู้มีสิทธิ์สมัคร — ติดต่อผู้ดูแลหากคิดว่าเป็นความผิดพลาด'
        : 'กรุณาเข้าสู่ระบบด้วยบัญชี PSU (@psu.ac.th) ของนักศึกษา',
      studentId,
      roster,
    };
  }
  if (form.cohort && roster.cohort !== form.cohort) {
    return { eligible: false, reason: `ฟอร์มนี้รับเฉพาะนักศึกษารหัส ${form.cohort}`, studentId, roster };
  }
  return { eligible: true, studentId, roster };
}

const MAX_TEXT = 2000;

/** ตรวจและทำความสะอาดคำตอบตามคำถามที่แอดมินตั้งไว้ — คืน error ข้อแรกที่พบ */
export function validateAnswers(
  form: SignupForm,
  rawAnswers: unknown,
  rawOther: unknown
): { ok: true; answers: Record<string, SurveyAnswerValue>; other: Record<string, string> } | { ok: false; error: string; questionId?: string } {
  const answersIn = (rawAnswers && typeof rawAnswers === 'object' ? rawAnswers : {}) as Record<string, unknown>;
  const otherIn = (rawOther && typeof rawOther === 'object' ? rawOther : {}) as Record<string, unknown>;
  const answers: Record<string, SurveyAnswerValue> = {};
  const other: Record<string, string> = {};

  for (const q of form.form.questions) {
    const v = answersIn[q.id];
    let value: SurveyAnswerValue | undefined;
    if (Array.isArray(v)) value = v.map((x) => String(x).slice(0, MAX_TEXT)).slice(0, 50);
    else if (v !== undefined && v !== null && String(v).trim() !== '') value = String(v).slice(0, MAX_TEXT);
    const o = otherIn[q.id] !== undefined ? String(otherIn[q.id]).slice(0, MAX_TEXT) : undefined;

    // ตัวเลือกต้องอยู่ในรายการที่แอดมินกำหนด (หรือ other/none)
    const canonical = normalizeQuestionType(q.type);
    if (value !== undefined && ['single_select', 'dropdown', 'multiple_select'].includes(canonical) && q.options?.length) {
      const allowed = new Set([...q.options, 'other', 'none']);
      const list = Array.isArray(value) ? value : [value];
      if (list.some((x) => !allowed.has(x))) return { ok: false, error: `ตัวเลือกของ "${q.question}" ไม่ถูกต้อง`, questionId: q.id };
    }

    const err = validateSurveyQuestion(q, value, o);
    if (err) return { ok: false, error: err, questionId: q.id };
    if (value !== undefined) answers[q.id] = value;
    if (o) other[q.id] = o;
  }
  return { ok: true, answers, other };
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
