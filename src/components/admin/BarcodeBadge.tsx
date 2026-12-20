'use client';

import React, { useMemo } from 'react';
import { buildCode128Geometry } from '@/lib/scan/code128Encode';
import { cn } from '@/lib/utils';

type Props = {
  /** ค่าที่จะเข้ารหัสเป็นบาร์โค้ด Code 128 (เช่น รหัสนักศึกษา 10 หลัก หรือ token เช็กอิน) */
  code: string | null | undefined;
  /** ข้อความใต้บาร์โค้ด (false = ซ่อน, ไม่ระบุ = แสดงค่าเดียวกับ code) */
  label?: string | false;
  /** ความสูงของแท่งบาร์โค้ดในระบบพิกัด SVG */
  barHeight?: number;
  className?: string;
};

/** แสดงบาร์โค้ด Code 128 เวกเตอร์บนพื้นขาว (สแกนได้ทันทีจากหน้าจอทั้งโหมดสว่างและโหมดมืด) */
export default function BarcodeBadge({ code, label, barHeight = 36, className }: Props) {
  const value = String(code ?? '').trim();
  const geom = useMemo(
    () => (value ? buildCode128Geometry(value, { barHeight, quietModules: 10, padY: 3, label }) : null),
    [value, barHeight, label]
  );

  if (!geom) return null;

  return (
    <div
      className={cn(
        'inline-flex flex-col items-center justify-center rounded-xl border border-border bg-white px-2.5 py-1.5 shadow-2xs',
        className
      )}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`0 0 ${geom.viewWidth} ${geom.viewHeight}`}
        preserveAspectRatio="xMidYMid meet"
        shapeRendering="crispEdges"
        role="img"
        aria-label={`บาร์โค้ดเช็กอิน ${geom.labelText || value}`}
        className="block h-11 w-auto max-w-full"
      >
        <rect width={geom.viewWidth} height={geom.viewHeight} fill="#ffffff" />
        <path d={geom.pathD} fill="#000000" />
        {geom.labelText && (
          <text
            x={geom.viewWidth / 2}
            y={geom.labelY}
            textAnchor="middle"
            fill="#0f172a"
            fontFamily="ui-monospace,SFMono-Regular,Consolas,monospace"
            fontSize={geom.fontSize}
            fontWeight={700}
            letterSpacing="0.4"
          >
            {geom.labelText}
          </text>
        )}
      </svg>
    </div>
  );
}
