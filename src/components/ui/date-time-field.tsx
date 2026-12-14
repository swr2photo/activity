'use client';

/**
 * ช่องเลือกวันที่และเวลา (แทน <input type="datetime-local"> ของเบราว์เซอร์)
 * - ปฏิทินภาษาไทย ปี พ.ศ. เริ่มสัปดาห์วันอาทิตย์ มีวันนี้/พรุ่งนี้/+7 วัน
 * - เวลา: เลือกชั่วโมง/นาทีจากรายการเลื่อน หรือกดเวลาที่ใช้บ่อย
 * - ค่าเข้า/ออกรูปแบบเดียวกับ datetime-local: "YYYY-MM-DDTHH:mm" (mode="date" → "YYYY-MM-DD", mode="time" → "HH:mm")
 *   จึงแทนที่ช่องเดิมได้ทันทีโดยไม่ต้องแก้การแปลงค่าที่มีอยู่
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Clock, X } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

const MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const WEEKDAYS = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];
const WEEKDAYS_FULL = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
const TIME_PRESETS = ['08:00', '09:00', '12:00', '13:00', '16:00', '18:00'];
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

type Parts = { date: string; time: string }; // date "YYYY-MM-DD", time "HH:mm"

function parse(value: string | undefined | null, mode: DateTimeFieldMode): Parts {
  const v = String(value || '').trim();
  if (!v) return { date: '', time: '' };
  if (mode === 'time') return { date: '', time: /^\d{2}:\d{2}/.test(v) ? v.slice(0, 5) : '' };
  const [d, t = ''] = v.split('T');
  return { date: /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '', time: /^\d{2}:\d{2}/.test(t) ? t.slice(0, 5) : '' };
}

function compose(p: Parts, mode: DateTimeFieldMode): string {
  if (mode === 'time') return p.time;
  if (!p.date) return '';
  if (mode === 'date') return p.date;
  return `${p.date}T${p.time || '09:00'}`;
}

/** "อา. 20 ธ.ค. 2569 · 17:00 น." */
export function formatThaiDateTime(value: string | undefined | null, mode: DateTimeFieldMode = 'datetime'): string {
  const p = parse(value, mode);
  if (mode === 'time') return p.time ? `${p.time} น.` : '';
  if (!p.date) return '';
  const [y, m, d] = p.date.split('-').map(Number);
  const wd = new Date(y, m - 1, d).getDay();
  const date = `${WEEKDAYS_FULL[wd]} ${d} ${MONTHS_SHORT[m - 1]} ${y + 543}`;
  return mode === 'date' || !p.time ? date : `${date} · ${p.time} น.`;
}

export type DateTimeFieldMode = 'datetime' | 'date' | 'time';

export interface DateTimeFieldProps {
  value?: string | null;
  onChange: (value: string) => void;
  mode?: DateTimeFieldMode;
  placeholder?: string;
  disabled?: boolean;
  /** ค่าต่ำสุด รูปแบบเดียวกับ value (เทียบเฉพาะวันที่) */
  min?: string;
  max?: string;
  className?: string;
  /** แสดงปุ่มล้างค่า (ค่าเริ่มต้น: แสดง) */
  clearable?: boolean;
  'aria-label'?: string;
  title?: string;
  id?: string;
}

