'use client';

import React from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { ScheduleItem } from '@/lib/eventDetails';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DateTimeField } from '@/components/ui/date-time-field';

/** แก้ไขกำหนดการ: เวลาเริ่ม (–ถึง) + หัวข้อ + รายละเอียดสั้น ๆ เรียงลำดับได้ */
export default function ScheduleEditor({ value, onChange }: { value: ScheduleItem[]; onChange: (next: ScheduleItem[]) => void }) {
  const update = (i: number, patch: Partial<ScheduleItem>) => onChange(value.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= value.length) return;
    const next = [...value];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const add = () => {
    // เดาเวลาถัดไปจากช่วงก่อนหน้า (+1 ชม.)
    const last = [...value].reverse().find((x) => x.end || x.time);
    let time = '';
    if (last) {
      const [h, m] = (last.end || last.time).split(':').map(Number);
      time = last.end ? last.end : `${String(Math.min(23, h + 1)).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
    onChange([...value, { time, title: '' }]);
  };

  return (
    <div className="space-y-2">
      {value.length === 0 && (
        <p className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
          ยังไม่มีกำหนดการ — เพิ่มทีละช่วง เช่น 08:30 ลงทะเบียน, 09:00 พิธีเปิด
        </p>
      )}
      {value.map((it, i) => (
        <div key={i} className="grid gap-2 rounded-xl border border-border bg-muted/30 p-2.5 sm:grid-cols-[7rem_7rem_minmax(0,1fr)_auto] sm:items-start">
          <DateTimeField mode="time" clearable={false} aria-label="เวลาเริ่ม" placeholder="เริ่ม" value={it.time} onChange={(v) => update(i, { time: v })} />
          <DateTimeField mode="time" aria-label="ถึงเวลา (ไม่บังคับ)" placeholder="ถึง (ไม่บังคับ)" value={it.end ?? ''} onChange={(v) => update(i, { end: v || undefined })} />
          <div className="space-y-2">
            <Input value={it.title} maxLength={120} placeholder="หัวข้อ เช่น ลงทะเบียน / พิธีเปิด" onChange={(e) => update(i, { title: e.target.value })} />
            <Input value={it.note ?? ''} maxLength={300} placeholder="รายละเอียดสั้น ๆ / จุดนัดพบ (ไม่บังคับ)" onChange={(e) => update(i, { note: e.target.value || undefined })} />
          </div>
          <div className="flex gap-1 sm:flex-col">
            <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label="เลื่อนขึ้น" disabled={i === 0} onClick={() => move(i, -1)}>
              <ArrowUp className="h-4 w-4" />
            </Button>
            <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label="เลื่อนลง" disabled={i === value.length - 1} onClick={() => move(i, 1)}>
              <ArrowDown className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-8 w-8 text-destructive hover:text-destructive"
              aria-label="ลบช่วงนี้"
              onClick={() => onChange(value.filter((_, j) => j !== i))}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </div>
      ))}
      {value.length < 30 && (
        <Button type="button" variant="outline" size="sm" className="rounded-xl" onClick={add}>
          <Plus className="mr-1 h-4 w-4" />
          เพิ่มช่วงกำหนดการ
        </Button>
      )}
    </div>
  );
}
