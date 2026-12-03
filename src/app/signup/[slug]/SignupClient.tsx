'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Clock3,
  HeartHandshake,
  IdCard,
  Info,
  Lightbulb,
  Lock,
  LogIn,
  MessageCircle,
  PartyPopper,
  Pencil,
  RotateCcw,
  Send,
  Users,
  XCircle,
} from 'lucide-react';
import { clearLocalDraft, formatDraftTime, loadLocalDraft, saveLocalDraft } from '@/lib/formDraft';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import AnnouncementList from '@/components/event/AnnouncementList';
import FormCover from '@/components/event/FormCover';
import EventDetails, { hasEventDetails } from '@/components/event/EventDetails';
import { SurveyFields } from '@/components/activity/SurveyFields';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { notifyAuthError, useAuth } from '@/lib/firebaseAuth';
import { auth } from '@/lib/firebase';
import { cn } from '@/lib/utils';
import { formatThai } from '@/lib/datetime';
import { enqueueSnackbar } from '@/lib/toast';
import { accentVars } from '@/lib/signupTheme';
import { useConfirm } from '@/components/providers/ConfirmDialogProvider';
import { useRealtimeSignal } from '@/lib/useRealtimeSignal';
import type { CardDesign, CardHolder } from '@/lib/eventCardDesign';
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
  loading: () => <Skeleton className="mx-auto aspect-[16/25] w-full max-w-[340px] rounded-[22px]" />,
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
  eventMapUrl: string | null;
  eventDress: string | null;
  eventBring: string | null;
  form: { sections?: SurveySection[]; questions: SurveyQuestion[] };
};
type Match = {
  role: 'junior' | 'senior';
  published: boolean;
  revealAt?: string | null;
  senior?: { name: string | null; studentId: string | null; clues: { question: string; answer: string }[] };
  juniors?: { name: string; studentId: string | null }[];
};
type Me = {
  eligible: boolean;
  reason: string | null;
  studentId: string | null;
  roster: Roster;
  application: Application | null;
  canEdit: boolean;
  match: Match | null;
  card: { design: CardDesign; holder: CardHolder } | null;
  cardPending: boolean;
};
type Resp = {
  form: FormInfo;
  status: Status;
  activeCount: number | null;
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

export default function SignupClient({ slug }: { slug: string }) {
  const { user, userData, loading: authLoading, login, loginWithGoogle } = useAuth();
  const confirm = useConfirm();
  const [data, setData] = useState<Resp | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [answers, setAnswers] = useState<Record<string, SurveyAnswerValue>>({});
  const [other, setOther] = useState<Record<string, string>>({});
  const [profile, setProfile] = useState({ title: '', firstName: '', lastName: '' });
  const [attending, setAttending] = useState<boolean | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [editing, setEditing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  const [draftRestoredAt, setDraftRestoredAt] = useState<number | null>(null);
  const draftHydratedRef = React.useRef(false);
  const applyDraftKey = user?.uid ? `signup_apply_draft_v1:${slug}:${user.uid}` : null;

  const load = useCallback(
    async (silent = false) => {
      try {
        const token = user ? await auth.currentUser?.getIdToken() : undefined;
        const res = await fetch(`/api/signup/${encodeURIComponent(slug)}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: 'no-store',
        });
        if (res.status === 404) {
          setNotFound(true);
          return;
        }
        const json = (await res.json()) as Resp;
        if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
        setData(json);
      } catch (e: any) {
        if (!silent) enqueueSnackbar(e?.message || 'โหลดข้อมูลไม่สำเร็จ', { variant: 'error' });
      }
    },
    [slug, user]
  );

  useEffect(() => {
    if (authLoading) return;
    void load();
  }, [authLoading, load]);

  // อัปเดตสด: เซิร์ฟเวอร์ส่งสัญญาณทันทีเมื่อมีผู้สมัคร/แอดมินแก้ไข/ประกาศผลจับคู่ (ไม่ต้องรอ poll)
  useRealtimeSignal([data?.live], () => {
    if (!editing) void load(true);
  });

  // ตรงเวลา: ดึงสถานะใหม่ทันทีที่ถึงเวลาเปิดรับ / ปิดรับ / หมดเวลาแก้ไข / เฉลยชื่อพี่รหัส
  const opensAt = data?.form.opensAt ?? null;
  const closesAt = data?.form.closesAt ?? null;
  const editUntil = data?.form.editUntil ?? null;
  const revealAt = data?.me?.match?.revealAt ?? null;
  useEffect(() => {
    const now = Date.now();
    const next = [opensAt, closesAt, editUntil, revealAt]
      .map((iso) => (iso ? Date.parse(iso) : NaN))
      .filter((t) => Number.isFinite(t) && t > now)
      .sort((a, b) => a - b)[0];
    // setTimeout รับได้ไม่เกิน ~24.8 วัน
    if (next === undefined || next - now > 2_000_000_000) return;
    const id = window.setTimeout(() => void load(true), next - now + 300);
    return () => window.clearTimeout(id);
  }, [opensAt, closesAt, editUntil, revealAt, load]);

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
  const questions = useMemo(() => form?.form.questions ?? [], [form]);
  const sections = useMemo(
    () => (form ? getOrderedSections({ title: 'ข้อมูลเพิ่มเติม', sections: form.form.sections, questions }) : []),
    [form, questions]
  );
  // คำถามแยกตามส่วน + เลขข้อเริ่มต้นของแต่ละส่วน (คำนวณครั้งเดียว ไม่เปลี่ยนค่าระหว่าง render)
  const sectionGroups = useMemo(() => {
    const groups = sections.map((sec) => ({ sec, qs: questions.filter((q) => getQuestionSectionId(q, sections) === sec.id) }));
    return groups
      .map((g, i) => ({ ...g, start: groups.slice(0, i).reduce((n, p) => n + p.qs.length, 0) }))
      .filter((g) => g.qs.length > 0);
  }, [sections, questions]);
  const rsvp = Boolean(form?.rsvpEnabled);
  // ความคืบหน้าข้อบังคับ (แสดงในแถบส่ง)
  const requiredProgress = useMemo(() => {
    const req = questions.filter((q) => q.required);
    return { total: req.length, done: req.filter((q) => !validateSurveyQuestion(q, answers[q.id], other[q.id])).length };
  }, [questions, answers, other]);
  // เมื่อเลือก “ไม่เข้าร่วม” ไม่ต้องกรอกคำถาม
  const needAnswers = !rsvp || attending === true;

  const me = data?.me ?? null;
  const hasActiveApp = Boolean(app && app.status !== 'cancelled');
  const canEdit = Boolean(me?.canEdit) && (app?.status === 'submitted' || app?.status === 'approved');
  // เต็มแล้วแต่ยังแจ้ง “ไม่เข้าร่วม” ได้ (ไม่ใช้ที่นั่ง)
  const canDeclineWhenFull = rsvp && data?.status === 'full';
  const showForm =
    Boolean(user && me?.eligible) &&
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
      for (const q of questions) {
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
    requestAnimationFrame(() => document.getElementById('signup-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const isIneligible = Boolean(user && me && !me.eligible);
  // คอลัมน์หลักมีเนื้อหาไหม — ไม่มีก็แสดงคอลัมน์เดียว (ไม่ให้การ์ดลอยอยู่ข้างที่ว่าง)
  const hasMain = Boolean(
    form && (hasEventDetails(form) || showForm || (user && hasActiveApp && !editing && app?.attending && (questions.length > 0 || me?.match?.published)))
  );
  const hasAside = Boolean(
    form &&
      ((!authLoading && !user) ||
        (user && !me) ||
        (user && me?.eligible && hasActiveApp && !editing) ||
        (user && me?.eligible && !hasActiveApp && data?.status !== 'open' && !canDeclineWhenFull) ||
        form.contactInfo)
  );
  // สองคอลัมน์เมื่อทั้งสองฝั่งมีเนื้อหาและไม่ได้กำลังกรอกฟอร์ม — นอกนั้นจัดกลางคอลัมน์เดียว
  const twoCol = hasMain && hasAside && !showForm;
  const pct = form?.capacity && data?.activeCount != null ? Math.min(100, Math.round((data.activeCount / form.capacity) * 100)) : null;

  return (
    <div className="relative flex min-h-screen flex-col bg-[var(--page-bg)] text-[var(--page-text)]" style={accentVars(form?.accent)}>
      <Navbar />

      <main className="relative mx-auto w-full max-w-5xl flex-1 px-4 pb-28 pt-6 lg:pb-12">
        <Link href="/signup" className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground">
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
        ) : !data || !form ? (
          <div className="space-y-4">
            <Skeleton className="aspect-[16/6] w-full rounded-3xl" />
            <Skeleton className="h-60 rounded-3xl" />
          </div>
        ) : (
          <>
            {/* หัวฟอร์ม: รูปหัว + ชื่อ + สถานะ (ปรับเป็นโทนสีเทาเมื่อไม่ตรงเงื่อนไข) */}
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
                  'aspect-[16/7] w-full sm:aspect-[16/5] transition-[filter,opacity]',
                  (isIneligible || data.status === 'closed') && 'grayscale opacity-70'
                )}
              />
              <div className={cn('p-5 sm:p-6', isIneligible && 'text-muted-foreground')}>
                <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                  <span
                    className={cn(
                      'rounded-full px-2.5 py-1',
                      isIneligible ? 'bg-muted text-muted-foreground' : STATUS_UI[data.status].tag
                    )}
                  >
                    {isIneligible ? 'ไม่ตรงเงื่อนไขบัญชีนี้' : STATUS_UI[data.status].label}
                  </span>
                  {ROLE_LABEL[form.role] && (
                    <span
                      className={cn(
                        'rounded-full px-2.5 py-1',
                        isIneligible
                          ? 'bg-muted text-muted-foreground'
                          : 'signup-accent-text bg-[color-mix(in_oklab,var(--acc-a)_10%,transparent)]'
                      )}
                    >
                      {ROLE_LABEL[form.role]}
                    </span>
                  )}
                </div>
                <h1 className={cn('mt-2 text-2xl font-extrabold leading-tight sm:text-[1.75rem]', isIneligible && 'text-foreground/75')}>
                  {form.title}
                </h1>
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-[var(--page-text-secondary)]">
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
                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[var(--page-bg)]">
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

              {/* แถบสถานะแบบทันสมัยรวมไว้ในหัวการ์ด (ไม่ลอยแยกซ้ำซ้อน) */}
              {isIneligible && me && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--page-border)] bg-muted/60 px-5 py-3.5 sm:px-6">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-background/90 text-muted-foreground border border-border/60">
                      <Lock className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 text-sm">
                      <p className="font-medium text-foreground/85 leading-snug">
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
            </header>

            <AnnouncementList formSlug={form.slug} className="mt-4" />

            <div className={cn("mt-4 grid items-start gap-4", twoCol ? "lg:grid-cols-[minmax(0,1fr)_360px]" : hasMain ? "mx-auto w-full max-w-3xl" : "mx-auto w-full max-w-xl")}>
              {/* คอลัมน์ขวา (มือถือ: ขึ้นก่อน) — สถานะของฉัน + บัตร */}
              <aside className={cn("min-w-0 space-y-4", !hasAside && "hidden", twoCol ? "lg:order-2 lg:sticky lg:top-24" : showForm && "order-2")}>
                {!authLoading && !user && (
                  <Panel className="animate-fade-up">
                    <p className="font-bold">เข้าสู่ระบบเพื่อสมัคร</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {form.eligibility === 'anyone' ? 'บัญชี PSU หรือ Google' : 'บัญชี PSU (@psu.ac.th) — ระบบกรอกชื่อและรหัสให้'}
                    </p>
                    <div className="mt-4 flex flex-col gap-2">
                      <Button onClick={() => login().catch(notifyAuthError)} className="motion-trigger w-full">
                        <LogIn className="mi mi-nudge h-4 w-4" />
                        PSU Microsoft
                      </Button>
                      {form.eligibility === 'anyone' && (
                        <Button variant="outline" className="w-full" onClick={() => loginWithGoogle().catch(notifyAuthError)}>
                          Google
                        </Button>
                      )}
                    </div>
                  </Panel>
                )}

                {/* สถานะใบสมัครของฉัน */}
                {user && me?.eligible && hasActiveApp && !editing && app && (
                  <Panel className="animate-scale-in">
                    {rsvp && !app.attending ? (
                      <>
                        <div className="flex items-start gap-3">
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-500/12 text-slate-500">
                            <HeartHandshake className="h-5 w-5" />
                          </span>
                          <div className="min-w-0">
                            <p className="font-bold">แจ้งไม่เข้าร่วมแล้ว</p>
                            <p className="text-sm text-muted-foreground">เปลี่ยนใจได้ระหว่างที่ยังเปิดให้แก้ไข</p>
                          </div>
                        </div>
                        {canEdit && (
                          <Button onClick={() => startEdit(true)} className="motion-trigger mt-4 w-full">
                            <PartyPopper className="mi mi-wiggle h-4 w-4" />
                            เปลี่ยนใจ — เข้าร่วม
                          </Button>
                        )}
                      </>
                    ) : (
                      <>
                        <div className="flex items-start gap-3">
                          <span
                            className={cn(
                              'flex h-10 w-10 shrink-0 animate-pop-in items-center justify-center rounded-full',
                              app.status === 'rejected' ? 'bg-rose-500/12 text-rose-500' : 'bg-emerald-500/12 text-emerald-500'
                            )}
                          >
                            {app.status === 'rejected' ? <XCircle className="h-5 w-5" /> : <CheckCircle2 className="h-5 w-5" />}
                          </span>
                          <div className="min-w-0">
                            <p className={cn('font-bold', APP_UI[app.status].cls)}>{APP_UI[app.status].label}</p>
                            <p className="truncate text-sm">
                              {app.title ?? ''}
                              {app.firstName} {app.lastName}
                              {app.studentId ? <span className="text-muted-foreground"> · {app.studentId}</span> : null}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              ส่ง {dts(app.createdAt)}
                              {app.updatedAt !== app.createdAt && ` · แก้ไข ${dts(app.updatedAt)}`}
                            </p>
                          </div>
                        </div>
                        {form.confirmMessage && app.status !== 'rejected' && (
                          <p className="signup-accent-ring mt-4 whitespace-pre-line rounded-xl border p-3 text-sm leading-relaxed">{form.confirmMessage}</p>
                        )}
                        {(canEdit && app.attending) || ((app.status === 'submitted' || app.status === 'approved') && data.status !== 'closed' && !rsvp) ? (
                          <div className="mt-4 flex flex-wrap gap-2">
                            {canEdit && app.attending && (
                              <Button size="sm" variant="outline" onClick={() => startEdit()} className="motion-trigger">
                                <Pencil className="mi mi-wiggle h-4 w-4" />
                                แก้ไขคำตอบ
                              </Button>
                            )}
                            {canEdit && rsvp && app.attending && (
                              <Button size="sm" variant="ghost" onClick={() => startEdit(false)} className="text-muted-foreground">
                                แจ้งไม่เข้าร่วม
                              </Button>
                            )}
                            {(app.status === 'submitted' || app.status === 'approved') && data.status !== 'closed' && !rsvp && (
                              <Button size="sm" variant="ghost" onClick={() => void cancelApp()} className="text-rose-600 hover:bg-rose-500/10 hover:text-rose-600">
                                ยกเลิกการสมัคร
                              </Button>
                            )}
                          </div>
                        ) : null}
                      </>
                    )}
                  </Panel>
                )}

                {/* บัตรเข้างาน */}
                {user && hasActiveApp && !editing && me?.card && (
                  <Panel className="animate-fade-up [animation-delay:120ms]">
                    <div className="mb-4 flex items-center justify-between gap-2">
                      <h2 className="flex items-center gap-2 font-bold">
                        <IdCard className="signup-accent-text h-5 w-5" />
                        บัตรเข้างาน
                      </h2>
                      <span className="text-xs text-muted-foreground">
                        {app?.checkedInAt ? `เช็กอินแล้ว ${dts(app.checkedInAt)}` : 'แสดง QR ที่จุดลงทะเบียน'}
                      </span>
                    </div>
                    <EventCard design={me.card.design} holder={me.card.holder} />
                  </Panel>
                )}
                {user && hasActiveApp && !editing && me?.cardPending && (
                  <Panel className="animate-fade-up">
                    <p className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Clock3 className="h-4 w-4 shrink-0" />
                      บัตรเข้างานจะออกเมื่อได้รับอนุมัติ
                    </p>
                  </Panel>
                )}

                {user && me?.eligible && !hasActiveApp && data.status !== 'open' && !canDeclineWhenFull && (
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

                {form.contactInfo && (
                  <Panel className="!p-4">
                    <p className="flex items-start gap-2 text-sm">
                      <MessageCircle className="signup-accent-text mt-0.5 h-4 w-4 shrink-0" />
                      <span className="min-w-0 break-words">
                        <span className="font-semibold">ติดต่อผู้จัด</span>
                        <span className="block text-muted-foreground">{form.contactInfo}</span>
                      </span>
                    </p>
                  </Panel>
                )}

                {user && !me && <Skeleton className="h-32 rounded-3xl" />}
              </aside>

              {/* คอลัมน์หลัก — รายละเอียดงาน / จับคู่ / คำตอบ / ฟอร์ม */}
              <div className={cn("min-w-0 space-y-4", !hasMain && "hidden", twoCol ? "lg:order-1" : showForm && "order-1")}>
                {hasEventDetails(form) && (
                  <Panel className="animate-fade-up">
                    <h2 className="mb-4 flex items-center gap-2 font-bold">
                      <Info className="signup-accent-text h-5 w-5" />
                      รายละเอียดงาน
                    </h2>
                    <EventDetails data={form} />
                  </Panel>
                )}

                {user && hasActiveApp && !editing && app?.attending && me?.match && <MatchPanel match={me.match} />}

                {user && me?.eligible && hasActiveApp && !editing && app?.attending && questions.length > 0 && (
                  <Panel className="!p-0">
                    <details className="group">
                      <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-4 font-bold marker:hidden sm:px-6">
                        คำตอบของฉัน
                        <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" />
                      </summary>
                      <dl className="space-y-2.5 border-t border-[var(--page-border)] px-5 py-4 text-sm sm:px-6">
                        {questions.map((q) => (
                          <div key={q.id} className="grid gap-0.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] sm:gap-3">
                            <dt className="text-muted-foreground">{q.question}</dt>
                            <dd className="break-words font-semibold">{formatAnswerForDisplay(q, app.answers[q.id], app.otherAnswers[q.id]) || '—'}</dd>
                          </div>
                        ))}
                      </dl>
                    </details>
                  </Panel>
                )}

                {/* ฟอร์มสมัคร — แบ่งเป็นขั้น ๆ + แถบส่งติดขอบล่างจอ */}
                {showForm && (
                  <section
                    id="signup-form"
                    className="animate-fade-up scroll-mt-24 rounded-3xl border border-[var(--page-border)] bg-[var(--page-card-solid)] shadow-[var(--page-shadow)]"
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
                            <span className="signup-accent-bg flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white">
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
                                      on && o.v ? 'signup-accent-bg text-white' : on ? 'bg-slate-500 text-white' : 'bg-[var(--page-bg)] text-muted-foreground'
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

                      {needAnswers && questions.length > 0 && (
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
                        <Button variant="ghost" size="sm" onClick={() => setEditing(false)} disabled={submitting}>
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
            </div>
          </>
        )}
      </main>
      <Footer />
    </div>
  );
}

/** ผลจับคู่สายรหัส: น้องเห็นคำใบ้ (และชื่อเมื่อถึงเวลาเฉลย) / พี่เห็นรายชื่อน้อง */
function MatchPanel({ match }: { match: Match }) {
  // ยังไม่ประกาศผล → ไม่แสดงอะไรเลย (ส่วนจับคู่จะโผล่เองเมื่อแอดมินประกาศ — หน้าอัปเดตสด)
  if (!match.published) return null;

  if (match.role === 'senior') {
    const list = match.juniors ?? [];
    return (
      <Panel className="animate-fade-up [animation-delay:80ms]">
        <h2 className="mb-4 flex items-center gap-2 text-lg font-extrabold">
          <HeartHandshake className="signup-accent-text h-5 w-5" />
          น้องรหัสของฉัน ({list.length})
        </h2>
        {list.length === 0 ? (
          <p className="text-sm text-muted-foreground">รอบนี้ยังไม่มีน้องรหัส (น้องมีน้อยกว่าพี่)</p>
        ) : (
          <ul className="stagger grid gap-2 sm:grid-cols-2">
            {list.map((j, i) => (
              <li key={`${j.studentId}-${i}`} style={{ '--i': i } as React.CSSProperties} className="flex items-center gap-3 rounded-2xl border border-border bg-muted/30 p-3">
                <span className="signup-accent-bg flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold text-white">{i + 1}</span>
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{j.name}</span>
                  {j.studentId && <span className="block font-mono text-xs text-muted-foreground">{j.studentId}</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Info className="h-3.5 w-3.5 shrink-0 text-amber-500" />
          <span>น้องเห็นคำใบ้ที่พี่กรอกไว้ — อย่าเพิ่งบอกใบ้เกินไปนะ</span>
        </p>
      </Panel>
    );
  }

  const senior = match.senior;
  const clues = senior?.clues ?? [];
  return (
    <Panel className="animate-fade-up [animation-delay:80ms]">
      <h2 className="mb-1 flex items-center gap-2 text-lg font-extrabold">
        <Lightbulb className="mi mi-pulse mi-loop h-5 w-5 text-amber-500" />
        คำใบ้จากพี่รหัส
      </h2>
      <p className="mb-4 text-sm text-muted-foreground">อ่านคำใบ้แล้วตามหาพี่ให้เจอในวันงาน!</p>
      {clues.length === 0 ? (
        <p className="text-sm text-muted-foreground">พี่ยังไม่ได้ให้คำใบ้</p>
      ) : (
        <ol className="space-y-2">
          {clues.map((c, i) => (
            <li
              key={i}
              className="animate-[clue-in_0.6s_var(--ease-out-expo)_backwards] rounded-2xl border border-amber-500/30 bg-amber-500/8 p-4"
              style={{ animationDelay: `${i * 140}ms` }}
            >
              <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                คำใบ้ {i + 1} · {c.question}
              </p>
              <p className="mt-1 whitespace-pre-line font-semibold">{c.answer}</p>
            </li>
          ))}
        </ol>
      )}
      <div className="mt-4 rounded-2xl border border-dashed border-border p-4 text-center">
        {senior?.name ? (
          <div className="animate-pop-in">
            <p className="text-xs font-semibold text-muted-foreground">เฉลย! พี่รหัสของคุณคือ</p>
            <p className="signup-accent-text mt-1 text-xl font-extrabold">{senior.name}</p>
            {senior.studentId && <p className="font-mono text-xs text-muted-foreground">{senior.studentId}</p>}
          </div>
        ) : (
          <p className="inline-flex items-center justify-center gap-1.5 text-sm text-muted-foreground">
            <Lock className="h-4 w-4 shrink-0" />
            <span>
              ชื่อพี่จะเฉลย{match.revealAt ? ` ${dt(match.revealAt)}${remaining(match.revealAt) ? ` (อีก ${remaining(match.revealAt)})` : ''}` : 'เร็ว ๆ นี้'}
            </span>
          </p>
        )}
      </div>
    </Panel>
  );
}

/** หัวข้อแต่ละขั้นของฟอร์ม (เลขขั้น + ชื่อ) */
function FormStep({ n, title, required, id, children }: { n: number; title: string; required?: boolean; id?: string; children: React.ReactNode }) {
  return (
    <div id={id} className="scroll-mt-28">
      <div className="mb-3 flex items-start gap-2.5">
        <span className="signup-accent-bg mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white">{n}</span>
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
