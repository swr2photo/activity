'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  CalendarCheck2,
  CalendarClock,
  CheckCircle2,
  ClipboardPenLine,
  Clock3,
  History,
  Hourglass,
  Inbox,
  Lock,
  MapPin,
  ShieldCheck,
  Users,
} from 'lucide-react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import AnnouncementList from '@/components/event/AnnouncementList';
import FormCover from '@/components/event/FormCover';
import CardPattern from '@/components/graphics/CardPattern';
import { eventWhenShort } from '@/components/event/EventDetails';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { formatThai } from '@/lib/datetime';
import { accentVars } from '@/lib/signupTheme';
import { auth } from '@/lib/firebase';
import { notifyAuthError, useAuth } from '@/lib/firebaseAuth';
import { useLoginProviders } from '@/lib/useLoginProviders';
import { AuthProviderButtons } from '@/components/auth/AuthProviderButtons';
import {
  eligibilityText,
  nextPhaseChange,
  signupEndedAt,
  signupPhase,
  SIGNUP_ROLE_LABEL,
  useOpenSignupForms,
  type OpenSignupForm,
  type SignupPhase,
} from '@/lib/useOpenSignupForms';
import { buddyRoleLabel } from '@/lib/signupBuddy';
import { LinkedActivityPhaseBadge } from '@/components/event/LinkedActivityJourneyCard';
import type { LinkedActivityPhase } from '@/lib/signupActivityLink';
import { readRefreshCache, RefreshCacheKey, writeRefreshCache } from '@/lib/refreshCache';

type MyStatus =
  | { kind: 'applied'; approved: boolean; rejected: boolean; linkedPhase?: LinkedActivityPhase; linkedPhaseLabel?: string }
  | { kind: 'declined' }
  | { kind: 'eligible' }
  | { kind: 'ineligible'; reason: string | null };

type SignupListTab =
  | 'all'
  | 'eligible'
  | 'applied'
  | 'past'
  | 'upcoming'
  | `role:${OpenSignupForm['role']}`;

