'use client';

import React from 'react';
import { Backpack, CalendarDays, CalendarPlus, Clock, MapPin, Navigation, Shirt } from 'lucide-react';
import { dayKey, fullDate, googleCalendarUrl, timeOf as time, type EventDetailsData } from '@/lib/eventDetails';
export { eventWhenShort, hasEventDetails, type EventDetailsData } from '@/lib/eventDetails';
import { cn } from '@/lib/utils';

/** ข้อความอิสระ: แยกย่อหน้าตามบรรทัดว่าง (ไม่ให้ช่องว่างห่างเกิน) */
function Paragraphs({ text }: { text: string }) {
  const paras = text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  return (
    <div className="space-y-2">
      {paras.map((p, i) => (
        <p key={i} className="whitespace-pre-line break-words">
          {p}
        </p>
      ))}
    </div>
  );
}

function Row({ icon: Icon, label, children }: { icon: React.ElementType; label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="signup-accent-text flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[color-mix(in_oklab,var(--acc-a,#0a6bcf)_10%,transparent)]">
        <Icon className="h-[18px] w-[18px]" />
      </span>
      <div className="min-w-0 pt-0.5">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--page-text-secondary)]">{label}</p>
        <div className="break-words text-sm font-semibold text-[var(--page-text)]">{children}</div>
      </div>
    </div>
  );
}

/** รายละเอียดงานแบบเป็นระเบียบ: วัน / เวลา / สถานที่ / การแต่งกาย / สิ่งที่ต้องเตรียม + ข้อความเพิ่มเติม */
export default function EventDetails({ data, className }: { data: EventDetailsData; className?: string }) {
  const s = data.eventStartsAt ? new Date(data.eventStartsAt) : null;
  const e = data.eventEndsAt ? new Date(data.eventEndsAt) : null;
  const sameDay = s && e ? dayKey(s) === dayKey(e) : true;
  const cal = googleCalendarUrl(data);
  const hasRows = Boolean(s || data.eventLocation || data.eventDress || data.eventBring);

  return (
    <div className={cn('space-y-4', className)}>
      {hasRows && (
        <div className="grid gap-3.5 sm:grid-cols-2">
          {s && (
            <Row icon={CalendarDays} label="วันที่">
              {fullDate(s)}
              {e && !sameDay && <span className="block font-normal text-[var(--page-text-secondary)]">ถึง {fullDate(e)}</span>}
            </Row>
          )}
          {s && (
            <Row icon={Clock} label="เวลา">
              {time(s)}
              {e ? `–${time(e)}` : ''} น.
            </Row>
          )}
          {data.eventLocation && (
            <Row icon={MapPin} label="สถานที่">
              {data.eventLocation}
            </Row>
          )}
          {data.eventDress && (
            <Row icon={Shirt} label="การแต่งกาย">
              {data.eventDress}
            </Row>
          )}
          {data.eventBring && (
            <Row icon={Backpack} label="สิ่งที่ต้องเตรียม">
              <span className="whitespace-pre-line">{data.eventBring}</span>
            </Row>
          )}
        </div>
      )}

      {(cal || data.eventMapUrl) && (
        <div className="flex flex-wrap gap-2">
          {cal && (
            <a
              href={cal}
              target="_blank"
              rel="noopener noreferrer"
              className="motion-trigger inline-flex items-center gap-1.5 rounded-full border border-[var(--page-border)] px-3 py-1.5 text-xs font-semibold text-[var(--page-text)] transition-colors hover:border-primary/40 hover:text-primary"
            >
              <CalendarPlus className="mi mi-pop h-4 w-4" />
              เพิ่มลงปฏิทิน
            </a>
          )}
          {data.eventMapUrl && (
            <a
              href={data.eventMapUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="motion-trigger inline-flex items-center gap-1.5 rounded-full border border-[var(--page-border)] px-3 py-1.5 text-xs font-semibold text-[var(--page-text)] transition-colors hover:border-primary/40 hover:text-primary"
            >
              <Navigation className="mi mi-nudge h-4 w-4" />
              เปิดแผนที่
            </a>
          )}
        </div>
      )}

      {data.description?.trim() && (
        <div className={cn('text-sm leading-relaxed text-[var(--page-text-secondary)]', hasRows && 'border-t border-[var(--page-border)] pt-4')}>
          <Paragraphs text={data.description} />
        </div>
      )}
    </div>
  );
}
