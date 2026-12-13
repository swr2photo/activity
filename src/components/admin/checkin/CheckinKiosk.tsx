'use client';

/**
 * โหมดตู้เช็กอินด้วยตนเอง (Kiosk) — วางแท็บเล็ต/โน้ตบุ๊กไว้หน้างาน ให้ผู้เข้าร่วมยื่น QR บนบัตรเข้างาน
 * (หรือบาร์โค้ดบัตรนักศึกษา) ให้กล้องสแกนเอง แล้วขึ้นรายการเช็กอินแบบสด
 * - ใช้ได้ทั้งงานเดียว/ฟอร์มเดียว หรือ "ทุกงาน" (เครื่องเดียวรับทุกงาน)
 * - ธีมตกแต่งสว่าง 2D เลือกได้ (อัตโนมัติตามเทศกาล / คริสต์มาส / ปีใหม่ ฯลฯ) จำไว้ในเครื่อง
 * - ไม่มีช่องพิมพ์รหัส (กันเช็กอินแทนคนอื่น)
 * - ชื่อ/รหัสที่ขึ้นจอถูกปิดบังตั้งแต่เซิร์ฟเวอร์ (mask) — เครื่องตู้ไม่ได้รับข้อมูลเต็ม (PDPA)
 * - ออกจากโหมดต้องกดค้าง 1.5 วินาที (กันผู้เข้าร่วมกดออกโดยไม่ตั้งใจ)
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Clock3, History, LogOut, QrCode, ScanLine, ShieldCheck, Smartphone, SwitchCamera, Volume2, XCircle } from 'lucide-react';
import { adminFetchJson } from '@/lib/adminApiClient';
import { useRealtimeSignal } from '@/lib/useRealtimeSignal';
import { createScanEngine, scanVideoConstraints, startScanLoop, type ScanEngine } from '@/lib/scan/scanEngine';
import { beep } from '@/lib/beep';
import { formatThai } from '@/lib/datetime';
import { cn } from '@/lib/utils';
import ThemeBackdrop from '@/components/kiosk/ThemeBackdrop';
import ThemePicker, { useKioskTheme } from '@/components/kiosk/ThemePicker';

type Kind = 'ok' | 'already' | 'pending' | 'void' | 'wrong_event' | 'multiple' | 'special' | 'not_found';
type Person = { appId: number; name: string; studentId: string | null; role: string; formTitle: string };
type ScanResult = { kind: Kind; message: string; person?: Person; checkedInAt?: string | null };
type Summary = {
  attending: number;
  checkedIn: number;
  recent: Array<Person & { checkedInAt: string }>;
  events: Array<{ formId: string; eventKey: string | null }>;
};

const RESULT_MS = 3800;
const SAME_CODE_COOLDOWN_MS = 5000;
const EXIT_HOLD_MS = 1500;

const RESULT_UI: Record<Kind, { title: string; good: boolean }> = {
  ok: { title: 'เช็กอินสำเร็จ', good: true },
  already: { title: 'เช็กอินไว้แล้ว', good: true },
  pending: { title: 'ใบสมัครรออนุมัติ — ติดต่อเจ้าหน้าที่', good: false },
  void: { title: 'เข้างานไม่ได้ — ติดต่อเจ้าหน้าที่', good: false },
  wrong_event: { title: 'บัตรนี้เป็นของงานอื่น', good: false },
  multiple: { title: 'ติดต่อเจ้าหน้าที่', good: false },
  special: { title: 'บัตรพิเศษ — ผ่านได้', good: true },
  not_found: { title: 'ไม่พบข้อมูล', good: false },
};

const ROLE_TH: Record<string, string> = { participant: 'ผู้เข้าร่วม', junior: 'น้อง', senior: 'พี่' };
const hhmm = (iso: string) => formatThai(new Date(iso), { hour: '2-digit', minute: '2-digit' });

export default function CheckinKiosk({
  title,
  formId,
  eventKey,
  sound,
  onExit,
}: {
  title: string;
  formId: string | null;
  eventKey: string | null;
  sound: boolean;
  onExit: () => void;
}) {
  const qs = useMemo(() => {
    const p = new URLSearchParams({ mask: '1' });
    if (formId) p.set('formId', formId);
    if (eventKey) p.set('eventKey', eventKey);
    return p.toString();
  }, [formId, eventKey]);

  const [summary, setSummary] = useState<Summary | null>(null);
  const loadSummary = useCallback(
    () =>
      adminFetchJson<Summary>(`/api/admin/checkin?${qs}`).then(
        (d) => setSummary(d),
        () => undefined
      ),
    [qs]
  );
  useEffect(() => {
    let alive = true;
    adminFetchJson<Summary>(`/api/admin/checkin?${qs}`).then(
      (d) => alive && setSummary(d),
      () => undefined
    );
    return () => {
      alive = false;
    };
  }, [qs]);

  // รายการสดเมื่อมีคนเช็กอินจากเครื่องอื่น/ตู้อื่น
  const channels = useMemo(
    () =>
      formId
        ? [`signup-form-${formId}`]
        : (summary?.events ?? [])
            .filter((e) => !eventKey || e.eventKey === eventKey)
            .slice(0, 12)
            .map((e) => `signup-form-${e.formId}`),
    [eventKey, formId, summary?.events]
  );
  useRealtimeSignal(channels, () => void loadSummary(), { minGapMs: 1500, fallbackMs: 20_000 });

  // ── สแกน ──
  const [result, setResult] = useState<ScanResult | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const lastRef = useRef({ code: '', at: 0 });
  const resultTimer = useRef<number | undefined>(undefined);
  const soundRef = useRef(sound);
  useEffect(() => {
    soundRef.current = sound;
  }, [sound]);

  const submit = useCallback(
    async (raw: string) => {
      const code = raw.trim();
      const now = Date.now();
      if (!code || busyRef.current) return;
      if (lastRef.current.code === code && now - lastRef.current.at < SAME_CODE_COOLDOWN_MS) return;
      lastRef.current = { code, at: now };
      busyRef.current = true;
      setBusy(true);
      try {
        const r = await adminFetchJson<ScanResult>('/api/admin/checkin', {
          method: 'POST',
          body: JSON.stringify({ code, formId, eventKey, mask: true }),
        });
        setResult(r);
        const good = RESULT_UI[r.kind].good;
        if (soundRef.current) beep(good);
        navigator.vibrate?.(good ? 80 : [60, 60, 120]);
        if (r.kind === 'ok') void loadSummary();
      } catch {
        setResult({ kind: 'not_found', message: 'เชื่อมต่อไม่สำเร็จ ลองใหม่อีกครั้ง' });
        if (soundRef.current) beep(false);
      } finally {
        busyRef.current = false;
        setBusy(false);
        window.clearTimeout(resultTimer.current);
        resultTimer.current = window.setTimeout(() => setResult(null), RESULT_MS);
      }
    },
    [eventKey, formId, loadSummary]
  );

  // ── กล้อง (ค่าเริ่มต้นกล้องหน้า: ผู้เข้าร่วมหันหน้าเข้าจอ) ──
  // ตัวอ่านทำงานใน Web Worker (ไม่ถ่วงภาพกล้อง) + อ่านบาร์โค้ดบัตรนักศึกษาได้ทุกเครื่อง
  const videoRef = useRef<HTMLVideoElement>(null);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [camError, setCamError] = useState('');
  const [engineKind, setEngineKind] = useState<ScanEngine['kind'] | null>(null);
  const submitRef = useRef(submit);
  useEffect(() => {
    submitRef.current = submit;
  }, [submit]);
  // หลังแสดงผลแต่ละครั้ง พักอ่านสั้น ๆ กันสแกนบัตรเดิมซ้ำทันที
  const pauseUntil = useRef(0);

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let stopLoop: (() => void) | null = null;
    let engine: ScanEngine | null = null;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCamError('เบราว์เซอร์นี้เปิดกล้องไม่ได้ (ต้องใช้ HTTPS)');
        return;
      }
      try {
        // เปิดกล้องกับเตรียมตัวอ่านพร้อมกัน — ภาพขึ้นเร็ว
        const [s, eng] = await Promise.all([
          navigator.mediaDevices.getUserMedia({ audio: false, video: scanVideoConstraints({ facing }) }),
          createScanEngine({ barcodes: true }),
        ]);
        stream = s;
        engine = eng;
        if (stopped) return;
        const video = videoRef.current!;
        video.srcObject = s;
        video.setAttribute('playsinline', 'true');
        await video.play();
        setCamError('');
        setEngineKind(eng.kind);
        stopLoop = startScanLoop(
          video,
          eng,
          async (text) => {
            pauseUntil.current = Date.now() + 1200;
            await submitRef.current(text);
          },
          { isPaused: () => busyRef.current || Date.now() < pauseUntil.current }
        );
      } catch (e) {
        if (!stopped) setCamError(e instanceof Error && e.name === 'NotAllowedError' ? 'ไม่ได้รับอนุญาตให้ใช้กล้อง' : 'เปิดกล้องไม่สำเร็จ');
      }
    })();
    return () => {
      stopped = true;
      stopLoop?.();
      engine?.dispose();
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [facing]);

  // ── จอไม่ดับระหว่างเปิดตู้ ──
  useEffect(() => {
    type WakeLock = { release: () => Promise<void> };
    let lock: WakeLock | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<WakeLock> } };
    const acquire = () => nav.wakeLock?.request('screen').then((l) => (lock = l)).catch(() => undefined);
    void acquire();
    const onVis = () => document.visibilityState === 'visible' && void acquire();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      void lock?.release().catch(() => undefined);
    };
  }, []);

  // ── นาฬิกา ──
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 10_000);
    return () => window.clearInterval(id);
  }, []);

  // ── กดค้างเพื่อออก ──
  const [holding, setHolding] = useState(false);
  const holdTimer = useRef<number | undefined>(undefined);
  const startHold = () => {
    setHolding(true);
    holdTimer.current = window.setTimeout(() => {
      setHolding(false);
      onExit();
    }, EXIT_HOLD_MS);
  };
  const cancelHold = () => {
    setHolding(false);
    window.clearTimeout(holdTimer.current);
  };

  const [themeChoice, setThemeChoice, theme] = useKioskTheme();
  const state: 'idle' | 'busy' | 'ok' | 'error' = busy ? 'busy' : result ? (RESULT_UI[result.kind].good ? 'ok' : 'error') : 'idle';
  const attending = summary?.attending ?? 0;
  const checkedIn = summary?.checkedIn ?? 0;
  const pct = attending ? Math.min(100, Math.round((checkedIn / attending) * 100)) : 0;
  const ui = result ? RESULT_UI[result.kind] : null;
  const allEvents = !formId && !eventKey;
  const ringColor = state === 'ok' ? '#10b981' : state === 'error' ? '#f43f5e' : state === 'busy' ? '#f59e0b' : theme.accent;
  const card = { background: theme.surface, borderColor: theme.border } as React.CSSProperties;

  return (
    <div className="fixed inset-0 z-[80] flex flex-col overflow-hidden" style={{ color: theme.text }}>
      <ThemeBackdrop theme={theme} />

      {/* หัว: ชื่องาน + นาฬิกา */}
      <header className="relative z-10 flex flex-wrap items-center gap-4 px-5 pb-3 pt-8 sm:px-8">
        <div
          className="flex h-12 w-12 items-center justify-center rounded-2xl text-white shadow-lg"
          style={{ background: `linear-gradient(135deg, ${theme.accent}, ${theme.accent2})` }}
        >
          <ScanLine className="h-6 w-6" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-bold uppercase tracking-[0.22em]" style={{ color: theme.accent }}>
            Self check-in · เช็กอินด้วยตนเอง{theme.greeting ? ` · ${theme.greeting}` : ''}
          </p>
          <h1 className="truncate text-xl font-extrabold sm:text-3xl">{title}</h1>
        </div>
        <div className="rounded-2xl border px-4 py-2 text-right shadow-sm backdrop-blur-md" style={card}>
          <p className="text-3xl font-extrabold tabular-nums leading-none">{formatThai(new Date(now), { hour: '2-digit', minute: '2-digit' })}</p>
          <p className="mt-1 text-xs" style={{ color: theme.muted }}>
            {formatThai(new Date(now), { weekday: 'long', day: 'numeric', month: 'long' })}
          </p>
        </div>
      </header>

      <main className="relative z-10 grid min-h-0 flex-1 gap-4 overflow-y-auto px-4 pb-3 sm:px-8 landscape:lg:grid-cols-[minmax(0,1.3fr)_minmax(300px,0.85fr)] portrait:content-start portrait:gap-3">
        {/* กล้อง + คำแนะนำ + ผลสแกน */}
        <section className="relative flex min-h-[440px] flex-col items-center justify-center gap-5 overflow-hidden rounded-[2rem] border p-5 shadow-xl backdrop-blur-xl sm:p-8 portrait:min-h-0 portrait:gap-3 portrait:p-4" style={card}>
          <div className="relative w-[min(82vw,440px,50vh)] landscape:lg:w-[min(38vw,460px,50vh)] portrait:w-[min(84vw,40vh)]">
            <div
              className="relative aspect-square overflow-hidden rounded-[2rem] bg-slate-900 shadow-2xl transition-[box-shadow] duration-300"
              style={{ boxShadow: `0 0 0 6px ${ringColor}, 0 24px 60px -20px ${ringColor}99` }}
            >
              <video ref={videoRef} muted playsInline className={cn('h-full w-full object-cover', facing === 'user' && '-scale-x-100')} />
              {/* กรอบมุม + เส้นสแกน */}
              <div aria-hidden className="pointer-events-none absolute inset-[11%]">
                {['left-0 top-0 border-l-4 border-t-4 rounded-tl-2xl', 'right-0 top-0 border-r-4 border-t-4 rounded-tr-2xl', 'bottom-0 left-0 border-b-4 border-l-4 rounded-bl-2xl', 'bottom-0 right-0 border-b-4 border-r-4 rounded-br-2xl'].map((c) => (
                  <span key={c} className={cn('absolute h-12 w-12 border-white/95', c)} />
                ))}
                {state === 'idle' && !camError && (
                  <span
                    className="kiosk-scanline absolute inset-x-2 h-0.5 rounded-full"
                    style={{ background: `linear-gradient(90deg, transparent, ${theme.accent2}, transparent)`, boxShadow: `0 0 14px 2px ${theme.accent2}` }}
                  />
                )}
              </div>
              {camError && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-900/85 p-6 text-center text-white">
                  <QrCode className="h-12 w-12 opacity-70" />
                  <p className="text-base font-bold">{camError}</p>
                  <p className="text-xs text-white/70">อนุญาตการใช้กล้องในเบราว์เซอร์ แล้วเปิดตู้ใหม่อีกครั้ง</p>
                </div>
              )}
              {/* ผลสแกนทับบนกล้อง */}
              <div aria-live="assertive" className="pointer-events-none absolute inset-0">
                {result && ui && (
                  <div
                    className={cn(
                      'absolute inset-0 flex animate-pop-in flex-col items-center justify-center gap-2 p-6 text-center text-white',
                      ui.good ? 'bg-emerald-500/92' : 'bg-rose-500/92'
                    )}
                  >
                    {ui.good ? <CheckCircle2 className="h-20 w-20 drop-shadow" /> : <XCircle className="h-20 w-20 drop-shadow" />}
                    <p className="text-3xl font-extrabold leading-tight">{ui.title}</p>
                    {result.person ? (
                      <>
                        <p className="max-w-full truncate text-2xl font-bold">{result.person.name}</p>
                        <p className="text-sm font-semibold text-white/90">
                          {result.person.studentId ? <span className="font-mono">{result.person.studentId}</span> : null}
                          {result.person.studentId ? ' · ' : ''}
                          {ROLE_TH[result.person.role] ?? result.person.role}
                          {allEvents && result.person.formTitle ? ` · ${result.person.formTitle}` : ''}
                        </p>
                      </>
                    ) : (
                      <p className="text-sm text-white/95">{result.message}</p>
                    )}
                  </div>
                )}
                {state === 'busy' && (
                  <div className="absolute inset-x-0 bottom-4 mx-auto w-fit rounded-full bg-amber-400 px-4 py-1.5 text-sm font-bold text-amber-950 shadow-lg">กำลังตรวจสอบ…</div>
                )}
              </div>
            </div>
          </div>

          <div className="text-center">
            <p className="text-2xl font-extrabold sm:text-3xl portrait:text-xl">ยื่น QR หรือบาร์โค้ดบัตรนักศึกษาให้กล้อง</p>
            <p className="mt-1 text-sm" style={{ color: theme.muted }}>
              ถือบัตรนิ่ง ๆ ให้อยู่กลางกรอบ ห่างจากกล้องประมาณหนึ่งฝ่ามือ — บาร์โค้ดหันแนวนอนหรือแนวตั้งก็ได้ · บัตรนักศึกษาดิจิทัลให้เปิดด้านบาร์โค้ดและเพิ่มความสว่างจอ
            </p>
          </div>
          <ol className="grid w-full max-w-xl grid-cols-3 gap-2 text-center text-xs font-semibold sm:text-sm">
            {[
              { icon: Smartphone, t: 'เปิดแท็บ “บัตรเข้างาน”' },
              { icon: QrCode, t: 'ยื่น QR ให้กล้อง' },
              { icon: Volume2, t: 'ได้ยินเสียง = สำเร็จ' },
            ].map(({ icon: Icon, t }, i) => (
              <li key={t} className="flex flex-col items-center gap-1.5 rounded-2xl border bg-white/60 px-2 py-3 portrait:py-2" style={{ borderColor: theme.border }}>
                <span className="flex h-8 w-8 items-center justify-center rounded-full text-white" style={{ background: i === 1 ? theme.accent : theme.accent2 }}>
                  <Icon className="h-4 w-4" />
                </span>
                {t}
              </li>
            ))}
          </ol>
        </section>

        {/* ตัวนับ + รายการล่าสุด */}
        <aside className="flex min-h-0 flex-col gap-4 portrait:grid portrait:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] portrait:gap-3">
          <div className="rounded-[1.75rem] border p-5 shadow-lg backdrop-blur-xl portrait:p-4" style={card}>
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-sm font-bold" style={{ color: theme.muted }}>
                  เช็กอินแล้ว
                </p>
                <p className="mt-1 text-5xl font-extrabold tabular-nums leading-none portrait:text-4xl">
                  {checkedIn}
                  <span className="text-xl font-semibold" style={{ color: theme.muted }}>
                    {' '}
                    / {attending}
                  </span>
                </p>
              </div>
              <p className="text-2xl font-extrabold tabular-nums" style={{ color: theme.accent }}>
                {pct}%
              </p>
            </div>
            <div className="mt-4 h-3 overflow-hidden rounded-full bg-slate-900/[0.07]">
              <div
                className="h-full rounded-full transition-[width] duration-700"
                style={{ width: `${pct}%`, background: `linear-gradient(90deg, ${theme.accent}, ${theme.accent2})` }}
              />
            </div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col rounded-[1.75rem] border p-5 shadow-lg backdrop-blur-xl portrait:max-h-[22vh] portrait:p-4" style={card}>
            <h2 className="mb-3 flex items-center gap-2 text-sm font-bold">
              <History className="h-4 w-4" style={{ color: theme.accent }} />
              เช็กอินล่าสุด
            </h2>
            {summary?.recent.length ? (
              <ul className="min-h-0 flex-1 space-y-2 overflow-hidden">
                {summary.recent.slice(0, 9).map((r, i) => (
                  <li
                    key={`${r.appId}-${r.checkedInAt}`}
                    style={{ animationDelay: `${i * 40}ms`, borderColor: theme.border }}
                    className="flex animate-fade-up items-center gap-3 rounded-2xl border bg-white/70 px-3.5 py-2.5"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-500/12 text-emerald-600">
                      <CheckCircle2 className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-bold">{r.name || 'ผู้เข้าร่วม'}</p>
                      <p className="truncate text-xs" style={{ color: theme.muted }}>
                        {r.studentId ? `${r.studentId} · ` : ''}
                        {ROLE_TH[r.role] ?? r.role}
                        {allEvents && r.formTitle ? ` · ${r.formTitle}` : ''}
                      </p>
                    </div>
                    <span className="flex items-center gap-1 text-xs tabular-nums" style={{ color: theme.muted }}>
                      <Clock3 className="h-3 w-3" />
                      {hhmm(r.checkedInAt)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="flex flex-1 items-center justify-center text-sm" style={{ color: theme.muted }}>
                ยังไม่มีการเช็กอิน — เป็นคนแรกเลย!
              </p>
            )}
            <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed" style={{ color: theme.muted }}>
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              ชื่อและรหัสถูกปิดบังบางส่วนเพื่อคุ้มครองข้อมูลส่วนบุคคล (PDPA)
            </p>
          </div>
        </aside>
      </main>

      {/* แถบล่าง (เจ้าหน้าที่): สลับกล้อง + ธีม + กดค้างเพื่อออก */}
      <footer className="relative z-20 flex flex-wrap items-center justify-between gap-3 px-5 pb-4 sm:px-8">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))}
            className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold shadow-sm backdrop-blur-md hover:brightness-95"
            style={card}
          >
            <SwitchCamera className="h-3.5 w-3.5" style={{ color: theme.accent }} />
            สลับกล้อง
          </button>
          <ThemePicker choice={themeChoice} onChange={setThemeChoice} theme={theme} />
          {engineKind && (
            <span
              className={cn('rounded-full border px-2.5 py-1 text-[11px] font-semibold shadow-sm backdrop-blur-md', engineKind === 'jsqr' && 'text-rose-600')}
              style={card}
              title="ตัวอ่าน QR/บาร์โค้ดที่เครื่องนี้ใช้"
            >
              {engineKind === 'native' ? 'ตัวอ่าน: ในเบราว์เซอร์ · QR + บาร์โค้ด' : engineKind === 'wasm' ? 'ตัวอ่าน: ZXing · QR + บาร์โค้ด' : 'ตัวอ่าน: QR + บาร์โค้ดบัตรนักศึกษา'}
            </span>
          )}
        </div>
        <button
          type="button"
          onPointerDown={startHold}
          onPointerUp={cancelHold}
          onPointerLeave={cancelHold}
          onPointerCancel={cancelHold}
          onContextMenu={(e) => e.preventDefault()}
          className="relative inline-flex select-none items-center gap-1.5 overflow-hidden rounded-full border px-3 py-1.5 text-xs font-semibold shadow-sm backdrop-blur-md"
          style={card}
        >
          <span
            aria-hidden
            className="absolute inset-y-0 left-0 bg-rose-500/30"
            style={{ width: holding ? '100%' : '0%', transition: holding ? `width ${EXIT_HOLD_MS}ms linear` : 'none' }}
          />
          <LogOut className="relative h-3.5 w-3.5" />
          <span className="relative">กดค้างเพื่อออก (เจ้าหน้าที่)</span>
        </button>
      </footer>
      <style>{`
        @keyframes kiosk-scan { 0% { top: 4%; } 50% { top: 94%; } 100% { top: 4%; } }
        .kiosk-scanline { animation: kiosk-scan 2.6s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) { .kiosk-scanline { animation: none; top: 50%; } }
      `}</style>
    </div>
  );
}
