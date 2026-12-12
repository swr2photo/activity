'use client';

/** แผ่นพิมพ์บัตร A4 (หน่วย มม.) + การสร้างรูปบัตรความละเอียดสูงสำหรับพิมพ์ */
import React from 'react';
import type { CardDesign, CardHolder } from '@/lib/eventCardDesign';
import type { SheetGrid } from '@/lib/cardPrint';
import { BADGE_H, BADGE_W, drawBadgeBack, drawBadgeFront, loadBadgeAssets } from '@/components/event/badge/badgeArt';

/** CSS หน้าพิมพ์: A4 ไม่มีขอบ, พิมพ์เฉพาะแผ่นบัตร (ซ่อนส่วนอื่นของเว็บ), ย่อแสดงบนจอ */
export const PRINT_SHEET_CSS = `
  @page { size: A4 portrait; margin: 0; }
  @media screen { .print-sheet { zoom: 0.6; } }
  @media print {
    html, body { background: #fff !important; }
    body * { visibility: hidden !important; }
    .print-root, .print-root * { visibility: visible !important; }
    .print-root { position: absolute; left: 0; top: 0; }
    .print-sheet { margin: 0 !important; box-shadow: none !important; zoom: 1 !important; break-after: page; }
    .print-sheet:last-child { break-after: auto; }
  }
`;

/** วาดบัตรหนึ่งด้านเป็นรูป PNG (object URL) ที่ความละเอียดตามขนาดพิมพ์ */
export async function renderCardImage(design: CardDesign, holder: CardHolder, side: 'front' | 'back', scale: number): Promise<string> {
  const assets = await loadBadgeAssets(holder, design);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(BADGE_W * scale);
  canvas.height = Math.round(BADGE_H * scale);
  const ctx = canvas.getContext('2d')!;
  if (side === 'front') drawBadgeFront(ctx, design, holder, assets, { scale });
  else drawBadgeBack(ctx, design, holder, assets, { scale });
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new Error('สร้างรูปบัตรไม่สำเร็จ');
  return URL.createObjectURL(blob);
}

type Rect = { x: number; y: number; w: number; h: number };

/** เส้นตัดที่มุมบัตรทุกใบ (นอกขอบบัตร) */
function CropMarks({ rects }: { rects: Rect[] }) {
  const L = 2.2;
  const O = 0.8;
  return (
    <svg className="pointer-events-none absolute inset-0" width="210mm" height="297mm" viewBox="0 0 210 297" aria-hidden>
      <g stroke="#94a3b8" strokeWidth="0.15">
        {rects.map((r, i) => (
          <g key={i}>
            {[
              [r.x, r.y, -1, -1],
              [r.x + r.w, r.y, 1, -1],
              [r.x, r.y + r.h, -1, 1],
              [r.x + r.w, r.y + r.h, 1, 1],
            ].map(([cx, cy, sx, sy], k) => (
              <g key={k}>
                <line x1={cx + sx * O} y1={cy} x2={cx + sx * (O + L)} y2={cy} />
                <line x1={cx} y1={cy + sy * O} x2={cx} y2={cy + sy * (O + L)} />
              </g>
            ))}
          </g>
        ))}
      </g>
    </svg>
  );
}

export type SheetCell = { key: string; label: string; src?: string } | null;

/** กระดาษ A4 หนึ่งแผ่น: วางบัตรตามตาราง + เส้นตัด (ใบที่ยังไม่มีรูปแสดงเป็นกรอบเส้นประ) */
export function PrintSheet({ grid, cells, cutMarks }: { grid: SheetGrid; cells: SheetCell[]; cutMarks: boolean }) {
  const pos = (i: number): Rect => {
    const r = Math.floor(i / grid.cols);
    const c = i % grid.cols;
    return { x: grid.originX + c * (grid.cardW + grid.gap), y: grid.originY + r * (grid.cardH + grid.gap), w: grid.cardW, h: grid.cardH };
  };
  return (
    <div className="print-sheet relative mx-auto mb-6 overflow-hidden bg-white shadow-lg ring-1 ring-black/5" style={{ width: '210mm', height: '297mm' }}>
      {cells.map((cell, i) => {
        if (!cell) return null;
        const p = pos(i);
        const style = { left: `${p.x}mm`, top: `${p.y}mm`, width: `${p.w}mm`, height: `${p.h}mm` };
        return cell.src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={cell.key} src={cell.src} alt="" className="absolute" style={style} />
        ) : (
          <div key={cell.key} className="absolute flex items-center justify-center rounded-md border border-dashed border-slate-300 p-1 text-center text-[8px] text-slate-400" style={style}>
            {cell.label}
          </div>
        );
      })}
      {cutMarks && <CropMarks rects={cells.map((c, i) => (c ? pos(i) : null)).filter((r): r is Rect => r !== null)} />}
    </div>
  );
}