const remaining = (iso: string, now: number) => {
  const ms = Date.parse(iso) - now;
  if (ms <= 0) return null;
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return { text: d > 0 ? `${d} วัน ${h} ชม.` : h > 0 ? `${h} ชม. ${m} นาที` : `${Math.max(1, m)} นาที`, urgent: ms < 86_400_000 };
};
const shortDate = (iso: string) => formatThai(new Date(iso), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const roleLabel = (f: OpenSignupForm) => (f.role === 'participant' ? 'ทั่วไป' : `สำหรับ${buddyRoleLabel(f.role, f.pairKind)}`);

/**
 * สถานะของผู้ใช้ในทุกฟอร์มบนหน้า — ขอครั้งเดียวผ่าน /api/signup/my-status
 * แสดงจาก cache (ต่อ uid) ทันที แล้วอัปเดตเมื่อรายการฟอร์มเปลี่ยน หรือกลับมาที่แท็บ
 */
function useMyStatuses(forms: OpenSignupForm[], uid: string | null) {
  const key = useMemo(() => forms.map((f) => f.slug).sort().join(','), [forms]);
  const cacheKey = uid ? `${RefreshCacheKey.signupMyStatus}:${uid}` : null;
  const [state, setState] = useState<{ uid: string | null; map: Record<string, MyStatus> }>({ uid: null, map: {} });
  const [nonce, setNonce] = useState(0);
  // สถานะล่าสุดที่เคยโหลด (ต่อบัญชี) — ใช้แสดงระหว่างรอผลใหม่; uid มีค่าเฉพาะหลัง auth พร้อมบน client
  const cached = useMemo(
    () => (cacheKey ? (readRefreshCache<Record<string, MyStatus>>(cacheKey)?.data ?? null) : null),
    [cacheKey]
  );

  // กลับมาที่แท็บ (เช่น เพิ่งสมัครในอีกแท็บ) → ขอสถานะใหม่
  useEffect(() => {
    let hiddenAt = 0;
    const onVis = () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 15_000) setNonce((n) => n + 1);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  useEffect(() => {
    if (!uid || !key || !cacheKey) return;
    let alive = true;
    (async () => {
      const token = await auth.currentUser?.getIdToken().catch(() => undefined);
      if (!token || !alive) return;
      try {
        const res = await fetch(`/api/signup/my-status?slugs=${encodeURIComponent(key)}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        if (!res.ok) return;
        const j = (await res.json()) as { statuses?: Record<string, MyStatus> };
        if (!alive || !j?.statuses) return;
        setState({ uid, map: j.statuses });
        writeRefreshCache(cacheKey, j.statuses);
      } catch {
        /* เครือข่ายขัดข้อง — ใช้ค่าเดิมต่อ */
      }
    })();
    return () => {
      alive = false;
    };
  }, [uid, key, cacheKey, nonce]);

  if (!uid) return {};
  return state.uid === uid ? state.map : (cached ?? {});
}

export default function SignupIndexClient() {
  const { user, loading: authLoading, login, loginWithGoogle } = useAuth();
  const { providers: loginProviders } = useLoginProviders();
  const { forms, upcoming, loaded } = useOpenSignupForms();
  const statuses = useMyStatuses(forms, !authLoading && user ? user.uid : null);
  const [filter, setFilter] = useState<SignupListTab>('all');

  // นาฬิกาสำหรับสถานะ/เวลาที่เหลือ — ขยับทุก 30 วิ และตรงเวลาที่การ์ดใบถัดไปปิดรับหรือสิ้นสุด
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    const next = nextPhaseChange(forms, Date.now());
    if (next === null || next - Date.now() > 2_000_000_000) return;
    const id = window.setTimeout(() => setNow(Date.now()), next - Date.now() + 50);
    return () => window.clearTimeout(id);
  }, [forms, now]);

  const phases = useMemo(() => {
    const m: Record<string, SignupPhase> = {};
    for (const f of forms) m[f.slug] = signupPhase(f, now);
    return m;
  }, [forms, now]);

  const currentCount = useMemo(() => forms.filter((f) => phases[f.slug] !== 'ended').length, [forms, phases]);
  const pastCount = forms.length - currentCount;
  const roles = useMemo(() => [...new Set(forms.map((f) => f.role))], [forms]);
  const eligibleCount = useMemo(
    () => forms.filter((f) => phases[f.slug] === 'open' && statuses[f.slug]?.kind === 'eligible').length,
    [forms, phases, statuses]
  );
  const appliedCount = useMemo(() => forms.filter((f) => statuses[f.slug]?.kind === 'applied').length, [forms, statuses]);

  const filterTabs = useMemo(() => {
    const items: { id: SignupListTab; label: string; count: number }[] = [{ id: 'all', label: 'ทั้งหมด', count: forms.length }];
    if (user && eligibleCount > 0) items.push({ id: 'eligible', label: 'สมัครได้', count: eligibleCount });
    if (user && appliedCount > 0) items.push({ id: 'applied', label: 'สมัครแล้ว', count: appliedCount });
    if (roles.length > 1) {
      for (const r of roles) {
        const matched = forms.filter((f) => f.role === r);
        const hasRaffle = matched.some((f) => f.pairKind === 'raffle');
        const label = r === 'participant' ? SIGNUP_ROLE_LABEL[r] : buddyRoleLabel(r, hasRaffle ? 'raffle' : 'code');
        items.push({ id: `role:${r}`, label, count: matched.length });
      }
    }
    if (pastCount > 0 && currentCount > 0) items.push({ id: 'past', label: 'ผ่านไปแล้ว', count: pastCount });
    if (upcoming.length > 0) items.push({ id: 'upcoming', label: 'เร็ว ๆ นี้', count: upcoming.length });
    return items;
  }, [forms, user, eligibleCount, appliedCount, roles, pastCount, currentCount, upcoming.length]);

  const activeFilter: SignupListTab = filterTabs.some((t) => t.id === filter) ? filter : 'all';

  const { current, past } = useMemo(() => {
    const matches = (f: OpenSignupForm) => {
      const phase = phases[f.slug];
      if (activeFilter === 'all') return true;
      if (activeFilter === 'eligible') return phase === 'open' && statuses[f.slug]?.kind === 'eligible';
      if (activeFilter === 'applied') return statuses[f.slug]?.kind === 'applied';
      if (activeFilter === 'past') return phase === 'ended';
      if (activeFilter.startsWith('role:')) return f.role === activeFilter.slice(5);
      return false;
    };
    // เปิดรับ (สมัครได้ → ยังไม่รู้ → สมัครแล้ว → ไม่ตรงเงื่อนไข) แล้วตามด้วยปิดรับ (งานที่ใกล้ถึงก่อน)
    const rank = (f: OpenSignupForm) => {
      if (phases[f.slug] === 'closed') return 4;
      const s = statuses[f.slug];
      if (!s) return 1;
      return s.kind === 'eligible' ? 0 : s.kind === 'ineligible' ? 3 : 2;
    };
    const startOf = (f: OpenSignupForm) => (f.eventStartsAt ? Date.parse(f.eventStartsAt) : Infinity);
    const list = forms.filter(matches);
    return {
      current: list
        .filter((f) => phases[f.slug] !== 'ended')
        .sort((a, b) => rank(a) - rank(b) || startOf(a) - startOf(b)),
      past: list
        .filter((f) => phases[f.slug] === 'ended')
        .sort((a, b) => (signupEndedAt(b) ?? 0) - (signupEndedAt(a) ?? 0)),
    };
  }, [forms, phases, activeFilter, statuses]);

  const nextUpcoming = upcoming[0] ?? null;

  return (
    <div className="relative flex min-h-screen flex-col bg-[var(--page-bg)] text-[var(--page-text)]">
      <Navbar />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-28 pt-5 lg:pb-12">
        <header className="mb-4 flex animate-fade-up items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <ClipboardPenLine className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-2xl font-extrabold leading-tight sm:text-3xl">สมัครเข้าร่วมงาน</h1>
            <p className="mt-1 text-sm text-[var(--page-text-secondary)]">เลือกหมวดด้านบนแล้วกดสมัครได้ทันที — ระบบกรอกชื่อและรหัสนักศึกษาให้อัตโนมัติ</p>
          </div>
        </header>

        <AnnouncementList className="mb-4" />

        {!authLoading && !user && currentCount > 0 && (
          <div className="mb-4 flex animate-fade-up flex-col gap-3 rounded-2xl border border-dashed border-[var(--page-border)] p-4 sm:flex-row sm:items-center">
            <p className="flex-1 text-sm text-[var(--page-text-secondary)]">เข้าสู่ระบบเพื่อดูว่างานไหนที่คุณสมัครได้ และงานที่สมัครไปแล้ว</p>
            <AuthProviderButtons
              layout="row"
              size="sm"
              providers={loginProviders}
              onMicrosoft={(opts) => login(opts).catch(notifyAuthError)}
              onGoogle={(opts) => loginWithGoogle(opts).catch(notifyAuthError)}
            />
          </div>
        )}

        {loaded && filterTabs.length > 1 && (
          <div
            role="tablist"
            aria-label="เลือกหมวดงาน"
            className="mb-5 animate-fade-up rounded-2xl border border-[var(--page-border)] bg-[var(--page-card-solid)] p-1.5 shadow-[var(--page-shadow)]"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              {filterTabs.map((t) => {
                const active = activeFilter === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFilter(t.id)}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition-[background-color,color,box-shadow] duration-200 sm:text-sm',
                      active
                        ? 'bg-primary text-primary-foreground shadow-sm'
                        : 'text-[var(--page-text-secondary)] hover:bg-[var(--page-bg)] hover:text-[var(--page-text)]'
                    )}
                  >
                    <span>{t.label}</span>
                    <span
                      className={cn(
                        'rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums',
                        active ? 'bg-white/20 text-white' : 'bg-[var(--page-bg)] text-muted-foreground'
                      )}
                    >
                      {t.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {!loaded ? (
          <div className="grid gap-5 sm:grid-cols-2" aria-busy="true" aria-label="กำลังโหลดรายการงาน">
            <CardSkeleton />
            <CardSkeleton />
          </div>
        ) : activeFilter === 'upcoming' ? (
          <UpcomingList items={upcoming} />
        ) : (
          <div key={activeFilter} className="space-y-9">
            {activeFilter === 'all' && currentCount === 0 && (
              <EmptyHero next={nextUpcoming} hasPast={pastCount > 0} />
            )}

            {current.length > 0 && (
              <div className="stagger grid gap-5 sm:grid-cols-2">
                {current.map((f, i) => (
                  <FormCard key={f.slug} form={f} status={statuses[f.slug]} index={i} phase={phases[f.slug]} now={now} />
                ))}
              </div>
            )}

            {past.length > 0 && (
              <section aria-labelledby="past-heading" className="animate-fade-up">
                {activeFilter !== 'past' && (
                  <div className="mb-3 flex items-center gap-3">
                    <h2 id="past-heading" className="flex items-center gap-2 text-sm font-bold text-[var(--page-text-secondary)]">
                      <History className="h-4 w-4" />
                      กิจกรรมที่ผ่านมา
                      <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums text-muted-foreground">
                        {past.length}
                      </span>
                    </h2>
                    <span aria-hidden className="h-px flex-1 bg-[var(--page-border)]" />
                  </div>
                )}
                <div className="stagger grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {past.map((f, i) => (
                    <FormCard key={f.slug} form={f} status={statuses[f.slug]} index={i} phase="ended" now={now} compact />
                  ))}
                </div>
              </section>
            )}

            {activeFilter !== 'all' && current.length === 0 && past.length === 0 && (
              <div className="rounded-2xl border border-dashed border-[var(--page-border)] py-12 text-center text-sm text-[var(--page-text-secondary)]">
                <Inbox className="mx-auto mb-2.5 h-8 w-8 opacity-50" />
                ไม่มีรายการในหมวดที่เลือก
              </div>
            )}

            {upcoming.length > 0 && activeFilter === 'all' && (
              <section>
                <h2 className="mb-2 flex items-center gap-2 text-sm font-bold text-[var(--page-text-secondary)]">
                  <Clock3 className="h-4 w-4" />
                  เร็ว ๆ นี้
                </h2>
                <UpcomingList items={upcoming} />
              </section>
            )}
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}

function UpcomingList({ items }: { items: { slug: string; title: string; opensAt: string | null }[] }) {
  return (
    <ul className="animate-fade-up divide-y divide-[var(--page-border)] overflow-hidden rounded-2xl border border-[var(--page-border)] bg-[var(--page-card-solid)]">
      {items.map((u) => (
        <li key={u.slug} className="flex items-center gap-3 px-4 py-3.5 text-sm">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-500/10 text-sky-600 dark:text-sky-300">
            <Clock3 className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1 truncate font-semibold">{u.title}</span>
          {u.opensAt && (
            <span className="shrink-0 rounded-full bg-[var(--page-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--page-text-secondary)]">
              เปิดรับ {shortDate(u.opensAt)}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** ไม่มีงานที่เปิดรับ — การ์ดลวดลายเรียบ ๆ แทนกล่องเส้นประว่าง */
function EmptyHero({ next, hasPast }: { next: { title: string; opensAt: string | null } | null; hasPast: boolean }) {
  return (
    <div className="animate-fade-up overflow-hidden rounded-3xl border border-[var(--page-border)] bg-[var(--page-card-solid)] shadow-[var(--page-shadow)]">
      <div className="relative h-24 signup-accent-bg sm:h-28" style={accentVars('blue')}>
        <CardPattern kind="rings" />
      </div>
      <div className="flex flex-col items-center px-6 pb-7 text-center">
        <span className="relative z-[1] -mt-8 flex h-16 w-16 items-center justify-center rounded-2xl border-4 border-[var(--page-card-solid)] bg-primary text-primary-foreground shadow-lg">
          <Inbox className="h-7 w-7" />
        </span>
        <h2 className="mt-3 text-lg font-bold">ตอนนี้ยังไม่มีงานที่เปิดรับสมัคร</h2>
        <p className="mt-1 max-w-md text-sm text-[var(--page-text-secondary)]">
          งานใหม่จะขึ้นที่หน้านี้ทันทีที่เปิดรับ ไม่ต้องรีเฟรช
          {hasPast ? ' — ดูงานที่ผ่านมาได้ด้านล่าง' : ''}
        </p>
        {next && (
          <p className="mt-3 inline-flex max-w-full items-center gap-1.5 rounded-full bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-700 dark:text-sky-300">
            <Clock3 className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              งานถัดไป: {next.title}
              {next.opensAt ? ` · เปิดรับ ${shortDate(next.opensAt)}` : ''}
            </span>
          </p>
        )}
      </div>
    </div>
  );
}

function CardSkeleton() {
  return (
    <div className="overflow-hidden rounded-3xl border border-[var(--page-border)] bg-[var(--page-card-solid)]">
      <Skeleton className="aspect-[16/7] w-full rounded-none" />
      <div className="px-5 pb-5">
        <div className="flex items-end gap-3">
          <Skeleton className="relative -mt-9 h-[72px] w-14 rounded-xl border-4 border-[var(--page-card-solid)]" />
          <Skeleton className="mb-1 h-5 w-24 rounded-md" />
        </div>
        <Skeleton className="mt-3 h-6 w-4/5 rounded-lg" />
        <Skeleton className="mt-2 h-4 w-3/5 rounded-lg" />
        <Skeleton className="mt-4 h-14 w-full rounded-xl" />
        <Skeleton className="mt-4 ml-auto h-9 w-28 rounded-xl" />
      </div>
    </div>
  );
}

/** ป้ายวันที่จัดงาน (ทรงปฏิทินฉีก) — ซ้อนขอบล่างของรูปปก */
function DateTile({ iso, muted, small }: { iso: string; muted: boolean; small?: boolean }) {
  const d = new Date(iso);
  return (
    <div
      className={cn(
        'flex shrink-0 flex-col overflow-hidden rounded-xl border-4 border-[var(--page-card-solid)] text-center shadow-md',
        small ? 'w-12' : 'w-14',
        muted ? 'bg-muted text-muted-foreground' : 'bg-[var(--page-card-solid)] text-[var(--page-text)]'
      )}
    >
      <span
        className={cn(
          'py-0.5 text-[10px] font-bold leading-4 text-white',
          muted ? 'bg-slate-400 dark:bg-slate-600' : 'signup-accent-bg'
        )}
      >
        {formatThai(d, { month: 'short' })}
      </span>
      <span className={cn('pt-1 font-extrabold leading-none tabular-nums', small ? 'text-lg' : 'text-[1.4rem]')}>
        {formatThai(d, { day: 'numeric' })}
      </span>
      <span className="pb-1 pt-0.5 text-[10px] font-semibold leading-3 opacity-70">{formatThai(d, { weekday: 'short' })}</span>
    </div>
  );
}

const PHASE_CHIP: Record<SignupPhase, { text: string; cls: string; icon: React.ComponentType<{ className?: string }> | null }> = {
  open: { text: 'เปิดรับสมัคร', cls: 'text-emerald-700 dark:text-emerald-300', icon: null },
  closed: { text: 'ปิดรับสมัครแล้ว', cls: 'text-slate-700 dark:text-slate-200', icon: CalendarClock },
  ended: { text: 'ผ่านไปแล้ว', cls: 'text-slate-600 dark:text-slate-300', icon: CalendarCheck2 },
};

function PhaseChip({ phase }: { phase: SignupPhase }) {
  const ui = PHASE_CHIP[phase];
  const Icon = ui.icon;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full bg-white/92 px-2.5 py-1 text-[11px] font-bold shadow-sm backdrop-blur-md dark:bg-slate-950/75',
        ui.cls
      )}
    >
      {Icon ? (
        <Icon className="h-3.5 w-3.5" />
      ) : (
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-60" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
        </span>
      )}
      {ui.text}
    </span>
  );
}

function StatusChip({ status, phase }: { status?: MyStatus; phase: SignupPhase }) {
  if (!status) return null;
  // หลังปิดรับ: สิทธิ์สมัคร (สมัครได้/ไม่ตรงเงื่อนไข) ไม่มีผลแล้ว — แสดงเฉพาะสิ่งที่ผู้ใช้ทำไป
  if (phase !== 'open' && (status.kind === 'eligible' || status.kind === 'ineligible')) return null;
  const ui =
    status.kind === 'applied'
      ? status.rejected
        ? { text: 'ไม่ผ่านการคัดเลือก', cls: 'bg-rose-500/10 text-rose-700 dark:text-rose-300' }
        : { text: status.approved ? 'สมัครแล้ว · อนุมัติ' : 'สมัครแล้ว', cls: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' }
      : status.kind === 'declined'
        ? { text: 'แจ้งไม่เข้าร่วม', cls: 'bg-slate-500/10 text-slate-600 dark:text-slate-300' }
        : status.kind === 'eligible'
          ? { text: 'คุณสมัครได้', cls: 'bg-primary/10 text-primary' }
          : { text: 'ไม่ตรงเงื่อนไข', cls: 'bg-muted text-muted-foreground' };
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold', ui.cls)}>
      {status.kind === 'applied' && !status.rejected && <CheckCircle2 className="h-3.5 w-3.5" />}
      {status.kind === 'ineligible' && <Lock className="h-3 w-3" />}
      {ui.text}
    </span>
  );
}

function FormCard({
  form: f,
  status,
  index,
  phase,
  now,
  compact = false,
}: {
  form: OpenSignupForm;
  status?: MyStatus;
  index: number;
  phase: SignupPhase;
  now: number;
  /** การ์ดย่อสำหรับงานที่ผ่านไปแล้ว */
  compact?: boolean;
}) {
  const open = phase === 'open';
  const grey = !open; // ปิดรับแล้ว / ผ่านไปแล้ว → โทนเทา (ยังกดดูรายละเอียดได้)
  const ineligible = open && status?.kind === 'ineligible';
  const pct = f.capacity && f.active != null ? Math.min(100, Math.round((f.active / f.capacity) * 100)) : null;
  const left = open && f.closesAt ? remaining(f.closesAt, now) : null;
  const applied = status?.kind === 'applied';
  const cta = applied ? 'ดูใบสมัคร' : open && (!status || status.kind === 'eligible') ? 'สมัครเลย' : 'ดูรายละเอียด';
  const primary = open && (!status || status.kind === 'eligible');
  const when = eventWhenShort(f.eventStartsAt, f.eventEndsAt);

  return (
    <article
      style={{ ...accentVars(f.accent), '--i': index } as React.CSSProperties}
      className={cn(
        'group relative flex flex-col overflow-hidden rounded-3xl border transition-[translate,box-shadow,border-color,background-color] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] focus-within:ring-2 focus-within:ring-primary/40',
        grey
          ? 'border-[var(--page-border)] bg-[color-mix(in_oklab,var(--page-card-solid)_86%,hsl(var(--muted)))] hover:border-slate-400/40'
          : 'border-[var(--page-border)] bg-[var(--page-card-solid)] shadow-[var(--page-shadow)] hover:-translate-y-1 hover:border-[color-mix(in_oklab,var(--acc-a)_38%,var(--page-border))] hover:shadow-[var(--page-shadow-lg)]'
      )}
    >
      {/* ปก — ป้ายอยู่นอกตัวกรองสีเทาเพื่อให้อ่านชัดเสมอ */}
      <div className="relative">
        <FormCover
          coverUrl={f.coverUrl}
          accent={f.accent}
          alt={f.title}
          seed={f.slug}
          priority={!compact && index < 2}
          className={cn(
            'w-full transition-[filter,opacity,scale] duration-500 ease-out',
            compact ? 'aspect-[16/6]' : 'aspect-[16/7]',
            grey ? 'opacity-75 grayscale group-hover:opacity-90 group-hover:grayscale-[60%]' : 'group-hover:scale-[1.03]'
          )}
        />
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-black/20 to-transparent" />
        <div className="absolute inset-x-3 top-3 flex items-start justify-between gap-2">
          <span className="max-w-[55%] truncate rounded-full bg-white/92 px-2.5 py-1 text-[11px] font-bold text-slate-700 shadow-sm backdrop-blur-md dark:bg-slate-950/75 dark:text-slate-200">
            {roleLabel(f)}
          </span>
          <PhaseChip phase={phase} />
        </div>
      </div>

      <div className={cn('flex flex-1 flex-col', compact ? 'px-4 pb-4' : 'px-4 pb-4 sm:px-5 sm:pb-5')}>
        <div className={cn('flex items-end gap-3', !f.eventStartsAt && 'pt-3')}>
          {f.eventStartsAt && (
            <div className={cn('pointer-events-none relative z-[1]', compact ? '-mt-7' : '-mt-9')}>
              <DateTile iso={f.eventStartsAt} muted={grey} small={compact} />
            </div>
          )}
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 pb-0.5">
            <StatusChip status={status} phase={phase} />
            {applied && !status.rejected && status.linkedPhase && status.linkedPhaseLabel && (
              <LinkedActivityPhaseBadge phase={status.linkedPhase} label={status.linkedPhaseLabel} />
            )}
          </div>
        </div>

        <h2
          className={cn(
            'mt-2.5 font-bold leading-snug',
            compact ? 'line-clamp-2 text-[0.95rem]' : 'text-base sm:text-lg',
            grey && 'text-[var(--page-text)]/75'
          )}
        >
          {/* ลิงก์คลุมทั้งการ์ด — กดตรงไหนก็เปิดฟอร์มได้ */}
          <Link href={`/signup/${f.slug}`} className="outline-none after:absolute after:inset-0 after:content-['']">
            {f.title}
          </Link>
        </h2>

        {when || f.eventLocation || f.eventRoom ? (
          <div className={cn('mt-1.5 space-y-1 text-sm', grey ? 'text-muted-foreground' : 'text-[var(--page-text-secondary)]')}>
            {when && (
              <p className="flex items-center gap-1.5">
                <Clock3 className={cn('h-4 w-4 shrink-0', grey ? 'opacity-70' : 'signup-accent-text')} />
                <span className={cn('truncate', !grey && 'font-semibold text-[var(--page-text)]')}>{when}</span>
              </p>
            )}
            {(f.eventRoom?.trim() || f.eventLocation?.trim()) && (
              <div className="flex min-w-0 items-start gap-1.5">
                <MapPin className={cn('mt-0.5 h-4 w-4 shrink-0', grey ? 'opacity-70' : 'signup-accent-text')} />
                <div className="min-w-0 flex-1">
                  {f.eventRoom?.trim() ? (
                    <>
                      <p className={cn('truncate', !grey && 'font-semibold text-[var(--page-text)]')}>
                        {f.eventRoom.trim()}
                      </p>
                      {f.eventLocation?.trim() && f.eventLocation.trim() !== f.eventRoom.trim() && (
                        <p className="truncate text-xs text-muted-foreground">
                          ตำแหน่งบนแผนที่: {f.eventLocation.trim()}
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="truncate">{f.eventLocation?.trim()}</p>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : (
          f.description && (
            <p className="mt-1 line-clamp-2 text-sm text-[var(--page-text-secondary)]">{f.description}</p>
          )
        )}

        {!compact && (
          <div
            className={cn(
              'mt-3.5 space-y-1.5 rounded-2xl px-3 py-2.5 text-xs',
              grey ? 'bg-muted/50 text-muted-foreground' : 'bg-[var(--page-bg)] text-[var(--page-text-secondary)]'
            )}
          >
            <p className={cn('flex items-center gap-1.5', ineligible && 'opacity-70')}>
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0">{eligibilityText(f)}</span>
            </p>
            {f.closesAt && (
              <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                {open ? 'ปิดรับ' : 'ปิดรับเมื่อ'} {shortDate(f.closesAt)}
              </p>
            )}
            {f.active != null && (
              <div>
                <p className="flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5 shrink-0" />
                  สมัครแล้ว{' '}
                  <span className={cn('font-bold tabular-nums', !grey && 'text-[var(--page-text)]')}>
                    {f.active.toLocaleString('th-TH')}
                    {f.capacity ? ` / ${f.capacity.toLocaleString('th-TH')}` : ''}
                  </span>{' '}
                  คน
                </p>
                {pct !== null && (
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[color-mix(in_oklab,var(--page-text)_8%,transparent)]">
                    <div
                      className={cn(
                        'h-full origin-left animate-grow-x rounded-full',
                        grey ? 'bg-slate-400/60' : pct >= 90 ? 'bg-rose-500' : 'signup-accent-bg'
                      )}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className={cn('mt-auto flex items-center gap-2', compact ? 'pt-3' : 'pt-4')}>
          {left ? (
            <span
              className={cn(
                'inline-flex min-w-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold',
                left.urgent
                  ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
                  : 'bg-[color-mix(in_oklab,var(--acc-a)_10%,transparent)] signup-accent-text'
              )}
            >
              <Hourglass className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">เหลือ {left.text}</span>
            </span>
          ) : compact && f.active != null ? (
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <Users className="h-3.5 w-3.5" />
              ผู้สมัคร {f.active.toLocaleString('th-TH')} คน
            </span>
          ) : null}
          <span
            aria-hidden
            className={cn(
              'motion-trigger ml-auto inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-sm font-bold transition-colors',
              primary
                ? 'bg-primary text-primary-foreground shadow-sm group-hover:brightness-110'
                : grey
                  ? 'text-muted-foreground group-hover:bg-muted group-hover:text-foreground'
                  : 'border border-primary/25 bg-primary/10 text-primary group-hover:bg-primary/15',
              compact && 'h-8 px-3 text-xs'
            )}
          >
            {cta}
            <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-0.5" />
          </span>
        </div>
      </div>
    </article>
  );
}
