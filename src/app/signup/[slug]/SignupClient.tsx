'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  ClipboardPenLine,
  Lock,
  LogIn,
  Pencil,
  PartyPopper,
  Send,
  ShieldAlert,
  Users,
  XCircle,
} from 'lucide-react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import AuroraBackground from '@/components/graphics/AuroraBackground';
import { SurveyFields } from '@/components/activity/SurveyFields';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/lib/firebaseAuth';
import { auth } from '@/lib/firebase';
import { cn } from '@/lib/utils';
import { formatThai } from '@/lib/datetime';
import { enqueueSnackbar } from '@/lib/toast';
import { useConfirm } from '@/components/providers/ConfirmDialogProvider';
import {
  formatAnswerForDisplay,
  getOrderedSections,
  getQuestionSectionId,
  validateSurveyQuestion,
  type SurveyAnswerValue,
  type SurveyQuestion,
  type SurveySection,
} from '@/lib/surveyModel';

type Status = 'open' | 'upcoming' | 'closed' | 'full';
type AppStatus = 'submitted' | 'approved' | 'rejected' | 'cancelled';
type Application = {
  id: number;
  title: string | null;
  firstName: string | null;
  lastName: string | null;
  studentId: string | null;
  answers: Record<string, SurveyAnswerValue>;
  otherAnswers: Record<string, string>;
  status: AppStatus;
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
  eligibility: 'roster' | 'psu' | 'anyone';
  cohort: number | null;
  capacity: number | null;
  allowEdit: boolean;
  form: { sections?: SurveySection[]; questions: SurveyQuestion[] };
};
type Resp = {
  form: FormInfo;
  status: Status;
  activeCount: number;
  me: { eligible: boolean; reason: string | null; studentId: string | null; roster: Roster; application: Application | null } | null;
  error?: string;
};

