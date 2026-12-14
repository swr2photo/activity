'use client';

/**
 * จอ QR ลงทะเบียนหน้างาน (เปิดบนโปรเจกเตอร์/ทีวี) — ใช้ได้ทุกกิจกรรม
 * - กิจกรรมที่เปิด Dynamic QR: QR เปลี่ยนตามรอบเวลา (กันถ่ายรูปส่งต่อ)
 * - กิจกรรมทั่วไป: QR ลิงก์ลงทะเบียนแบบคงที่
 * - ธีมสว่าง 2D เลือกได้ (อัตโนมัติตามเทศกาล / คริสต์มาส / ปีใหม่ ฯลฯ) และใช้รูปพื้นหลังที่ตั้งไว้ในกิจกรรมได้
 * - รายชื่อผู้ลงทะเบียนล่าสุดแบบสด (ชื่อ/รหัสถูกปิดบังที่เซิร์ฟเวอร์ — PDPA) — ซ่อนได้
 * - กิจกรรมย่อย: เลือกเปิด QR แยกของแต่ละกิจกรรมย่อย (?session=<id>) — token ผูกกับกิจกรรมย่อยนั้น
 *   สแกนแล้วเช็กอินกิจกรรมย่อยนั้นโดยตรง ใช้ได้แม้กิจกรรมย่อยเปิดพร้อมกันหลายจุด
 */
import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { onAuthStateChanged, type User } from 'firebase/auth';
import QRCode from 'qrcode';
import { ArrowLeft, CheckCircle2, Clock3, Eye, EyeOff, History, Layers, Maximize2, ScanLine, ShieldCheck, Users } from 'lucide-react';
import { adminAuth } from '@/lib/firebaseAdminClient';
import type { Activity } from '@/lib/adminFirebase';
import { DYNAMIC_QR_WINDOW_SECONDS } from '@/lib/dynamicQrConstants';
import { useRealtimeSignal } from '@/lib/useRealtimeSignal';
import { formatThai } from '@/lib/datetime';
import { cn } from '@/lib/utils';
import ThemeBackdrop from '@/components/kiosk/ThemeBackdrop';
import ThemePicker, { useKioskTheme } from '@/components/kiosk/ThemePicker';
import type { KioskTheme } from '@/components/kiosk/kioskThemes';

type Live = {
  total: number;
  capacity: number;
  recent: Array<{
    id: string;
    name: string;
    studentId: string | null;
    session: string | null;
    at: string;
  }>;
};

/** ต้องตรงกับ RealtimeChannel.activityRecords ฝั่งเซิร์ฟเวอร์ */
const recordsChannel = (code: string) => `activity-records-${code.toUpperCase().replace(/[^A-Z0-9_-]/g, '_')}`;
const hhmm = (iso: string) => formatThai(new Date(iso), { hour: '2-digit', minute: '2-digit' });

function Shell({ theme, image, children }: { theme: KioskTheme; image?: string | null; children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden" style={{ color: theme.text }}>
      <ThemeBackdrop theme={theme} image={image} />
      {children}
    </div>
  );
}

function Pill({ theme, onClick, children }: { theme: KioskTheme; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-semibold shadow-sm backdrop-blur-md transition hover:brightness-95"
      style={{
        background: theme.surface,
        borderColor: theme.border,
        color: theme.text,
      }}
    >
      {children}
    </button>
  );
}

const HIDE_NAMES_KEY = 'qr-screen-hide-names';

export default function DynamicQrPage() {
  return (
    <Suspense fallback={null}>
      <DynamicQrScreen />
    </Suspense>
  );
}

