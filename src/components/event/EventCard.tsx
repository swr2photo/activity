'use client';

import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import dynamic from 'next/dynamic';
import QRCode from 'qrcode';
import { Download, Maximize2, Rotate3d, RotateCw, ScanLine, X } from 'lucide-react';
import type { CardDesign, CardHolder } from '@/lib/eventCardDesign';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { BADGE_H, BADGE_W, drawBadgeFront, isBadgeQrHit, loadBadgeAssets, type BadgeAssets } from './badge/badgeArt';
import type { Badge3DHandle } from './badge/Badge3D';

// Three.js โหลดเฉพาะตอนต้องแสดงบัตร 3 มิติ (ไม่เพิ่มขนาดหน้าแรก)
const Badge3D = dynamic(() => import('./badge/Badge3D'), { ssr: false });

type Props = { design: CardDesign; holder: CardHolder; className?: string };

let webglSupport: boolean | null = null;
function supportsWebGL(): boolean {
  if (webglSupport !== null) return webglSupport;
  try {
    const c = document.createElement('canvas');
    webglSupport = Boolean(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    webglSupport = false;
  }
  return webglSupport;
}
const noopSubscribe = () => () => {};

/** ส่งออกด้านหน้าบัตรเป็น PNG ความละเอียดสูง (ขยาย 2 เท่า) — ใช้ลวดลายชุดเดียวกับบัตร 3 มิติ */
async function downloadPng(design: CardDesign, holder: CardHolder, assets: BadgeAssets, filename: string) {
  const canvas = document.createElement('canvas');
  canvas.width = BADGE_W * 2;
  canvas.height = BADGE_H * 2;
  drawBadgeFront(canvas.getContext('2d')!, design, holder, assets, { scale: 2 });
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
  if (!blob) throw new Error('export failed');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** บัตรแบบเรียบ (canvas) — เอียงตามนิ้ว/เมาส์ + แสงสะท้อนเคลือบเงา */
/** แปลงตำแหน่งที่แตะบน canvas → พิกัดบัตร แล้วดูว่าโดน QR ไหม */
function qrHitOnCanvas(e: React.PointerEvent | React.MouseEvent, el: HTMLElement, design: CardDesign) {
  const r = el.getBoundingClientRect();
  return isBadgeQrHit(((e.clientX - r.left) / r.width) * BADGE_W, ((e.clientY - r.top) / r.height) * BADGE_H, design);
}

/** QR เต็มจอ พื้นขาว — ให้ทีมงานสแกนง่ายแม้จอมือถือเล็ก/สว่างน้อย (แตะที่ใดก็ได้หรือกด Esc เพื่อปิด) */
function QrZoom({ holder, onClose }: { holder: CardHolder; onClose: () => void }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let alive = true;
    void QRCode.toDataURL(holder.verifyUrl, { width: 900, margin: 2, errorCorrectionLevel: 'M' }).then((u) => alive && setSrc(u));
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      alive = false;
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [holder.verifyUrl, onClose]);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="QR Code บัตรเข้างาน (ขยาย)"
      onClick={onClose}
      className="fixed inset-0 z-[200] flex flex-col items-center justify-center gap-5 bg-white p-6 text-slate-900"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="ปิด"
        className="absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-700 hover:bg-slate-200"
      >
        <X className="h-5 w-5" />
      </button>
      <div className="text-center">
        {holder.nickname && <p className="text-2xl font-extrabold">“{holder.nickname}”</p>}
        {holder.name && <p className="text-base font-semibold text-slate-600">{holder.name}</p>}
      </div>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="QR Code บัตรเข้างาน" className="aspect-square w-[min(88vw,72vh,560px)] [image-rendering:pixelated]" />
      ) : (
        <Skeleton className="aspect-square w-[min(88vw,72vh,560px)] rounded-2xl" />
      )}
      <div className="text-center">
        <p className="font-mono text-sm font-semibold tracking-wider text-slate-500">{holder.serial}</p>
        <p className="mt-1 text-sm text-slate-500">ยื่นให้ทีมงานสแกน · แตะที่ใดก็ได้เพื่อปิด</p>
      </div>
    </div>,
    document.body
  );
}

function FlatBadge({ design, holder, assets, onQrTap }: { design: CardDesign; holder: CardHolder; assets: BadgeAssets; onQrTap?: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    drawBadgeFront(c.getContext('2d')!, design, holder, assets, { scale: 2 });
  }, [design, holder, assets]);

  const onMove = (e: React.PointerEvent) => {
    const el = wrapRef.current;
    if (el && onQrTap && e.pointerType === 'mouse') el.style.cursor = qrHitOnCanvas(e, el, design) ? 'zoom-in' : '';
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty('--rx', `${(-py * 12).toFixed(2)}deg`);
    el.style.setProperty('--ry', `${(px * 14).toFixed(2)}deg`);
    el.style.setProperty('--gx', `${((px + 0.5) * 100).toFixed(1)}%`);
    el.style.setProperty('--gy', `${((py + 0.5) * 100).toFixed(1)}%`);
  };
  const onLeave = () => {
    wrapRef.current?.style.setProperty('--rx', '0deg');
    wrapRef.current?.style.setProperty('--ry', '0deg');
  };

  return (
    <div className="w-full max-w-[340px] [perspective:1100px]">
      <div
        ref={wrapRef}
        onPointerMove={onMove}
        onPointerLeave={onLeave}
        onClick={(e) => {
          if (onQrTap && wrapRef.current && qrHitOnCanvas(e, wrapRef.current, design)) onQrTap();
        }}
        className="group relative rounded-[23px] shadow-[0_30px_60px_-20px_rgba(2,6,23,0.55),0_0_0_1px_rgba(255,255,255,0.6)_inset] transition-transform duration-300 ease-out will-change-transform [transform:rotateX(var(--rx,0deg))_rotateY(var(--ry,0deg))]"
      >
        <canvas
          ref={canvasRef}
          width={BADGE_W * 2}
          height={BADGE_H * 2}
          role="img"
          aria-label={`บัตรเข้างานของ ${holder.nickname || holder.name || holder.serial}`}
          className="block aspect-[16/25] h-auto w-full rounded-[23px]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-[23px] opacity-0 mix-blend-overlay transition-opacity duration-300 group-hover:opacity-100"
          style={{
            background:
              'radial-gradient(circle at var(--gx,50%) var(--gy,30%), rgba(255,255,255,0.55), transparent 45%), linear-gradient(115deg, transparent 30%, rgba(255,255,255,0.25) 45%, rgba(120,220,255,0.2) 50%, rgba(255,160,230,0.2) 55%, transparent 70%)',
          }}
        />
      </div>
    </div>
  );
}

