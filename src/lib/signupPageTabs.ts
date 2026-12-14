import { pairLabels, type ClueWindowStatus, type PairKind } from './signupBuddy.ts';
import type { LinkedActivityPhase } from './signupActivityLink.ts';

export type SignupTabId =
  | 'form'
  | 'login'
  | 'card'
  | 'activity'
  | 'match'
  | 'play'
  | 'clues'
  | 'details'
  | 'answers';

export type SignupTabBadgeTone = 'emerald' | 'amber' | 'sky' | 'neutral';

export type SignupTabItem = {
  id: SignupTabId;
  label: string;
  shortLabel?: string;
  badge?: string;
  badgeTone?: SignupTabBadgeTone;
};

export type SignupTabContext = {
  isAuthenticated: boolean;
  authLoading: boolean;
  /** ปิดรับสมัครแล้ว — ปุ่มเข้าสู่ระบบไม่ใช่ "เพื่อสมัคร" แต่เพื่อดูใบสมัคร/บัตรของตัวเอง */
  registrationClosed?: boolean;
  showForm: boolean;
  editing: boolean;
  hasActiveApp: boolean;
  attending: boolean;
  appStatus?: 'submitted' | 'approved' | 'rejected' | 'cancelled';
  checkedIn: boolean;
  hasCard: boolean;
  cardPending: boolean;
  linkedActivityPhase?: LinkedActivityPhase | null;
  hasMatchPublished: boolean;
  matchRole?: 'junior' | 'senior' | null;
  matchPairKind?: PairKind;
  matchJuniorsCount?: number;
  /** เมนูยืนยันเล่น/ไม่เล่นของพี่ (null = ไม่แสดง) — lock: เหตุที่เปลี่ยนคำตอบไม่ได้ */
  buddyPlay?: { choice: boolean | null; lock: string | null } | null;
  showSeparateClueBox: boolean;
  clueStatus?: ClueWindowStatus;
  clueFilledCount: number;
  hasDetailsOrContact: boolean;
  hasQuestions: boolean;
  isIneligible: boolean;
};

/** สร้างรายการหัวปุ่ม (แท็บ) ด้านบนของหน้าสมัครเข้าร่วมงานตามสถานะจริงของผู้ใช้ */
export function buildSignupTabs(ctx: SignupTabContext): SignupTabItem[] {
  const tabs: SignupTabItem[] = [];

  // 1. กำลังกรอกหรือแก้ไขใบสมัคร
  if (ctx.showForm) {
    tabs.push({
      id: 'form',
      label: ctx.editing ? 'แก้ไขใบสมัคร' : 'กรอกใบสมัคร',
    });
    if (ctx.hasDetailsOrContact) {
      tabs.push({ id: 'details', label: 'รายละเอียดงาน' });
    }
    return tabs;
  }

  // 2. ยังไม่เข้าสู่ระบบ
  if (!ctx.authLoading && !ctx.isAuthenticated) {
    tabs.push({ id: 'login', label: ctx.registrationClosed ? 'เข้าสู่ระบบ' : 'เข้าสู่ระบบสมัคร' });
    if (ctx.hasDetailsOrContact) {
      tabs.push({ id: 'details', label: 'รายละเอียดงาน' });
    }
    return tabs;
  }

  // 3. สมัครแล้วและยืนยันเข้าร่วม (ไม่ได้กำลังแก้ไข)
  if (ctx.isAuthenticated && ctx.hasActiveApp && !ctx.editing && ctx.attending) {
    if (ctx.hasCard || ctx.cardPending) {
      tabs.push({
        id: 'card',
        label: 'บัตรเข้างาน',
        badge: ctx.checkedIn ? 'เช็กอินแล้ว' : ctx.cardPending ? 'รออนุมัติ' : undefined,
        badgeTone: ctx.checkedIn ? 'emerald' : 'neutral',
      });
    }

    if (ctx.linkedActivityPhase) {
      const phaseBadge: Record<LinkedActivityPhase, { text?: string; tone?: SignupTabBadgeTone }> = {
        upcoming: { text: 'รอวันงาน', tone: 'sky' },
        checkin_open: { text: 'เปิดลงทะเบียน', tone: 'emerald' },
        checked_in: { text: 'ลงทะเบียนแล้ว', tone: 'emerald' },
        survey_open: { text: 'ทำแบบประเมิน', tone: 'amber' },
        completed: { text: 'เสร็จสิ้น', tone: 'emerald' },
        ended: { text: 'สิ้นสุดแล้ว', tone: 'neutral' },
      };
      const pb = phaseBadge[ctx.linkedActivityPhase];
      tabs.push({
        id: 'activity',
        label: 'สถานะกิจกรรม',
        badge: pb.text,
        badgeTone: pb.tone,
      });
    }

    if (ctx.buddyPlay) {
      const { choice, lock } = ctx.buddyPlay;
      const badge: { text?: string; tone?: SignupTabBadgeTone } =
        lock === 'admin'
          ? { text: 'ไม่ร่วมเล่น', tone: 'neutral' }
          : choice === true
            ? { text: 'เล่น', tone: 'emerald' }
            : choice === false
              ? { text: 'ไม่เล่น', tone: 'neutral' }
              : lock
                ? {}
                : { text: 'ยังไม่ตอบ', tone: 'amber' };
      tabs.push({ id: 'play', label: 'ยืนยันการเล่น', badge: badge.text, badgeTone: badge.tone });
    }

    if (ctx.hasMatchPublished) {
      const labels = pairLabels(ctx.matchPairKind);
      const isSenior = ctx.matchRole === 'senior';
      const count = ctx.matchJuniorsCount ?? 0;
      tabs.push({
        id: 'match',
        label: isSenior ? `${labels.junior}ของฉัน` : `คำใบ้${labels.senior}`,
        badge: isSenior ? `${count} คน` : undefined,
        badgeTone: 'sky',
      });
    }

    if (ctx.showSeparateClueBox) {
      const unfilledOpen = ctx.clueStatus === 'open' && ctx.clueFilledCount === 0;
      tabs.push({
        id: 'clues',
        label: 'คำใบ้ของฉัน',
        badge: unfilledOpen
          ? 'ยังไม่กรอก'
          : ctx.clueFilledCount > 0
            ? 'กรอกแล้ว'
            : ctx.clueStatus === 'upcoming'
              ? 'รอเปิด'
              : undefined,
        badgeTone: unfilledOpen ? 'amber' : ctx.clueFilledCount > 0 ? 'emerald' : 'neutral',
      });
    }

    if (ctx.hasDetailsOrContact) {
      tabs.push({ id: 'details', label: 'รายละเอียดงาน' });
    }

    if (ctx.hasQuestions) {
      tabs.push({ id: 'answers', label: 'คำตอบของฉัน' });
    }

    return tabs;
  }

  // กรณีอื่น ๆ (ไม่ตรงเงื่อนไข / ปิดรับ / แจ้งไม่เข้าร่วม) — ไม่ต้องแสดงแถบแท็บซ้ำซ้อนถ้ามีส่วนเดียว
  return tabs;
}

