'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, ImageUp, Loader2, ScanLine } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { decodeQrFromFile, makeQrDecoder } from '@/lib/qrDecode';
import { cn } from '@/lib/utils';

/**
 * หน้าต่างสแกน QR ทั่วไป (กล้องหลัง + ทางสำรอง "ถ่ายรูป QR")
 * onScan คืนข้อความ = แจ้งเตือนแล้วสแกนต่อ / คืน null = สแกนสำเร็จ (ผู้เรียกปิดหน้าต่างเอง)
 */
export default function QrScanDialog({
  open,
  onOpenChange,
  title,
  description,
  onScan,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  description: string;
  onScan: (text: string) => Promise<string | null> | string | null;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const loopRef = useRef(0);
  const busyRef = useRef(false);
  const lastRef = useRef<{ text: string; at: number } | null>(null);
  const [camState, setCamState] = useState<'idle' | 'starting' | 'on' | 'error'>('idle');
  const [camError, setCamError] = useState('');
  const [hint, setHint] = useState('');
  const [busy, setBusy] = useState(false);

  const stop = useCallback(() => {
    window.clearTimeout(loopRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const handle = useCallback(
    async (text: string) => {
      if (busyRef.current) return;
      // โค้ดเดิมที่เพิ่งเตือนไป → ไม่ประมวลผลซ้ำทุกเฟรม
      const last = lastRef.current;
      if (last && last.text === text && Date.now() - last.at < 3000) return;
      busyRef.current = true;
      setBusy(true);
      try {
        const err = await onScan(text);
        if (err) {
          lastRef.current = { text, at: Date.now() };
          setHint(err);
        } else {
          stop();
          navigator.vibrate?.(40);
        }
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [onScan, stop]
  );

  const start = useCallback(async () => {
    stop();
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
            if (text) await handle(text);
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
      setCamError(
        e instanceof Error && e.name === 'NotAllowedError'
          ? 'ไม่ได้รับอนุญาตให้ใช้กล้อง — กดอนุญาตกล้องในเบราว์เซอร์ หรือใช้ปุ่ม “ถ่ายรูป QR”'
          : 'เปิดกล้องไม่สำเร็จ — ใช้ปุ่ม “ถ่ายรูป QR” ด้านล่างแทน'
      );
    }
  }, [handle, stop]);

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
      if (text) await handle(text);
      else setHint('อ่าน QR จากรูปไม่ได้ — ถ่ายให้ QR อยู่กลางภาพและชัดขึ้น');
    } catch {
      setHint('เปิดรูปไม่สำเร็จ กรุณาลองใหม่');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md overflow-hidden p-0">
        <div className="p-5 pb-3">
          <DialogTitle className="flex items-center gap-2 text-lg font-extrabold">
            <ScanLine className="h-5 w-5 text-primary" />
            {title}
          </DialogTitle>
          <DialogDescription className="mt-1 text-sm">{description}</DialogDescription>
        </div>

        <div className="relative mx-5 aspect-square overflow-hidden rounded-2xl bg-slate-950">
          <video ref={videoRef} muted playsInline className={cn('h-full w-full object-cover', camState !== 'on' && 'opacity-0')} />
          {camState === 'on' && (
            <div aria-hidden className="pointer-events-none absolute inset-[14%] rounded-3xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(2,6,23,0.45)]">
              <span className="absolute inset-x-4 top-1/2 h-0.5 animate-pulse bg-emerald-400/90 shadow-[0_0_12px_rgba(52,211,153,0.9)]" />
            </div>
          )}
          {(camState === 'starting' || busy) && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/50 text-sm font-semibold text-white">
              <Loader2 className="h-6 w-6 animate-spin" />
              {busy ? 'กำลังตรวจสอบ…' : 'กำลังเปิดกล้อง…'}
            </div>
          )}
          {camState === 'error' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center text-sm text-white/90">
              <Camera className="h-7 w-7 opacity-70" />
              {camError}
            </div>
          )}
          {hint && <p className="absolute inset-x-3 bottom-3 rounded-xl bg-amber-500/95 px-3 py-2 text-center text-xs font-bold text-white">{hint}</p>}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 p-5 pt-4">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-primary hover:underline">
            <ImageUp className="h-4 w-4" />
            ถ่ายรูป QR แทน
            <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => void onPhoto(e.target.files?.[0])} />
          </label>
          <div className="flex gap-2">
            {camState === 'error' && (
              <Button size="sm" variant="outline" onClick={() => void start()}>
                ลองเปิดกล้องอีกครั้ง
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => onOpenChange(false)}>
              ปิด
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