/**
 * บัตรเข้างาน — แบบ 3 มิติ (Three.js) เมื่อดีไซน์เปิดไว้และเครื่องรองรับ WebGL ไม่งั้นเป็นแบบเรียบ
 * ผู้ใช้สลับเป็น "แบบเรียบ" ได้เองเพื่อให้ทีมงานสแกน QR ง่ายที่สุด
 */
export default function EventCard({ design, holder, className, downloadable = true }: Props & { downloadable?: boolean }) {
  const [assets, setAssets] = useState<BadgeAssets | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed3d, setFailed3d] = useState(false);
  const [preferFlat, setPreferFlat] = useState(false);
  const [showingBack, setShowingBack] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const badgeRef = useRef<Badge3DHandle>(null);
  const openQr = () => setQrOpen(true);
  const can3d = useSyncExternalStore(noopSubscribe, supportsWebGL, () => false);

  // ฟอนต์ของเว็บ + รูปโปรไฟล์ ต้องพร้อมก่อนวาดบัตร
  const { photoUrl } = holder;
  const { showPhoto } = design;
  const artUrl = design.special?.imageUrl ?? null;
  useEffect(() => {
    let alive = true;
    void loadBadgeAssets({ photoUrl } as CardHolder, { showPhoto, special: artUrl ? { imageUrl: artUrl } : undefined } as CardDesign).then((a) => {
      if (alive) setAssets(a);
    });
    return () => {
      alive = false;
    };
  }, [photoUrl, showPhoto, artUrl]);

  const show3d = design.view3d && can3d && !failed3d && !preferFlat;

  return (
    <div className={cn('flex w-full flex-col items-center gap-3', className)}>
      {!assets ? (
        <Skeleton className={cn('w-full rounded-[23px]', show3d ? 'aspect-[20/31] max-w-[360px]' : 'aspect-[16/25] max-w-[340px]')} />
      ) : show3d ? (
        <div className="relative w-full max-w-[360px] animate-[card-in_0.9s_var(--ease-spring)_backwards]">
          <Badge3D
            ref={badgeRef}
            design={design}
            holder={holder}
            assets={assets}
            className="aspect-[20/31] w-full"
            onFail={() => setFailed3d(true)}
            onFlipChange={setShowingBack}
            onQrTap={openQr}
          />
          <p className="pointer-events-none mt-1 text-center text-[11px] font-medium text-[var(--page-text-secondary)]">
            ลากเพื่อหมุนดู · แตะ QR เพื่อขยาย · แตะที่อื่นเพื่อพลิกด้านหลัง
          </p>
        </div>
      ) : (
        <div className="flex w-full animate-[card-in_0.9s_var(--ease-spring)_backwards] justify-center">
          <FlatBadge design={design} holder={holder} assets={assets} onQrTap={openQr} />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button variant="outline" size="sm" className="motion-trigger" onClick={openQr} disabled={!assets}>
          <Maximize2 className="mi mi-pop h-4 w-4" />
          ขยาย QR
        </Button>
        {show3d && (
          <Button variant="outline" size="sm" className="motion-trigger" onClick={() => badgeRef.current?.flip()}>
            <RotateCw className="mi mi-spin h-4 w-4" />
            {showingBack ? 'ดูด้านหน้า' : 'พลิกดูด้านหลัง'}
          </Button>
        )}
        {design.view3d && can3d && !failed3d && (
          <Button
            variant="outline"
            size="sm"
            className="motion-trigger"
            aria-pressed={preferFlat}
            onClick={() => {
              setPreferFlat((v) => !v);
              setShowingBack(false);
            }}
            title={preferFlat ? 'แสดงบัตรแบบ 3 มิติ' : 'แสดงบัตรแบบเรียบ — สแกน QR ง่ายที่สุด'}
          >
            {preferFlat ? <Rotate3d className="mi mi-spin h-4 w-4" /> : <ScanLine className="mi mi-pop h-4 w-4" />}
            {preferFlat ? 'ดูแบบ 3 มิติ' : 'แบบเรียบ (สแกนง่าย)'}
          </Button>
        )}
        {downloadable && (
          <Button
            variant="outline"
            size="sm"
            disabled={busy || !assets}
            className="motion-trigger"
            onClick={async () => {
              if (!assets) return;
              setBusy(true);
              try {
                await downloadPng(design, holder, assets, `บัตร-${holder.serial}.png`);
              } finally {
                setBusy(false);
              }
            }}
          >
            <Download className="mi mi-bounce h-4 w-4" />
            {busy ? 'กำลังสร้างรูป…' : 'บันทึกบัตรเป็นรูปภาพ'}
          </Button>
        )}
      </div>
      {qrOpen && <QrZoom holder={holder} onClose={() => setQrOpen(false)} />}
    </div>
  );
}
