'use client';

import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import { Download, Rotate3d, RotateCw, ScanLine } from 'lucide-react';
import type { CardDesign, CardHolder } from '@/lib/eventCardDesign';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { BADGE_H, BADGE_W, drawBadgeFront, loadBadgeAssets, type BadgeAssets } from './badge/badgeArt';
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
function FlatBadge({ design, holder, assets }: { design: CardDesign; holder: CardHolder; assets: BadgeAssets }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    drawBadgeFront(c.getContext('2d')!, design, holder, assets, { scale: 2 });
  }, [design, holder, assets]);

  const onMove = (e: React.PointerEvent) => {
    const el = wrapRef.current;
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
  const badgeRef = useRef<Badge3DHandle>(null);
  const can3d = useSyncExternalStore(noopSubscribe, supportsWebGL, () => false);

  // ฟอนต์ของเว็บ + รูปโปรไฟล์ ต้องพร้อมก่อนวาดบัตร
  const { photoUrl } = holder;
  const { showPhoto } = design;
  useEffect(() => {
    let alive = true;
    void loadBadgeAssets({ photoUrl } as CardHolder, { showPhoto } as CardDesign).then((a) => {
      if (alive) setAssets(a);
    });
    return () => {
      alive = false;
    };
  }, [photoUrl, showPhoto]);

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
          />
          <p className="pointer-events-none mt-1 text-center text-[11px] font-medium text-[var(--page-text-secondary)]">
            ลากเพื่อหมุนดู · แตะเพื่อพลิกด้านหลัง
          </p>
        </div>
      ) : (
        <div className="flex w-full animate-[card-in_0.9s_var(--ease-spring)_backwards] justify-center">
          <FlatBadge design={design} holder={holder} assets={assets} />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-center gap-2">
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
    </div>
  );
}
