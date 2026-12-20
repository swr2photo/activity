'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Clock3,
  History,
  Keyboard,
  Maximize2,
  MonitorSmartphone,
  Minimize2,
  Printer,
  RefreshCw,
  ScanLine,
  SwitchCamera,
  Undo2,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import { adminFetchJson } from '@/lib/adminApiClient';
import { createScanEngine, scanVideoConstraints, startScanLoop, type ScanEngine } from '@/lib/scan/scanEngine';
import { formatThai } from '@/lib/datetime';
import { formatCsNo } from '@/lib/signupBuddy';
import { openBarcodeRosterPrint } from '@/lib/printBarcodeRoster';
import { enqueueSnackbar } from '@/lib/toast';
import { useRealtimeSignal } from '@/lib/useRealtimeSignal';
import { cn } from '@/lib/utils';
import { PageHeader } from './shared/PageHeader';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import dynamic from 'next/dynamic';

// ตู้เช็กอินด้วยตนเอง (มีฉาก 3 มิติ) — โหลดเมื่อเปิดใช้เท่านั้น
const CheckinKiosk = dynamic(() => import('./checkin/CheckinKiosk'), { ssr: false });

// ───────── types (ตรงกับ /api/admin/checkin) ─────────
type Kind = 'ok' | 'already' | 'pending' | 'void' | 'wrong_event' | 'multiple' | 'special' | 'not_found';
type Person = {
  appId: number;
  name: string;
  studentId: string | null;
  role: string;
  formId: string;
  formTitle: string;
  status: string;
};
type ScanResult = { kind: Kind; message: string; person?: Person; checkedInAt?: string | null };
type EventOption = {
  formId: string;
  title: string;
  eventKey: string | null;
  role: string;
  isOpen: boolean;
  eventStartsAt: string | null;
  attending: number;
  checkedIn: number;
};
type Summary = {
  events: EventOption[];
  attending: number;
  checkedIn: number;
  recent: Array<Person & { checkedInAt: string }>;
};
type RosterEntry = {
  appId: number;
  formId: string;
  formTitle: string;
  eventKey: string | null;
  role: string;
  studentId: string | null;
  name: string;
  nickname: string | null;
  csNo: number | null;
  status: string;
  checkedInAt: string | null;
  scanCode: string;
};
type LogEntry = ScanResult & { id: number; code: string; at: number };


const SCOPE_KEY = 'admin:checkin:scope';

