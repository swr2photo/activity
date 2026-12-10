'use client';

import React from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  Flag,
  QrCode,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { formatThai } from '@/lib/datetime';
import type { LinkedActivityPhase, LinkedActivitySummary } from '@/lib/signupActivityLink';

const PHASE_STYLE: Record<
  LinkedActivityPhase,
  { pill: string; dot?: string; border: string; icon: React.ComponentType<{ className?: string }> }
> = {
  upcoming: {
    pill: 'bg-sky-500/12 text-sky-700 dark:text-sky-300',
    border: 'border-sky-500/25',
    icon: Clock3,
  },
  checkin_open: {
    pill: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
    dot: 'bg-emerald-500',
    border: 'border-emerald-500/40',
    icon: QrCode,
  },
  checked_in: {
    pill: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
    border: 'border-emerald-500/25',
    icon: CheckCircle2,
  },
  survey_open: {
    pill: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
    dot: 'bg-amber-500',
    border: 'border-amber-500/45',
    icon: ClipboardCheck,
  },
  completed: {
    pill: 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-emerald-950',
    border: 'border-emerald-500/35',
    icon: Sparkles,
  },
  ended: {
    pill: 'bg-slate-500/15 text-slate-700 dark:text-slate-300',
    border: 'border-border',
    icon: Flag,
  },
};

const shortTime = (iso: string | null) =>
  iso ? formatThai(new Date(iso), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

const countdown = (iso: string | null) => {
  if (!iso) return null;
  const ms = Date.parse(iso) - Date.now();
  if (ms <= 0) return null;
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return d > 0 ? `อีก ${d} วัน` : h > 0 ? `อีก ${h} ชม.` : `อีก ${Math.max(1, m)} นาที`;
};

/** ป้ายสถานะกิจกรรมเชื่อมโยงแบบกะทัดรัด (ใช้ได้ทั้งหน้า /signup, /signup/[slug], และ /my-history) */
export function LinkedActivityPhaseBadge({
  phase,
  label,
  className,
}: {
  phase: LinkedActivityPhase;
  label: string;
  className?: string;
}) {
  const st = PHASE_STYLE[phase];
  const Icon = st.icon;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold',
        st.pill,
        className
      )}
    >
      {st.dot ? (
        <span className="relative flex h-2 w-2">
          <span className={cn('absolute inline-flex h-full w-full animate-ping rounded-full opacity-75', st.dot)} />
          <span className={cn('relative inline-flex h-2 w-2 rounded-full', st.dot)} />
        </span>
      ) : (
        <Icon className="h-3 w-3 shrink-0" />
      )}
      {label}
    </span>
  );
}

type StepState = 'done' | 'active' | 'pending' | 'missed';

function StepDot({ state }: { state: StepState }) {
  if (state === 'done') {
    return (
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white shadow-xs">
        <Check className="h-3 w-3 stroke-[3]" />
      </span>
    );
  }
  if (state === 'active') {
    return (
      <span className="relative flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-500/20 text-amber-600 ring-2 ring-amber-500/40 dark:text-amber-300">
        <span className="h-2 w-2 animate-pulse rounded-full bg-current" />
      </span>
    );
  }
  if (state === 'missed') {
    return (
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-slate-400/50 bg-muted text-muted-foreground">
        <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
      </span>
    );
  }
  return (
    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 border-border bg-background" />
  );
}

/**
 * การ์ดแสดงไทม์ไลน์สถานะกิจกรรมที่เชื่อมกับใบสมัคร:
 * 1) สมัครเข้าร่วมงาน → 2) ลงทะเบียนเข้าร่วมงาน → 3) ทำแบบประเมิน → 4) สิ้นสุดกิจกรรม
 */
