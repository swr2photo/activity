'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, ImageUp, Loader2, ScanLine, ShieldAlert, XCircle } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { auth } from '@/lib/firebase';
import { extractCardToken } from '@/lib/buddyScanCore';
import { decodeQrFromFile, makeQrDecoder } from '@/lib/qrDecode';
import { cn } from '@/lib/utils';

type Result =
  | { kind: 'success'; already: boolean; revealed: boolean; checkedIn: boolean }
  | { kind: 'wrong'; message: string; remaining: number | null }
  | { kind: 'locked'; message: string; retryText: string | null }
  | { kind: 'error'; message: string };

/**
 * หน้าต่างสแกนบัตรพี่: เปิดกล้องหลัง อ่าน QR บนบัตรเข้างานของพี่ แล้วส่งให้ระบบตรวจคู่
 * มีทางสำรอง "ถ่ายรูป QR" สำหรับเบราว์เซอร์ที่เปิดกล้องสดไม่ได้ (เช่น เบราว์เซอร์ในแอป)
 */
export default function BuddyScanDialog({
  open,
  onOpenChange,
  seniorLabel,
  onFound,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  seniorLabel: string;
  onFound: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const loopRef = useRef(0);
  const busyRef = useRef(false);
  const lastBadRef = useRef<{ text: string; at: number } | null>(null);
  const [camState, setCamState] = useState<'idle' | 'starting' | 'on' | 'error'>('idle');
  const [camError, setCamError] = useState('');
  const [hint, setHint] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  const stop = useCallback(() => {
    window.clearTimeout(loopRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const submit = useCallback(
    async (text: string) => {
      if (busyRef.current) return;
      if (!extractCardToken(text)) {
        // QR อื่น (ไม่ใช่บัตรเข้างาน) — เตือนครั้งเดียวต่อโค้ด ไม่ส่งไปเซิร์ฟเวอร์ (ไม่นับเป็นสแกนผิด)
        const last = lastBadRef.current;
        if (!last || last.text !== text || Date.now() - last.at > 4000) {
          lastBadRef.current = { text, at: Date.now() };
          setHint(`นี่ไม่ใช่ QR บนบัตรเข้างาน — เล็ง QR บนบัตรของ${seniorLabel}`);
        }
        return;
      }
      busyRef.current = true;
      setSubmitting(true);
      setHint('');
      try {
        const token = await auth.currentUser?.getIdToken();
        const res = await fetch('/api/buddy/scan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify({ text }),
        });
        const j = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          code?: string;
          remaining?: number | null;
          retryAt?: string | null;
          already?: boolean;
          revealed?: boolean;
          checkedIn?: boolean;
        };
        stop();
        if (res.ok && j.ok) {
          setResult({ kind: 'success', already: Boolean(j.already), revealed: Boolean(j.revealed), checkedIn: Boolean(j.checkedIn) });
          navigator.vibrate?.([30, 40, 60]);
          onFound();
        } else if (j.code === 'WRONG') {
          setResult({ kind: 'wrong', message: j.error || 'ยังไม่ใช่พี่ของคุณ', remaining: j.remaining ?? null });
          navigator.vibrate?.(200);
        } else if (j.code === 'LOCKED') {
          const min = j.retryAt ? Math.max(1, Math.ceil((Date.parse(j.retryAt) - Date.now()) / 60_000)) : null;
          setResult({ kind: 'locked', message: j.error || 'พักการสแกนชั่วคราว', retryText: min ? `ลองใหม่ได้ในอีกประมาณ ${min} นาที` : null });
        } else {
          setResult({ kind: 'error', message: j.error || 'สแกนไม่สำเร็จ กรุณาลองใหม่' });
        }
      } catch {
        stop();
        setResult({ kind: 'error', message: 'เชื่อมต่อไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่' });
      } finally {
        busyRef.current = false;
        setSubmitting(false);
      }
    },
    [onFound, seniorLabel, stop]
  );

  const start = useCallback(async () => {
    stop();
    setResult(null);
    setHint('');
    setCamError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamState('error');
      setCamError('เบราว์เซอร์นี้เปิดกล้องสดไม่ได้ — ใช้ปุ่ม “ถ่ายรูป QR” ด้านล่างแทน');
      return;
    }
    setCamState('starting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      streamRef.current = stream;
      const video = videoRef.current!;
      video.srcObject = stream;
      video.setAttribute('playsinline', 'true');
      await video.play();
      setCamState('on');
      const decode = await makeQrDecoder();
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
        if (streamRef.current) loopRef.current = window.setTimeout(tick, 160);
      };
      void tick();
    } catch (e) {
      stop();
      setCamState('error');
      const name = e instanceof Error ? e.name : '';
      setCamError(
        name === 'NotAllowedError'
          ? 'ไม่ได้รับอนุญาตให้ใช้กล้อง — กดอนุญาตกล้องในเบราว์เซอร์ หรือใช้ปุ่ม “ถ่ายรูป QR”'
          : 'เปิดกล้องไม่สำเร็จ — ใช้ปุ่ม “ถ่ายรูป QR” ด้านล่างแทน'
      );
    }
  }, [stop, submit]);

  // เปิดหน้าต่าง → เปิดกล้องทันที / ปิด → ปิดกล้อง
  useEffect(() => {
    if (!open) {
      stop();
      return;
    }
    const id = window.setTimeout(() => void start(), 60);
    return () => {
      window.clearTimeout(id);
      stop();
    };
  }, [open, start, stop]);

  const onPhoto = async (file: File | undefined) => {
    if (!file) return;
    stop();
    setHint('');
    try {
      const text = await decodeQrFromFile(file);
      if (text) await submit(text);
      else setResult({ kind: 'error', message: 'อ่าน QR จากรูปไม่ได้ — ถ่ายให้ QR อยู่กลางภาพและชัดขึ้น' });
    } catch {
      setResult({ kind: 'error', message: 'เปิดรูปไม่สำเร็จ กรุณาลองใหม่' });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md overflow-hidden p-0">
        <div className="p-5 pb-3">
          <DialogTitle className="flex items-center gap-2 text-lg font-extrabold">
            <ScanLine className="h-5 w-5 text-primary" />
            สแกนบัตรของ{seniorLabel}
          </DialogTitle>
          <DialogDescription className="mt-1 text-sm">
            เล็งกล้องไปที่ QR บนบัตรเข้างานของ{seniorLabel}ที่คุณคิดว่าใช่ ระบบจะตรวจให้ทันที
          </DialogDescription>
        </div>

        {result ? (
          <ResultView result={result} seniorLabel={seniorLabel} />
        ) : (
          <div className="relative mx-5 aspect-square overflow-hidden rounded-2xl bg-slate-950">
            <video ref={videoRef} muted playsInline className={cn('h-full w-full object-cover', camState !== 'on' && 'opacity-0')} />
            {/* กรอบเล็ง + เส้นสแกน (เฉพาะตอนกล้องทำงาน) */}
            {camState === 'on' && (
              <div aria-hidden className="pointer-events-none absolute inset-[14%] rounded-3xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(2,6,23,0.45)]">
                <span className="absolute inset-x-4 top-1/2 h-0.5 animate-pulse bg-emerald-400/90 shadow-[0_0_12px_rgba(52,211,153,0.9)]" />
              </div>
            )}
            {(camState === 'starting' || submitting) && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/50 text-sm font-semibold text-white">
                <Loader2 className="h-6 w-6 animate-spin" />
                {submitting ? 'กำลังตรวจสอบ…' : 'กำลังเปิดกล้อง…'}
              </div>
            )}
            {camState === 'error' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center text-sm text-white/90">
                <Camera className="h-7 w-7 opacity-70" />
                {camError}
              </div>
            )}
            {hint && (
              <p className="absolute inset-x-3 bottom-3 rounded-xl bg-amber-500/95 px-3 py-2 text-center text-xs font-bold text-white">{hint}</p>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 p-5 pt-4">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-primary hover:underline">
            <ImageUp className="h-4 w-4" />
            ถ่ายรูป QR แทน
            <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => void onPhoto(e.target.files?.[0])} />
          </label>
          <div className="flex gap-2">
            {result && result.kind !== 'success' && result.kind !== 'locked' && (
              <Button size="sm" onClick={() => void start()}>
                <ScanLine className="h-4 w-4" />
                สแกนอีกครั้ง
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => onOpenChange(false)}>
              {result?.kind === 'success' ? 'เสร็จสิ้น' : 'ปิด'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ResultView({ result, seniorLabel }: { result: Result; seniorLabel: string }) {
  if (result.kind === 'success') {
    return (
      <div className="mx-5 flex animate-pop-in flex-col items-center rounded-2xl bg-emerald-500/10 px-5 py-8 text-center">
        <CheckCircle2 className="h-14 w-14 text-emerald-500" />
        <p className="mt-3 text-xl font-extrabold text-emerald-700 dark:text-emerald-300">
          {result.already ? `ยืนยันแล้วว่าเจอ${seniorLabel}` : `เจอ${seniorLabel}แล้ว!`}
        </p>
        <p className="mt-1 text-sm text-[var(--page-text-secondary)]">
          {[result.revealed ? `ดูชื่อและช่องทางติดต่อของ${seniorLabel}ได้เลย` : null, result.checkedIn ? 'ระบบเช็กอินเข้างานให้ทั้งคู่แล้ว' : null]
            .filter(Boolean)
            .join(' · ') || 'บันทึกเรียบร้อย'}
        </p>
      </div>
    );
  }
  const locked = result.kind === 'locked';
  return (
    <div className={cn('mx-5 flex flex-col items-center rounded-2xl px-5 py-8 text-center', locked ? 'bg-amber-500/10' : 'bg-rose-500/10')}>
      {locked ? <ShieldAlert className="h-12 w-12 text-amber-500" /> : <XCircle className="h-12 w-12 animate-shake text-rose-500" />}
      <p className={cn('mt-3 text-lg font-extrabold', locked ? 'text-amber-700 dark:text-amber-300' : 'text-rose-700 dark:text-rose-300')}>{result.message}</p>
      {result.kind === 'wrong' && result.remaining != null && (
        <p className="mt-1 text-sm text-[var(--page-text-secondary)]">
          {result.remaining > 0 ? `สแกนผิดได้อีก ${result.remaining} ครั้งก่อนถูกพักการสแกน` : 'สแกนผิดครบจำนวนแล้ว — ระบบพักการสแกนชั่วคราว'}
        </p>
      )}
      {result.kind === 'locked' && result.retryText && <p className="mt-1 text-sm text-[var(--page-text-secondary)]">{result.retryText}</p>}
    </div>
  );
}
