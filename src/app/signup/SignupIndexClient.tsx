'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CalendarClock, CalendarDays, CheckCircle2, ClipboardPenLine, Clock3, Inbox, Lock, MapPin, ShieldCheck, Users } from 'lucide-react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import AnnouncementList from '@/components/event/AnnouncementList';
import FormCover from '@/components/event/FormCover';
import { eventWhenShort } from '@/components/event/EventDetails';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { formatThai } from '@/lib/datetime';
import { accentVars } from '@/lib/signupTheme';
import { auth } from '@/lib/firebase';
import { notifyAuthError, useAuth } from '@/lib/firebaseAuth';
import { useLoginProviders } from '@/lib/useLoginProviders';
import { AuthProviderButtons } from '@/components/auth/AuthProviderButtons';
import { closedNow, eligibilityText, SIGNUP_ROLE_LABEL, useOpenSignupForms, type OpenSignupForm } from '@/lib/useOpenSignupForms';
import { buddyRoleLabel } from '@/lib/signupBuddy';
import { LinkedActivityPhaseBadge } from '@/components/event/LinkedActivityJourneyCard';
import type { LinkedActivityPhase } from '@/lib/signupActivityLink';

type MyStatus =
  | { kind: 'applied'; approved: boolean; rejected: boolean; linkedPhase?: LinkedActivityPhase; linkedPhaseLabel?: string }
  | { kind: 'declined' }
  | { kind: 'eligible' }
  | { kind: 'ineligible'; reason: string | null };

type SignupListTab =
  | 'all'
  | 'eligible'
  | 'applied'
  | 'upcoming'
  | `role:${OpenSignupForm['role']}`;

