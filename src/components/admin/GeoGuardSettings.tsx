'use client';

import React from 'react';
import { ShieldCheck } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import type { GeoGuardConfig } from '@/lib/geoGuardCore';

const LEVELS = [
  { v: 'off', label: 'ปิด', hint: 'ตรวจแค่ระยะ' },
  { v: 'standard', label: 'มาตรฐาน', hint: 'แนะนำ' },
  { v: 'strict', label: 'เข้มงวด', hint: 'บล็อกเมื่อน่าสงสัย' },
] as const;

/** ตั้งค่าระบบกันโกงตอนเช็กอินของกิจกรรม (ใช้ทั้งตอนสร้างและแก้ไขกิจกรรม) */
export default function GeoGuardSettings({
  value,
  onChange,
  className,
}: {
  value: GeoGuardConfig;
  onChange: (v: GeoGuardConfig) => void;
  className?: string;
}) {
  return (
    <div className={cn('rounded-xl border border-border/70 bg-muted/30 p-3.5', className)}>
      <p className="flex items-center gap-1.5 text-sm font-bold">
        <ShieldCheck className="h-4 w-4 text-primary" />
        ระบบกันโกงตอนเช็กอิน
      </p>
      <p className="mt-0.5 text-xs text-muted-foreground">
        เก็บพิกัดหลายค่า ตรวจพิกัดเก่า/ตำแหน่งกระโดด/พิกัดที่พิมพ์เอง และเครื่องเดียวเช็กอินหลายบัญชี — ต้องการความแน่นอนสูงสุดให้เปิด QR แบบเปลี่ยนรหัสร่วมด้วย
      </p>
      <div className="mt-3 grid grid-cols-3 gap-1.5 rounded-xl bg-background p-1">
        {LEVELS.map((o) => (
          <button
            key={o.v}
            type="button"
            aria-pressed={value.level === o.v}
            onClick={() => onChange({ ...value, level: o.v })}
            className={cn(
              'rounded-lg px-2 py-1.5 text-center text-xs font-bold transition-colors',
              value.level === o.v ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted'
            )}
          >
            {o.label}
            <span className="block text-[10px] font-medium opacity-80">{o.hint}</span>
          </button>
        ))}
      </div>
      <div className="mt-3 flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold">ระบบสำรอง: ยืนยันด้วย QR หน้างานเมื่อ GPS ใช้ไม่ได้</p>
          <p className="text-[11px] text-muted-foreground">ใช้ได้เฉพาะเมื่อเปิด QR แบบเปลี่ยนรหัส (Dynamic QR) และผู้เข้าร่วมสแกน QR ที่หน้างานมา</p>
        </div>
        <Switch
          checked={value.qrFallback}
          onCheckedChange={(v) => onChange({ ...value, qrFallback: v })}
          aria-label="ยืนยันด้วย QR หน้างานเมื่อ GPS ใช้ไม่ได้"
        />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        <span className="font-bold">ความแม่นยำ GPS ที่ยอมรับ:</span>
        {[50, 100, 150, 300].map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={value.maxAccuracyM === m}
            onClick={() => onChange({ ...value, maxAccuracyM: m })}
            className={cn(
              'rounded-full border px-2.5 py-1 font-semibold transition-colors',
              value.maxAccuracyM === m ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:bg-muted'
            )}
          >
            ±{m} ม.
          </button>
        ))}
      </div>
    </div>
  );
}
