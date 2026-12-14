'use client';

/**
 * "เลือกบุคคลที่สมัครได้" — ใช้ทั้งกิจกรรมและฟอร์มสมัคร
 * - สวิตช์ รับเฉพาะรายชื่อนี้เท่านั้น (คนอื่นสมัครไม่ได้แม้ตรงเงื่อนไขอื่น)
 * - ค้นหาจากรายชื่อนักศึกษาในระบบแล้วกดเพิ่ม / วางรหัส-อีเมลหลายรายการ
 * - ปิดสวิตช์ = รายชื่อนี้เป็น "อนุญาตพิเศษ" (สมัครได้แม้ไม่ตรงเงื่อนไขหลัก)
 */
import { useState } from 'react';
import { UserCheck, Users, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { PersonPicker } from '@/components/admin/PersonPicker';
import { cn } from '@/lib/utils';

const MAX = 2000;

/** แยกข้อความเป็นรหัสนักศึกษา/อีเมล (คั่นด้วยบรรทัด เว้นวรรค จุลภาค) */
export function parseAllowTokens(text: string): string[] {
  return Array.from(
    new Set(
      text
        .split(/[\s,;]+/)
        .map((t) => t.trim().toLowerCase())
        .filter((t) => /^\d{8,12}$/.test(t) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t))
    )
  );
}

export function AllowListPanel({
  list,
  only,
  onChange,
  subject = 'สมัคร',
}: {
  list: readonly string[];
  only: boolean;
  onChange: (next: { list: string[]; only: boolean }) => void;
  /** คำกริยาในข้อความ เช่น "สมัคร" / "ลงทะเบียน" */
  subject?: string;
}) {
  const [paste, setPaste] = useState('');
  const add = (tokens: string[]) => {
    if (!tokens.length) return;
    onChange({ list: Array.from(new Set([...list, ...tokens.map((t) => t.toLowerCase())])).slice(0, MAX), only });
  };
  const remove = (item: string) => onChange({ list: list.filter((x) => x !== item), only });
  const pasted = parseAllowTokens(paste);

  return (
    <div className={cn('rounded-2xl border p-4', only ? 'border-primary/40 bg-primary/[0.03]' : 'border-border bg-background/60')}>
      <label className="flex cursor-pointer items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="flex items-center gap-2 text-sm font-bold">
            <Users className="h-4 w-4 text-primary" />
            รับเฉพาะบุคคลที่เลือก
          </span>
          <span className="mt-0.5 block text-xs text-muted-foreground">
            {only
              ? `เปิดอยู่: เฉพาะ ${list.length.toLocaleString('th-TH')} คนในรายชื่อด้านล่างเท่านั้นที่${subject}ได้`
              : `ปิดอยู่: รายชื่อด้านล่างเป็น "อนุญาตพิเศษ" — ${subject}ได้แม้ไม่ตรงเงื่อนไขหลัก`}
          </span>
        </span>
        <Switch checked={only} onCheckedChange={(v) => onChange({ list: [...list], only: v })} aria-label="รับเฉพาะบุคคลที่เลือก" />
      </label>

      <div className="mt-3 space-y-3">
        <PersonPicker selected={list} onAdd={add} />

        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                add(pasted);
                setPaste('');
              }
            }}
            placeholder="หรือวางรหัสนักศึกษา / อีเมล หลายรายการ (คั่นด้วยเว้นวรรค จุลภาค หรือขึ้นบรรทัด)"
            className="h-9 rounded-xl bg-background text-xs"
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-9 shrink-0 rounded-xl px-3 text-xs"
            disabled={pasted.length === 0}
            onClick={() => {
              add(pasted);
              setPaste('');
            }}
          >
            <UserCheck className="h-3.5 w-3.5" />
            เพิ่ม {pasted.length > 0 ? `${pasted.length} รายการ` : ''}
          </Button>
        </div>

        {list.length > 0 ? (
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="font-semibold text-muted-foreground">รายชื่อที่เลือก ({list.length.toLocaleString('th-TH')})</span>
              <button type="button" onClick={() => onChange({ list: [], only })} className="text-muted-foreground hover:text-destructive">
                ล้างทั้งหมด
              </button>
            </div>
            <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
              {list.map((item) => (
                <span
                  key={item}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-0.5 font-mono text-[11px] font-medium"
                >
                  {item}
                  <button type="button" aria-label={`ลบ ${item}`} onClick={() => remove(item)} className="rounded p-0.5 text-muted-foreground hover:text-destructive">
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        ) : (
          only && (
            <p className="rounded-xl border border-dashed border-amber-500/50 px-3 py-2 text-xs font-semibold text-amber-700 dark:text-amber-300">
              ยังไม่มีรายชื่อ — ตอนนี้จะไม่มีใคร{subject}ได้
            </p>
          )
        )}
      </div>
    </div>
  );
}

export default AllowListPanel;