export default function LinkedActivityJourneyCard({
  activity,
  signupStatus = 'approved',
  className,
}: {
  activity: LinkedActivitySummary;
  signupStatus?: 'submitted' | 'approved' | 'rejected' | 'cancelled';
  className?: string;
}) {
  const st = PHASE_STYLE[activity.phase];

  const checkinStep: { state: StepState; sub: string } = activity.hasRegisteredActivity
    ? {
        state: 'done',
        sub: activity.registeredAt ? `ลงทะเบียนแล้ว ${shortTime(activity.registeredAt)}` : 'ลงทะเบียนเข้าร่วมงานแล้ว',
      }
    : activity.phase === 'checkin_open'
      ? { state: 'active', sub: 'เปิดรับลงทะเบียนอยู่ตอนนี้ — กดลงทะเบียนได้เลย' }
      : activity.phase === 'upcoming'
        ? {
            state: 'pending',
            sub: activity.startDateTime
              ? `เปิดวันงาน ${shortTime(activity.startDateTime)}${countdown(activity.startDateTime) ? ` (${countdown(activity.startDateTime)})` : ''}`
              : 'รอเปิดลงทะเบียนในวันงาน',
          }
        : { state: 'missed', sub: 'ปิดรับลงทะเบียนเข้าร่วมงานแล้ว' };

  const surveyStep: { state: StepState; sub: string } | null = activity.surveyEnabled
    ? activity.surveyCompleted
      ? {
          state: 'done',
          sub: activity.surveySubmittedAt
            ? `ส่งแบบประเมินแล้ว ${shortTime(activity.surveySubmittedAt)}`
            : 'ทำแบบประเมินเรียบร้อยแล้ว',
        }
      : activity.phase === 'survey_open'
        ? {
            state: 'active',
            sub: activity.surveyCloseAt
              ? `เปิดให้ทำถึง ${shortTime(activity.surveyCloseAt)}`
              : 'เปิดให้ทำแบบประเมินอยู่ตอนนี้',
          }
        : activity.surveyStatus === 'expired'
          ? { state: 'missed', sub: 'หมดเวลาทำแบบประเมินแล้ว' }
          : {
              state: 'pending',
              sub: activity.surveyOpenAt ? `เปิดทำแบบประเมิน ${shortTime(activity.surveyOpenAt)}` : 'รอเปิดหลังจบกิจกรรม',
            }
    : null;

  const finalStep: { state: StepState; title: string; sub: string } =
    activity.phase === 'completed'
      ? { state: 'done', title: 'เสร็จสิ้นกิจกรรม', sub: 'เข้าร่วมครบทุกขั้นตอนเรียบร้อยแล้ว' }
      : activity.phase === 'ended'
        ? { state: 'missed', title: 'สิ้นสุดกิจกรรม', sub: 'กิจกรรมนี้จบลงแล้ว' }
        : { state: 'pending', title: 'สิ้นสุดกิจกรรม', sub: 'รอดำเนินการให้ครบขั้นตอน' };

  const steps: Array<{ key: string; title: string; state: StepState; sub: string }> = [
    {
      key: 'signup',
      title: 'สมัครเข้าร่วมงาน',
      state: signupStatus === 'rejected' ? 'missed' : 'done',
      sub: signupStatus === 'approved' ? 'อนุมัติใบสมัครแล้ว' : signupStatus === 'rejected' ? 'ไม่ผ่านการอนุมัติ' : 'ส่งใบสมัครแล้ว',
    },
    { key: 'checkin', title: 'ลงทะเบียนเข้าร่วมงาน', state: checkinStep.state, sub: checkinStep.sub },
    ...(surveyStep ? [{ key: 'survey', title: 'ทำแบบประเมินกิจกรรม', state: surveyStep.state, sub: surveyStep.sub }] : []),
    { key: 'end', title: finalStep.title, state: finalStep.state, sub: finalStep.sub },
  ];

  return (
    <section
      className={cn(
        'animate-fade-up rounded-3xl border bg-[var(--page-card-solid)] p-5 shadow-[var(--page-shadow)] sm:p-6',
        st.border,
        className
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-muted-foreground">
            <CalendarClock className="h-3.5 w-3.5 text-primary" />
            สถานะกิจกรรมวันงาน
          </p>
          <h2 className="mt-0.5 line-clamp-2 text-sm font-extrabold leading-snug text-foreground">
            {activity.activityName}
          </h2>
        </div>
        <LinkedActivityPhaseBadge phase={activity.phase} label={activity.phaseLabel} className="shrink-0" />
      </div>

      {/* ไทม์ไลน์ 4 ขั้นตอน */}
      <ol className="mt-4 space-y-3">
        {steps.map((step, i) => {
          const isLast = i === steps.length - 1;
          return (
            <li key={step.key} className="relative flex items-start gap-3">
              {!isLast && (
                <span
                  aria-hidden
                  className={cn(
                    'absolute left-[9px] top-6 h-[calc(100%-0.5rem)] w-0.5 rounded-full',
                    step.state === 'done' ? 'bg-emerald-500/45' : 'bg-border'
                  )}
                />
              )}
              <div className="mt-0.5">
                <StepDot state={step.state} />
              </div>
              <div className="min-w-0 flex-1 pb-0.5">
                <p
                  className={cn(
                    'text-xs font-bold leading-tight',
                    step.state === 'active'
                      ? 'text-foreground'
                      : step.state === 'done'
                        ? 'text-foreground'
                        : 'text-muted-foreground'
                  )}
                >
                  {step.title}
                </p>
                <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{step.sub}</p>
              </div>
            </li>
          );
        })}
      </ol>

      {/* ปุ่มดำเนินการตามสถานะปัจจุบัน */}
      <div className="mt-4 border-t border-[var(--page-border)] pt-3.5">
        {activity.phase === 'checkin_open' && (
          <Button asChild className="motion-trigger shine w-full rounded-xl bg-emerald-600 font-bold text-white hover:bg-emerald-700">
            <Link href={activity.registerUrl}>
              <QrCode className="h-4 w-4" />
              ลงทะเบียนเข้าร่วมงานตอนนี้
              <ArrowRight className="ml-auto h-4 w-4" />
            </Link>
          </Button>
        )}

        {activity.phase === 'survey_open' && (
          <Button asChild className="motion-trigger shine w-full rounded-xl bg-amber-500 font-extrabold text-slate-950 hover:bg-amber-600">
            <Link href={activity.registerUrl}>
              <ClipboardCheck className="h-4 w-4" />
              ทำแบบประเมินกิจกรรม
              <ArrowRight className="ml-auto h-4 w-4" />
            </Link>
          </Button>
        )}

        {activity.phase === 'upcoming' && (
          <Button asChild variant="outline" size="sm" className="motion-trigger w-full rounded-xl text-xs font-semibold">
            <Link href={activity.registerUrl}>
              ดูหน้ากิจกรรมวันงาน
              <ArrowRight className="ml-auto h-3.5 w-3.5" />
            </Link>
          </Button>
        )}

        {activity.phase === 'checked_in' && (
          <Button asChild variant="outline" size="sm" className="motion-trigger w-full rounded-xl text-xs font-semibold">
            <Link href={activity.registerUrl}>
              เปิดหน้ากิจกรรม / เช็กเวลาแบบประเมิน
              <ArrowRight className="ml-auto h-3.5 w-3.5" />
            </Link>
          </Button>
        )}

        {activity.phase === 'completed' && (
          <div className="flex items-center justify-between gap-2 rounded-xl bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            <span className="flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              เสร็จสิ้นครบทุกขั้นตอนแล้ว
            </span>
            <Link href="/my-history" className="shrink-0 underline underline-offset-2">
              ประวัติของฉัน
            </Link>
          </div>
        )}

        {activity.phase === 'ended' && (
          <div className="flex items-center justify-between gap-2 rounded-xl bg-muted/60 px-3 py-2 text-xs font-semibold text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <Flag className="h-3.5 w-3.5 shrink-0" />
              {activity.phaseDescription}
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