export function DateTimeField({
  value,
  onChange,
  mode = 'datetime',
  placeholder,
  disabled,
  min,
  max,
  className,
  clearable = true,
  id,
  title,
  ...rest
}: DateTimeFieldProps) {
  const ariaLabel = rest['aria-label'];
  const [open, setOpen] = useState(false);
  const parts = parse(value, mode);
  const today = ymd(new Date());
  const [view, setView] = useState(() => {
    const base = parts.date || today;
    return { y: Number(base.slice(0, 4)), m: Number(base.slice(5, 7)) - 1 };
  });
  // เปิดใหม่ → กลับไปเดือนของค่าที่เลือก
  const openWith = (o: boolean) => {
    if (o) {
      const base = parts.date || today;
      setView({ y: Number(base.slice(0, 4)), m: Number(base.slice(5, 7)) - 1 });
    }
    setOpen(o);
  };

  const minDate = min ? parse(min, mode === 'time' ? 'datetime' : mode).date : '';
  const maxDate = max ? parse(max, mode === 'time' ? 'datetime' : mode).date : '';

  const days = useMemo(() => {
    const first = new Date(view.y, view.m, 1);
    const start = new Date(view.y, view.m, 1 - first.getDay());
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      return { key: ymd(d), day: d.getDate(), inMonth: d.getMonth() === view.m };
    });
  }, [view]);

  const emit = (next: Parts, close = false) => {
    onChange(compose(next, mode));
    if (close) setOpen(false);
  };
  const pickDate = (date: string) => {
    if ((minDate && date < minDate) || (maxDate && date > maxDate)) return;
    emit({ date, time: parts.time }, mode === 'date');
  };
  const shiftDays = (n: number) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    const date = ymd(d);
    setView({ y: d.getFullYear(), m: d.getMonth() });
    pickDate(date);
  };
  const [hh, mm] = (parts.time || '').split(':');
  const setTime = (h: string, m: string, close = false) => {
    const date = mode === 'time' ? '' : parts.date || today;
    emit({ date, time: `${h}:${m}` }, close);
  };

  const label = formatThaiDateTime(value, mode);
  const Icon = mode === 'time' ? Clock : CalendarDays;
  const ph = placeholder ?? (mode === 'time' ? 'เลือกเวลา' : mode === 'date' ? 'เลือกวันที่' : 'เลือกวันและเวลา');

  return (
    <DropdownMenu open={open} onOpenChange={openWith} modal={false}>
      {/* className ใช้กับกรอบนอก (ขนาด/ระยะ เช่น max-w-xs, mt-2) */}
      <div className={cn('relative w-full', className)}>
        <DropdownMenuTrigger asChild disabled={disabled}>
          <button
            type="button"
            id={id}
            title={title ?? ariaLabel}
            aria-label={ariaLabel ? `${ariaLabel}: ${label || ph}` : undefined}
            className={cn(
              'flex h-10 w-full min-w-0 items-center gap-2 rounded-xl border border-input bg-background px-3 text-left text-sm transition-colors',
              'hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
              open && 'border-primary ring-2 ring-primary/15',
              clearable && label && 'pr-9'
            )}
          >
            <Icon className="h-4 w-4 shrink-0 text-primary" />
            <span className={cn('min-w-0 flex-1 truncate', label ? 'font-medium text-foreground' : 'text-muted-foreground')}>{label || ph}</span>
          </button>
        </DropdownMenuTrigger>
        {clearable && label && !disabled && (
          <button
            type="button"
            aria-label="ล้างค่า"
            onClick={() => onChange('')}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <DropdownMenuContent
        align="start"
        sideOffset={6}
        className="w-[min(20.5rem,calc(100vw-1.5rem))] rounded-2xl p-3"
        onCloseAutoFocus={(e) => e.preventDefault()}
      >
        {mode !== 'time' && (
          <>
            <div className="mb-2 flex items-center justify-between gap-2">
              <button
                type="button"
                aria-label="เดือนก่อน"
                onClick={() => setView((v) => (v.m === 0 ? { y: v.y - 1, m: 11 } : { y: v.y, m: v.m - 1 }))}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <p className="text-sm font-bold">
                {MONTHS[view.m]} {view.y + 543}
              </p>
              <button
                type="button"
                aria-label="เดือนถัดไป"
                onClick={() => setView((v) => (v.m === 11 ? { y: v.y + 1, m: 0 } : { y: v.y, m: v.m + 1 }))}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-7 text-center text-[11px] font-semibold text-muted-foreground">
              {WEEKDAYS.map((w, i) => (
                <span key={w} className={cn('py-1', i === 0 && 'text-rose-500/80')}>
                  {w}
                </span>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-0.5" role="grid" aria-label="ปฏิทิน">
              {days.map((d) => {
                const selected = d.key === parts.date;
                const isToday = d.key === today;
                const off = (minDate && d.key < minDate) || (maxDate && d.key > maxDate);
                return (
                  <button
                    key={d.key}
                    type="button"
                    disabled={Boolean(off)}
                    onClick={() => pickDate(d.key)}
                    aria-pressed={selected}
                    aria-label={formatThaiDateTime(d.key, 'date')}
                    className={cn(
                      'flex h-9 items-center justify-center rounded-lg text-sm tabular-nums transition-colors',
                      !d.inMonth && 'text-muted-foreground/45',
                      selected ? 'bg-primary font-bold text-primary-foreground' : 'hover:bg-muted',
                      !selected && isToday && 'font-bold text-primary ring-1 ring-inset ring-primary/40',
                      off && 'cursor-not-allowed opacity-30 hover:bg-transparent'
                    )}
                  >
                    {d.day}
                  </button>
                );
              })}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {[
                { l: 'วันนี้', n: 0 },
                { l: 'พรุ่งนี้', n: 1 },
                { l: '+7 วัน', n: 7 },
              ].map((q) => (
                <button
                  key={q.l}
                  type="button"
                  onClick={() => shiftDays(q.n)}
                  className="rounded-full border border-border px-2.5 py-1 text-xs font-semibold text-muted-foreground hover:border-primary/40 hover:text-primary"
                >
                  {q.l}
                </button>
              ))}
            </div>
          </>
        )}

        {mode !== 'date' && (
          <TimePickerBody
            hh={hh}
            mm={mm}
            divided={mode !== 'time'}
            onPick={(h, m, close) => setTime(h, m, close)}
          />
        )}

        <div className="mt-3 flex items-center justify-between border-t border-border pt-2.5">
          <button
            type="button"
            onClick={() => {
              onChange('');
              setOpen(false);
            }}
            className="rounded-lg px-2 py-1 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            ล้างค่า
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg bg-primary px-3.5 py-1.5 text-xs font-bold text-primary-foreground hover:bg-primary/90"
          >
            เสร็จ
          </button>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** เลือกเวลา: ชั่วโมง/นาทีแบบรายการเลื่อน + เวลาที่ใช้บ่อย */
function TimePickerBody({
  hh,
  mm,
  divided,
  onPick,
}: {
  hh?: string;
  mm?: string;
  divided: boolean;
  onPick: (h: string, m: string, close?: boolean) => void;
}) {
  const hourRef = useRef<HTMLDivElement>(null);
  const minRef = useRef<HTMLDivElement>(null);
  // เลื่อนรายการให้เห็นค่าที่เลือกอยู่ตรงกลาง
  useEffect(() => {
    const center = (box: HTMLDivElement | null) => {
      const el = box?.querySelector<HTMLElement>('[data-selected="true"]');
      if (box && el) box.scrollTop = el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2;
    };
    center(hourRef.current);
    center(minRef.current);
  }, [hh, mm]);
  const curH = hh ?? '';
  const curM = mm ?? '';
  const minuteList = curM && !MINUTES.includes(Number(curM)) ? [...MINUTES, Number(curM)].sort((a, b) => a - b) : MINUTES;
  return (
    <div className={cn(divided && 'mt-3 border-t border-border pt-3')}>
      <p className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-muted-foreground">
        <Clock className="h-3.5 w-3.5 text-primary" />
        เวลา {curH && curM ? <span className="text-foreground">{`${curH}:${curM} น.`}</span> : null}
      </p>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {TIME_PRESETS.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => onPick(t.slice(0, 2), t.slice(3, 5))}
            className={cn(
              'rounded-full border px-2.5 py-1 text-xs font-semibold tabular-nums transition-colors',
              `${curH}:${curM}` === t ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:border-primary/40 hover:text-primary'
            )}
          >
            {t}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <p className="mb-1 text-center text-[10px] font-semibold text-muted-foreground">ชั่วโมง</p>
          <div ref={hourRef} className="relative h-36 overflow-y-auto overscroll-contain rounded-xl border border-border p-1 [scrollbar-width:thin]">
            {Array.from({ length: 24 }, (_, h) => pad(h)).map((h) => (
              <button
                key={h}
                type="button"
                data-selected={h === curH}
                onClick={() => onPick(h, curM || '00')}
                className={cn(
                  'block w-full rounded-lg py-1.5 text-center text-sm tabular-nums',
                  h === curH ? 'bg-primary font-bold text-primary-foreground' : 'hover:bg-muted'
                )}
              >
                {h}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-1 text-center text-[10px] font-semibold text-muted-foreground">นาที</p>
          <div ref={minRef} className="relative h-36 overflow-y-auto overscroll-contain rounded-xl border border-border p-1 [scrollbar-width:thin]">
            {minuteList.map((n) => pad(n)).map((m) => (
              <button
                key={m}
                type="button"
                data-selected={m === curM}
                onClick={() => onPick(curH || '09', m)}
                className={cn(
                  'block w-full rounded-lg py-1.5 text-center text-sm tabular-nums',
                  m === curM ? 'bg-primary font-bold text-primary-foreground' : 'hover:bg-muted'
                )}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default DateTimeField;
