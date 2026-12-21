/**
 * ตัวคำนวณสถานะการเชื่อมโยงระหว่าง "ระบบสมัครเข้าร่วมงาน" (signup_forms)
 * กับ "ระบบกิจกรรม / ลงทะเบียนหน้างาน / แบบประเมิน" (activities)
 * ฟังก์ชันบริสุทธิ์ — ใช้ร่วมกันได้ทั้งฝั่งเซิร์ฟเวอร์ หน้าเว็บ และ unit tests
 */
import { getSurveyWindowStatus, resolveActivityEndTime, type SurveyWindowStatus } from './surveyWindow.ts';
import { hasExternalSurveyEnabled } from './externalSurveyCore.ts';

export type LinkedActivityState = 'upcoming' | 'open' | 'ended' | 'closed';

export type LinkedActivityPhase =
  | 'upcoming' // สมัครล่วงหน้าแล้ว — รอวันจัดกิจกรรม
  | 'checkin_open' // กิจกรรมเปิดให้ลงทะเบียนเข้าร่วมงานแล้ว — ยังไม่เช็กอิน
  | 'checked_in' // ลงทะเบียนเข้าร่วมงานแล้ว — รอเปิดทำแบบประเมิน หรืออยู่ในช่วงกิจกรรม
  | 'survey_open' // เปิดให้ทำแบบประเมินกิจกรรมแล้ว
  | 'completed' // เสร็จสิ้นกิจกรรมครบทุกขั้นตอน
  | 'ended'; // กิจกรรมสิ้นสุดแล้ว (ไม่ได้ลงทะเบียนหรือหมดเวลาทำแบบประเมิน)

export type LinkedActivitySummary = {
  activityCode: string;
  activityName: string;
  customCode: string | null;
  isActive: boolean;
  startDateTime: string | null;
  endDateTime: string | null;
  location: string | null;
  registerUrl: string;
  activityState: LinkedActivityState;
  hasRegisteredActivity: boolean;
  registeredAt: string | null;
  surveyEnabled: boolean;
  surveyStatus: SurveyWindowStatus['label'];
  surveyOpenAt: string | null;
  surveyCloseAt: string | null;
  surveyCompleted: boolean;
  surveySubmittedAt: string | null;
  phase: LinkedActivityPhase;
  phaseLabel: string;
  phaseDescription: string;
};

export type LinkedActivityComputeInput = {
  activityCode: string;
  activityName: string;
  customCode?: string | null;
  isActive?: boolean;
  startDateTime?: unknown;
  endDateTime?: unknown;
  location?: string | null;
  sessions?: Array<{ startDateTime?: unknown; endDateTime?: unknown }>;
  surveyConfig?: {
    enabled?: boolean;
    questions?: unknown[];
    externalForm?: { enabled?: boolean; formUrl?: string } | null;
    surveyOpenMinutes?: number;
    openAt?: unknown;
    closeAt?: unknown;
    forceOpenUntil?: unknown;
    userForceOpenUntil?: Record<string, unknown> | null;
  } | null;
  userId?: string | null;
  activityRegisteredAt?: unknown;
  signupCheckedInAt?: unknown;
  surveySubmittedAt?: unknown;
  now?: Date;
};

/** ทำความสะอาดรหัสกิจกรรมที่ผูกกับฟอร์มสมัคร (คืนค่า null ถ้าว่าง) */
export function normalizeLinkedActivityCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim().toUpperCase().slice(0, 80);
  return s || null;
}

const toDateSafe = (v: unknown): Date | null => {
  if (!v) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  const obj = v as { toDate?: () => Date };
  if (typeof obj?.toDate === 'function') {
    const d = obj.toDate();
    return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
  }
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
};

const toIso = (d: Date | null) => (d ? d.toISOString() : null);

function resolveActivityStartTime(input: {
  startDateTime?: unknown;
  sessions?: Array<{ startDateTime?: unknown }>;
}): Date | null {
  const sessions = input.sessions || [];
  if (sessions.length > 0) {
    const times = sessions
      .map((s) => toDateSafe(s.startDateTime))
      .filter((d): d is Date => Boolean(d))
      .sort((a, b) => a.getTime() - b.getTime());
    if (times.length > 0) return times[0];
  }
  return toDateSafe(input.startDateTime);
}

/**
 * คำนวณสถานะเชื่อมโยงระหว่างใบสมัครเข้าร่วมงานกับกิจกรรมจริง:
 * สมัครแล้ว → รอวันงาน / เปิดลงทะเบียนเข้าร่วมงาน → ลงทะเบียนเข้าร่วมงานแล้ว → เปิดทำแบบประเมิน → เสร็จสิ้นกิจกรรม / สิ้นสุดกิจกรรม
 */
