'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  ClipboardPenLine,
  Clock3,
  GraduationCap,
  HeartHandshake,
  IdCard,
  Lightbulb,
  Lock,
  LogIn,
  MessageCircle,
  PartyPopper,
  Pencil,
  Send,
  ShieldAlert,
  Sparkles,
  UserRound,
  Users,
  XCircle,
} from 'lucide-react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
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

const STATUS_UI: Record<Status, { label: string; dot: string }> = {
  open: { label: 'เปิดรับสมัคร', dot: 'bg-emerald-500' },
  upcoming: { label: 'ยังไม่เปิดรับ', dot: 'bg-sky-500' },
  closed: { label: 'ปิดรับสมัครแล้ว', dot: 'bg-slate-400' },
  full: { label: 'เต็มแล้ว', dot: 'bg-amber-500' },
};
const APP_UI: Record<AppStatus, { label: string; cls: string }> = {
  submitted: { label: 'ส่งใบสมัครแล้ว — รอตรวจ', cls: 'text-sky-600 dark:text-sky-400' },
  approved: { label: 'ได้รับการอนุมัติแล้ว', cls: 'text-emerald-600 dark:text-emerald-400' },
  rejected: { label: 'ไม่ผ่านการคัดเลือก', cls: 'text-rose-600 dark:text-rose-400' },
  cancelled: { label: 'ยกเลิกแล้ว', cls: 'text-muted-foreground' },
};
const ROLE_LABEL: Record<Role, string | null> = { participant: null, junior: 'น้องใหม่', senior: 'รุ่นพี่' };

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
        json.updated ? 'บันทึกการแก้ไขแล้ว' : rsvp && attending === false ? 'แจ้งไม่เข้าร่วมเรียบร้อย ขอบคุณที่ตอบกลับ' : 'สมัครเรียบร้อย! 🎉',
        { variant: 'success' }
      );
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

  const pct = form?.capacity && data?.activeCount != null ? Math.min(100, Math.round((data.activeCount / form.capacity) * 100)) : null;

  return (
    <div className="relative flex min-h-screen flex-col bg-[var(--page-bg)] text-[var(--page-text)]" style={accentVars(form?.accent)}>
      <Navbar />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[380px] opacity-60 dark:opacity-40"
        style={{ background: 'radial-gradient(60% 70% at 50% 0%, color-mix(in oklab, var(--acc-b, #06b6d4) 22%, transparent), transparent 70%)' }}
      />

      <main className="relative mx-auto w-full max-w-2xl flex-1 px-4 pb-28 pt-6 lg:pb-12">
        <Link href="/signup" className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" />
          งานที่เปิดรับสมัคร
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
            <Skeleton className="h-48 rounded-3xl" />
            <Skeleton className="h-72 rounded-3xl" />
          </div>
        ) : (
          <div className="space-y-4">
            {/* หัวฟอร์ม — สีตามโทนของฟอร์ม และปรับตามโหมดสว่าง/มืด */}
            <section className="signup-hero animate-fade-up rounded-3xl p-6 shadow-[var(--page-shadow)] sm:p-8">
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <span className="signup-accent-bg flex h-11 w-11 items-center justify-center rounded-2xl text-white shadow-lg">
                  {form.role === 'senior' ? (
                    <GraduationCap className="mi mi-wiggle mi-loop h-5 w-5" />
                  ) : (
                    <ClipboardPenLine className="mi mi-wiggle mi-loop h-5 w-5" />
                  )}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--hero-chip)] px-3 py-1 text-xs font-bold text-[var(--hero-chip-ink)] backdrop-blur-md">
                  <span className={cn('h-2 w-2 rounded-full', STATUS_UI[data.status].dot, data.status === 'open' && 'animate-pulse')} />
                  {STATUS_UI[data.status].label}
                </span>
                {ROLE_LABEL[form.role] && (
                  <span className="rounded-full bg-[var(--hero-chip)] px-3 py-1 text-xs font-bold text-[var(--hero-chip-ink)] backdrop-blur-md">
                    สำหรับ{ROLE_LABEL[form.role]}
                  </span>
                )}
              </div>
              <h1 className="text-2xl font-extrabold leading-tight sm:text-3xl">{form.title}</h1>
              {form.description && <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-[var(--hero-muted)]">{form.description}</p>}
              <div className="mt-5 flex flex-wrap gap-2 text-xs font-semibold">
                {form.closesAt && (
                  <span className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--hero-chip)] px-3 py-1.5 text-[var(--hero-chip-ink)]">
                    <CalendarClock className="h-3.5 w-3.5" />
                    ปิดรับ {dt(form.closesAt)}
                    {remaining(form.closesAt) && <span className="signup-accent-text">· เหลือ {remaining(form.closesAt)}</span>}
                  </span>
                )}
                {data.status === 'upcoming' && form.opensAt && (
                  <span className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--hero-chip)] px-3 py-1.5 text-[var(--hero-chip-ink)]">
                    <CalendarClock className="h-3.5 w-3.5" />
                    เปิดรับ {dt(form.opensAt)}
                  </span>
                )}
                {data.activeCount != null && (
                  <span className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--hero-chip)] px-3 py-1.5 text-[var(--hero-chip-ink)]">
                    <Users className="h-3.5 w-3.5" />
                    {rsvp ? 'เข้าร่วม' : 'สมัครแล้ว'} {data.activeCount.toLocaleString('th-TH')}
                    {form.capacity ? ` / ${form.capacity.toLocaleString('th-TH')}` : ''} คน
                  </span>
                )}
              </div>
              {pct !== null && (
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-[var(--hero-track)]">
                  <div className="signup-accent-bg h-full origin-left animate-grow-x rounded-full" style={{ width: `${pct}%` }} />
                </div>
              )}
            </section>

            {/* ยังไม่เข้าสู่ระบบ */}
            {!authLoading && !user && (
              <Panel className="animate-fade-up [animation-delay:100ms]">
                <div className="text-center">
                  <LogIn className="signup-accent-text mx-auto mb-3 h-10 w-10" />
                  <p className="font-bold">เข้าสู่ระบบเพื่อสมัคร</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {form.eligibility === 'anyone'
                      ? 'ใช้บัญชี PSU Microsoft หรือ Google'
                      : 'ใช้บัญชี PSU (@psu.ac.th) ของนักศึกษา — ระบบจะดึงชื่อและรหัสให้อัตโนมัติ'}
                  </p>
                  <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
                    <Button onClick={() => login().catch(notifyAuthError)} className="motion-trigger shine">
                      <LogIn className="mi mi-nudge h-4 w-4" />
                      เข้าสู่ระบบด้วย PSU Microsoft
                    </Button>
                    {form.eligibility === 'anyone' && (
                      <Button variant="outline" onClick={() => loginWithGoogle().catch(notifyAuthError)}>
                        เข้าสู่ระบบด้วย Google
                      </Button>
                    )}
                  </div>
                </div>
              </Panel>
            )}

            {/* ไม่มีสิทธิ์ */}
            {user && me && !me.eligible && (
              <Panel className="animate-fade-up">
                <div className="flex gap-3">
                  <ShieldAlert className="h-6 w-6 shrink-0 text-amber-500" />
                  <div>
                    <p className="font-bold">ไม่สามารถสมัครด้วยบัญชีนี้</p>
                    <p className="mt-1 text-sm text-muted-foreground">{me.reason}</p>
                    <p className="mt-2 text-xs text-muted-foreground">เข้าสู่ระบบอยู่ในชื่อ {user.email}</p>
                  </div>
                </div>
              </Panel>
            )}

            {/* สมัครแล้ว */}
            {user && me?.eligible && hasActiveApp && !editing && app && (
              <Panel className="animate-scale-in">
                {rsvp && !app.attending ? (
                  <div className="text-center">
                    <div className="mx-auto mb-3 flex h-16 w-16 animate-pop-in items-center justify-center rounded-full bg-slate-500/12">
                      <HeartHandshake className="h-9 w-9 text-slate-500" />
                    </div>
                    <p className="text-lg font-extrabold">แจ้งไม่เข้าร่วมแล้ว</p>
                    <p className="mt-1 text-sm text-muted-foreground">ขอบคุณที่ตอบกลับ — หากเปลี่ยนใจ แจ้งเข้าร่วมได้ระหว่างที่ยังเปิดให้แก้ไข</p>
                    {canEdit && (
                      <Button onClick={() => startEdit(true)} className="motion-trigger shine mt-5">
                        <PartyPopper className="mi mi-wiggle h-4 w-4" />
                        เปลี่ยนใจ — เข้าร่วม
                      </Button>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="text-center">
                      <div className="mx-auto mb-3 flex h-16 w-16 animate-pop-in items-center justify-center rounded-full bg-emerald-500/12">
                        {app.status === 'rejected' ? (
                          <XCircle className="h-9 w-9 text-rose-500" />
                        ) : app.status === 'approved' ? (
                          <PartyPopper className="mi mi-wiggle mi-loop h-9 w-9 text-emerald-500" />
                        ) : (
                          <CheckCircle2 className="h-9 w-9 text-emerald-500" />
                        )}
                      </div>
                      <p className={cn('text-lg font-extrabold', APP_UI[app.status].cls)}>{APP_UI[app.status].label}</p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {app.title ?? ''}
                        {app.firstName} {app.lastName}
                        {app.studentId ? ` · ${app.studentId}` : ''}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        ส่งเมื่อ {dt(app.createdAt)}
                        {app.updatedAt !== app.createdAt && ` · แก้ไขล่าสุด ${dt(app.updatedAt)}`}
                      </p>
                    </div>

                    {form.confirmMessage && app.status !== 'rejected' && (
                      <div className="signup-accent-ring mt-5 rounded-2xl border p-4 text-sm leading-relaxed">
                        <p className="whitespace-pre-line">{form.confirmMessage}</p>
                      </div>
                    )}

                    {questions.length > 0 && (
                      <details className="group mt-5 rounded-2xl border border-border bg-muted/30 text-sm">
                        <summary className="cursor-pointer list-none px-4 py-3 font-semibold marker:hidden">
                          <span className="flex items-center justify-between">
                            คำตอบของฉัน
                            <span className="text-xs text-muted-foreground transition-transform group-open:rotate-180">▾</span>
                          </span>
                        </summary>
                        <dl className="space-y-2 border-t border-border px-4 py-3">
                          {questions.map((q) => (
                            <div key={q.id} className="grid gap-0.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] sm:gap-3">
                              <dt className="text-muted-foreground">{q.question}</dt>
                              <dd className="break-words font-semibold">{formatAnswerForDisplay(q, app.answers[q.id], app.otherAnswers[q.id]) || '—'}</dd>
                            </div>
                          ))}
                        </dl>
                      </details>
                    )}
                  </>
                )}

                {form.contactInfo && (
                  <p className="mt-4 flex items-start justify-center gap-2 text-center text-xs text-muted-foreground">
                    <MessageCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    ติดต่อผู้จัด: {form.contactInfo}
                  </p>
                )}

                <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
                  {canEdit && app.attending && (
                    <Button variant="outline" onClick={() => startEdit()} className="motion-trigger">
                      <Pencil className="mi mi-wiggle h-4 w-4" />
                      แก้ไขคำตอบ
                    </Button>
                  )}
                  {canEdit && rsvp && app.attending && (
                    <Button variant="ghost" onClick={() => startEdit(false)} className="text-muted-foreground">
                      แจ้งไม่เข้าร่วม
                    </Button>
                  )}
                  {(app.status === 'submitted' || app.status === 'approved') && data.status !== 'closed' && !rsvp && (
                    <Button variant="ghost" onClick={() => void cancelApp()} className="text-rose-600 hover:bg-rose-500/10 hover:text-rose-600">
                      ยกเลิกการสมัคร
                    </Button>
                  )}
                </div>
              </Panel>
            )}

            {/* พี่รหัส / น้องรหัส */}
            {user && hasActiveApp && !editing && app?.attending && me?.match && <MatchPanel match={me.match} />}

            {/* บัตรเข้างาน */}
            {user && hasActiveApp && !editing && me?.card && (
              <Panel className="animate-fade-up [animation-delay:120ms]">
                <h2 className="mb-1 flex items-center gap-2 text-lg font-extrabold">
                  <IdCard className="signup-accent-text h-5 w-5" />
                  บัตรเข้างานของฉัน
                </h2>
                <p className="mb-5 text-sm text-muted-foreground">
                  {app?.checkedInAt ? `เช็กอินแล้ว ${dt(app.checkedInAt)} ✓` : 'แสดง QR นี้ที่จุดลงทะเบียนวันงาน — บันทึกเป็นรูปเก็บไว้ได้เลย'}
                </p>
                <EventCard design={me.card.design} holder={me.card.holder} />
              </Panel>
            )}
            {user && hasActiveApp && !editing && me?.cardPending && (
              <Panel className="animate-fade-up">
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Clock3 className="h-4 w-4 shrink-0" />
                  บัตรเข้างานจะออกให้เมื่อใบสมัครได้รับการอนุมัติ
                </p>
              </Panel>
            )}

            {/* ปิด/เต็ม/ยังไม่เปิด และยังไม่ได้สมัคร */}
            {user && me?.eligible && !hasActiveApp && data.status !== 'open' && !canDeclineWhenFull && (
              <Panel className="animate-fade-up">
                <div className="text-center">
                  <Lock className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
                  <p className="font-bold">
                    {data.status === 'full' ? 'จำนวนผู้สมัครเต็มแล้ว' : data.status === 'upcoming' ? 'ยังไม่เปิดรับสมัคร' : 'ปิดรับสมัครแล้ว'}
                  </p>
                  {data.status === 'upcoming' && form.opensAt && <p className="mt-1 text-sm text-muted-foreground">เปิดรับ {dt(form.opensAt, 'full')}</p>}
                </div>
              </Panel>
            )}

            {/* ฟอร์มสมัคร */}
            {showForm && (
              <Panel className="animate-fade-up scroll-mt-24 [animation-delay:100ms]" id="signup-form">
                <h2 className="mb-4 text-lg font-extrabold">{editing ? 'แก้ไขใบสมัคร' : rsvp ? 'ตอบรับและกรอกข้อมูล' : 'กรอกใบสมัคร'}</h2>

                {/* ข้อมูลผู้สมัคร */}
                <div className="mb-6 rounded-2xl border border-border bg-muted/30 p-4">
                  <p className="mb-3 flex items-center gap-2 text-sm font-bold">
                    <UserRound className="h-4 w-4" />
                    ข้อมูลผู้สมัคร
                  </p>
                  {me?.roster ? (
                    <div className="grid gap-1 text-sm">
                      <p>
                        <span className="text-muted-foreground">ชื่อ-นามสกุล: </span>
                        <span className="font-semibold">
                          {me.roster.title ?? ''}
                          {me.roster.firstName} {me.roster.lastName}
                        </span>
                      </p>
                      <p>
                        <span className="text-muted-foreground">รหัสนักศึกษา: </span>
                        <span className="font-mono font-semibold">{me.roster.studentId}</span>
                      </p>
                      <p className="text-xs text-muted-foreground">ข้อมูลจากรายชื่อนักศึกษา — หากไม่ถูกต้องโปรดแจ้งผู้ดูแล</p>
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
                          รหัสนักศึกษา <span className="font-mono font-semibold text-foreground">{me.studentId}</span> (จากบัญชี PSU)
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* ตอบรับเข้าร่วม */}
                {rsvp && (
                  <div id="rsvp-choice" className="mb-6 scroll-mt-24">
                    <p className="mb-3 text-sm font-bold">
                      {form.rsvpQuestion || 'จะเข้าร่วมงานหรือไม่?'} <span className="text-rose-500">*</span>
                    </p>
                    <div role="radiogroup" className="grid gap-2 sm:grid-cols-2">
                      {(
                        [
                          { v: true, icon: PartyPopper, title: 'เข้าร่วม', desc: 'ไปแน่นอน! กรอกข้อมูลต่อด้านล่าง', disabled: canDeclineWhenFull && !app?.attending },
                          { v: false, icon: HeartHandshake, title: 'ไม่เข้าร่วม', desc: 'ไม่ต้องกรอกข้อมูลเพิ่มเติม', disabled: false },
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
                              'motion-trigger flex items-center gap-3 rounded-2xl border-2 p-4 text-left transition-[border-color,background-color,box-shadow] duration-200 disabled:cursor-not-allowed disabled:opacity-50',
                              on ? (o.v ? 'signup-accent-ring' : 'border-slate-400/60 bg-slate-500/8') : 'border-border hover:border-[color-mix(in_oklab,var(--acc-a)_35%,transparent)]'
                            )}
                          >
                            <span
                              className={cn(
                                'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors',
                                on && o.v ? 'signup-accent-bg text-white' : on ? 'bg-slate-500 text-white' : 'bg-muted text-muted-foreground'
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
                  </div>
                )}

                {/* คำถามที่แอดมินตั้งไว้ */}
                {needAnswers && questions.length > 0 && (
                  <div className="animate-fade-up space-y-6">
                    {sectionGroups.map(({ sec, qs, start }) => {
                      return (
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
                      );
                    })}
                  </div>
                )}

                <div className="mt-6 flex flex-col-reverse gap-2 border-t border-border pt-5 sm:flex-row sm:justify-end">
                  {editing && (
                    <Button variant="ghost" onClick={() => setEditing(false)} disabled={submitting}>
                      ยกเลิกการแก้ไข
                    </Button>
                  )}
                  <Button onClick={() => void submit()} disabled={submitting || (rsvp && attending === null)} className="motion-trigger shine h-11 px-6">
                    <Send className="mi mi-nudge h-4 w-4" />
                    {submitting
                      ? 'กำลังส่ง…'
                      : editing
                        ? 'บันทึกการแก้ไข'
                        : rsvp && attending === false
                          ? 'ยืนยันไม่เข้าร่วม'
                          : rsvp
                            ? 'ยืนยันเข้าร่วม'
                            : 'ส่งใบสมัคร'}
                  </Button>
                </div>
              </Panel>
            )}

            {user && !me && <Skeleton className="h-40 rounded-3xl" />}
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}

/** ผลจับคู่สายรหัส: น้องเห็นคำใบ้ (และชื่อเมื่อถึงเวลาเฉลย) / พี่เห็นรายชื่อน้อง */
function MatchPanel({ match }: { match: Match }) {
  if (!match.published) {
    return (
      <Panel className="animate-fade-up [animation-delay:80ms]">
        <div className="flex items-center gap-4">
          <span className="signup-accent-bg flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-white">
            <Sparkles className="mi mi-pulse mi-loop h-6 w-6" />
          </span>
          <div>
            <p className="font-bold">{match.role === 'junior' ? 'พี่รหัสของคุณกำลังจะมา…' : 'รอประกาศรายชื่อน้องรหัส'}</p>
            <p className="text-sm text-muted-foreground">
              {match.role === 'junior' ? 'เมื่อประกาศผล คุณจะเห็นคำใบ้จากพี่ที่นี่ — ลองเดาให้ได้ว่าเป็นใคร!' : 'ทีมงานจะประกาศผลจับคู่เร็ว ๆ นี้ หน้านี้อัปเดตให้อัตโนมัติ'}
            </p>
          </div>
        </div>
      </Panel>
    );
  }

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
        <p className="mt-3 text-xs text-muted-foreground">น้องเห็นคำใบ้ที่พี่กรอกไว้ — อย่าเพิ่งบอกใบ้เกินไปนะ 😉</p>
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
          <p className="text-sm text-muted-foreground">
            🔒 ชื่อพี่จะเฉลย{match.revealAt ? ` ${dt(match.revealAt)}${remaining(match.revealAt) ? ` (อีก ${remaining(match.revealAt)})` : ''}` : 'เร็ว ๆ นี้'}
          </p>
        )}
      </div>
    </Panel>
  );
}

function Panel({ children, className, id }: { children: React.ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={cn('rounded-3xl border border-[var(--page-border)] bg-[var(--page-card-solid)] p-5 shadow-[var(--page-shadow)] sm:p-7', className)}>
      {children}
    </section>
  );
}
