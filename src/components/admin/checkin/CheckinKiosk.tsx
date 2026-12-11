'use client';

/**
 * โหมดตู้เช็กอินด้วยตนเอง (Kiosk) — วางแท็บเล็ต/โน้ตบุ๊กไว้หน้างาน ให้ผู้เข้าร่วมยื่น QR บนบัตรเข้างาน
 * (หรือบาร์โค้ดบัตรนักศึกษา) ให้กล้องสแกนเอง แล้วขึ้นรายการเช็กอินแบบสด
 * - ผูกกับงาน/ฟอร์มที่เลือกเท่านั้น และไม่มีช่องพิมพ์รหัส (กันเช็กอินแทนคนอื่น)
 * - ชื่อ/รหัสที่ขึ้นจอถูกปิดบังตั้งแต่เซิร์ฟเวอร์ (mask) — เครื่องตู้ไม่ได้รับข้อมูลเต็ม (PDPA)
 * - ออกจากโหมดต้องกดค้าง 1.5 วินาที (กันผู้เข้าร่วมกดออกโดยไม่ตั้งใจ)
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { CheckCircle2, Clock3, History, LogOut, ScanLine, ShieldCheck, SwitchCamera, XCircle } from 'lucide-react';
import { adminFetchJson } from '@/lib/adminApiClient';
import { useRealtimeSignal } from '@/lib/useRealtimeSignal';
import { makeQrDecoder } from '@/lib/qrDecode';
import { beep } from '@/lib/beep';
import { formatThai } from '@/lib/datetime';
import { cn } from '@/lib/utils';
import type { KioskState } from './KioskScene';

const KioskScene = dynamic(() => import('./KioskScene'), { ssr: false });

type Kind = 'ok' | 'already' | 'pending' | 'void' | 'wrong_event' | 'multiple' | 'not_found';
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
            .filter((e) => e.eventKey === eventKey)
            .slice(0, 10)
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
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const loopRef = useRef<number | undefined>(undefined);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [camError, setCamError] = useState('');

  useEffect(() => {
    let stopped = false;
    const stop = () => {
      window.clearTimeout(loopRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCamError('เบราว์เซอร์นี้เปิดกล้องไม่ได้ (ต้องใช้ HTTPS)');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current!;
        video.srcObject = stream;
        video.setAttribute('playsinline', 'true');
        await video.play();
        setCamError('');
        const decode = await makeQrDecoder({ barcodes: true });
        const tick = async () => {
          if (!streamRef.current) return;
          try {
            if (!busyRef.current && video.readyState >= 2) {
              const text = await decode(video);
              if (text) await submit(text);
            }
          } catch {
            /* เฟรมเสีย ข้าม */
          }
          if (streamRef.current) loopRef.current = window.setTimeout(tick, 150);
        };
        void tick();
      } catch (e) {
        setCamError(e instanceof Error && e.name === 'NotAllowedError' ? 'ไม่ได้รับอนุญาตให้ใช้กล้อง' : 'เปิดกล้องไม่สำเร็จ');
      }
    })();
    return () => {
      stopped = true;
      stop();
    };
  }, [facing, submit]);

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

  const sceneState: KioskState = busy ? 'busy' : result ? (RESULT_UI[result.kind].good ? 'ok' : 'error') : 'idle';
  const attending = summary?.attending ?? 0;
  const checkedIn = summary?.checkedIn ?? 0;
  const pct = attending ? Math.min(100, Math.round((checkedIn / attending) * 100)) : 0;
  const ui = result ? RESULT_UI[result.kind] : null;

  return (
    <div className="fixed inset-0 z-[80] flex flex-col overflow-hidden bg-[radial-gradient(ellipse_at_top,#1e1b4b,#020617_70%)] text-white">
      {/* หัว: ชื่องาน + นาฬิกา + ตัวนับ */}
      <header className="relative z-10 flex flex-wrap items-center gap-4 px-5 py-4 sm:px-8">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/15">
          <ScanLine className="h-6 w-6 text-sky-300" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-300/80">Self check-in</p>
          <h1 className="truncate text-xl font-extrabold sm:text-2xl">{title}</h1>
        </div>
        <div className="text-right">
          <p className="text-3xl font-extrabold tabular-nums leading-none">{formatThai(new Date(now), { hour: '2-digit', minute: '2-digit' })}</p>
          <p className="mt-1 text-xs text-white/60">{formatThai(new Date(now), { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        </div>
      </header>

      <main className="relative grid min-h-0 flex-1 gap-4 px-4 pb-4 sm:px-8 lg:grid-cols-[minmax(0,1.35fr)_minmax(300px,0.8fr)]">
        {/* เวที 3 มิติ + กล้อง + ผลสแกน */}
        <section className="relative min-h-[420px] overflow-hidden rounded-[2rem] bg-white/[0.03] ring-1 ring-white/10">
          <KioskScene state={sceneState} className="absolute inset-0" />

          <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-4 p-5 sm:p-8">
            {/* หน้าต่างกล้อง */}
            <div
              className={cn(
                'relative aspect-square w-[min(58vw,260px)] overflow-hidden rounded-3xl bg-black/60 shadow-2xl ring-4 transition-colors duration-300',
                sceneState === 'ok' ? 'ring-emerald-400' : sceneState === 'error' ? 'ring-rose-400' : sceneState === 'busy' ? 'ring-amber-300' : 'ring-sky-400/70'
              )}
            >
              <video
                ref={videoRef}
                muted
                playsInline
                className={cn('h-full w-full object-cover', facing === 'user' && '-scale-x-100')}
              />
              <div aria-hidden className="pointer-events-none absolute inset-[12%] rounded-2xl border-2 border-white/70" />
              {camError && (
                <p className="absolute inset-0 flex items-center justify-center p-4 text-center text-sm font-semibold text-white/85">{camError}</p>
              )}
            </div>
            <p className="text-center text-lg font-extrabold drop-shadow sm:text-2xl">ยื่น QR บนบัตรเข้างานให้กล้อง</p>
            <p className="-mt-3 text-center text-xs text-white/65 sm:text-sm">เปิดบัตรในมือถือ (แท็บ “บัตรเข้างาน”) หรือบาร์โค้ดบัตรนักศึกษา</p>
          </div>

          {/* ผลสแกน */}
          <div aria-live="assertive" className="pointer-events-none absolute inset-x-4 top-4 flex justify-center sm:inset-x-8 sm:top-6">
            {result && ui && (
              <div
                className={cn(
                  'flex w-full max-w-xl animate-pop-in items-center gap-4 rounded-3xl px-5 py-4 shadow-2xl backdrop-blur-md',
                  ui.good ? 'bg-emerald-500/90' : 'bg-rose-500/90'
                )}
              >
                {ui.good ? <CheckCircle2 className="h-12 w-12 shrink-0" /> : <XCircle className="h-12 w-12 shrink-0" />}
                <div className="min-w-0">
                  <p className="text-2xl font-extrabold leading-tight">{ui.title}</p>
                  {result.person ? (
                    <p className="truncate text-lg font-bold text-white/95">
                      {result.person.name}
                      {result.person.studentId && <span className="ml-2 font-mono text-base opacity-85">{result.person.studentId}</span>}
                    </p>
                  ) : (
                    <p className="text-sm text-white/90">{result.message}</p>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* ตัวนับ + รายการล่าสุด */}
        <aside className="flex min-h-0 flex-col gap-4">
          <div className="rounded-[1.75rem] bg-white/[0.06] p-5 ring-1 ring-white/10">
            <div className="flex items-end justify-between">
              <p className="text-sm font-semibold text-white/70">เช็กอินแล้ว</p>
              <p className="text-4xl font-extrabold tabular-nums leading-none">
                {checkedIn}
                <span className="text-lg font-semibold text-white/50"> / {attending}</span>
              </p>
            </div>
            <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-white/10">
              <div className="h-full rounded-full bg-gradient-to-r from-sky-400 to-emerald-400 transition-[width] duration-700" style={{ width: `${pct}%` }} />
            </div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col rounded-[1.75rem] bg-white/[0.06] p-5 ring-1 ring-white/10">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-white/80">
              <History className="h-4 w-4" />
              เช็กอินล่าสุด
            </h2>
            {summary?.recent.length ? (
              <ul className="min-h-0 flex-1 space-y-2 overflow-hidden">
                {summary.recent.slice(0, 9).map((r, i) => (
                  <li
                    key={`${r.appId}-${r.checkedInAt}`}
                    style={{ animationDelay: `${i * 40}ms` }}
                    className="flex animate-fade-up items-center gap-3 rounded-2xl bg-white/[0.05] px-3.5 py-2.5"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-400/15 text-emerald-300">
                      <CheckCircle2 className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-bold">{r.name || 'ผู้เข้าร่วม'}</p>
                      <p className="truncate text-xs text-white/55">
                        {r.studentId ? `${r.studentId} · ` : ''}
                        {ROLE_TH[r.role] ?? r.role}
                      </p>
                    </div>
                    <span className="flex items-center gap-1 text-xs tabular-nums text-white/60">
                      <Clock3 className="h-3 w-3" />
                      {hhmm(r.checkedInAt)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="flex flex-1 items-center justify-center text-sm text-white/50">ยังไม่มีการเช็กอิน — เป็นคนแรกเลย!</p>
            )}
            <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-white/45">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              ชื่อและรหัสถูกปิดบังบางส่วนเพื่อคุ้มครองข้อมูลส่วนบุคคล (PDPA)
            </p>
          </div>
        </aside>
      </main>

      {/* แถบล่าง: สลับกล้อง + กดค้างเพื่อออก (สำหรับเจ้าหน้าที่) */}
      <footer className="relative z-10 flex items-center justify-between gap-3 px-5 pb-4 sm:px-8">
        <button
          type="button"
          onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))}
          className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold text-white/75 ring-1 ring-white/15 hover:bg-white/15"
        >
          <SwitchCamera className="h-3.5 w-3.5" />
          สลับกล้อง
        </button>
        <button
          type="button"
          onPointerDown={startHold}
          onPointerUp={cancelHold}
          onPointerLeave={cancelHold}
          onPointerCancel={cancelHold}
          onContextMenu={(e) => e.preventDefault()}
          className="relative inline-flex select-none items-center gap-1.5 overflow-hidden rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold text-white/75 ring-1 ring-white/15"
        >
          <span
            aria-hidden
            className="absolute inset-y-0 left-0 bg-rose-500/50"
            style={{ width: holding ? '100%' : '0%', transition: holding ? `width ${EXIT_HOLD_MS}ms linear` : 'none' }}
          />
          <LogOut className="relative h-3.5 w-3.5" />
          <span className="relative">กดค้างเพื่อออก (เจ้าหน้าที่)</span>
        </button>
      </footer>
    </div>
  );
}