/** ชื่องานสำหรับจอตู้: ส่วนต้นที่ทุกฟอร์มของงานใช้ร่วมกัน (เช่น "รับน้อง ปี 69 (น้อง)" + "(พี่)" → "รับน้อง ปี 69") */
function eventDisplayTitle(titles: string[], eventKey: string): string {
  if (!titles.length) return `งาน ${eventKey}`;
  if (titles.length === 1) return titles[0];
  let prefix = titles[0];
  for (const t of titles.slice(1)) {
    let i = 0;
    while (i < prefix.length && i < t.length && prefix[i] === t[i]) i++;
    prefix = prefix.slice(0, i);
  }
  prefix = prefix.replace(/[\s([{–—:·|/-]+$/u, '').trim();
  return prefix.length >= 4 ? prefix : titles[0];
}
const SOUND_KEY = 'admin:checkin:sound';
const SAME_CODE_COOLDOWN_MS = 3000;

const TONE: Record<Kind, { cls: string; icon: React.ElementType; title: string }> = {
  ok: { cls: 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300', icon: CheckCircle2, title: 'เช็กอินสำเร็จ' },
  already: { cls: 'border-amber-500 bg-amber-500/10 text-amber-700 dark:text-amber-300', icon: History, title: 'เช็กอินไปแล้ว' },
  pending: { cls: 'border-amber-500 bg-amber-500/10 text-amber-700 dark:text-amber-300', icon: Clock3, title: 'รอการอนุมัติ' },
  void: { cls: 'border-rose-500 bg-rose-500/10 text-rose-700 dark:text-rose-300', icon: XCircle, title: 'เข้างานไม่ได้' },
  wrong_event: { cls: 'border-rose-500 bg-rose-500/10 text-rose-700 dark:text-rose-300', icon: AlertTriangle, title: 'ผิดงาน' },
  multiple: { cls: 'border-amber-500 bg-amber-500/10 text-amber-700 dark:text-amber-300', icon: AlertTriangle, title: 'สมัครหลายงาน' },
  special: { cls: 'border-primary bg-primary/10 text-primary ', icon: CheckCircle2, title: 'บัตรพิเศษ — ผ่านได้' },
  not_found: { cls: 'border-rose-500 bg-rose-500/10 text-rose-700 dark:text-rose-300', icon: XCircle, title: 'ไม่พบข้อมูล' },
};

const errMsg = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

function fetchSummary(formId: string | null, eventKey: string | null) {
  const qs = new URLSearchParams();
  if (formId) qs.set('formId', formId);
  if (eventKey) qs.set('eventKey', eventKey);
  return adminFetchJson<Summary>(`/api/admin/checkin?${qs}`);
}

const timeOf =(iso?: string | null) => (iso ? formatThai(new Date(iso), { timeStyle: 'short' }) : '');

// เสียงสั้น ๆ ผ่าน WebAudio (ไม่ต้องมีไฟล์เสียง)
let audioCtx: AudioContext | null = null;
function beep(ok: boolean) {
  try {
    const W = window as typeof window & { webkitAudioContext?: typeof AudioContext };
    audioCtx ??= new (window.AudioContext || W.webkitAudioContext!)();
    const ctx = audioCtx;
    const play = (freq: number, start: number, dur: number) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + start);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + start + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + start);
      o.stop(ctx.currentTime + start + dur + 0.02);
    };
    if (ok) play(1320, 0, 0.12);
    else {
      play(330, 0, 0.14);
      play(260, 0.18, 0.2);
    }
  } catch {
    /* ไม่มีเสียงก็ไม่เป็นไร */
  }
}

export default function CheckinScannerPanel() {
  // ── ขอบเขตงาน ──
  const [scope, setScope] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    try {
      return localStorage.getItem(SCOPE_KEY) || '';
    } catch {
      return '';
    }
  });
  const formId = scope.startsWith('form:') ? scope.slice(5) : null;
  const eventKey = scope.startsWith('event:') ? scope.slice(6) : null;

  const [summary, setSummary] = useState<Summary | null>(null);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(false);
  const [printingRoster, setPrintingRoster] = useState(false);

  const loadSummary = useCallback(
    () =>
      fetchSummary(formId, eventKey).then(
        (data) => {
          setSummary(data);
          setLoadError('');
        },
        (e) => setLoadError(errMsg(e, 'โหลดข้อมูลไม่สำเร็จ'))
      ),
    [formId, eventKey]
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    await loadSummary();
    setLoading(false);
  }, [loadSummary]);

  useEffect(() => {
    let cancelled = false;
    fetchSummary(formId, eventKey).then(
      (data) => {
        if (cancelled) return;
        setSummary(data);
        setLoadError('');
      },
      (e) => !cancelled && setLoadError(errMsg(e, 'โหลดข้อมูลไม่สำเร็จ'))
    );
    return () => {
      cancelled = true;
    };
  }, [formId, eventKey]);
  useEffect(() => {
    try {
      localStorage.setItem(SCOPE_KEY, scope);
    } catch {
      /* โหมดส่วนตัว */
    }
  }, [scope]);

  // อัปเดตตัวเลขเมื่อทีมงานเครื่องอื่นสแกน
  const channels = useMemo(
    () =>
      formId
        ? [`signup-form-${formId}`]
        : (summary?.events ?? [])
            .filter((e) => !eventKey || e.eventKey === eventKey)
            .slice(0, 10)
            .map((e) => `signup-form-${e.formId}`),
    [eventKey, formId, summary?.events]
  );
  useRealtimeSignal(channels, () => void loadSummary(), { minGapMs: 2000, fallbackMs: 30_000 });

  const eventGroups = useMemo(() => {
    const keys = new Map<string, number>();
    (summary?.events ?? []).forEach((e) => e.eventKey && keys.set(e.eventKey, (keys.get(e.eventKey) ?? 0) + 1));
    return Array.from(keys.entries()).filter(([, n]) => n > 1).map(([k]) => k);
  }, [summary?.events]);

  // ── เสียง ──
  const [sound, setSound] = useState(() => {
    if (typeof window === 'undefined') return true;
    try {
      return localStorage.getItem(SOUND_KEY) !== '0';
    } catch {
      return true;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(SOUND_KEY, sound ? '1' : '0');
    } catch {
      /* โหมดส่วนตัว */
    }
  }, [sound]);

  // ── สแกน ──
  const [result, setResult] = useState<(ScanResult & { code: string }) | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const lastCodeRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const resultTimer = useRef<number | undefined>(undefined);
  const scopeRef = useRef({ formId, eventKey });
  const soundRef = useRef(sound);
  useEffect(() => {
    scopeRef.current = { formId, eventKey };
  }, [formId, eventKey]);
  useEffect(() => {
    soundRef.current = sound;
  }, [sound]);

  const submit = useCallback(
    async (rawCode: string, force = false) => {
      const code = rawCode.trim();
      if (!code || busyRef.current) return;
      const now = Date.now();
      if (!force && lastCodeRef.current.code === code && now - lastCodeRef.current.at < SAME_CODE_COOLDOWN_MS) return;
      lastCodeRef.current = { code, at: now };
      busyRef.current = true;
      setBusy(true);
      try {
        const r = await adminFetchJson<ScanResult>('/api/admin/checkin', {
          method: 'POST',
          body: JSON.stringify({ code, force, ...scopeRef.current }),
        });
        setResult({ ...r, code });
        setLog((prev) => [{ ...r, code, id: now, at: now }, ...prev].slice(0, 30));
        if (soundRef.current) beep(r.kind === 'ok' || r.kind === 'special');
        if ('vibrate' in navigator) navigator.vibrate?.(r.kind === 'ok' ? 80 : [60, 60, 120]);
        window.clearTimeout(resultTimer.current);
        if (r.kind === 'ok') {
          resultTimer.current = window.setTimeout(() => setResult(null), 4000);
          void loadSummary();
        }
      } catch (e) {
        const r: ScanResult = { kind: 'not_found', message: errMsg(e, 'เชื่อมต่อไม่สำเร็จ') };
        setResult({ ...r, code });
        if (soundRef.current) beep(false);
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [loadSummary]
  );

  const undo = useCallback(
    async (appId: number) => {
      try {
        await adminFetchJson('/api/admin/checkin', { method: 'DELETE', body: JSON.stringify({ appId }) });
        setResult((r) => (r?.person?.appId === appId ? null : r));
        lastCodeRef.current = { code: '', at: 0 };
        void loadSummary();
      } catch (e) {
        setLoadError(errMsg(e, 'ยกเลิกไม่สำเร็จ'));
      }
    },
    [loadSummary]
  );

  // ── กล้อง ──
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const loopStopRef = useRef<(() => void) | null>(null);
  const scanEngineRef = useRef<ScanEngine | null>(null);
  const submitRef = useRef(submit);
  useEffect(() => {
    submitRef.current = submit;
  }, [submit]);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState<string>('');
  const [engine, setEngine] = useState<ScanEngine['kind'] | ''>('');

  const stopCamera = useCallback(() => {
    loopStopRef.current?.();
    loopStopRef.current = null;
    scanEngineRef.current?.dispose();
    scanEngineRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOn(false);
  }, []);

  const startCamera = useCallback(
    async (preferredId?: string) => {
      setCameraError('');
      stopCamera();
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('เบราว์เซอร์นี้เปิดกล้องไม่ได้ (ต้องใช้ HTTPS) — ใช้ช่องพิมพ์รหัสด้านล่างแทน');
        return;
      }
      try {
        const [stream, scanEngine] = await Promise.all([
          navigator.mediaDevices.getUserMedia({
            audio: false,
            video: scanVideoConstraints(preferredId ? { deviceId: preferredId } : { facing: 'environment' }),
          }),
          createScanEngine({ barcodes: true }),
        ]);
        scanEngineRef.current = scanEngine;
        streamRef.current = stream;
        const video = videoRef.current!;
        video.srcObject = stream;
        video.setAttribute('playsinline', 'true');
        await video.play();
        setCameraOn(true);

        const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
        setDevices(list);
        setDeviceId(stream.getVideoTracks()[0]?.getSettings().deviceId || preferredId || '');

        // ตัวอ่านกลาง: BarcodeDetector → ZXing WASM ใน Worker (อ่านบาร์โค้ดบัตรนักศึกษาได้ทุกเครื่อง) → jsQR
        setEngine(scanEngine.kind);
        loopStopRef.current = startScanLoop(video, scanEngine, (text) => submitRef.current(text), {
          isPaused: () => busyRef.current,
          intervalMs: 90,
        });
      } catch (e) {
        stopCamera();
        const name = e instanceof Error ? e.name : '';
        setCameraError(
          name === 'NotAllowedError'
            ? 'ไม่ได้รับอนุญาตให้ใช้กล้อง — กดอนุญาตที่แถบที่อยู่ของเบราว์เซอร์แล้วลองใหม่'
            : name === 'NotFoundError'
              ? 'ไม่พบกล้องในอุปกรณ์นี้ — ใช้ช่องพิมพ์รหัส หรือเครื่องสแกนบาร์โค้ดแทน'
              : `เปิดกล้องไม่สำเร็จ: ${errMsg(e, name || 'unknown')}`
        );
      }
    },
    [stopCamera]
  );

  useEffect(() => stopCamera, [stopCamera]);

  const switchCamera = () => {
    if (devices.length < 2) return;
    const idx = devices.findIndex((d) => d.deviceId === deviceId);
    void startCamera(devices[(idx + 1) % devices.length].deviceId);
  };

  // ── เต็มจอ ──
  const rootRef = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    const on = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void rootRef.current?.requestFullscreen?.().catch(() => {});
  };

  // ── โหมดตู้เช็กอินด้วยตนเอง ──
  const [kiosk, setKiosk] = useState(false);
  const kioskTitle = formId
    ? (summary?.events.find((e) => e.formId === formId)?.title ?? 'เช็กอินเข้างาน')
    : eventKey
      ? eventDisplayTitle((summary?.events ?? []).filter((e) => e.eventKey === eventKey).map((e) => e.title), eventKey)
      : 'เช็กอินเข้างาน · ทุกงาน';
  const openKiosk = () => {
    stopCamera();
    setResult(null);
    void document.documentElement.requestFullscreen?.().catch(() => undefined);
    setKiosk(true);
  };
  const closeKiosk = () => {
    setKiosk(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    void loadSummary();
  };

  // ── พิมพ์ใบรายชื่อพร้อมบาร์โค้ดเช็กอิน ──
  const printBarcodeRoster = async () => {
    setPrintingRoster(true);
    try {
      const qs = new URLSearchParams({ list: '1' });
      if (formId) qs.set('formId', formId);
      if (eventKey) qs.set('eventKey', eventKey);
      const res = await adminFetchJson<{ roster: RosterEntry[] }>(`/api/admin/checkin?${qs}`);
      const list = res.roster ?? [];
      if (!list.length) {
        enqueueSnackbar('ยังไม่มีรายชื่อผู้เข้าร่วมในขอบเขตที่เลือก', { variant: 'warning' });
        return;
      }
      const multiForm = new Set(list.map((r) => r.formId)).size > 1;
      const hasCs = list.some((r) => r.csNo != null);
      openBarcodeRosterPrint(
        list.map((r) => ({
          badge: hasCs ? formatCsNo(r.csNo) || r.role : multiForm ? r.role : null,
          studentId: r.studentId,
          name: r.name,
          nickname: r.nickname,
          meta: multiForm ? r.formTitle : r.role,
          scanCode: r.scanCode,
          barcodeLabel: r.studentId || 'เช็กอิน',
          checkedInAt: r.checkedInAt,
          note: r.status === 'submitted' ? 'รออนุมัติ' : null,
        })),
        {
          title: `ใบรายชื่อบาร์โค้ดเช็กอิน — ${kioskTitle}`,
          subtitle: scope ? undefined : 'รวมทุกฟอร์มที่เปิดใช้งาน',
          badgeHeader: hasCs ? 'คิว/บทบาท' : 'บทบาท',
        }
      );
    } catch (e) {
      enqueueSnackbar(errMsg(e, 'โหลดใบรายชื่อไม่สำเร็จ'), { variant: 'error' });
    } finally {
      setPrintingRoster(false);
    }
  };

  // ── พิมพ์/เครื่องสแกนแบบคีย์บอร์ด ──
  const [manual, setManual] = useState('');
  const onManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const v = manual;
    setManual('');
    lastCodeRef.current = { code: '', at: 0 };
    void submit(v);
  };

  const attending = summary?.attending ?? 0;
  const checkedIn = summary?.checkedIn ?? 0;
  const pct = attending ? Math.min(100, Math.round((checkedIn / attending) * 100)) : 0;
  const tone = result ? TONE[result.kind] : null;

  if (kiosk) {
    return <CheckinKiosk title={kioskTitle} formId={formId} eventKey={eventKey} sound={sound} onExit={closeKiosk} />;
  }

  return (
    <div ref={rootRef} className={cn('space-y-5 w-full min-w-0', fullscreen && 'overflow-y-auto bg-background p-4')}>
      {!fullscreen && (
        <PageHeader
          title="สแกนเช็กอินเข้างาน"
          subtitle="สแกน QR บนบัตรเข้างาน บาร์โค้ด หรือพิมพ์รหัสนักศึกษา — ระบบเช็กอินให้ทันที"
          icon={<ScanLine className="h-6 w-6" />}
          actions={
            <Button variant="outline" onClick={() => void refresh()} disabled={loading}>
              <RefreshCw className={cn('mr-2 h-4 w-4', loading && 'animate-spin')} /> รีเฟรช
            </Button>
          }
        />
      )}

      {/* เลือกงาน + สถิติ */}
      <Card>
        <CardContent className="grid gap-4 p-4 sm:p-5 md:grid-cols-[1fr_auto] md:items-center">
          <div className="space-y-1.5 min-w-0">
            <label htmlFor="checkin-scope" className="text-sm font-semibold">
              งานที่กำลังเช็กอิน
            </label>
            <select
              id="checkin-scope"
              value={scope}
              onChange={(e) => {
                setScope(e.target.value);
                setResult(null);
              }}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="">ทุกงาน (สแกนบัตรได้ทุกงาน)</option>
              {eventGroups.length > 0 && (
                <optgroup label="ทั้งงาน (รวมทุกฟอร์มของงานเดียวกัน)">
                  {eventGroups.map((k) => (
                    <option key={k} value={`event:${k}`}>
                      งาน: {k}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="ฟอร์มสมัคร">
                {(summary?.events ?? []).map((e) => (
                  <option key={e.formId} value={`form:${e.formId}`}>
                    {e.title} · {e.role} ({e.checkedIn}/{e.attending})
                  </option>
                ))}
              </optgroup>
            </select>
            <p className="text-xs text-muted-foreground">
              เลือกงานไว้จะช่วยกันสแกนบัตรผิดงาน และใช้รหัสนักศึกษาเช็กอินได้แม้ไม่มีบัตร
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button onClick={openKiosk} className="motion-trigger">
                <MonitorSmartphone className="mi mi-pop mr-2 h-4 w-4" />
                เปิดตู้เช็กอินด้วยตนเอง
              </Button>
              <Button
                variant="outline"
                onClick={() => void printBarcodeRoster()}
                disabled={printingRoster || attending === 0}
                className="motion-trigger"
              >
                <Printer className="mr-2 h-4 w-4" />
                {printingRoster ? 'กำลังเตรียมใบรายชื่อ…' : 'พิมพ์ใบรายชื่อบาร์โค้ด'}
              </Button>
              <span className="text-[11px] text-muted-foreground">
                {scope
                  ? 'จอเต็ม ให้ผู้เข้าร่วมสแกนบัตรเอง · หรือพิมพ์ใบรายชื่อพร้อมบาร์โค้ดให้แอดมินยิงสแกนเช็กอินได้ทันที'
                  : 'ตู้เดียวรับได้ทุกงาน · หรือพิมพ์ใบรายชื่อพร้อมบาร์โค้ดเช็กอินทุกคน'}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-4 md:min-w-[220px]">
            <div className="flex-1">
              <p className="text-3xl font-extrabold tabular-nums leading-none">
                {checkedIn}
                <span className="text-base font-semibold text-muted-foreground"> / {attending}</span>
              </p>
              <p className="mt-1 text-xs text-muted-foreground">เช็กอินแล้ว / ผู้เข้าร่วมทั้งหมด</p>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-emerald-500 transition-[width] duration-500" style={{ width: `${pct}%` }} />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {loadError && (
        <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-700 dark:text-rose-300">
          {loadError}
        </p>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        {/* กล้อง + ผลลัพธ์ */}
        <div className="space-y-4 min-w-0">
          <Card className="overflow-hidden">
            <div className="relative aspect-[4/3] w-full bg-black">
              <video ref={videoRef} muted playsInline className={cn('h-full w-full object-cover', !cameraOn && 'hidden')} />
              {cameraOn ? (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div
                    className={cn(
                      'h-[62%] aspect-square rounded-3xl border-4 transition-colors',
                      busy ? 'border-primary' : tone ? (result?.kind === 'ok' ? 'border-emerald-400' : 'border-rose-400') : 'border-white/80'
                    )}
                  />
                  <span className="absolute bottom-3 left-3 rounded-full bg-black/60 px-2.5 py-1 text-[11px] text-white">
                    {busy ? 'กำลังตรวจสอบ…' : 'วางบัตรให้อยู่ในกรอบ'}
                    {engine === 'jsqr' && ' · บาร์โค้ดอ่านได้เฉพาะบัตรนักศึกษา (Code 128)'}
                  </span>
                </div>
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-white">
                  <Camera className="h-10 w-10 opacity-70" />
                  <p className="text-sm opacity-80">{cameraError || 'กดเปิดกล้องเพื่อเริ่มสแกน'}</p>
                </div>
              )}
            </div>
            <CardContent className="flex flex-wrap items-center gap-2 p-3">
              {cameraOn ? (
                <Button variant="outline" onClick={stopCamera}>
                  <CameraOff className="mr-2 h-4 w-4" /> ปิดกล้อง
                </Button>
              ) : (
                <Button onClick={() => void startCamera(deviceId || undefined)}>
                  <Camera className="mr-2 h-4 w-4" /> เปิดกล้องสแกน
                </Button>
              )}
              {cameraOn && devices.length > 1 && (
                <Button variant="outline" onClick={switchCamera}>
                  <SwitchCamera className="mr-2 h-4 w-4" /> สลับกล้อง
                </Button>
              )}
              <div className="ml-auto flex gap-1">
                <Button variant="ghost" size="icon" onClick={() => setSound((s) => !s)} aria-label={sound ? 'ปิดเสียง' : 'เปิดเสียง'}>
                  {sound ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                </Button>
                <Button variant="ghost" size="icon" onClick={toggleFullscreen} aria-label="เต็มจอ">
                  {fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* ผลการสแกนล่าสุด */}
          <div aria-live="assertive">
            {result && tone ? (
              <div className={cn('rounded-2xl border-2 p-4 animate-section', tone.cls)}>
                <div className="flex items-start gap-3">
                  <tone.icon className="h-9 w-9 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-lg font-extrabold leading-tight">{tone.title}</p>
                    <p className="text-sm opacity-90">
                      {result.message}
                      {result.kind === 'already' && result.checkedInAt && ` เมื่อ ${timeOf(result.checkedInAt)}`}
                    </p>
                    {result.person && (
                      <div className="mt-2 text-foreground">
                        <p className="truncate text-xl font-bold">{result.person.name}</p>
                        <p className="text-sm text-muted-foreground">
                          {result.person.studentId ? `${result.person.studentId} · ` : ''}
                          {result.person.role} · {result.person.formTitle}
                        </p>
                      </div>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2">
                      {result.kind === 'pending' && (
                        <Button size="sm" disabled={busy} onClick={() => void submit(result.code, true)}>
                          เช็กอินต่อ (ข้ามการอนุมัติ)
                        </Button>
                      )}
                      {(result.kind === 'ok' || result.kind === 'already') && result.person && (
                        <Button size="sm" variant="outline" onClick={() => void undo(result.person!.appId)}>
                          <Undo2 className="mr-1.5 h-4 w-4" /> ยกเลิกเช็กอิน
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => setResult(null)}>
                        ปิด
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
                ผลการสแกนจะแสดงที่นี่
              </div>
            )}
          </div>

          {/* พิมพ์เอง / เครื่องสแกนบาร์โค้ด USB */}
          <form onSubmit={onManualSubmit} className="flex gap-2">
            <div className="relative flex-1">
              <Keyboard className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={manual}
                onChange={(e) => setManual(e.target.value)}
                placeholder="พิมพ์รหัสนักศึกษา หรือวางลิงก์บัตร / ใช้เครื่องสแกน"
                className="pl-8"
                inputMode="text"
                autoComplete="off"
                enterKeyHint="go"
              />
            </div>
            <Button type="submit" disabled={busy || !manual.trim()}>
              เช็กอิน
            </Button>
          </form>
        </div>

        {/* รายการล่าสุด */}
        <div className="space-y-4 min-w-0">
          <Card>
            <CardContent className="p-4">
              <h3 className="mb-3 flex items-center justify-between text-sm font-bold">
                เช็กอินล่าสุด
                <Badge variant="secondary">{summary?.recent.length ?? 0}</Badge>
              </h3>
              {summary?.recent.length ? (
                <ul className="divide-y divide-border">
                  {summary.recent.map((r) => (
                    <li key={r.appId} className="flex items-center gap-3 py-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{r.name}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {r.studentId ?? '—'} · {r.formTitle}
                        </p>
                      </div>
                      <span className="text-xs tabular-nums text-muted-foreground">{timeOf(r.checkedInAt)}</span>
                      <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => void undo(r.appId)} aria-label="ยกเลิกเช็กอิน">
                        <Undo2 className="h-3.5 w-3.5" />
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="py-6 text-center text-sm text-muted-foreground">ยังไม่มีการเช็กอิน</p>
              )}
            </CardContent>
          </Card>

          {log.length > 0 && (
            <Card>
              <CardContent className="p-4">
                <h3 className="mb-3 text-sm font-bold">ประวัติการสแกนในเครื่องนี้</h3>
                <ul className="space-y-1.5">
                  {log.map((l) => {
                    const t = TONE[l.kind];
                    return (
                      <li key={l.id} className="flex items-center gap-2 text-xs">
                        <t.icon className={cn('h-3.5 w-3.5 shrink-0', t.cls.split(' ').filter((c) => c.startsWith('text-')).join(' '))} />
                        <span className="min-w-0 flex-1 truncate">
                          <span className="font-semibold">{l.person?.name ?? l.code.slice(0, 40)}</span>
                          <span className="text-muted-foreground"> — {t.title}</span>
                        </span>
                        <span className="tabular-nums text-muted-foreground">
                          {formatThai(new Date(l.at), { timeStyle: 'medium' })}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