/** เลือกหัวปุ่มเริ่มต้นที่สำคัญที่สุดสำหรับผู้ใช้ในขณะนั้น */
export function pickDefaultSignupTab(
  tabs: SignupTabItem[],
  ctx: SignupTabContext,
  requestedTab?: string | null
): SignupTabId | null {
  if (tabs.length === 0) return null;
  if (requestedTab && tabs.some((t) => t.id === requestedTab)) {
    return requestedTab as SignupTabId;
  }
  if (ctx.showForm && tabs.some((t) => t.id === 'form')) return 'form';
  if (!ctx.isAuthenticated && tabs.some((t) => t.id === 'login')) return 'login';

  // ถ้ากิจกรรมวันงานเปิดให้ลงทะเบียนหรือทำแบบประเมินอยู่ ให้โฟกัสแท็บกิจกรรมวันงานทันที
  if (
    (ctx.linkedActivityPhase === 'checkin_open' || ctx.linkedActivityPhase === 'survey_open') &&
    tabs.some((t) => t.id === 'activity')
  ) {
    return 'activity';
  }

  // พี่ยังไม่ได้ตอบว่าจะเล่นไหม (และยังตอบได้) → เปิดแท็บยืนยันการเล่นก่อน
  if (ctx.buddyPlay && !ctx.buddyPlay.lock && ctx.buddyPlay.choice === null && tabs.some((t) => t.id === 'play')) {
    return 'play';
  }

  // ถ้าช่วงกรอกคำใบ้เปิดอยู่และรุ่นพี่ยังไม่ได้กรอก ให้เปิดแท็บคำใบ้ขึ้นมาก่อน
  if (
    ctx.showSeparateClueBox &&
    ctx.clueStatus === 'open' &&
    ctx.clueFilledCount === 0 &&
    tabs.some((t) => t.id === 'clues')
  ) {
    return 'clues';
  }

  // ค่าเริ่มต้นปกติของผู้สมัครที่อนุมัติแล้วคือ บัตรเข้างาน -> กิจกรรมวันงาน -> แท็บแรกที่มี
  if (ctx.hasCard && tabs.some((t) => t.id === 'card')) return 'card';
  if (tabs.some((t) => t.id === 'activity')) return 'activity';
  return tabs[0].id;
}