export function computeLinkedActivitySummary(input: LinkedActivityComputeInput): LinkedActivitySummary {
  const now = input.now ?? new Date();
  const code = input.activityCode.trim().toUpperCase();
  const isActive = input.isActive !== false;
  const startTime = resolveActivityStartTime(input);
  const endTime = resolveActivityEndTime(input);

  let activityState: LinkedActivityState;
  if (!isActive) {
    activityState = endTime && now > endTime ? 'ended' : 'closed';
  } else if (startTime && now < startTime) {
    activityState = 'upcoming';
  } else if (endTime && now > endTime) {
    activityState = 'ended';
  } else {
    activityState = 'open';
  }

  const actRegDate = toDateSafe(input.activityRegisteredAt);
  const cardCheckinDate = toDateSafe(input.signupCheckedInAt);
  const registeredDate = actRegDate ?? cardCheckinDate;
  const hasRegisteredActivity = Boolean(registeredDate);

  const cfg = input.surveyConfig ?? null;
  const surveyWin = getSurveyWindowStatus({
    enabled: Boolean(cfg?.enabled),
    questionsLength: Array.isArray(cfg?.questions) ? cfg.questions.length : 0,
    hasExternalForm: hasExternalSurveyEnabled(cfg),
    surveyOpenMinutes: cfg?.surveyOpenMinutes,
    openAt: cfg?.openAt,
    closeAt: cfg?.closeAt,
    forceOpenUntil: cfg?.forceOpenUntil,
    userForceOpenUntil: cfg?.userForceOpenUntil ?? null,
    userId: input.userId ?? null,
    endDateTime: input.endDateTime,
    sessions: input.sessions,
    now,
  });

  const surveySubmittedDate = toDateSafe(input.surveySubmittedAt);
  const surveyCompleted = Boolean(surveySubmittedDate);
  const surveyIsOpen = surveyWin.enabled && (surveyWin.label === 'open' || surveyWin.label === 'forced_open');

  let phase: LinkedActivityPhase;
  let phaseLabel: string;
  let phaseDescription: string;

  if (hasRegisteredActivity) {
    if (surveyWin.enabled) {
      if (surveyCompleted) {
        phase = 'completed';
        phaseLabel = 'เสร็จสิ้นกิจกรรม';
        phaseDescription = 'เข้าร่วมกิจกรรมและทำแบบประเมินครบทุกขั้นตอนแล้ว';
      } else if (surveyIsOpen) {
        phase = 'survey_open';
        phaseLabel = surveyWin.label === 'forced_open' ? 'เปิดทำแบบประเมิน (ขยายเวลา)' : 'เปิดให้ทำแบบประเมิน';
        phaseDescription = 'เข้าร่วมงานแล้ว — กดทำแบบประเมินกิจกรรมเพื่อเสร็จสิ้นขั้นตอน';
      } else if (surveyWin.expired) {
        phase = 'ended';
        phaseLabel = 'สิ้นสุดกิจกรรม';
        phaseDescription = 'เข้าร่วมงานแล้ว และหมดเวลาทำแบบประเมินกิจกรรมแล้ว';
      } else {
        phase = 'checked_in';
        phaseLabel = 'ลงทะเบียนเข้าร่วมงานแล้ว';
        phaseDescription = 'เช็กอินเข้าร่วมงานเรียบร้อย — แบบประเมินจะเปิดให้ทำหลังจบกิจกรรม';
      }
    } else if (activityState === 'ended' || activityState === 'closed') {
      phase = 'completed';
      phaseLabel = 'เสร็จสิ้นกิจกรรม';
      phaseDescription = 'เข้าร่วมกิจกรรมครบเรียบร้อยแล้ว';
    } else {
      phase = 'checked_in';
      phaseLabel = 'ลงทะเบียนเข้าร่วมงานแล้ว';
      phaseDescription = 'เช็กอินเข้าร่วมกิจกรรมเรียบร้อยแล้ว';
    }
  } else if (activityState === 'open') {
    phase = 'checkin_open';
    phaseLabel = 'เปิดลงทะเบียนเข้าร่วมงาน';
    phaseDescription = 'กิจกรรมกำลังเปิดให้ลงทะเบียนเข้าร่วมงาน กดปุ่มด้านล่างเพื่อเช็กอินได้เลย';
  } else if (activityState === 'upcoming') {
    phase = 'upcoming';
    phaseLabel = 'รอวันจัดกิจกรรม';
    phaseDescription = 'ลงทะเบียนสมัครล่วงหน้าแล้ว — เมื่อถึงวันงานระบบจะเปิดให้ลงทะเบียนเข้าร่วมงานที่นี่';
  } else {
    phase = 'ended';
    phaseLabel = 'สิ้นสุดกิจกรรม';
    phaseDescription = 'กิจกรรมนี้สิ้นสุดลงแล้ว';
  }

  return {
    activityCode: code,
    activityName: (input.activityName || code).trim(),
    customCode: input.customCode ? String(input.customCode).trim() : null,
    isActive,
    startDateTime: toIso(startTime),
    endDateTime: toIso(endTime),
    location: input.location ? String(input.location).trim() : null,
    registerUrl: `/register?activity=${encodeURIComponent(code)}`,
    activityState,
    hasRegisteredActivity,
    registeredAt: toIso(registeredDate),
    surveyEnabled: surveyWin.enabled,
    surveyStatus: surveyWin.label,
    surveyOpenAt: toIso(surveyWin.openTime),
    surveyCloseAt: toIso(surveyWin.closeTime),
    surveyCompleted,
    surveySubmittedAt: toIso(surveySubmittedDate),
    phase,
    phaseLabel,
    phaseDescription,
  };
}