const STATUS_UI: Record<Status, { label: string; cls: string }> = {
  open: { label: 'เปิดรับสมัคร', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  upcoming: { label: 'ยังไม่เปิดรับ', cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300' },
  closed: { label: 'ปิดรับสมัครแล้ว', cls: 'bg-slate-500/15 text-slate-700 dark:text-slate-300' },
  full: { label: 'เต็มแล้ว', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
};
const APP_UI: Record<AppStatus, { label: string; cls: string }> = {
  submitted: { label: 'ส่งใบสมัครแล้ว — รอตรวจ', cls: 'text-sky-600 dark:text-sky-400' },
  approved: { label: 'ได้รับการอนุมัติแล้ว', cls: 'text-emerald-600 dark:text-emerald-400' },
  rejected: { label: 'ไม่ผ่านการคัดเลือก', cls: 'text-rose-600 dark:text-rose-400' },
  cancelled: { label: 'ยกเลิกแล้ว', cls: 'text-muted-foreground' },
};

/** เวลาที่เหลือแบบอ่านง่าย */
const remaining = (iso: string | null) => {
  if (!iso) return null;
  const ms = Date.parse(iso) - Date.now();
  if (ms <= 0) return null;
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return d > 0 ? `${d} วัน ${h} ชม.` : h > 0 ? `${h} ชม. ${m} นาที` : `${m} นาที`;
};

export default function SignupClient({ slug }: { slug: string }) {
  const { user, userData, loading: authLoading, login, loginWithGoogle } = useAuth();
  const confirm = useConfirm();
  const [data, setData] = useState<Resp | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [answers, setAnswers] = useState<Record<string, SurveyAnswerValue>>({});
  const [other, setOther] = useState<Record<string, string>>({});
  const [profile, setProfile] = useState({ title: '', firstName: '', lastName: '' });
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

  // อัปเดตสถานะ/จำนวนที่นั่งแบบสด ทุก 20 วินาทีขณะเปิดหน้าอยู่
  useEffect(() => {
    const id = window.setInterval(() => document.visibilityState === 'visible' && !editing && void load(true), 20_000);
    return () => window.clearInterval(id);
  }, [load, editing]);

  // เติมคำตอบเดิม/ชื่อเมื่อโหลดข้อมูลของผู้ใช้
  const app = data?.me?.application ?? null;
  useEffect(() => {
    if (app) {
      setAnswers(app.answers || {});
      setOther(app.otherAnswers || {});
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
  const questions = form?.form.questions ?? [];
  const sections = useMemo(
    () => (form ? getOrderedSections({ title: 'ข้อมูลเพิ่มเติม', sections: form.form.sections, questions }) : []),
    [form, questions]
  );

  const hasActiveApp = Boolean(app && app.status !== 'cancelled');
  const canEdit = Boolean(form?.allowEdit && (data?.status === 'open' || data?.status === 'full'));
  const showForm =
    Boolean(user && data?.me?.eligible) && ((!hasActiveApp && data?.status === 'open') || (hasActiveApp && editing));

  const submit = async () => {
    // ตรวจฝั่งหน้าจอก่อน (เซิร์ฟเวอร์ตรวจซ้ำอีกรอบ)
    const bad: string[] = [];
    let firstError: string | null = null;
    for (const q of questions) {
      const err = validateSurveyQuestion(q, answers[q.id], other[q.id]);
      if (err) {
        bad.push(q.id);
        firstError ??= err;
      }
    }
    if (!data?.me?.roster && (!profile.firstName.trim() || !profile.lastName.trim())) {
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
        body: JSON.stringify({ answers, otherAnswers: other, profile }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (json.questionId) setMissing([json.questionId]);
        throw new Error(json.error || 'ส่งใบสมัครไม่สำเร็จ');
      }
      enqueueSnackbar(json.updated ? 'บันทึกการแก้ไขแล้ว' : 'สมัครเรียบร้อย! 🎉', { variant: 'success' });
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

  let qIndex = 0;

  return (
    <div className="relative flex min-h-screen flex-col bg-[var(--page-bg)] text-[var(--page-text)]">
      <Navbar />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[420px] overflow-hidden">
        <AuroraBackground className="mask-fade-b" />
      </div>

      <main className="relative mx-auto w-full max-w-2xl flex-1 px-4 pb-28 pt-6 lg:pb-12">
        <Link href="/" className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" />
          หน้าแรก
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
            {/* หัวฟอร์ม */}
            <section className="relative animate-fade-up overflow-hidden rounded-3xl bg-[#060b17] p-6 text-white shadow-[var(--page-shadow-lg)] sm:p-8">
              <AuroraBackground variant="hero" />
              <div className="relative">
                <div className="mb-4 flex flex-wrap items-center gap-2">
                  <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-gradient shadow-lg">
                    <ClipboardPenLine className="mi mi-wiggle mi-loop h-5 w-5" />
                  </span>
                  <span className={cn('rounded-full px-3 py-1 text-xs font-bold backdrop-blur-md', STATUS_UI[data.status].cls, 'bg-white/90 dark:bg-white/10')}>
                    {STATUS_UI[data.status].label}
                  </span>
                </div>
                <h1 className="text-2xl font-extrabold leading-tight sm:text-3xl">{form.title}</h1>
                {form.description && <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-white/75">{form.description}</p>}
                <div className="mt-5 flex flex-wrap gap-2 text-xs font-semibold">
                  {form.closesAt && (
                    <span className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-1.5">
                      <CalendarClock className="h-3.5 w-3.5" />
                      ปิดรับ {formatThai(new Date(form.closesAt), { dateStyle: 'medium', timeStyle: 'short' })}
                      {remaining(form.closesAt) && <span className="text-cyan-300">· เหลือ {remaining(form.closesAt)}</span>}
                    </span>
                  )}
                  {data.status === 'upcoming' && form.opensAt && (
                    <span className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-1.5">
                      <CalendarClock className="h-3.5 w-3.5" />
                      เปิดรับ {formatThai(new Date(form.opensAt), { dateStyle: 'medium', timeStyle: 'short' })}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-1.5">
                    <Users className="h-3.5 w-3.5" />
                    สมัครแล้ว {data.activeCount.toLocaleString('th-TH')}
                    {form.capacity ? ` / ${form.capacity.toLocaleString('th-TH')}` : ''} คน
                  </span>
                </div>
                {form.capacity ? (
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full origin-left animate-grow-x rounded-full bg-gradient-to-r from-cyan-400 to-emerald-400"
                      style={{ width: `${Math.min(100, Math.round((data.activeCount / form.capacity) * 100))}%` }}
                    />
                  </div>
                ) : null}
              </div>
            </section>

            {/* ยังไม่เข้าสู่ระบบ */}
            {!authLoading && !user && (
              <Panel className="animate-fade-up [animation-delay:100ms]">
                <div className="text-center">
                  <LogIn className="mx-auto mb-3 h-10 w-10 text-primary" />
                  <p className="font-bold">เข้าสู่ระบบเพื่อสมัคร</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {form.eligibility === 'anyone'
                      ? 'ใช้บัญชี PSU Microsoft หรือ Google'
                      : 'ใช้บัญชี PSU (@psu.ac.th) ของนักศึกษา — ระบบจะดึงชื่อและรหัสให้อัตโนมัติ'}
                  </p>
                  <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
                    <Button onClick={() => void login()} className="motion-trigger shine">
                      <LogIn className="mi mi-nudge h-4 w-4" />
                      เข้าสู่ระบบด้วย PSU Microsoft
                    </Button>
                    {form.eligibility === 'anyone' && (
                      <Button variant="outline" onClick={() => void loginWithGoogle()}>
                        เข้าสู่ระบบด้วย Google
                      </Button>
                    )}
                  </div>
                </div>
              </Panel>
            )}

            {/* ไม่มีสิทธิ์ */}
            {user && data.me && !data.me.eligible && (
              <Panel className="animate-fade-up">
                <div className="flex gap-3">
                  <ShieldAlert className="h-6 w-6 shrink-0 text-amber-500" />
                  <div>
                    <p className="font-bold">ไม่สามารถสมัครด้วยบัญชีนี้</p>
                    <p className="mt-1 text-sm text-muted-foreground">{data.me.reason}</p>
                    <p className="mt-2 text-xs text-muted-foreground">เข้าสู่ระบบอยู่ในชื่อ {user.email}</p>
                  </div>
                </div>
              </Panel>
            )}

            {/* สมัครแล้ว */}
            {user && data.me?.eligible && hasActiveApp && !editing && app && (
              <Panel className="animate-scale-in">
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
                    ส่งเมื่อ {formatThai(new Date(app.createdAt), { dateStyle: 'medium', timeStyle: 'short' })}
                    {app.updatedAt !== app.createdAt &&
                      ` · แก้ไขล่าสุด ${formatThai(new Date(app.updatedAt), { dateStyle: 'medium', timeStyle: 'short' })}`}
                  </p>
                </div>

                {questions.length > 0 && (
                  <dl className="mt-5 space-y-2 rounded-2xl border border-border bg-muted/30 p-4 text-sm">
                    {questions.map((q) => (
                      <div key={q.id} className="grid gap-0.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] sm:gap-3">
                        <dt className="text-muted-foreground">{q.question}</dt>
                        <dd className="break-words font-semibold">{formatAnswerForDisplay(q, app.answers[q.id], app.otherAnswers[q.id]) || '—'}</dd>
                      </div>
                    ))}
                  </dl>
                )}

                <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
                  {canEdit && app.status === 'submitted' && (
                    <Button variant="outline" onClick={() => setEditing(true)} className="motion-trigger">
                      <Pencil className="mi mi-wiggle h-4 w-4" />
                      แก้ไขคำตอบ
                    </Button>
                  )}
                  {app.status === 'submitted' && data.status !== 'closed' && (
                    <Button variant="ghost" onClick={() => void cancelApp()} className="text-rose-600 hover:bg-rose-500/10 hover:text-rose-600">
                      ยกเลิกการสมัคร
                    </Button>
                  )}
                </div>
              </Panel>
            )}

            {/* ปิด/เต็ม/ยังไม่เปิด และยังไม่ได้สมัคร */}
            {user && data.me?.eligible && !hasActiveApp && data.status !== 'open' && (
              <Panel className="animate-fade-up">
                <div className="text-center">
                  <Lock className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
                  <p className="font-bold">
                    {data.status === 'full' ? 'จำนวนผู้สมัครเต็มแล้ว' : data.status === 'upcoming' ? 'ยังไม่เปิดรับสมัคร' : 'ปิดรับสมัครแล้ว'}
                  </p>
                  {data.status === 'upcoming' && form.opensAt && (
                    <p className="mt-1 text-sm text-muted-foreground">
                      เปิดรับ {formatThai(new Date(form.opensAt), { dateStyle: 'full', timeStyle: 'short' })}
                    </p>
                  )}
                </div>
              </Panel>
            )}

            {/* ฟอร์มสมัคร */}
            {showForm && (
              <Panel className="animate-fade-up [animation-delay:100ms]">
                <h2 className="mb-4 text-lg font-extrabold">{editing ? 'แก้ไขใบสมัคร' : 'กรอกใบสมัคร'}</h2>

                {/* ข้อมูลผู้สมัคร */}
                <div className="mb-6 rounded-2xl border border-border bg-muted/30 p-4">
                  <p className="mb-3 text-sm font-bold">ข้อมูลผู้สมัคร</p>
                  {data.me?.roster ? (
                    <div className="grid gap-1 text-sm">
                      <p>
                        <span className="text-muted-foreground">ชื่อ-นามสกุล: </span>
                        <span className="font-semibold">
                          {data.me.roster.title ?? ''}
                          {data.me.roster.firstName} {data.me.roster.lastName}
                        </span>
                      </p>
                      <p>
                        <span className="text-muted-foreground">รหัสนักศึกษา: </span>
                        <span className="font-mono font-semibold">{data.me.roster.studentId}</span>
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
                    </div>
                  )}
                </div>

                {/* คำถามที่แอดมินตั้งไว้ */}
                {questions.length > 0 && (
                  <div className="space-y-6">
                    {sections.map((sec) => {
                      const qs = questions.filter((q) => getQuestionSectionId(q, sections) === sec.id);
                      if (qs.length === 0) return null;
                      const start = qIndex;
                      qIndex += qs.length;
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
                  <Button onClick={() => void submit()} disabled={submitting} className="motion-trigger shine h-11 px-6">
                    <Send className="mi mi-nudge h-4 w-4" />
                    {submitting ? 'กำลังส่ง…' : editing ? 'บันทึกการแก้ไข' : 'ส่งใบสมัคร'}
                  </Button>
                </div>
              </Panel>
            )}

            {user && !data.me && (
              <Skeleton className="h-40 rounded-3xl" />
            )}
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}

function Panel({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('rounded-3xl border border-[var(--page-border)] bg-[var(--page-card-solid)] p-5 shadow-[var(--page-shadow)] sm:p-7', className)}>
      {children}
    </section>
  );
}