function DynamicQrScreen() {
  const { code } = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const sessionId = (searchParams.get('session') || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  const [themeChoice, setThemeChoice, theme] = useKioskTheme();
  // ซ่อนรายชื่อผู้ลงทะเบียนล่าสุดบนจอ (จำค่าไว้ในเครื่อง)
  const [hideNames, setHideNames] = useState(() => typeof window !== 'undefined' && window.localStorage.getItem(HIDE_NAMES_KEY) === '1');
  const toggleNames = () =>
    setHideNames((v) => {
      try {
        window.localStorage.setItem(HIDE_NAMES_KEY, v ? '0' : '1');
      } catch {
        /* โหมดส่วนตัว */
      }
      return !v;
    });

  // ใช้ auth ฝั่งแอดมิน (แยก instance จากฝั่งนักศึกษา)
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  useEffect(() => {
    const unsub = onAuthStateChanged(adminAuth, (u) => {
      setUser(u);
      setAuthLoading(false);
    });
    return () => unsub();
  }, []);

  const [activity, setActivity] = useState<Activity | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [qrSrc, setQrSrc] = useState('');
  const [timeRemaining, setTimeRemaining] = useState(DYNAMIC_QR_WINDOW_SECONDS);
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const WINDOW_SECONDS = DYNAMIC_QR_WINDOW_SECONDS;
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fetchingRef = useRef(false);
  const lastTokenRef = useRef('');
  const fetchTokenRef = useRef<() => void>(() => undefined);
  const activityRef = useRef<Activity | null>(null);
  useEffect(() => {
    activityRef.current = activity;
  }, [activity]);

  const activityCode = String(activity?.activityCode || code || '').toUpperCase();
  const dynamicOn = Boolean(activity?.dynamicQREnabled);
  const sessions = activity?.sessions ?? [];
  const session = sessionId ? (sessions.find((x) => String(x.id) === sessionId) ?? null) : null;
  const sessionRef = useRef(sessionId);
  useEffect(() => {
    sessionRef.current = sessionId;
  }, [sessionId]);
  const pickSession = (id: string) => {
    const u = new URL(window.location.href);
    if (id) u.searchParams.set('session', id);
    else u.searchParams.delete('session');
    router.replace(`${u.pathname}${u.search}`);
  };

  // ── โหลดกิจกรรม (ทุก 30 วิ เผื่อแอดมินแก้ตั้งค่า) ──
  useEffect(() => {
    if (!code || !user) return;
    let cancelled = false;
    const loadActivity = async () => {
      try {
        const idToken = await user.getIdToken();
        const res = await fetch(`/api/admin/activities?code=${encodeURIComponent(String(code))}`, {
          headers: { Authorization: `Bearer ${idToken}` },
          cache: 'no-store',
        });
        if (cancelled) return;
        if (res.ok) {
          const data = await res.json();
          setActivity(data?.activity ? (data.activity as Activity) : null);
        }
      } catch (err) {
        console.error(err);
      } finally {
        if (!cancelled) setLoaded(true);
      }
    };
    void loadActivity();
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void loadActivity();
    }, 30_000);
    return () => {
      cancelled = true;
      window.clearInterval(poll);
    };
  }, [code, user]);

  // ── รายชื่อสด (ปิดบังแล้ว) ──
  const loadLive = useCallback(async () => {
    const u = adminAuth.currentUser;
    if (!u || !activityCode) return;
    try {
      const idToken = await u.getIdToken();
      const sq = sessionId ? `&session=${encodeURIComponent(sessionId)}` : '';
      const res = await fetch(`/api/admin/activities/live?code=${encodeURIComponent(activityCode)}${sq}`, {
        headers: { Authorization: `Bearer ${idToken}` },
        cache: 'no-store',
      });
      if (res.ok) setLive((await res.json()) as Live);
    } catch {
      /* ใช้ข้อมูลเดิม */
    }
  }, [activityCode, sessionId]);
  useEffect(() => {
    if (!user || !activity) return;
    const id = window.setTimeout(() => void loadLive(), 0);
    return () => window.clearTimeout(id);
  }, [user, activity, loadLive]);
  useRealtimeSignal(activityCode ? [recordsChannel(activityCode)] : [], () => void loadLive(), {
    enabled: Boolean(user && activity),
    minGapMs: 1500,
    fallbackMs: 20_000,
  });

  // ── นาฬิกา ──
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 10_000);
    return () => window.clearInterval(id);
  }, []);

  // ── QR ──
  const renderQr = useCallback(async (url: string) => {
    setQrSrc(
      await QRCode.toDataURL(url, {
        width: 640,
        margin: 2,
        color: { dark: '#0f172a', light: '#ffffff' },
      })
    );
  }, []);

  const fetchAndRenderToken = useCallback(async (prefetch = false) => {
    // prefetch: ขอ token พร้อมกับโหลดกิจกรรม (ไม่ต้องรอกันทีละขั้น) — ยังไม่รู้ว่าเปิด Dynamic QR ไหม จึงไม่แสดง error/ไม่ตั้งเวลาลองใหม่
    if ((!activityRef.current && !prefetch) || fetchingRef.current) return;
    const currentUser = adminAuth.currentUser;
    if (!currentUser) return;
    fetchingRef.current = true;
    try {
      const idToken = await currentUser.getIdToken();
      const actCode = String(activityRef.current?.activityCode || code || '');
      const scope = sessionRef.current;
      const res = await fetch(`/api/dynamic-qr/current?code=${encodeURIComponent(actCode)}${scope ? `&session=${encodeURIComponent(scope)}` : ''}`, {
        headers: { Authorization: `Bearer ${idToken}` },
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok) {
        if (prefetch) return;
        throw new Error(data?.error || 'โหลด Dynamic QR ไม่สำเร็จ');
      }
      const token = String(data.token || '');
      const shortCode = String(data.customCode || activityRef.current?.customCode || code || '');
      const key = `${scope}|${token}`;
      if (key !== lastTokenRef.current) {
        const sq = scope ? `&s=${encodeURIComponent(scope)}` : '';
        await renderQr(`${window.location.origin}/r/${encodeURIComponent(shortCode)}?dt=${encodeURIComponent(token)}${sq}`);
        lastTokenRef.current = key;
      }
      const expiresIn = Math.max(1, Number(data.expiresIn) || WINDOW_SECONDS);
      setTimeRemaining(expiresIn);
      setTokenError(null);
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = setTimeout(() => fetchTokenRef.current(), expiresIn * 1000 + 200);
    } catch (err) {
      if (prefetch) return;
      console.error('Failed to fetch HMAC dynamic token', err);
      setTokenError(err instanceof Error ? err.message : 'โหลด Dynamic QR ไม่สำเร็จ');
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = setTimeout(() => fetchTokenRef.current(), 5000);
    } finally {
      fetchingRef.current = false;
    }
  }, [WINDOW_SECONDS, code, renderQr]);
  useEffect(() => {
    fetchTokenRef.current = () => void fetchAndRenderToken();
  }, [fetchAndRenderToken]);

  // ขอ QR ล่วงหน้าทันทีที่รู้ว่าแอดมินล็อกอิน (คู่กับการโหลดกิจกรรม) — QR ขึ้นพร้อมหน้า ไม่ต้องรออีกรอบ
  const prefetchedRef = useRef(false);
  useEffect(() => {
    if (!user || prefetchedRef.current) return;
    prefetchedRef.current = true;
    void fetchAndRenderToken(true);
  }, [user, fetchAndRenderToken]);

  useEffect(() => {
    if (!activity || !user) return;
    if (!dynamicOn) {
      // QR คงที่: ลิงก์ลงทะเบียน (ใช้รหัสสั้นถ้ามี)
      const short = String(activity.customCode || activity.activityCode || code || '');
      lastTokenRef.current = '';
      const sq = sessionId ? `?s=${encodeURIComponent(sessionId)}` : '';
      const id = window.setTimeout(() => void renderQr(`${window.location.origin}/r/${encodeURIComponent(short.toUpperCase())}${sq}`), 0);
      return () => window.clearTimeout(id);
    }
    const first = window.setTimeout(() => fetchTokenRef.current(), 0);
    timerRef.current = setInterval(() => setTimeRemaining((prev) => Math.max(0, prev - 1)), 1000);
    return () => {
      window.clearTimeout(first);
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
      if (timerRef.current) clearInterval(timerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activity?.activityCode, activity?.customCode, dynamicOn, user?.uid, sessionId]);

  const toggleFullScreen = () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => undefined);
    else void document.exitFullscreen();
  };

  const bgUrl = (activity as (Activity & { dynamicQrBgUrl?: string }) | null)?.dynamicQrBgUrl ?? null;
  const card = {
    background: theme.surface,
    borderColor: theme.border,
  } as React.CSSProperties;

  if (authLoading || (user && !loaded)) {
    // โครงหน้าระหว่างโหลด (แทนวงหมุน) — ตำแหน่งเดียวกับหน้าจริง ภาพจึงไม่กระโดด
    const bone = { background: theme.border } as React.CSSProperties;
    return (
      <Shell theme={theme}>
        <div className="relative z-10 flex items-center gap-3 px-5 pt-5 sm:px-8" aria-busy="true" aria-label="กำลังโหลด">
          <div className="h-9 w-20 animate-pulse rounded-full" style={bone} />
          <div className="flex-1" />
          <div className="h-9 w-28 animate-pulse rounded-full" style={bone} />
          <div className="h-11 w-24 animate-pulse rounded-2xl" style={bone} />
        </div>
        <div className="relative z-10 grid flex-1 items-center gap-5 px-4 py-5 sm:px-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(300px,0.8fr)]">
          <div className="mx-auto flex w-full max-w-[680px] flex-col items-center rounded-[2rem] border px-6 py-7 shadow-xl sm:px-10" style={card}>
            <div className="h-3 w-40 animate-pulse rounded-full" style={bone} />
            <div className="mt-3 h-8 w-3/4 animate-pulse rounded-xl" style={bone} />
            <div className="mt-6 aspect-square w-[min(400px,72vw)] animate-pulse rounded-[1.75rem]" style={bone} />
            <div className="mt-6 h-6 w-2/3 animate-pulse rounded-xl" style={bone} />
            <div className="mt-4 h-2 w-full max-w-sm animate-pulse rounded-full" style={bone} />
          </div>
          <div className="hidden h-[60vh] animate-pulse rounded-[2rem] border lg:block" style={card} />
        </div>
      </Shell>
    );
  }

  const statusPanel = (title: string, buttonLabel: string) => (
    <Shell theme={theme}>
      <div className="relative z-10 flex flex-1 items-center justify-center p-6">
        <div className="max-w-[560px] rounded-[2rem] border px-8 py-10 text-center shadow-xl backdrop-blur-xl" style={card}>
          <h2 className="text-xl font-bold">{title}</h2>
          <div className="mt-7 flex justify-center">
            <Pill theme={theme} onClick={() => router.push('/admin')}>
              <ArrowLeft className="h-4 w-4" />
              {buttonLabel}
            </Pill>
          </div>
        </div>
      </div>
    </Shell>
  );

  if (!user) return statusPanel('คุณต้องเข้าสู่ระบบในฐานะผู้ดูแลระบบก่อน', 'กลับไปหน้าเข้าสู่ระบบ');
  if (!activity) return statusPanel('ไม่พบกิจกรรม หรือไม่มีสิทธิ์เข้าถึง', 'กลับไปหน้าจัดการ');

  const urgent = dynamicOn && timeRemaining <= 8;
  const progressPct = (timeRemaining / WINDOW_SECONDS) * 100;
  const total = live?.total ?? 0;
  const capacity = live?.capacity ?? 0;
  const pct = capacity ? Math.min(100, Math.round((total / capacity) * 100)) : 0;

  return (
    <Shell theme={theme} image={bgUrl}>
      {/* หัวจอ */}
      <header className="relative z-10 flex flex-wrap items-center gap-3 px-5 pt-5 sm:px-8">
        <Pill theme={theme} onClick={() => router.push('/admin')}>
          <ArrowLeft className="h-4 w-4" />
          กลับ
        </Pill>
        {sessions.length > 0 && (
          <label
            className="inline-flex max-w-full items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-semibold shadow-sm backdrop-blur-md"
            style={{
              background: theme.surface,
              borderColor: theme.border,
              color: theme.text,
            }}
          >
            <Layers className="h-4 w-4 shrink-0" style={{ color: theme.accent }} />
            <span className="sr-only">เลือก QR ของกิจกรรมย่อย</span>
            <select
              value={session ? sessionId : ''}
              onChange={(e) => pickSession(e.target.value)}
              className="min-w-0 max-w-[16rem] cursor-pointer truncate bg-transparent py-0.5 font-semibold outline-none"
            >
              <option value="">QR ทั้งกิจกรรม (ตามเวลา)</option>
              {sessions.map((x) => (
                <option key={x.id} value={String(x.id)}>
                  กิจกรรมย่อย: {x.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="flex-1" />
        <Pill theme={theme} onClick={toggleNames}>
          {hideNames ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
          {hideNames ? 'แสดงรายชื่อ' : 'ซ่อนรายชื่อ'}
        </Pill>
        <div className="rounded-2xl border px-4 py-1.5 text-right shadow-sm backdrop-blur-md" style={card}>
          <p className="text-2xl font-extrabold tabular-nums leading-none">{formatThai(new Date(now), { hour: '2-digit', minute: '2-digit' })}</p>
          <p className="mt-0.5 text-[11px]" style={{ color: theme.muted }}>
            {formatThai(new Date(now), {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
            })}
          </p>
        </div>
        <Pill theme={theme} onClick={toggleFullScreen}>
          <Maximize2 className="h-4 w-4" />
          เต็มจอ
        </Pill>
      </header>

      <main
        className={cn(
          'relative z-10 grid flex-1 items-center gap-5 px-4 py-5 sm:px-8',
          hideNames ? 'lg:grid-cols-[minmax(0,1.4fr)_minmax(260px,0.55fr)]' : 'lg:grid-cols-[minmax(0,1.25fr)_minmax(300px,0.8fr)]'
        )}
      >
        {/* QR */}
        <section
          className="mx-auto flex w-full max-w-[680px] flex-col items-center rounded-[2rem] border px-6 py-7 text-center shadow-xl backdrop-blur-xl sm:px-10"
          style={card}
        >
          <p className="text-xs font-bold uppercase tracking-[0.22em]" style={{ color: theme.accent }}>
            ลงทะเบียนเข้าร่วมกิจกรรม{theme.greeting ? ` · ${theme.greeting}` : ''}
          </p>
          <h1 className="mt-2 text-2xl font-extrabold leading-tight sm:text-[2.1rem]">{activity.activityName}</h1>
          {session ? (
            <p
              className="mt-2 inline-flex max-w-full items-center gap-2 rounded-full px-4 py-1.5 text-base font-extrabold sm:text-lg"
              style={{ background: `${theme.accent}1f`, color: theme.accent }}
            >
              <Layers className="h-5 w-5 shrink-0" />
              <span className="truncate">{session.name}</span>
            </p>
          ) : sessionId ? (
            <p className="mt-2 text-sm font-semibold text-rose-600">ไม่พบกิจกรรมย่อยนี้ — อาจถูกลบแล้ว เลือกใหม่ที่มุมบนซ้าย</p>
          ) : null}
          <p className="mt-1 font-mono text-xs font-semibold tracking-widest" style={{ color: theme.muted }}>
            {activity.activityCode}
            {session?.startDateTime && session?.endDateTime && (
              <span className="ml-2 font-sans tracking-normal">
                · {hhmm(new Date(session.startDateTime as unknown as string).toISOString())}–
                {hhmm(new Date(session.endDateTime as unknown as string).toISOString())} น.
              </span>
            )}
          </p>

          <div
            className="relative mt-5 w-[min(400px,72vw)] rounded-[1.75rem] bg-white p-3 sm:p-4"
            style={{
              boxShadow: `0 0 0 5px ${urgent ? '#f43f5e' : theme.accent}, 0 26px 60px -24px ${theme.accent}aa`,
            }}
          >
            {qrSrc ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={qrSrc} alt="QR ลงทะเบียน" className="block aspect-square w-full rounded-2xl" />
            ) : (
              <div className="aspect-square w-full animate-pulse rounded-2xl bg-slate-100" aria-label="กำลังสร้าง QR" />
            )}
          </div>

          <p className="mt-5 flex items-center gap-2 text-xl font-extrabold sm:text-2xl">
            <ScanLine className="h-6 w-6" style={{ color: theme.accent }} />
            {session ? `สแกนเพื่อเช็กอิน ${session.name}` : 'สแกนด้วยกล้องมือถือเพื่อลงทะเบียน'}
          </p>

          {dynamicOn ? (
            <div
              className={cn(
                'mt-3 flex items-center gap-3 rounded-full border px-4 py-1.5 transition-colors',
                urgent ? 'border-rose-300 bg-rose-50' : 'bg-white/70'
              )}
              style={urgent ? undefined : { borderColor: theme.border }}
            >
              <span className="relative inline-flex h-8 w-8 items-center justify-center">
                <svg className="absolute inset-0 -rotate-90" viewBox="0 0 36 36">
                  <circle cx="18" cy="18" r="14" fill="none" stroke="rgba(15,23,42,0.08)" strokeWidth="3.5" />
                  <circle
                    cx="18"
                    cy="18"
                    r="14"
                    fill="none"
                    stroke={urgent ? '#f43f5e' : theme.accent}
                    strokeWidth="3.5"
                    strokeLinecap="round"
                    strokeDasharray={`${(progressPct / 100) * 88} 88`}
                    style={{ transition: 'stroke-dasharray 0.9s linear' }}
                  />
                </svg>
                <span className={cn('relative text-[0.7rem] font-bold tabular-nums', urgent && 'text-rose-600')}>{timeRemaining}</span>
              </span>
              <span className="text-sm font-semibold" style={{ color: urgent ? undefined : theme.muted }}>
                QR เปลี่ยนใหม่ในอีก {timeRemaining} วินาที
              </span>
            </div>
          ) : (
            <p className="mt-2 text-sm" style={{ color: theme.muted }}>
              หรือเข้า{' '}
              <span className="font-mono font-semibold">
                /r/
                {String(activity.customCode || activity.activityCode).toUpperCase()}
              </span>
            </p>
          )}
          {tokenError && <p className="mt-2 text-sm font-semibold text-rose-600">{tokenError}</p>}
        </section>

        {/* ตัวนับ + รายชื่อล่าสุด */}
        <aside className={cn('flex min-h-0 flex-col gap-4', hideNames ? 'justify-center' : 'lg:h-full lg:max-h-[calc(100vh-150px)]')}>
          <div className="rounded-[1.75rem] border p-5 shadow-lg backdrop-blur-xl" style={card}>
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="flex items-center gap-1.5 text-sm font-bold" style={{ color: theme.muted }}>
                  <Users className="h-4 w-4" />
                  {session ? `เช็กอิน${session.name}แล้ว` : 'ลงทะเบียนแล้ว'}
                </p>
                <p className="mt-1 text-5xl font-extrabold tabular-nums leading-none">
                  {total}
                  {capacity > 0 && (
                    <span className="text-xl font-semibold" style={{ color: theme.muted }}>
                      {' '}
                      / {capacity}
                    </span>
                  )}
                </p>
              </div>
              {capacity > 0 && (
                <p className="text-2xl font-extrabold tabular-nums" style={{ color: theme.accent }}>
                  {pct}%
                </p>
              )}
            </div>
            {capacity > 0 && (
              <div className="mt-4 h-3 overflow-hidden rounded-full bg-slate-900/[0.07]">
                <div
                  className="h-full rounded-full transition-[width] duration-700"
                  style={{
                    width: `${pct}%`,
                    background: `linear-gradient(90deg, ${theme.accent}, ${theme.accent2})`,
                  }}
                />
              </div>
            )}
          </div>

          {!hideNames && (
            <div className="flex min-h-[220px] flex-1 flex-col rounded-[1.75rem] border p-5 shadow-lg backdrop-blur-xl" style={card}>
              <h2 className="mb-3 flex items-center gap-2 text-sm font-bold">
                <History className="h-4 w-4" style={{ color: theme.accent }} />
                ลงทะเบียนล่าสุด
              </h2>
              {live?.recent.length ? (
                <ul className="min-h-0 flex-1 space-y-2 overflow-hidden">
                  {live.recent.slice(0, 8).map((r, i) => (
                    <li
                      key={`${r.id}-${r.at}`}
                      style={{
                        animationDelay: `${i * 40}ms`,
                        borderColor: theme.border,
                      }}
                      className="flex animate-fade-up items-center gap-3 rounded-2xl border bg-white/70 px-3.5 py-2.5"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-emerald-600">
                        <CheckCircle2 className="h-5 w-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-bold">{r.name || 'ผู้เข้าร่วม'}</p>
                        <p className="truncate text-xs" style={{ color: theme.muted }}>
                          {r.studentId ?? ''}
                          {r.studentId && r.session ? ' · ' : ''}
                          {r.session ?? ''}
                        </p>
                      </div>
                      <span className="flex items-center gap-1 text-xs tabular-nums" style={{ color: theme.muted }}>
                        <Clock3 className="h-3 w-3" />
                        {hhmm(r.at)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="flex flex-1 items-center justify-center text-sm" style={{ color: theme.muted }}>
                  ยังไม่มีผู้ลงทะเบียน — เป็นคนแรกเลย!
                </p>
              )}
              <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed" style={{ color: theme.muted }}>
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                ชื่อและรหัสถูกปิดบังบางส่วนเพื่อคุ้มครองข้อมูลส่วนบุคคล (PDPA)
              </p>
            </div>
          )}
        </aside>
      </main>

      <footer className="relative z-20 px-5 pb-4 sm:px-8">
        <ThemePicker choice={themeChoice} onChange={setThemeChoice} theme={theme} />
      </footer>
    </Shell>
  );
}
