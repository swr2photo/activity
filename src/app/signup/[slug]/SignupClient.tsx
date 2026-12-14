'use client';

import React, { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import {
  ArrowLeft,
  ArrowRight,
  CalendarCheck2,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ClipboardPenLine,
  Clock3,
  FileText,
  HeartHandshake,
  IdCard,
  Info,
  Lightbulb,
  Lock,
  LogIn,
  MapPin,
  MessageCircle,
  PartyPopper,
  Pencil,
  RotateCcw,
  Save,
  Send,
  Users,
  XCircle,
} from 'lucide-react';
import { clearLocalDraft, formatDraftTime, loadLocalDraft, saveLocalDraft } from '@/lib/formDraft';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import AnnouncementList from '@/components/event/AnnouncementList';
import FormCover from '@/components/event/FormCover';
import EventDetails, { eventWhenShort, hasEventDetails } from '@/components/event/EventDetails';
import LinkedActivityJourneyCard, { LinkedActivityPhaseBadge } from '@/components/event/LinkedActivityJourneyCard';
import ContactLinksBar, { ContactAnswerLinks } from '@/components/event/ContactLinksBar';
import BuddyMatchCard, { type BuddyMatchData } from '@/components/event/BuddyMatchCard';
import BuddyPlayPanel, { type BuddyPlayState } from '@/components/event/BuddyPlayPanel';
import {
  buildSignupTabs,
  pickDefaultSignupTab,
  type SignupTabBadgeTone,
  type SignupTabContext,
  type SignupTabId,
} from '@/lib/signupPageTabs';
import type { ScheduleItem } from '@/lib/eventDetails';
import type { LinkedActivitySummary } from '@/lib/signupActivityLink';
import { SurveyFields } from '@/components/activity/SurveyFields';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { notifyAuthError, useAuth } from '@/lib/firebaseAuth';
import { useLoginProviders } from '@/lib/useLoginProviders';
import { getLoginProvidersHint } from '@/lib/loginProviders';
import { AuthProviderButtons } from '@/components/auth/AuthProviderButtons';
import { auth } from '@/lib/firebase';
import { cn } from '@/lib/utils';
import { formatThai } from '@/lib/datetime';
import { enqueueSnackbar } from '@/lib/toast';
import { accentVars } from '@/lib/signupTheme';
import { useConfirm } from '@/components/providers/ConfirmDialogProvider';
import { useRealtimeSignal } from '@/lib/useRealtimeSignal';
import type { CardDesign, CardHolder } from '@/lib/eventCardDesign';
import {
  buddyRoleLabel,
  canStudentSubmitClues,
  pairLabels,
  type ClueWindow,
  type ClueWindowStatus,
  type PairKind,
} from '@/lib/signupBuddy';
import {
  formatAnswerForDisplay,
  getOrderedSections,
  getQuestionSectionId,
  validateSurveyQuestion,
  type SurveyAnswerValue,
  type SurveyQuestion,
  type SurveySection,
} from '@/lib/surveyModel';

// บัตรเข้างาน (มี QR) โหลดเฉพาะเมื่อผู้ใช้มีบัตร — ไม่เพิ่ม JS ให้หน้าฟอร์มทั่วไป
const EventCard = dynamic(() => import('@/components/event/EventCard'), {
  ssr: false,
  loading: () => <Skeleton className="mx-auto aspect-[20/31] w-full max-w-[360px] rounded-[22px]" />,
});

type Status = 'open' | 'upcoming' | 'closed' | 'full';
type AppStatus = 'submitted' | 'approved' | 'rejected' | 'cancelled';
type Role = 'participant' | 'junior' | 'senior';
type Application = {
  id: number;
  title: string | null;
  firstName: string | null;
  lastName: string | null;
  studentId: string | null;
  answers: Record<string, SurveyAnswerValue>;
  otherAnswers: Record<string, string>;
  status: AppStatus;
  attending: boolean;
  checkedInAt: string | null;
  createdAt: string;
  updatedAt: string;
};
type Roster = { studentId: string; title: string | null; firstName: string; lastName: string } | null;
type FormInfo = {
  slug: string;
  title: string;
  description: string | null;
  opensAt: string | null;
  closesAt: string | null;
  eligibility: 'roster' | 'prefix' | 'psu' | 'anyone';
  cohort: number | null;
  idPrefixes: string[];
  eligibilitySummary?: string;
  capacity: number | null;
  allowEdit: boolean;
  editUntil: string | null;
  role: Role;
  pairKind?: PairKind;
  clueQuestionIds?: string[];
  clueWindow?: ClueWindow;
  rsvpEnabled: boolean;
  rsvpQuestion: string | null;
  showCount: boolean;
  confirmMessage: string | null;
  accent: string;
  contactInfo: string | null;
  coverUrl: string | null;
  eventStartsAt: string | null;
  eventEndsAt: string | null;
  eventLocation: string | null;
  eventRoom?: string | null;
  eventMapUrl: string | null;
  eventDress: string | null;
  eventBring: string | null;
  eventSchedule?: ScheduleItem[];
  form: { sections?: SurveySection[]; questions: SurveyQuestion[] };
};
type Match = BuddyMatchData;
type Me = {
  eligible: boolean;
  reason: string | null;
  studentId: string | null;
  roster: Roster;
  application: Application | null;
  canEdit: boolean;
  clueEligible?: boolean;
  clueStatus?: ClueWindowStatus;
  match: Match | null;
  card: { design: CardDesign; holder: CardHolder } | null;
  /** บัตรพิเศษของคนนี้ในงานเดียวกัน (STAFF ฯลฯ) — สแกนบัตรใดก็ได้เข้างาน */
  specialCards?: Array<{ label: string; title: string; design: CardDesign; holder: CardHolder; checkedInAt: string | null }>;
  cardPending: boolean;
  linkedActivity?: LinkedActivitySummary | null;
  /** เมนูยืนยันเล่น/ไม่เล่นของพี่ (null = ไม่แสดง) */
  buddyPlay?: BuddyPlayState | null;
};
type Resp = {
  form: FormInfo;
  status: Status;
  activeCount: number | null;
  linkedActivity?: LinkedActivitySummary | null;
  /** ช่องสัญญาณเรียลไทม์ของฟอร์มนี้ */
  live?: string;
  me: Me | null;
  error?: string;
};

const STATUS_UI: Record<Status, { label: string; tag: string }> = {
  open: { label: 'เปิดรับสมัคร', tag: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' },
  upcoming: { label: 'ยังไม่เปิดรับ', tag: 'bg-sky-500/10 text-sky-700 dark:text-sky-300' },
  closed: { label: 'ปิดรับแล้ว', tag: 'bg-slate-500/10 text-slate-600 dark:text-slate-300' },
  full: { label: 'เต็มแล้ว', tag: 'bg-amber-500/10 text-amber-700 dark:text-amber-300' },
};
const APP_UI: Record<AppStatus, { label: string; cls: string }> = {
  submitted: { label: 'ส่งแล้ว · รอตรวจ', cls: 'text-sky-600 dark:text-sky-400' },
  approved: { label: 'อนุมัติแล้ว', cls: 'text-emerald-600 dark:text-emerald-400' },
  rejected: { label: 'ไม่ผ่านการคัดเลือก', cls: 'text-rose-600 dark:text-rose-400' },
  cancelled: { label: 'ยกเลิกแล้ว', cls: 'text-muted-foreground' },
};
const ROLE_LABEL: Record<Role, string | null> = { participant: null, junior: 'น้องรหัส', senior: 'พี่รหัส' };

/** เวลาที่เหลือแบบอ่านง่าย */
const remaining = (iso: string | null | undefined) => {
  if (!iso) return null;
  const ms = Date.parse(iso) - Date.now();
  if (ms <= 0) return null;
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return d > 0 ? `${d} วัน ${h} ชม.` : h > 0 ? `${h} ชม. ${m} นาที` : `${Math.max(1, m)} นาที`;
};
const dt = (iso: string, style: 'medium' | 'full' = 'medium') => formatThai(new Date(iso), { dateStyle: style, timeStyle: 'short' });
/** วันเวลาแบบสั้น เช่น 10 ธ.ค. 23:59 */
const dts = (iso: string) => formatThai(new Date(iso), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function subscribeLocation(cb: () => void) {
  window.addEventListener('popstate', cb);
  return () => window.removeEventListener('popstate', cb);
}
function getTabQuerySnapshot(): string | null {
  try {
    return new URLSearchParams(window.location.search).get('tab');
  } catch {
    return null;
  }
}
function getDemoMatchSnapshot(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('demoMatch') === '1';
  } catch {
    return false;
  }
}
const getServerTabSnapshot = () => null;
const getServerDemoMatchSnapshot = () => false;

export default function SignupClient({ slug }: { slug: string }) {
  const { user, userData, loading: authLoading, login, loginWithGoogle } = useAuth();
  const { providers: siteLoginProviders } = useLoginProviders();
  const confirm = useConfirm();
  const [data, setData] = useState<Resp | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [answers, setAnswers] = useState<Record<string, SurveyAnswerValue>>({});
  const [other, setOther] = useState<Record<string, string>>({});
  const [profile, setProfile] = useState({ title: '', firstName: '', lastName: '' });
  const [attending, setAttending] = useState<boolean | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [editing, setEditing] = useState(false);
  /** บัตรที่เลือกแสดงในแท็บบัตร: -1 = บัตรผู้เข้าร่วม, 0.. = บัตรพิเศษ */
  const [cardPick, setCardPick] = useState(-1);
  const [submitting, setSubmitting] = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  const [draftRestoredAt, setDraftRestoredAt] = useState<number | null>(null);
  const [selectedTab, setSelectedTab] = useState<SignupTabId | null>(null);
  const urlTab = useSyncExternalStore(subscribeLocation, getTabQuerySnapshot, getServerTabSnapshot);
  const demoMatch = useSyncExternalStore(subscribeLocation, getDemoMatchSnapshot, getServerDemoMatchSnapshot);
  const draftHydratedRef = React.useRef(false);
  const applyDraftKey = user?.uid ? `signup_apply_draft_v1:${slug}:${user.uid}` : null;

  const exitDemoMatch = useCallback(() => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('demoMatch');
      if (url.searchParams.get('tab') === 'match') url.searchParams.delete('tab');
      window.history.replaceState(null, '', url.toString());
      window.dispatchEvent(new PopStateEvent('popstate'));
      setSelectedTab(null);
    } catch {
      // ignore
    }
  }, []);

  const selectTab = useCallback((tabId: SignupTabId) => {
    setSelectedTab(tabId);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', tabId);
      window.history.replaceState(null, '', url.toString());
    } catch {
      // ignore
    }
  }, []);

  // คำขอล่าสุดเท่านั้นที่ได้อัปเดตหน้า (กันข้อมูลสาธารณะที่ตอบช้ามาทับข้อมูลของผู้ใช้)
  const loadSeq = React.useRef(0);
  const load = useCallback(
    async (silent = false) => {
      const seq = ++loadSeq.current;
      try {
        const token = user ? await auth.currentUser?.getIdToken() : undefined;
        const apiUrl = `/api/signup/${encodeURIComponent(slug)}${demoMatch ? '?demoMatch=1' : ''}`;
        const res = await fetch(apiUrl, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: 'no-store',
        });
        if (seq !== loadSeq.current) return true;
        if (res.status === 404) {
          setNotFound(true);
          return true;
        }
        const json = (await res.json()) as Resp;
        if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
        if (seq === loadSeq.current) setData(json);
        return true;
      } catch (e: any) {
        if (!silent) enqueueSnackbar(e?.message || 'โหลดข้อมูลไม่สำเร็จ', { variant: 'error' });
        return false;
      }
    },
    [slug, user, demoMatch]
  );

  // โหลดข้อมูลสาธารณะของฟอร์มทันที คู่กับระบบล็อกอินที่กำลังเริ่ม (ไม่ต้องรอกันทีละขั้น)
  // ผู้ที่ไม่ได้ล็อกอินจึงไม่ต้องโหลดซ้ำ ส่วนผู้ที่ล็อกอินโหลดข้อมูลของตัวเองต่อเมื่อรู้ตัวตนแล้ว
  const publicLoad = React.useRef<Promise<boolean> | null>(null);
  useEffect(() => {
    if (authLoading) {
      publicLoad.current ??= load(true);
      return;
    }
    if (!user && publicLoad.current) {
      const pending = publicLoad.current;
      publicLoad.current = null;
      void pending.then((ok) => {
        if (!ok) void load();
      });
      return;
    }
    void load();
  }, [authLoading, load, user]);

  // อัปเดตสด: เซิร์ฟเวอร์ส่งสัญญาณทันทีเมื่อมีผู้สมัคร/แอดมินแก้ไข/ประกาศผลจับคู่ (ไม่ต้องรอ poll)
  useRealtimeSignal([data?.live], () => {
    if (!editing) void load(true);
  });

  // ตรงเวลา: ดึงสถานะใหม่ทันทีที่ถึงเวลาเปิดรับ / ปิดรับ / หมดเวลาแก้ไข / เปิด-ปิดคำใบ้ / เฉลยชื่อพี่
  const opensAt = data?.form.opensAt ?? null;
  const closesAt = data?.form.closesAt ?? null;
  const editUntil = data?.form.editUntil ?? null;
  const clueOpensAt = data?.form.clueWindow?.separate ? data.form.clueWindow.opensAt : null;
  const clueClosesAt = data?.form.clueWindow?.separate ? data.form.clueWindow.closesAt : null;
  const revealAt = data?.me?.match?.revealAt ?? null;
  useEffect(() => {
    const now = Date.now();
    const next = [opensAt, closesAt, editUntil, clueOpensAt, clueClosesAt, revealAt]
      .map((iso) => (iso ? Date.parse(iso) : NaN))
      .filter((t) => Number.isFinite(t) && t > now)
      .sort((a, b) => a - b)[0];
    // setTimeout รับได้ไม่เกิน ~24.8 วัน
    if (next === undefined || next - now > 2_000_000_000) return;
    const id = window.setTimeout(() => void load(true), next - now + 300);
    return () => window.clearTimeout(id);
  }, [opensAt, closesAt, editUntil, clueOpensAt, clueClosesAt, revealAt, load]);

  // เติมคำตอบเดิม/ชื่อเมื่อโหลดข้อมูลของผู้ใช้
  const app = data?.me?.application ?? null;
  useEffect(() => {
    if (app) {
      setAnswers(app.answers || {});
      setOther(app.otherAnswers || {});
      setAttending(app.status === 'cancelled' ? null : app.attending);
    }
  }, [app?.id, app?.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (data?.me?.roster) return;
    setProfile((p) =>
      p.firstName
        ? p
        : {
            title: app?.title || userData?.nameTitle || '',
            firstName: app?.firstName || userData?.firstName || '',
            lastName: app?.lastName || userData?.lastName || '',
          }
    );
  }, [data?.me?.roster, userData, app]);

  const form = data?.form;
  const me = data?.me ?? null;
  const questions = useMemo(() => form?.form.questions ?? [], [form]);
  const clueIdSet = useMemo(() => new Set(form?.clueQuestionIds ?? []), [form?.clueQuestionIds]);
  const clueEligible = useMemo(
    () => me?.clueEligible ?? canStudentSubmitClues(form?.clueWindow, app?.studentId || me?.studentId),
    [me?.clueEligible, form?.clueWindow, app?.studentId, me?.studentId]
  );
  const separateClues = Boolean(form?.clueWindow?.separate && clueIdSet.size > 0);
  const hideCluesInMainForm = clueIdSet.size > 0 && (separateClues || !clueEligible);
  const clueQuestions = useMemo(() => questions.filter((q) => clueIdSet.has(q.id)), [questions, clueIdSet]);
  const regQuestions = useMemo(
    () => (hideCluesInMainForm ? questions.filter((q) => !clueIdSet.has(q.id)) : questions),
    [questions, hideCluesInMainForm, clueIdSet]
  );
  const sections = useMemo(
    () => (form ? getOrderedSections({ title: 'ข้อมูลเพิ่มเติม', sections: form.form.sections, questions: regQuestions }) : []),
    [form, regQuestions]
  );
  // คำถามแยกตามส่วน + เลขข้อเริ่มต้นของแต่ละส่วน (คำนวณครั้งเดียว ไม่เปลี่ยนค่าระหว่าง render)
  const sectionGroups = useMemo(() => {
    const groups = sections.map((sec) => ({ sec, qs: regQuestions.filter((q) => getQuestionSectionId(q, sections) === sec.id) }));
    return groups
      .map((g, i) => ({ ...g, start: groups.slice(0, i).reduce((n, p) => n + p.qs.length, 0) }))
      .filter((g) => g.qs.length > 0);
  }, [sections, regQuestions]);
  const rsvp = Boolean(form?.rsvpEnabled);
  // ความคืบหน้าข้อบังคับ (แสดงในแถบส่ง)
  const requiredProgress = useMemo(() => {
    const req = regQuestions.filter((q) => q.required);
    return { total: req.length, done: req.filter((q) => !validateSurveyQuestion(q, answers[q.id], other[q.id])).length };
  }, [regQuestions, answers, other]);
  // เมื่อเลือก “ไม่เข้าร่วม” ไม่ต้องกรอกคำถาม
  const needAnswers = !rsvp || attending === true;

  const hasActiveApp = Boolean(app && app.status !== 'cancelled');
  const canEdit = Boolean(me?.canEdit) && (app?.status === 'submitted' || app?.status === 'approved');
  // เต็มแล้วแต่ยังแจ้ง “ไม่เข้าร่วม” ได้ (ไม่ใช้ที่นั่ง)
  const canDeclineWhenFull = rsvp && data?.status === 'full';
  const showForm =
    Boolean(user && (me?.eligible || hasActiveApp)) &&
    ((!hasActiveApp && (data?.status === 'open' || canDeclineWhenFull)) || (hasActiveApp && editing));

  useEffect(() => {
    if (showForm && canDeclineWhenFull && !hasActiveApp) setAttending(false);
  }, [showForm, canDeclineWhenFull, hasActiveApp]);

  // กู้คืนฉบับร่างที่กรอกค้างไว้ (ป้องกันเน็ตหลุดหรือรีเฟรชหน้าจอ)
  useEffect(() => {
    if (!showForm || !applyDraftKey || draftHydratedRef.current) return;
    draftHydratedRef.current = true;
    const saved = loadLocalDraft<{
      answers?: Record<string, SurveyAnswerValue>;
      other?: Record<string, string>;
      profile?: { title: string; firstName: string; lastName: string };
      attending?: boolean | null;
    }>(applyDraftKey);
    if (!saved?.data) return;
    const allowedIds = new Set(questions.map((q) => q.id));
    if (saved.data.answers) {
      const clean: Record<string, SurveyAnswerValue> = {};
      for (const [k, v] of Object.entries(saved.data.answers)) {
        if (allowedIds.has(k)) clean[k] = v;
      }
      if (Object.keys(clean).length > 0) setAnswers((prev) => ({ ...prev, ...clean }));
    }
    if (saved.data.other) {
      const cleanOther: Record<string, string> = {};
      for (const [k, v] of Object.entries(saved.data.other)) {
        if (allowedIds.has(k) && typeof v === 'string') cleanOther[k] = v;
      }
      if (Object.keys(cleanOther).length > 0) setOther((prev) => ({ ...prev, ...cleanOther }));
    }
    if (saved.data.profile && !me?.roster) {
      setProfile((prev) => ({
        title: saved.data.profile?.title || prev.title,
        firstName: saved.data.profile?.firstName || prev.firstName,
        lastName: saved.data.profile?.lastName || prev.lastName,
      }));
    }
    if (saved.data.attending !== undefined && saved.data.attending !== null) {
      setAttending(saved.data.attending);
    }
    setDraftRestoredAt(saved.savedAt);
    setDraftSavedAt(saved.savedAt);
  }, [showForm, applyDraftKey, questions, me?.roster]);

  // บันทึกฉบับร่างอัตโนมัติระหว่างกรอก
  useEffect(() => {
    if (!showForm || !applyDraftKey || submitting) return;
    const hasContent =
      Object.keys(answers).length > 0 ||
      Object.keys(other).length > 0 ||
      attending !== null ||
      Boolean(profile.firstName.trim() || profile.lastName.trim());
    if (!hasContent) return;
    const timer = window.setTimeout(() => {
      const res = saveLocalDraft(applyDraftKey, { answers, other, profile, attending });
      if (res) setDraftSavedAt(res.savedAt);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [showForm, applyDraftKey, submitting, answers, other, profile, attending]);

  // เตือนก่อนปิดแท็บหากกำลังกรอกอยู่
  useEffect(() => {
    if (!showForm || submitting || !draftSavedAt) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [showForm, submitting, draftSavedAt]);

  const submit = async () => {
    if (rsvp && attending === null) {
      enqueueSnackbar('กรุณาเลือกว่าจะเข้าร่วมหรือไม่', { variant: 'warning' });
      document.getElementById('rsvp-choice')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    // ตรวจฝั่งหน้าจอก่อน (เซิร์ฟเวอร์ตรวจซ้ำอีกรอบ)
    const bad: string[] = [];
    let firstError: string | null = null;
    if (needAnswers) {
      for (const q of regQuestions) {
        const err = validateSurveyQuestion(q, answers[q.id], other[q.id]);
        if (err) {
          bad.push(q.id);
          firstError ??= err;
        }
      }
    }
    if (!me?.roster && (!profile.firstName.trim() || !profile.lastName.trim())) {
      firstError ??= 'กรุณากรอกชื่อและนามสกุล';
    }
    setMissing(bad);
    if (firstError) {
      enqueueSnackbar(firstError, { variant: 'warning' });
      if (bad[0]) document.getElementById(`survey-question-${bad[0]}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    setSubmitting(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch(`/api/signup/${encodeURIComponent(slug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({
          answers: needAnswers ? answers : {},
          otherAnswers: needAnswers ? other : {},
          profile,
          attending: rsvp ? attending === true : true,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (json.questionId) setMissing([json.questionId]);
        throw new Error(json.error || 'ส่งใบสมัครไม่สำเร็จ');
      }
      enqueueSnackbar(
        json.updated ? 'บันทึกการแก้ไขแล้ว' : rsvp && attending === false ? 'แจ้งไม่เข้าร่วมเรียบร้อย ขอบคุณที่ตอบกลับ' : 'สมัครเรียบร้อยแล้ว',
        { variant: 'success' }
      );
      if (applyDraftKey) clearLocalDraft(applyDraftKey);
      setDraftSavedAt(null);
      setDraftRestoredAt(null);
      setEditing(false);
      setSelectedTab(null);
      await load(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'ส่งใบสมัครไม่สำเร็จ', { variant: 'error' });
      void load(true);
    } finally {
      setSubmitting(false);
    }
  };

  const cancelApp = async () => {
    const ok = await confirm({
      title: 'ยกเลิกการสมัคร?',
      description: 'สามารถสมัครใหม่ได้ระหว่างที่ยังเปิดรับสมัครและยังมีที่ว่าง',
      confirmText: 'ยกเลิกการสมัคร',
      cancelText: 'ไม่ใช่',
      variant: 'warning',
    });
    if (!ok) return;
    try {
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch(`/api/signup/${encodeURIComponent(slug)}`, {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'ยกเลิกไม่สำเร็จ');
      enqueueSnackbar('ยกเลิกการสมัครแล้ว', { variant: 'info' });
      await load(true);
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'ยกเลิกไม่สำเร็จ', { variant: 'error' });
    }
  };

  const startEdit = (nextAttending?: boolean) => {
    if (nextAttending !== undefined) setAttending(nextAttending);
    setEditing(true);
    setSelectedTab('form');
    requestAnimationFrame(() => document.getElementById('signup-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const isIneligible = Boolean(user && me && !me.eligible && !hasActiveApp);
  const showSeparateClueBox = Boolean(
    user && hasActiveApp && !editing && app?.attending && separateClues && clueEligible && clueQuestions.length > 0
  );
  const linkedActivity = me?.linkedActivity ?? data?.linkedActivity ?? null;
  const hasDetailsOrContact = Boolean(form && (hasEventDetails(form) || form.contactInfo));
  const clueFilledCount = useMemo(() => {
    if (!app) return 0;
    return clueQuestions.filter((q) => Boolean(formatAnswerForDisplay(q, app.answers[q.id], app.otherAnswers[q.id]))).length;
  }, [app, clueQuestions]);

  const buddyPlay = me?.buddyPlay ?? null;
  const tabCtx: SignupTabContext = useMemo(
    () => ({
      isAuthenticated: Boolean(user),
      authLoading,
      registrationClosed: data?.status === 'closed',
      showForm,
      editing,
      hasActiveApp,
      attending: Boolean(app?.attending),
      appStatus: app?.status,
      checkedIn: Boolean(app?.checkedInAt),
      hasCard: Boolean(me?.card),
      cardPending: Boolean(me?.cardPending),
      linkedActivityPhase: linkedActivity?.phase ?? null,
      hasMatchPublished: Boolean(me?.match?.published),
      matchRole: me?.match?.role ?? null,
      matchPairKind: me?.match?.pairKind ?? form?.pairKind,
      matchJuniorsCount: me?.match?.juniors?.length ?? 0,
      buddyPlay: buddyPlay ? { choice: buddyPlay.choice, lock: buddyPlay.lock } : null,
      showSeparateClueBox,
      clueStatus: me?.clueStatus ?? 'closed',
      clueFilledCount,
      hasDetailsOrContact,
      hasQuestions: questions.length > 0,
      isIneligible,
    }),
    [
      user,
      authLoading,
      data?.status,
      showForm,
      editing,
      hasActiveApp,
      app?.attending,
      app?.status,
      app?.checkedInAt,
      me?.card,
      me?.cardPending,
      linkedActivity?.phase,
      me?.match?.published,
      me?.match?.role,
      me?.match?.pairKind,
      me?.match?.juniors?.length,
      buddyPlay,
      form?.pairKind,
      showSeparateClueBox,
      me?.clueStatus,
      clueFilledCount,
      hasDetailsOrContact,
      questions.length,
      isIneligible,
    ]
  );

  const tabs = useMemo(() => buildSignupTabs(tabCtx), [tabCtx]);
  const effectiveTab = useMemo<SignupTabId | null>(() => {
    if (tabs.length === 0) return null;
    if (selectedTab && tabs.some((t) => t.id === selectedTab)) return selectedTab;
    if (me?.match?.isDemo && !urlTab && tabs.some((t) => t.id === 'match')) return 'match';
    return pickDefaultSignupTab(tabs, tabCtx, urlTab);
  }, [tabs, selectedTab, me?.match?.isDemo, urlTab, tabCtx]);
  const useTabs = tabs.length > 1 && effectiveTab !== null;
  const pct = form?.capacity && data?.activeCount != null ? Math.min(100, Math.round((data.activeCount / form.capacity) * 100)) : null;

  return (
    <div className="relative flex min-h-screen flex-col bg-[var(--page-bg)] text-[var(--page-text)]" style={accentVars(form?.accent)}>
      <Navbar />

      <main className="relative mx-auto w-full max-w-4xl flex-1 px-4 pb-28 pt-5 lg:pb-12">
        <Link href="/signup" className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" />
          งานทั้งหมด
        </Link>

        {notFound ? (
          <Panel>
            <div className="py-6 text-center">
              <XCircle className="mx-auto mb-3 h-12 w-12 text-muted-foreground" />
              <h1 className="text-xl font-extrabold">ไม่พบฟอร์มสมัคร</h1>
              <p className="mt-1 text-sm text-muted-foreground">ลิงก์อาจไม่ถูกต้อง หรือฟอร์มถูกลบแล้ว</p>
            </div>
          </Panel>
        ) : !data || !form || authLoading ? (
          <div className="space-y-4">
            <Skeleton className="aspect-[16/5] w-full rounded-3xl" />
            <Skeleton className="h-12 w-full rounded-2xl" />
            <Skeleton className="h-60 rounded-3xl" />
          </div>
        ) : (
          <>
            {/* หัวฟอร์มแบบกระชับ: รูปหัว + ชื่อ + สถานะ + แถบสถานะผู้สมัคร */}
            <header
              className={cn(
                'animate-fade-up overflow-hidden rounded-3xl border border-[var(--page-border)] shadow-[var(--page-shadow)] transition-colors',
                isIneligible ? 'bg-muted/40' : 'bg-[var(--page-card-solid)]'
              )}
            >
              <FormCover
                coverUrl={form.coverUrl}
                accent={form.accent}
                alt={form.title}
                priority
                className={cn(
                  'aspect-[16/6] max-h-[190px] w-full sm:aspect-[21/5] sm:max-h-[205px] transition-[filter,opacity]',
                  (isIneligible || data.status === 'closed') && 'grayscale opacity-70'
                )}
              />
              <div className={cn('px-5 py-4 sm:px-6 sm:py-5', isIneligible && 'text-muted-foreground')}>
                <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                  <span
                    className={cn(
                      'rounded-full px-2.5 py-0.5',
                      isIneligible ? 'bg-muted text-muted-foreground' : STATUS_UI[data.status].tag
                    )}
                  >
                    {isIneligible ? 'ไม่ตรงเงื่อนไขบัญชีนี้' : STATUS_UI[data.status].label}
                  </span>
                  {ROLE_LABEL[form.role] && (
                    <span
                      className={cn(
                        'rounded-full px-2.5 py-0.5',
                        isIneligible
                          ? 'bg-muted text-muted-foreground'
                          : 'signup-accent-text bg-[color-mix(in_oklab,var(--acc-a)_10%,transparent)]'
                      )}
                    >
                      {buddyRoleLabel(form.role, form.pairKind)}
                    </span>
                  )}
                  {form.eventStartsAt && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--page-bg)] px-2.5 py-0.5 font-semibold text-[var(--page-text-secondary)]">
                      <CalendarDays className="h-3.5 w-3.5" />
                      {eventWhenShort(form.eventStartsAt, form.eventEndsAt)}
                    </span>
                  )}
                </div>
                <h1 className={cn('mt-2 text-xl font-extrabold leading-tight sm:text-2xl', isIneligible && 'text-foreground/75')}>
                  {form.title}
                </h1>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--page-text-secondary)] sm:text-sm">
                  {form.closesAt && (
                    <span className="inline-flex items-center gap-1.5">
                      <CalendarClock className="h-4 w-4" />
                      ปิดรับ {dts(form.closesAt)}
                      {remaining(form.closesAt) && (
                        <span className={cn('font-semibold', !isIneligible && 'text-[var(--page-text)]')}>
                          · อีก {remaining(form.closesAt)}
                        </span>
                      )}
                    </span>
                  )}
                  {data.status === 'upcoming' && form.opensAt && (
                    <span className="inline-flex items-center gap-1.5">
                      <CalendarClock className="h-4 w-4" />
                      เปิดรับ {dts(form.opensAt)}
                    </span>
                  )}
                  {data.activeCount != null && (
                    <span className="inline-flex items-center gap-1.5">
                      <Users className="h-4 w-4" />
                      {data.activeCount.toLocaleString('th-TH')}
                      {form.capacity ? ` / ${form.capacity.toLocaleString('th-TH')}` : ''} คน
                    </span>
                  )}
                </div>
                {pct !== null && (
                  <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-[var(--page-bg)]">
                    <div
                      className={cn(
                        'h-full origin-left animate-grow-x rounded-full',
                        isIneligible ? 'bg-muted-foreground/35' : 'signup-accent-bg'
                      )}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                )}
              </div>

              {/* แถบสถานะบัญชีไม่ตรงเงื่อนไข */}
              {isIneligible && me && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--page-border)] bg-muted/60 px-5 py-3 sm:px-6">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-background/90 text-muted-foreground">
                      <Lock className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 text-sm">
                      <p className="font-medium leading-snug text-foreground/85">
                        {me.reason || 'บัญชีของคุณไม่ตรงเงื่อนไขของฟอร์มนี้'}
                      </p>
                      <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                        บัญชีปัจจุบัน: {user?.email}
                      </p>
                    </div>
                  </div>
                  <Button asChild size="sm" variant="outline" className="shrink-0 rounded-xl bg-background">
                    <Link href="/signup">ดูงานอื่นที่สมัครได้</Link>
                  </Button>
                </div>
              )}

              {/* แถบสถานะใบสมัครของผู้ใช้ (รวมไว้ที่หัวการ์ดเพื่อให้เห็นทุกแท็บโดยไม่กินพื้นที่แนวตั้ง) */}
              {user && hasActiveApp && !editing && app && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--page-border)] bg-[color-mix(in_srgb,var(--page-bg)_55%,var(--page-card-solid))] px-5 py-3 sm:px-6">
                  {rsvp && !app.attending ? (
                    <>
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-500/12 text-slate-500">
                          <HeartHandshake className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-bold">แจ้งไม่เข้าร่วมแล้ว</p>
                          <p className="text-xs text-muted-foreground">เปลี่ยนใจได้ระหว่างที่ยังเปิดให้แก้ไข</p>
                        </div>
                      </div>
                      {canEdit && (
                        <Button size="sm" onClick={() => startEdit(true)} className="motion-trigger shrink-0">
                          <PartyPopper className="mi mi-wiggle h-4 w-4" />
                          เปลี่ยนใจ — เข้าร่วม
                        </Button>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={cn(
                            'flex h-9 w-9 shrink-0 animate-pop-in items-center justify-center rounded-full',
                            app.status === 'rejected' ? 'bg-rose-500/12 text-rose-500' : 'bg-emerald-500/12 text-emerald-500'
                          )}
                        >
                          {app.status === 'rejected' ? <XCircle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className={cn('text-sm font-bold', APP_UI[app.status].cls)}>{APP_UI[app.status].label}</span>
                            <span className="truncate text-sm font-medium">
                              {app.title ?? ''}
                              {app.firstName} {app.lastName}
                              {app.studentId ? <span className="font-mono text-xs text-muted-foreground"> · {app.studentId}</span> : null}
                            </span>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            ส่ง {dts(app.createdAt)}
                            {app.updatedAt !== app.createdAt && ` · แก้ไข ${dts(app.updatedAt)}`}
                          </p>
                        </div>
                      </div>
                      {(canEdit && app.attending) || ((app.status === 'submitted' || app.status === 'approved') && data.status !== 'closed' && !rsvp) ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {canEdit && app.attending && (
                            <Button size="sm" variant="outline" onClick={() => startEdit()} className="motion-trigger h-8 rounded-xl bg-background text-xs">
                              <Pencil className="mi mi-wiggle h-3.5 w-3.5" />
                              แก้ไขคำตอบ
                            </Button>
                          )}
                          {canEdit && rsvp && app.attending && (
                            <Button size="sm" variant="ghost" onClick={() => startEdit(false)} className="h-8 rounded-xl text-xs text-muted-foreground">
                              แจ้งไม่เข้าร่วม
                            </Button>
                          )}
                          {(app.status === 'submitted' || app.status === 'approved') && data.status !== 'closed' && !rsvp && (
                            <Button size="sm" variant="ghost" onClick={() => void cancelApp()} className="h-8 rounded-xl text-xs text-rose-600 hover:bg-rose-500/10 hover:text-rose-600">
                              ยกเลิกการสมัคร
                            </Button>
                          )}
                        </div>
                      ) : null}
                    </>
                  )}
                </div>
              )}

              {/* แถบสรุป "สถานะกิจกรรม" มองเห็นได้ทันทีที่ส่วนหัวทุกแท็บ */}
              {user && hasActiveApp && !editing && app?.attending && app.status !== 'rejected' && linkedActivity && (
                <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--page-border)] bg-[color-mix(in_oklab,var(--acc-a)_5%,var(--page-card-solid))] px-5 py-2.5 sm:px-6">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm">
                    <span className="inline-flex items-center gap-1.5 font-bold text-[var(--page-text)]">
                      <CalendarCheck2 className="signup-accent-text h-4 w-4 shrink-0" />
                      สถานะกิจกรรม:
                    </span>
                    <LinkedActivityPhaseBadge
                      phase={linkedActivity.phase}
                      label={linkedActivity.phaseLabel}
                    />
                    <span className="truncate text-xs text-[var(--page-text-secondary)]">
                      {linkedActivity.activityName}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {linkedActivity.phase === 'checkin_open' && (
                      <Button asChild size="sm" className="h-7 rounded-xl px-2.5 text-xs">
                        <Link href={linkedActivity.registerUrl}>
                          ลงทะเบียนเข้าร่วมงาน
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </Button>
                    )}
                    {linkedActivity.phase === 'survey_open' && (
                      <Button asChild size="sm" className="h-7 rounded-xl bg-amber-500 px-2.5 text-xs text-white hover:bg-amber-600">
                        <Link href={`${linkedActivity.registerUrl}#survey`}>
                          ทำแบบประเมิน
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </Button>
                    )}
                    {useTabs && effectiveTab !== 'activity' && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => selectTab('activity')}
                        className="h-7 rounded-xl bg-background px-2.5 text-xs"
                      >
                        ดูขั้นตอนกิจกรรม
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </header>

            <AnnouncementList formSlug={form.slug} className="mt-3" />

            {/* แถบแยกหัวปุ่มด้านบน — กดสลับดูแต่ละหมวดได้ทันทีโดยไม่ต้องเลื่อนลงยาว */}
            {useTabs && (
              <nav
                role="tablist"
                aria-label="หมวดข้อมูลการสมัครงาน"
                className="mt-3.5 rounded-2xl border border-[var(--page-border)] bg-[var(--page-card-solid)] p-1.5 shadow-[var(--page-shadow)]"
              >
                <div className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap sm:items-center">
                  {tabs.map((tab) => {
                    const active = effectiveTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => selectTab(tab.id)}
                        className={cn(
                          'flex min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-all sm:flex-none sm:justify-start sm:px-3.5 sm:py-2 sm:text-sm',
                          active
                            ? 'bg-[var(--acc-a,#0a6bcf)] text-white shadow-sm'
                            : 'text-[var(--page-text-secondary)] hover:bg-[var(--page-bg)] hover:text-[var(--page-text)]'
                        )}
                      >
                        <TabIcon id={tab.id} matchRole={me?.match?.role} editing={editing} />
                        <span className="truncate">{tab.label}</span>
                        {tab.badge && (
                          <span
                            className={cn(
                              'shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none',
                              tabBadgeClass(tab.badgeTone, active)
                            )}
                          >
                            {tab.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </nav>
            )}

            {/* เนื้อหาหลักตามหัวปุ่มที่เลือก */}
            <div className="mt-4 space-y-4">
              {user && !me && <Skeleton className="h-36 rounded-3xl" />}

              {/* สถานะปิดรับ/เต็มแล้ว/ยังไม่เปิด สำหรับผู้ที่มีสิทธิ์แต่ยังไม่ได้สมัคร */}
              {user && me?.eligible && !hasActiveApp && !showForm && data.status !== 'open' && !canDeclineWhenFull && (
                <Panel className="animate-fade-up">
                  <div className="flex items-center gap-3">
                    <Lock className="h-5 w-5 shrink-0 text-muted-foreground" />
                    <div>
                      <p className="font-bold">
                        {data.status === 'full' ? 'เต็มแล้ว' : data.status === 'upcoming' ? 'ยังไม่เปิดรับ' : 'ปิดรับสมัครแล้ว'}
                      </p>
                      {data.status === 'upcoming' && form.opensAt && <p className="text-sm text-muted-foreground">เปิดรับ {dts(form.opensAt)}</p>}
                    </div>
                  </div>
                </Panel>
              )}

              {/* แท็บ: เข้าสู่ระบบเพื่อสมัคร */}
              {!authLoading && !user && (!useTabs || effectiveTab === 'login') && (() => {
                const universityOnly = form.eligibility !== 'anyone';
                return (
                  <Panel className="animate-fade-up">
                    <p className="font-display text-lg font-extrabold">
                      {data.status === 'closed' ? 'เข้าสู่ระบบเพื่อดูใบสมัครและบัตรเข้างาน' : 'เข้าสู่ระบบเพื่อสมัคร'}
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {getLoginProvidersHint(siteLoginProviders, { universityOnly })}
                    </p>
                    {(form.eventStartsAt || form.eventLocation || form.eventRoom) && (
                      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 rounded-2xl bg-[var(--page-bg)] px-3.5 py-2.5 text-xs text-[var(--page-text-secondary)]">
                        {form.eventStartsAt && (
                          <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--page-text)]">
                            <CalendarDays className="signup-accent-text h-4 w-4 shrink-0" />
                            {eventWhenShort(form.eventStartsAt, form.eventEndsAt)}
                          </span>
                        )}
                        {(form.eventRoom?.trim() || form.eventLocation?.trim()) && (
                          <span className="inline-flex items-start gap-1.5">
                            <MapPin className="signup-accent-text mt-0.5 h-4 w-4 shrink-0" />
                            <span className="min-w-0">
                              {form.eventRoom?.trim() ? (
                                <>
                                  <span className="font-semibold text-[var(--page-text)]">{form.eventRoom.trim()}</span>
                                  {form.eventLocation?.trim() && form.eventLocation.trim() !== form.eventRoom.trim() && (
                                    <span className="block text-[11px] text-[var(--page-text-secondary)]">
                                      ตำแหน่งบนแผนที่: {form.eventLocation.trim()}
                                    </span>
                                  )}
                                </>
                              ) : (
                                form.eventLocation?.trim()
                              )}
                            </span>
                          </span>
                        )}
                      </div>
                    )}
                    <AuthProviderButtons
                      className="mt-4"
                      size="md"
                      universityOnly={universityOnly}
                      providers={siteLoginProviders}
                      onMicrosoft={(opts) => login(opts).catch(notifyAuthError)}
                      onGoogle={(opts) => loginWithGoogle(opts).catch(notifyAuthError)}
                    />
                    {useTabs && hasDetailsOrContact && (
                      <div className="mt-4 flex justify-end border-t border-[var(--page-border)] pt-3">
                        <Button size="sm" variant="ghost" onClick={() => selectTab('details')} className="text-xs">
                          ดูรายละเอียดงานและแผนที่
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    )}
                  </Panel>
                );
              })()}

              {/* แท็บ: บัตรเข้างาน */}
              {user && hasActiveApp && !editing && app?.attending && (me?.card || me?.cardPending) && (!useTabs || effectiveTab === 'card') && (
                <div role="tabpanel" className="animate-fade-up">
                  {me?.card ? (
                    <Panel>
                      <div className="grid items-start gap-6 md:grid-cols-[340px_minmax(0,1fr)]">
                        <div className="mx-auto w-full max-w-[340px] space-y-3">
                          {(me.specialCards?.length ?? 0) > 0 && (
                            <div role="radiogroup" aria-label="เลือกบัตรที่จะใช้" className="flex flex-wrap gap-1 rounded-xl bg-muted/60 p-1">
                              {[{ key: -1, label: 'บัตรผู้เข้าร่วม' }, ...me.specialCards!.map((c, i) => ({ key: i, label: c.title && c.title !== c.label ? `${c.label} · ${c.title}` : c.label }))].map((o) => (
                                <button
                                  key={o.key}
                                  type="button"
                                  role="radio"
                                  aria-checked={cardPick === o.key}
                                  onClick={() => setCardPick(o.key)}
                                  className={cn(
                                    'flex-1 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors',
                                    cardPick === o.key ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                                  )}
                                >
                                  {o.label}
                                </button>
                              ))}
                            </div>
                          )}
                          {cardPick >= 0 && me.specialCards?.[cardPick] ? (
                            <EventCard key={`special-${cardPick}`} design={me.specialCards[cardPick].design} holder={me.specialCards[cardPick].holder} />
                          ) : (
                            <EventCard design={me.card.design} holder={me.card.holder} />
                          )}
                        </div>
                        <div className="min-w-0 space-y-4">
                          <div>
                            <h2 className="flex items-center gap-2 text-lg font-extrabold">
                              <IdCard className="signup-accent-text h-5 w-5" />
                              บัตรเข้างานของคุณ
                            </h2>
                            {(me.specialCards?.length ?? 0) > 0 && (
                              <p className="mt-1 text-sm font-semibold text-violet-700 dark:text-violet-300">
                                คุณมีบัตร {me.specialCards!.map((c) => c.label).join(', ')} ด้วย — สแกนบัตรใดก็ได้เข้างาน ระบบเช็กอินให้ทั้งหมด
                              </p>
                            )}
                            <p className="mt-1 text-sm text-muted-foreground">
                              {app?.checkedInAt
                                ? `เช็กอินเข้างานเรียบร้อยแล้วเมื่อ ${dts(app.checkedInAt)}`
                                : 'แสดง QR Code นี้ที่จุดลงทะเบียนหน้างาน หรือบันทึกภาพเก็บไว้ในเครื่อง'}
                            </p>
                          </div>

                          <div
                            className={cn(
                              'inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold',
                              app?.checkedInAt
                                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                : 'border-[var(--page-border)] bg-[var(--page-bg)] text-[var(--page-text-secondary)]'
                            )}
                          >
                            {app?.checkedInAt ? <CheckCircle2 className="h-4 w-4 text-emerald-500" /> : <Clock3 className="h-4 w-4" />}
                            {app?.checkedInAt ? 'เช็กอินหน้างานแล้ว' : 'รอเช็กอินในวันงาน'}
                          </div>

                          {me.card.holder.contacts && me.card.holder.contacts.length > 0 && (
                            <div className="space-y-1.5">
                              <p className="text-xs font-semibold text-muted-foreground">ช่องทางติดต่อบนบัตร</p>
                              <ContactLinksBar contacts={me.card.holder.contacts} size="sm" />
                            </div>
                          )}

                          {form.confirmMessage && app.status !== 'rejected' && (
                            <p className="signup-accent-ring whitespace-pre-line rounded-2xl border p-3.5 text-sm leading-relaxed">
                              {form.confirmMessage}
                            </p>
                          )}

                          {useTabs && (
                            <div className="flex flex-wrap gap-2 border-t border-[var(--page-border)] pt-3">
                              {tabs.some((t) => t.id === 'activity') && (
                                <Button size="sm" variant="outline" onClick={() => selectTab('activity')} className="rounded-xl">
                                  <CalendarCheck2 className="h-4 w-4" />
                                  ดูสถานะกิจกรรม
                                </Button>
                              )}
                              {tabs.some((t) => t.id === 'match') && (
                                <Button size="sm" variant="outline" onClick={() => selectTab('match')} className="rounded-xl">
                                  <HeartHandshake className="h-4 w-4" />
                                  {tabs.find((t) => t.id === 'match')?.label}
                                </Button>
                              )}
                              {tabs.some((t) => t.id === 'details') && (
                                <Button size="sm" variant="ghost" onClick={() => selectTab('details')} className="rounded-xl">
                                  <Info className="h-4 w-4" />
                                  รายละเอียดงานและแผนที่
                                </Button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </Panel>
                  ) : (
                    <Panel>
                      <div className="flex items-start gap-3">
                        <Clock3 className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
                        <div className="space-y-2">
                          <p className="font-bold">บัตรเข้างานจะออกเมื่อได้รับอนุมัติ</p>
                          <p className="text-sm text-muted-foreground">เมื่อเจ้าหน้าที่อนุมัติใบสมัครแล้ว บัตรเข้างานและ QR Code จะแสดงในหน้านี้โดยอัตโนมัติ</p>
                          {form.confirmMessage && app.status !== 'rejected' && (
                            <p className="signup-accent-ring whitespace-pre-line rounded-xl border p-3 text-sm leading-relaxed">{form.confirmMessage}</p>
                          )}
                        </div>
                      </div>
                    </Panel>
                  )}
                </div>
              )}

              {/* แท็บ: กิจกรรมวันงาน */}
              {user && hasActiveApp && !editing && app?.attending && linkedActivity && (!useTabs || effectiveTab === 'activity') && (
                <div role="tabpanel" className="animate-fade-up space-y-4">
                  <LinkedActivityJourneyCard activity={linkedActivity} signupStatus={app.status} />
                  {form.confirmMessage && app.status !== 'rejected' && !me?.card && !me?.cardPending && (
                    <Panel className="!p-4">
                      <p className="whitespace-pre-line text-sm leading-relaxed">{form.confirmMessage}</p>
                    </Panel>
                  )}
                </div>
              )}

              {/* แท็บ: ยืนยันการเล่น (พี่ฉลาก/พี่รหัส) */}
              {user && hasActiveApp && !editing && app?.attending && me?.buddyPlay && (!useTabs || effectiveTab === 'play') && (
                <div role="tabpanel" className="animate-fade-up">
                  <BuddyPlayPanel
                    slug={slug}
                    pairKind={form.pairKind}
                    state={me.buddyPlay}
                    onSaved={(st) => {
                      setData((d) => (d?.me ? { ...d, me: { ...d.me, buddyPlay: st } } : d));
                      void load(true);
                    }}
                  />
                </div>
              )}

              {/* แท็บ: สายฉลาก / สายรหัส */}
              {user && me?.match?.published && ((hasActiveApp && !editing && app?.attending && (!useTabs || effectiveTab === 'match')) || (me.match.isDemo && !hasActiveApp)) && (
                <div role="tabpanel" className="animate-fade-up">
                  <BuddyMatchCard match={me.match} onExitDemo={exitDemoMatch} onFound={() => void load(true)} />
                </div>
              )}

              {/* แท็บ: คำใบ้ของฉัน (คง mount ไว้เพื่อไม่ให้ข้อความที่กำลังพิมพ์หายเมื่อสลับแท็บ) */}
              {showSeparateClueBox && app && form.clueWindow && (
                <div role="tabpanel" hidden={useTabs && effectiveTab !== 'clues'} className={cn(useTabs && effectiveTab !== 'clues' && 'hidden')}>
                  <ClueEditorPanel
                    key={app.id}
                    slug={slug}
                    pairKind={form.pairKind}
                    clueWindow={form.clueWindow}
                    clueStatus={me?.clueStatus ?? 'closed'}
                    questions={clueQuestions}
                    app={app}
                    onSaved={() => void load(true)}
                  />
                </div>
              )}

              {/* แท็บ: รายละเอียดงานและติดต่อผู้จัด */}
              {hasDetailsOrContact && (!useTabs || effectiveTab === 'details') && (
                <div role="tabpanel" className="animate-fade-up space-y-4">
                  {hasEventDetails(form) && (
                    <Panel>
                      <h2 className="mb-4 flex items-center gap-2 font-bold">
                        <Info className="signup-accent-text h-5 w-5" />
                        รายละเอียดงาน
                      </h2>
                      <EventDetails data={form} />
                      {useTabs && showForm && (
                        <div className="mt-5 flex justify-end border-t border-[var(--page-border)] pt-4">
                          <Button onClick={() => selectTab('form')} className="motion-trigger">
                            <ClipboardPenLine className="h-4 w-4" />
                            {editing ? 'กลับไปแก้ไขใบสมัคร' : 'ไปกรอกใบสมัคร'}
                            <ArrowRight className="mi mi-nudge h-4 w-4" />
                          </Button>
                        </div>
                      )}
                      {useTabs && !authLoading && !user && (
                        <div className="mt-5 flex justify-end border-t border-[var(--page-border)] pt-4">
                          <Button onClick={() => selectTab('login')} className="motion-trigger">
                            <LogIn className="h-4 w-4" />
                            {data.status === 'closed' ? 'เข้าสู่ระบบ' : 'เข้าสู่ระบบเพื่อสมัคร'}
                            <ArrowRight className="mi mi-nudge h-4 w-4" />
                          </Button>
                        </div>
                      )}
                    </Panel>
                  )}

                  {form.contactInfo && (
                    <Panel className="!p-4">
                      <p className="flex items-start gap-2 text-sm">
                        <MessageCircle className="signup-accent-text mt-0.5 h-4 w-4 shrink-0" />
                        <span className="min-w-0 break-words">
                          <span className="font-semibold">ติดต่อผู้จัด</span>
                          <span className="block text-muted-foreground">{form.contactInfo}</span>
                          <ContactAnswerLinks question="ติดต่อผู้จัด" answer={form.contactInfo} size="sm" className="mt-1.5" />
                        </span>
                      </p>
                    </Panel>
                  )}
                </div>
              )}

              {/* แท็บ: คำตอบของฉัน */}
              {user && hasActiveApp && !editing && app?.attending && questions.length > 0 && (!useTabs || effectiveTab === 'answers') && (
                <div role="tabpanel" className="animate-fade-up">
                  <Panel>
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--page-border)] pb-3">
                      <h2 className="flex items-center gap-2 font-bold">
                        <FileText className="signup-accent-text h-5 w-5" />
                        คำตอบของฉัน
                      </h2>
                      {canEdit && (
                        <Button size="sm" variant="outline" onClick={() => startEdit()} className="motion-trigger h-8 rounded-xl text-xs">
                          <Pencil className="mi mi-wiggle h-3.5 w-3.5" />
                          แก้ไขคำตอบ
                        </Button>
                      )}
                    </div>
                    <dl className="space-y-3 text-sm">
                      {questions
                        .filter((q) => {
                          if (!clueIdSet.has(q.id) || clueEligible) return true;
                          return Boolean(formatAnswerForDisplay(q, app.answers[q.id], app.otherAnswers[q.id]));
                        })
                        .map((q) => {
                          const display = formatAnswerForDisplay(q, app.answers[q.id], app.otherAnswers[q.id]);
                          return (
                            <div key={q.id} className="grid gap-0.5 border-b border-[var(--page-border)]/60 pb-2.5 last:border-b-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)] sm:gap-3">
                              <dt className="text-muted-foreground">{q.question}</dt>
                              <dd className="min-w-0 break-words font-semibold">
                                <span>{display || '—'}</span>
                                {display && (
                                  <ContactAnswerLinks question={q.question} answer={display} size="sm" className="mt-1.5" />
                                )}
                              </dd>
                            </div>
                          );
                        })}
                    </dl>
                  </Panel>
                </div>
              )}

              {/* แท็บ: ฟอร์มสมัคร (คง mount ไว้เพื่อไม่ให้คำตอบที่กำลังกรอกหายเมื่อสลับไปดูรายละเอียดงาน) */}
              {showForm && (
                <section
                  id="signup-form"
                  role={useTabs ? 'tabpanel' : undefined}
                  hidden={useTabs && effectiveTab !== 'form'}
                  className={cn(
                    'animate-fade-up scroll-mt-24 rounded-3xl border border-[var(--page-border)] bg-[var(--page-card-solid)] shadow-[var(--page-shadow)]',
                    useTabs && effectiveTab !== 'form' && 'hidden'
                  )}
                >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--page-border)] px-5 py-4 sm:px-7">
                      <div>
                        <h2 className="text-lg font-extrabold">{editing ? 'แก้ไขใบสมัคร' : 'ใบสมัคร'}</h2>
                        <p className="text-xs text-muted-foreground">ช่องที่มี * ต้องกรอก · ระบบบันทึกฉบับร่างอัตโนมัติระหว่างพิมพ์</p>
                      </div>
                      {draftRestoredAt && (
                        <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                          <span>กู้คืนข้อมูลล่าสุด {formatDraftTime(draftRestoredAt)}</span>
                          <button
                            type="button"
                            onClick={() => {
                              if (applyDraftKey) clearLocalDraft(applyDraftKey);
                              setAnswers(app?.answers || {});
                              setOther(app?.otherAnswers || {});
                              setAttending(app && app.status !== 'cancelled' ? app.attending : null);
                              setDraftRestoredAt(null);
                              setDraftSavedAt(null);
                            }}
                            className="inline-flex items-center gap-0.5 underline underline-offset-2 hover:opacity-80 cursor-pointer"
                          >
                            <RotateCcw className="h-3 w-3" />
                            ล้าง
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="space-y-8 px-5 py-6 sm:px-7">
                      <FormStep n={1} title="ผู้สมัคร">
                        {me?.roster ? (
                          <div className="flex items-center gap-3 rounded-2xl bg-[var(--page-bg)] p-3">
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--acc-a,#0a6bcf)] text-sm font-bold text-white">
                              {(me.roster.firstName || '?').slice(0, 1)}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate font-semibold">
                                {me.roster.title ?? ''}
                                {me.roster.firstName} {me.roster.lastName}
                              </p>
                              <p className="font-mono text-xs text-muted-foreground">{me.roster.studentId}</p>
                            </div>
                            <span className="ml-auto hidden shrink-0 text-[11px] text-muted-foreground sm:block">จากรายชื่อนักศึกษา</span>
                          </div>
                        ) : (
                          <div className="grid gap-3 sm:grid-cols-[7rem_1fr_1fr]">
                            <div className="space-y-1">
                              <Label className="text-xs">คำนำหน้า</Label>
                              <Input value={profile.title} onChange={(e) => setProfile((p) => ({ ...p, title: e.target.value }))} placeholder="นาย/นางสาว" />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-xs">ชื่อ *</Label>
                              <Input value={profile.firstName} onChange={(e) => setProfile((p) => ({ ...p, firstName: e.target.value }))} />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-xs">นามสกุล *</Label>
                              <Input value={profile.lastName} onChange={(e) => setProfile((p) => ({ ...p, lastName: e.target.value }))} />
                            </div>
                            {me?.studentId && (
                              <p className="text-xs text-muted-foreground sm:col-span-3">
                                รหัสนักศึกษา <span className="font-mono font-semibold text-foreground">{me.studentId}</span>
                              </p>
                            )}
                          </div>
                        )}
                      </FormStep>

                      {rsvp && (
                        <FormStep n={2} title={form.rsvpQuestion || 'จะเข้าร่วมงานหรือไม่?'} required id="rsvp-choice">
                          <div role="radiogroup" className="grid gap-2 sm:grid-cols-2">
                            {(
                              [
                                { v: true, icon: PartyPopper, title: 'เข้าร่วม', desc: 'กรอกข้อมูลต่อด้านล่าง', disabled: canDeclineWhenFull && !app?.attending },
                                { v: false, icon: HeartHandshake, title: 'ไม่เข้าร่วม', desc: 'ไม่ต้องกรอกข้อมูลเพิ่ม', disabled: false },
                              ] as const
                            ).map((o) => {
                              const on = attending === o.v;
                              return (
                                <button
                                  key={String(o.v)}
                                  type="button"
                                  role="radio"
                                  aria-checked={on}
                                  disabled={o.disabled || submitting}
                                  onClick={() => setAttending(o.v)}
                                  className={cn(
                                    'motion-trigger flex items-center gap-3 rounded-2xl border-2 p-3.5 text-left transition-[border-color,background-color,box-shadow] duration-200 disabled:cursor-not-allowed disabled:opacity-50',
                                    on
                                      ? o.v
                                        ? 'signup-accent-ring'
                                        : 'border-slate-400/60 bg-slate-500/8'
                                      : 'border-[var(--page-border)] hover:border-[color-mix(in_oklab,var(--acc-a)_35%,transparent)]'
                                  )}
                                >
                                  <span
                                    className={cn(
                                      'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors',
                                      on && o.v ? 'bg-[var(--acc-a,#0a6bcf)] text-white' : on ? 'bg-slate-500 text-white' : 'bg-[var(--page-bg)] text-muted-foreground'
                                    )}
                                  >
                                    <o.icon className="mi mi-wiggle h-5 w-5" />
                                  </span>
                                  <span className="min-w-0">
                                    <span className="block font-bold">{o.title}</span>
                                    <span className="block text-xs text-muted-foreground">{o.disabled ? 'ที่นั่งเต็มแล้ว' : o.desc}</span>
                                  </span>
                                  {on && <CheckCircle2 className="ml-auto h-5 w-5 shrink-0 animate-pop-in text-emerald-500" />}
                                </button>
                              );
                            })}
                          </div>
                        </FormStep>
                      )}

                      {needAnswers && regQuestions.length > 0 && (
                        <FormStep n={rsvp ? 3 : 2} title="ข้อมูลเพิ่มเติม">
                          <div className="space-y-6">
                            {sectionGroups.map(({ sec, qs, start }) => (
                              <SurveyFields
                                key={sec.id}
                                questions={qs}
                                sectionLabel={sections.length > 1 ? sec.label : undefined}
                                answers={answers}
                                otherAnswers={other}
                                onChange={(id, value) => {
                                  setAnswers((a) => {
                                    const n = { ...a };
                                    if (value === undefined) delete n[id];
                                    else n[id] = value;
                                    return n;
                                  });
                                  setMissing((m) => m.filter((x) => x !== id));
                                }}
                                onOtherChange={(id, v) => setOther((o) => ({ ...o, [id]: v }))}
                                disabled={submitting}
                                missingIds={missing}
                                startIndex={start}
                              />
                            ))}
                          </div>
                        </FormStep>
                      )}
                    </div>

                    {/* แถบส่ง: ติดขอบล่างจอระหว่างกรอก (มือถือเว้นที่ให้แถบเมนูล่าง) */}
                    <div className="sticky bottom-[calc(5.75rem+env(safe-area-inset-bottom))] z-10 flex items-center gap-2 rounded-b-3xl border-t border-[var(--page-border)] bg-[color-mix(in_srgb,var(--page-card-solid)_94%,transparent)] px-5 py-3 backdrop-blur-md sm:px-7 lg:bottom-0">
                      <div className="min-w-0 flex-1 space-y-0.5 text-xs text-muted-foreground">
                        <p>
                          {needAnswers && requiredProgress.total > 0 ? (
                            <>
                              ตอบแล้ว{' '}
                              <b className={cn(requiredProgress.done === requiredProgress.total ? 'text-emerald-600 dark:text-emerald-400' : 'text-[var(--page-text)]')}>
                                {requiredProgress.done}/{requiredProgress.total}
                              </b>{' '}
                              ข้อบังคับ
                            </>
                          ) : rsvp && attending === false ? (
                            'ไม่ต้องกรอกข้อมูลเพิ่ม'
                          ) : null}
                        </p>
                        {draftSavedAt && (
                          <p className="flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            บันทึกฉบับร่างอัตโนมัติ {formatDraftTime(draftSavedAt)}
                          </p>
                        )}
                      </div>
                      {editing && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setEditing(false);
                            setSelectedTab(null);
                          }}
                          disabled={submitting}
                        >
                          ยกเลิก
                        </Button>
                      )}
                      <Button onClick={() => void submit()} disabled={submitting || (rsvp && attending === null)} className="motion-trigger h-11 px-5">
                        <Send className="mi mi-nudge h-4 w-4" />
                        {submitting
                          ? 'กำลังส่ง…'
                          : editing
                            ? 'บันทึก'
                            : rsvp && attending === false
                              ? 'ยืนยันไม่เข้าร่วม'
                              : rsvp
                                ? 'ยืนยันเข้าร่วม'
                                : 'ส่งใบสมัคร'}
                      </Button>
                    </div>
                  </section>
                )}
            </div>
          </>
        )}
      </main>
      <Footer />
    </div>
  );
}

/** ไอคอนประจำแต่ละหัวปุ่มแท็บ */
function TabIcon({ id, matchRole, editing }: { id: SignupTabId; matchRole?: 'junior' | 'senior' | null; editing?: boolean }) {
  const cls = 'h-4 w-4 shrink-0';
  switch (id) {
    case 'form':
      return editing ? <Pencil className={cls} /> : <ClipboardPenLine className={cls} />;
    case 'login':
      return <LogIn className={cls} />;
    case 'card':
      return <IdCard className={cls} />;
    case 'activity':
      return <CalendarCheck2 className={cls} />;
    case 'match':
      return matchRole === 'junior' ? <Lightbulb className={cls} /> : <HeartHandshake className={cls} />;
    case 'clues':
      return <Lightbulb className={cls} />;
    case 'details':
      return <Info className={cls} />;
    case 'answers':
      return <FileText className={cls} />;
  }
}

function tabBadgeClass(tone: SignupTabBadgeTone | undefined, active: boolean): string {
  if (active) return 'bg-white/20 text-white';
  switch (tone) {
    case 'emerald':
      return 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300';
    case 'amber':
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-300';
    case 'sky':
      return 'bg-sky-500/12 text-sky-700 dark:text-sky-300';
    default:
      return 'bg-[var(--page-bg)] text-muted-foreground';
  }
}

/** การ์ดกรอก/แก้ไขคำใบ้ของพี่ฉลาก/พี่รหัส (ตั้งเวลาเปิด–ปิดแยกจากฟอร์มรับสมัคร) */
function ClueEditorPanel({
  slug,
  pairKind,
  clueWindow,
  clueStatus,
  questions,
  app,
  onSaved,
}: {
  slug: string;
  pairKind?: PairKind;
  clueWindow: ClueWindow;
  clueStatus: ClueWindowStatus;
  questions: SurveyQuestion[];
  app: Application;
  onSaved: () => void;
}) {
  const labels = pairLabels(pairKind);
  const buildInitialAnswers = () => {
    const init: Record<string, SurveyAnswerValue> = {};
    for (const q of questions) {
      if (app.answers[q.id] !== undefined) init[q.id] = app.answers[q.id];
    }
    return init;
  };
  const buildInitialOther = () => {
    const init: Record<string, string> = {};
    for (const q of questions) {
      if (app.otherAnswers[q.id]) init[q.id] = app.otherAnswers[q.id];
    }
    return init;
  };
  const filledCount = questions.filter((q) => Boolean(formatAnswerForDisplay(q, app.answers[q.id], app.otherAnswers[q.id]))).length;
  const [clueAnswers, setClueAnswers] = useState<Record<string, SurveyAnswerValue>>(buildInitialAnswers);
  const [clueOther, setClueOther] = useState<Record<string, string>>(buildInitialOther);
  const [editingClue, setEditingClue] = useState(() => filledCount === 0);
  const [missing, setMissing] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const startEditClue = () => {
    setClueAnswers(buildInitialAnswers());
    setClueOther(buildInitialOther());
    setMissing([]);
    setEditingClue(true);
  };

  const saveClues = async () => {
    const bad: string[] = [];
    let firstError: string | null = null;
    for (const q of questions) {
      const err = validateSurveyQuestion(q, clueAnswers[q.id], clueOther[q.id]);
      if (err) {
        bad.push(q.id);
        firstError ??= err;
      }
    }
    setMissing(bad);
    if (firstError) {
      enqueueSnackbar(firstError, { variant: 'warning' });
      return;
    }
    setSaving(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch(`/api/signup/${encodeURIComponent(slug)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ answers: clueAnswers, otherAnswers: clueOther }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (json.questionId) setMissing([json.questionId]);
        throw new Error(json.error || 'บันทึกคำใบ้ไม่สำเร็จ');
      }
      enqueueSnackbar('บันทึกคำใบ้เรียบร้อยแล้ว', { variant: 'success' });
      setEditingClue(false);
      onSaved();
    } catch (e: unknown) {
      enqueueSnackbar(e instanceof Error ? e.message : 'บันทึกคำใบ้ไม่สำเร็จ', { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Panel className="animate-fade-up border-amber-500/30">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-extrabold">
            <Lightbulb className="h-5 w-5 text-amber-500" />
            คำใบ้จาก{labels.senior} (สำหรับ{labels.junior})
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {clueStatus === 'open'
              ? `${labels.junior}จะเห็นคำใบ้เหล่านี้ก่อนถึงเวลาเฉลยชื่อ — แก้ไขได้ตลอดช่วงเวลาที่เปิด`
              : clueStatus === 'upcoming'
                ? 'ส่วนคำใบ้เปิดตามกำหนดเวลาแยกจากการรับสมัคร'
                : 'ปิดช่วงเวลากรอกคำใบ้แล้ว'}
          </p>
        </div>
        <span
          className={cn(
            'shrink-0 rounded-full px-2.5 py-1 text-xs font-bold',
            clueStatus === 'open'
              ? filledCount > 0 && !editingClue
                ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                : 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
              : clueStatus === 'upcoming'
                ? 'bg-sky-500/12 text-sky-700 dark:text-sky-300'
                : 'bg-muted text-muted-foreground'
          )}
        >
          {clueStatus === 'open'
            ? filledCount > 0 && !editingClue
              ? 'กรอกคำใบ้แล้ว'
              : 'เปิดให้กรอกคำใบ้'
            : clueStatus === 'upcoming'
              ? 'ยังไม่เปิดกรอก'
              : 'ปิดรับคำใบ้แล้ว'}
        </span>
      </div>

      {clueStatus === 'upcoming' && (
        <div className="flex items-center gap-3 rounded-2xl border border-dashed border-border bg-muted/30 p-4 text-sm">
          <Clock3 className="h-5 w-5 shrink-0 text-sky-500" />
          <div>
            <p className="font-semibold">ยังไม่ถึงเวลากรอกคำใบ้</p>
            {clueWindow.opensAt && (
              <p className="text-xs text-muted-foreground">
                เปิดให้กรอก {dts(clueWindow.opensAt)}
                {remaining(clueWindow.opensAt) ? ` · อีก ${remaining(clueWindow.opensAt)}` : ''}
              </p>
            )}
          </div>
        </div>
      )}

      {clueStatus === 'open' && filledCount > 0 && !editingClue && (
        <div className="space-y-3">
          <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.06] p-4">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-sm font-bold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                บันทึกคำใบ้ไว้ในระบบเรียบร้อยแล้ว
              </p>
              <Button size="sm" variant="outline" onClick={startEditClue} className="motion-trigger h-8 rounded-xl bg-background">
                <Pencil className="mi mi-wiggle h-3.5 w-3.5" />
                แก้ไขคำใบ้
              </Button>
            </div>
            <dl className="space-y-2 border-t border-emerald-500/20 pt-2.5 text-sm">
              {questions.map((q) => (
                <div key={q.id}>
                  <dt className="text-xs font-semibold text-muted-foreground">{q.question}</dt>
                  <dd className="mt-0.5 whitespace-pre-line font-semibold text-foreground">
                    {formatAnswerForDisplay(q, app.answers[q.id], app.otherAnswers[q.id]) || '—'}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
          {clueWindow.closesAt && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <CalendarClock className="h-3.5 w-3.5 text-amber-500" />
              แก้ไขคำใบ้ได้ถึง {dts(clueWindow.closesAt)}
              {remaining(clueWindow.closesAt) && (
                <span className="font-semibold text-foreground">· เหลือ {remaining(clueWindow.closesAt)}</span>
              )}
            </p>
          )}
        </div>
      )}

      {clueStatus === 'open' && (filledCount === 0 || editingClue) && (
        <div className="space-y-4">
          {clueWindow.closesAt && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <CalendarClock className="h-3.5 w-3.5 text-amber-500" />
              ปิดรับคำใบ้ {dts(clueWindow.closesAt)}
              {remaining(clueWindow.closesAt) && (
                <span className="font-semibold text-foreground">· เหลือ {remaining(clueWindow.closesAt)}</span>
              )}
            </p>
          )}
          <SurveyFields
            questions={questions}
            answers={clueAnswers}
            otherAnswers={clueOther}
            onChange={(id, value) => {
              setClueAnswers((prev) => {
                const next = { ...prev };
                if (value === undefined) delete next[id];
                else next[id] = value;
                return next;
              });
              setMissing((m) => (m.includes(id) ? m.filter((x) => x !== id) : m));
            }}
            onOtherChange={(id, value) => setClueOther((prev) => ({ ...prev, [id]: value }))}
            missingIds={missing}
            disabled={saving}
          />
          <div className="flex items-center justify-end gap-2 border-t border-[var(--page-border)] pt-3">
            {filledCount > 0 && (
              <Button variant="ghost" onClick={() => { setEditingClue(false); setMissing([]); }} disabled={saving}>
                ยกเลิก
              </Button>
            )}
            <Button onClick={() => void saveClues()} disabled={saving} className="motion-trigger">
              <Save className="mi mi-pop h-4 w-4" />
              {saving ? 'กำลังบันทึก…' : filledCount > 0 ? 'บันทึกการแก้ไข' : 'บันทึกคำใบ้'}
            </Button>
          </div>
        </div>
      )}

      {clueStatus === 'closed' && (
        <div className="space-y-2">
          {filledCount > 0 ? (
            <dl className="space-y-2 rounded-2xl border border-amber-500/20 bg-amber-500/[0.05] p-4 text-sm">
              {questions.map((q) => (
                <div key={q.id}>
                  <dt className="text-xs font-semibold text-amber-700 dark:text-amber-300">{q.question}</dt>
                  <dd className="mt-0.5 whitespace-pre-line font-semibold">
                    {formatAnswerForDisplay(q, app.answers[q.id], app.otherAnswers[q.id]) || '—'}
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="rounded-2xl border border-dashed border-border p-4 text-sm text-muted-foreground">
              ยังไม่ได้กรอกคำใบ้ในช่วงเวลาที่เปิดรับ
            </p>
          )}
        </div>
      )}
    </Panel>
  );
}

/** หัวข้อแต่ละขั้นของฟอร์ม (เลขขั้น + ชื่อ) */
function FormStep({ n, title, required, id, children }: { n: number; title: string; required?: boolean; id?: string; children: React.ReactNode }) {
  return (
    <div id={id} className="scroll-mt-28">
      <div className="mb-3 flex items-start gap-2.5">
        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--acc-a,#0a6bcf)] text-xs font-bold text-white">{n}</span>
        <h3 className="font-bold leading-snug">
          {title}
          {required && <span className="text-rose-500"> *</span>}
        </h3>
      </div>
      {children}
    </div>
  );
}

function Panel({ children, className, id }: { children: React.ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={cn('rounded-3xl border border-[var(--page-border)] bg-[var(--page-card-solid)] p-5 shadow-[var(--page-shadow)] sm:p-7', className)}>
      {children}
    </section>
  );
}