const remaining = (iso: string) => {
  const ms = Date.parse(iso) - Date.now();
  if (ms <= 0) return null;
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return d > 0 ? `${d} วัน ${h} ชม.` : h > 0 ? `${h} ชม. ${m} นาที` : `${Math.max(1, m)} นาที`;
};
const shortDate = (iso: string) => formatThai(new Date(iso), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** สถานะของผู้ใช้ในแต่ละฟอร์ม (เฉพาะเมื่อเข้าสู่ระบบแล้ว) — ดึงพร้อมกันทุกฟอร์ม */
function useMyStatuses(forms: OpenSignupForm[], enabled: boolean) {
  const [map, setMap] = useState<Record<string, MyStatus>>({});
  const key = forms.map((f) => f.slug).join('|');

  useEffect(() => {
    if (!enabled || !key) return;
    let alive = true;
    (async () => {
      const token = await auth.currentUser?.getIdToken().catch(() => undefined);
      if (!token) return;
      const entries = await Promise.all(
        key.split('|').map(async (slug) => {
          try {
            const res = await fetch(`/api/signup/${encodeURIComponent(slug)}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
            if (!res.ok) return null;
            const me = (await res.json())?.me;
            if (!me) return null;
            const app = me.application && me.application.status !== 'cancelled' ? me.application : null;
            const linked = me.linkedActivity ?? null;
            const status: MyStatus = app
              ? app.attending === false
                ? { kind: 'declined' }
                : {
                    kind: 'applied',
                    approved: app.status === 'approved',
                    rejected: app.status === 'rejected',
                    linkedPhase: linked?.phase,
                    linkedPhaseLabel: linked?.phaseLabel,
                  }
              : me.eligible
                ? { kind: 'eligible' }
                : { kind: 'ineligible', reason: me.reason ?? null };
            return [slug, status] as const;
          } catch {
            return null;
          }
        })
      );
      if (alive) setMap(Object.fromEntries(entries.filter((e): e is readonly [string, MyStatus] => e !== null)));
    })();
    return () => {
      alive = false;
    };
  }, [key, enabled]);

  return enabled ? map : {};
}

export default function SignupIndexClient() {
  const { user, loading: authLoading, login, loginWithGoogle } = useAuth();
  const { providers: loginProviders } = useLoginProviders();
  const { forms, upcoming, loaded } = useOpenSignupForms();
  const statuses = useMyStatuses(forms, Boolean(user) && !authLoading);
  const [filter, setFilter] = useState<SignupListTab>('all');
  // นาฬิกาสำหรับสถานะปิดรับ/เวลาที่เหลือ — ขยับทุก 30 วิ และเมื่อ hook แจ้งถึงเวลาปิดรับ
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  // ตรงเวลาปิดรับของฟอร์มที่จะปิดเร็วที่สุด → อัปเดตนาฬิกาให้การ์ดเปลี่ยนเป็นสีเทาทันที
  useEffect(() => {
    const next = forms
      .map((f) => (f.closesAt ? Date.parse(f.closesAt) : NaN))
      .filter((t) => Number.isFinite(t) && t > Date.now())
      .sort((a, b) => a - b)[0];
    if (next === undefined || next - Date.now() > 2_000_000_000) return;
    const id = window.setTimeout(() => setNow(Date.now()), next - Date.now() + 50);
    return () => window.clearTimeout(id);
  }, [forms]);

  const roles = useMemo(() => [...new Set(forms.map((f) => f.role))], [forms]);
  const eligibleCount = useMemo(
    () => forms.filter((f) => statuses[f.slug]?.kind === 'eligible').length,
    [forms, statuses]
  );
  const appliedCount = useMemo(
    () => forms.filter((f) => statuses[f.slug]?.kind === 'applied').length,
    [forms, statuses]
  );

  const filterTabs = useMemo(() => {
    const items: { id: SignupListTab; label: string; count: number }[] = [
      { id: 'all', label: 'ทั้งหมด', count: forms.length },
    ];
    if (user && eligibleCount > 0) {
      items.push({ id: 'eligible', label: 'สมัครได้', count: eligibleCount });
    }
    if (user && appliedCount > 0) {
      items.push({ id: 'applied', label: 'สมัครแล้ว', count: appliedCount });
    }
    if (roles.length > 1) {
      for (const r of roles) {
        const matched = forms.filter((f) => f.role === r);
        const hasRaffle = matched.some((f) => f.pairKind === 'raffle');
        const label = r === 'participant' ? SIGNUP_ROLE_LABEL[r] : buddyRoleLabel(r, hasRaffle ? 'raffle' : 'code');
        items.push({ id: `role:${r}`, label, count: matched.length });
      }
    }
    if (upcoming.length > 0) {
      items.push({ id: 'upcoming', label: 'เร็ว ๆ นี้', count: upcoming.length });
    }
    return items;
  }, [forms, user, eligibleCount, appliedCount, roles, upcoming.length]);

  const activeFilter: SignupListTab = filterTabs.some((t) => t.id === filter) ? filter : 'all';

  const list = useMemo(() => {
    const rank = (f: OpenSignupForm) => {
      if (closedNow(f, now)) return 4; // ปิดรับแล้ว → อยู่ท้ายรายการเสมอ
      const s = statuses[f.slug];
      if (!s) return 1;
      return s.kind === 'eligible' ? 0 : s.kind === 'ineligible' ? 3 : 2;
    };
    const filtered = forms.filter((f) => {
      if (activeFilter === 'all') return true;
      if (activeFilter === 'eligible') return !closedNow(f, now) && statuses[f.slug]?.kind === 'eligible';
      if (activeFilter === 'applied') return statuses[f.slug]?.kind === 'applied';
      if (activeFilter.startsWith('role:')) return f.role === activeFilter.slice(5);
      return false;
    });
    return filtered.sort((a, b) => rank(a) - rank(b));
  }, [forms, activeFilter, statuses, now]);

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

        {!authLoading && !user && forms.length > 0 && (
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

        {filterTabs.length > 1 && (
          <div
            role="tablist"
            aria-label="เลือกหมวดงานที่เปิดรับสมัคร"
            className="mb-4 rounded-2xl border border-[var(--page-border)] bg-[var(--page-card-solid)] p-1.5 shadow-[var(--page-shadow)]"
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
                      'inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition-all sm:text-sm',
                      active
                        ? 'bg-primary text-primary-foreground shadow-sm'
                        : 'text-[var(--page-text-secondary)] hover:bg-[var(--page-bg)] hover:text-[var(--page-text)]'
                    )}
                  >
                    <span>{t.label}</span>
                    <span
                      className={cn(
                        'rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none',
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
          <div className="grid gap-4 sm:grid-cols-2">
            <Skeleton className="h-56 rounded-2xl" />
            <Skeleton className="h-56 rounded-2xl" />
          </div>
        ) : activeFilter === 'upcoming' ? (
          <section className="animate-fade-up">
            <ul className="divide-y divide-[var(--page-border)] overflow-hidden rounded-2xl border border-[var(--page-border)] bg-[var(--page-card-solid)]">
              {upcoming.map((u) => (
                <li key={u.slug} className="flex items-center gap-3 px-4 py-3.5 text-sm">
                  <Clock3 className="h-4 w-4 shrink-0 text-[var(--page-text-secondary)]" />
                  <span className="min-w-0 flex-1 truncate font-semibold">{u.title}</span>
                  {u.opensAt && <span className="shrink-0 text-xs text-[var(--page-text-secondary)]">เปิดรับ {shortDate(u.opensAt)}</span>}
                </li>
              ))}
            </ul>
          </section>
        ) : forms.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--page-border)] py-14 text-center text-sm text-[var(--page-text-secondary)]">
            <Inbox className="mx-auto mb-3 h-9 w-9 opacity-50" />
            ตอนนี้ยังไม่มีงานที่เปิดรับสมัคร
          </div>
        ) : list.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--page-border)] py-12 text-center text-sm text-[var(--page-text-secondary)]">
            <Inbox className="mx-auto mb-2.5 h-8 w-8 opacity-50" />
            ไม่มีรายการในหมวดที่เลือก
          </div>
        ) : (
          <div className="stagger grid gap-4 sm:grid-cols-2">
            {list.map((f, i) => (
              <FormCard key={f.slug} form={f} status={statuses[f.slug]} index={i} closed={closedNow(f, now)} />
            ))}
          </div>
        )}

        {upcoming.length > 0 && activeFilter === 'all' && filterTabs.length <= 1 && (
          <section className="mt-8">
            <h2 className="mb-2 text-sm font-bold text-[var(--page-text-secondary)]">เร็ว ๆ นี้</h2>
            <ul className="divide-y divide-[var(--page-border)] overflow-hidden rounded-2xl border border-[var(--page-border)] bg-[var(--page-card-solid)]">
              {upcoming.map((u) => (
                <li key={u.slug} className="flex items-center gap-3 px-4 py-3 text-sm">
                  <Clock3 className="h-4 w-4 shrink-0 text-[var(--page-text-secondary)]" />
                  <span className="min-w-0 flex-1 truncate font-semibold">{u.title}</span>
                  {u.opensAt && <span className="shrink-0 text-xs text-[var(--page-text-secondary)]">เปิดรับ {shortDate(u.opensAt)}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
      <Footer />
    </div>
  );
}

function StatusChip({ status }: { status?: MyStatus }) {
  if (!status) return null;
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
    <span className={cn('inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold', ui.cls)}>
      {status.kind === 'applied' && !status.rejected && <CheckCircle2 className="h-3.5 w-3.5" />}
      {status.kind === 'ineligible' && <Lock className="h-3 w-3" />}
      {ui.text}
    </span>
  );
}

function FormCard({ form: f, status, index, closed }: { form: OpenSignupForm; status?: MyStatus; index: number; closed: boolean }) {
  const pct = f.capacity && f.active != null ? Math.min(100, Math.round((f.active / f.capacity) * 100)) : null;
  const left = !closed && f.closesAt ? remaining(f.closesAt) : null;
  const cta =
    status?.kind === 'applied' ? 'ดูใบสมัคร'
    : closed || status?.kind === 'declined' || status?.kind === 'ineligible' ? 'ดูรายละเอียด'
    : 'สมัคร';
  const primary = !closed && (!status || status.kind === 'eligible');
  const muted = closed || status?.kind === 'ineligible';

  return (
    <article
      style={{ ...accentVars(f.accent), '--i': index } as React.CSSProperties}
      className={cn(
        'relative flex flex-col overflow-hidden rounded-2xl border border-[var(--page-border)] transition-[border-color,opacity,background-color]',
        muted
          ? 'bg-muted/35 text-muted-foreground opacity-80'
          : 'bg-[var(--page-card-solid)] shadow-[var(--page-shadow)] hover:border-[color-mix(in_oklab,var(--acc-a)_35%,var(--page-border))]'
      )}
    >
      <FormCover
        coverUrl={f.coverUrl}
        accent={f.accent}
        alt={f.title}
        className={cn('aspect-[16/6] w-full transition-[filter,opacity]', muted && 'grayscale opacity-55')}
        priority={index < 2}
      />
      <div className="flex flex-1 flex-col p-4">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="rounded-md bg-[var(--page-bg)] px-2 py-0.5 font-semibold text-[var(--page-text-secondary)]">
          {f.role === 'participant' ? 'ทั่วไป' : `สำหรับ${buddyRoleLabel(f.role, f.pairKind)}`}
        </span>
        <StatusChip status={closed && status?.kind === 'eligible' ? undefined : status} />
        {closed && (
          <span className="inline-flex items-center gap-1 rounded-md bg-slate-500/10 px-2 py-0.5 font-semibold text-slate-600 dark:text-slate-300">
            <CalendarClock className="h-3 w-3" />
            ปิดรับสมัครแล้ว
          </span>
        )}
        {status?.kind === 'applied' && !status.rejected && status.linkedPhase && status.linkedPhaseLabel && (
          <LinkedActivityPhaseBadge phase={status.linkedPhase} label={status.linkedPhaseLabel} />
        )}
      </div>

      <h2 className={cn('mt-2 text-base font-bold leading-snug sm:text-lg', muted && 'text-foreground/70')}>{f.title}</h2>
      {f.eventStartsAt || f.eventLocation ? (
        <p className={cn('mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold', muted ? 'text-muted-foreground' : 'text-[var(--page-text)]')}>
          {f.eventStartsAt && (
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className={cn('h-4 w-4', muted ? 'text-muted-foreground' : 'signup-accent-text')} />
              {eventWhenShort(f.eventStartsAt, f.eventEndsAt)}
            </span>
          )}
          {f.eventLocation && (
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <MapPin className={cn('h-4 w-4 shrink-0', muted ? 'text-muted-foreground' : 'signup-accent-text')} />
              <span className="truncate">{f.eventLocation}</span>
            </span>
          )}
        </p>
      ) : (
        f.description && <p className="mt-1 line-clamp-2 text-sm text-[var(--page-text-secondary)]">{f.description}</p>
      )}

      <ul className="mt-2.5 space-y-1 text-xs text-[var(--page-text-secondary)]">
        <li className="flex items-center gap-1.5">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          {eligibilityText(f)}
        </li>
        {f.closesAt && (
          <li className="flex items-center gap-1.5">
            <CalendarClock className="h-4 w-4 shrink-0" />
            ปิดรับ {shortDate(f.closesAt)}
            {left && <span className={cn('font-semibold', !muted && 'text-[var(--page-text)]')}>· เหลือ {left}</span>}
          </li>
        )}
        {f.active != null && (
          <li className="flex items-center gap-1.5">
            <Users className="h-4 w-4 shrink-0" />
            สมัครแล้ว {f.active.toLocaleString('th-TH')}
            {f.capacity ? ` / ${f.capacity.toLocaleString('th-TH')}` : ''} คน
          </li>
        )}
      </ul>
      {pct !== null && (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--page-bg)]">
          <div
            className={cn('h-full rounded-full', muted ? 'bg-muted-foreground/35' : 'bg-[var(--acc-a)] opacity-60')}
            style={{ width: `${pct}%` }}
          />
        </div>
      )}

      <div className="mt-auto flex items-center justify-end pt-4">
        <Button
          asChild
          size="sm"
          variant={muted ? 'ghost' : 'outline'}
          className={cn(
            'motion-trigger shrink-0',
            primary && 'border-primary/25 bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary',
            muted && 'text-muted-foreground hover:text-foreground'
          )}
        >
          <Link href={`/signup/${f.slug}`}>
            {cta}
            <ArrowRight className="mi mi-nudge h-4 w-4" />
          </Link>
        </Button>
      </div>
      </div>
    </article>
  );
}
