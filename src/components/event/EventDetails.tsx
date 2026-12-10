'use client';

import React, { useEffect, useState } from 'react';
import { Backpack, CalendarPlus, Check, Clock, ListChecks, MapPin, Navigation, Shirt } from 'lucide-react';
import {
  dateParts,
  dayKey,
  eventPhase,
  fullDate,
  googleCalendarUrl,
  mapEmbedUrl,
  mapLinkUrl,
  splitList,
  timeOf as time,
  type EventDetailsData,
  type ScheduleItem,
} from '@/lib/eventDetails';
export { eventWhenShort, hasEventDetails, type EventDetailsData } from '@/lib/eventDetails';
import { formatThai } from '@/lib/datetime';
import { cn } from '@/lib/utils';

/* ───────────────────────── hooks ───────────────────────── */

/** เวลาปัจจุบัน (อัปเดตทุกนาที) — เริ่มเป็น null เพื่อไม่ให้ค่าบนเซิร์ฟเวอร์กับเบราว์เซอร์ต่างกัน */
function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const first = setTimeout(() => setNow(Date.now()), 0);
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [intervalMs]);
  return now;
}

/** หน่วงค่า (ใช้กับแผนที่ในหน้าแอดมิน ไม่ให้ iframe โหลดใหม่ทุกตัวอักษร) */
function useDebounced<T>(value: T, ms = 700) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/* ───────────────────────── ชิ้นส่วนเล็ก ───────────────────────── */

const tint = (pct: number) => `color-mix(in oklab, var(--acc-a, #0a6bcf) ${pct}%, transparent)`;

function SectionTitle({ icon: Icon, children, aside }: { icon: React.ElementType; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--page-text)]">
        <span className="signup-accent-text flex h-7 w-7 items-center justify-center rounded-lg" style={{ background: tint(12) }}>
          <Icon className="h-4 w-4" />
        </span>
        {children}
      </h3>
      {aside}
    </div>
  );
}

const pill =
  'motion-trigger inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold transition-[background-color,transform] active:scale-[0.97]';

/** ข้อความอิสระ: แยกย่อหน้าตามบรรทัดว่าง */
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

/* ───────────────────────── 1) แถบวันเวลา (กราฟิกตามธีม) ───────────────────────── */

function WhenHero({ data, now }: { data: EventDetailsData; now: number | null }) {
  const s = new Date(data.eventStartsAt!);
  const e = data.eventEndsAt ? new Date(data.eventEndsAt) : null;
  const multiDay = e ? dayKey(s) !== dayKey(e) : false;
  const p = dateParts(s);
  const phase = now !== null ? eventPhase(data.eventStartsAt, data.eventEndsAt, now) : null;
  const cal = googleCalendarUrl(data);

  return (
    <div className="signup-accent-bg relative isolate overflow-hidden rounded-2xl p-4 text-white shadow-[0_10px_30px_-12px_color-mix(in_oklab,var(--acc-a,#0a6bcf)_60%,transparent)] sm:p-5">
      {/* ลวดลายพื้นหลัง: วงโคจร + จุดดาว */}
      <svg aria-hidden viewBox="0 0 400 160" preserveAspectRatio="xMaxYMid slice" className="pointer-events-none absolute inset-0 -z-10 h-full w-full">
        <defs>
          <radialGradient id="eh-glow" cx="85%" cy="20%" r="65%">
            <stop offset="0%" stopColor="#fff" stopOpacity="0.3" />
            <stop offset="100%" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="400" height="160" fill="url(#eh-glow)" />
        <g fill="none" stroke="#fff" strokeOpacity="0.18" strokeWidth="1.2">
          <ellipse cx="340" cy="70" rx="110" ry="34" transform="rotate(-16 340 70)" />
          <ellipse cx="340" cy="70" rx="110" ry="34" transform="rotate(44 340 70)" />
          <circle cx="30" cy="150" r="70" strokeOpacity="0.12" />
        </g>
        <g fill="#fff">
          <circle cx="340" cy="70" r="7" fillOpacity="0.7" />
          <circle cx="250" cy="40" r="2.5" fillOpacity="0.6" />
          <circle cx="388" cy="128" r="3" fillOpacity="0.5" />
        </g>
      </svg>

      <div className="flex items-center gap-4">
        {/* ปฏิทินกราฟิก */}
        <div className="w-[76px] shrink-0 overflow-hidden rounded-2xl bg-white text-center text-slate-900 shadow-lg ring-1 ring-black/5 sm:w-[84px]">
          <div className="signup-accent-bg py-1 text-[11px] font-bold uppercase tracking-wide text-white">{p.month}</div>
          <div className="pb-0.5 pt-1 text-[2rem] font-extrabold leading-none tabular-nums sm:text-[2.25rem]">{p.day}</div>
          <div className="pb-1.5 text-[11px] font-semibold text-slate-500">{p.weekday}</div>
        </div>

        <div className="min-w-0 flex-1">
          {phase && (
            <span
              className={cn(
                'mb-1.5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold',
                phase.phase === 'past' ? 'bg-black/20 text-white/85' : 'bg-white/20 text-white'
              )}
            >
              {phase.phase === 'live' && (
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-white" />
                </span>
              )}
              {phase.label}
            </span>
          )}
          <p className="truncate text-sm font-semibold text-white/90">{fullDate(s)}</p>
          {multiDay && e && <p className="truncate text-xs text-white/75">ถึง {fullDate(e)}</p>}
          <p className="mt-0.5 flex items-center gap-1.5 text-xl font-extrabold tabular-nums sm:text-2xl">
            <Clock className="h-5 w-5 shrink-0 opacity-80" />
            {time(s)}
            {e ? `–${time(e)}` : ''} น.
          </p>
        </div>
      </div>

      {cal && (
        <div className="mt-3.5 flex flex-wrap gap-2">
          <a href={cal} target="_blank" rel="noopener noreferrer" className={cn(pill, 'bg-white text-slate-900 hover:bg-white/90')}>
            <CalendarPlus className="mi mi-pop h-4 w-4" />
            เพิ่มลงปฏิทิน
          </a>
        </div>
      )}
    </div>
  );
}

/* ───────────────────────── 2) สถานที่ + แผนที่ ───────────────────────── */

function PlaceCard({ location, mapUrl }: { location: string | null; mapUrl: string | null }) {
  const embed = useDebounced(mapEmbedUrl(location, mapUrl));
  const link = mapLinkUrl(location, mapUrl);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const loaded = loadedSrc === embed;

  return (
    <section>
      <SectionTitle icon={MapPin}>สถานที่</SectionTitle>
      <div className="overflow-hidden rounded-2xl border border-[var(--page-border)] bg-[var(--page-card-solid)]">
        {embed && (
          <div className="relative aspect-[16/9] w-full overflow-hidden sm:aspect-[16/7]" style={{ background: tint(8) }}>
            {/* ภาพแทนระหว่างโหลดแผนที่ */}
            {!loaded && <MapPlaceholder />}
            <iframe
              key={embed}
              src={embed}
              title={`แผนที่: ${location ?? 'สถานที่จัดงาน'}`}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              onLoad={() => setLoadedSrc(embed)}
              className={cn('absolute inset-0 h-full w-full border-0 transition-opacity duration-500', loaded ? 'opacity-100' : 'opacity-0')}
            />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3 p-3.5 sm:p-4">
          <span className="signup-accent-bg flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white shadow-md">
            <MapPin className="h-5 w-5" />
          </span>
          <p className="min-w-0 flex-1 break-words text-sm font-semibold leading-snug text-[var(--page-text)]">
            {location || 'ดูตำแหน่งบนแผนที่'}
          </p>
          {link && (
            <a href={link} target="_blank" rel="noopener noreferrer" className={cn(pill, 'signup-accent-bg text-white shadow-sm hover:brightness-110')}>
              <Navigation className="mi mi-nudge h-4 w-4" />
              นำทาง
            </a>
          )}
        </div>
      </div>
    </section>
  );
}

/** กราฟิกแผนที่ตามโทนสี (แสดงระหว่างรอ iframe) */
function MapPlaceholder() {
  return (
    <svg aria-hidden viewBox="0 0 400 180" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
      <g stroke="var(--acc-a, #0a6bcf)" strokeOpacity="0.18" strokeWidth="10" fill="none" strokeLinecap="round">
        <path d="M-10 120 C 80 100, 140 150, 230 110 S 360 60, 420 80" />
        <path d="M120 -10 L 150 200" strokeWidth="6" />
        <path d="M300 -10 C 280 60, 320 120, 290 200" strokeWidth="6" />
      </g>
      <g transform="translate(200 82)">
        <ellipse cx="0" cy="30" rx="16" ry="5" fill="var(--acc-a, #0a6bcf)" fillOpacity="0.2" />
        <path d="M0 28 C -14 10, -18 2, -18 -6 A 18 18 0 1 1 18 -6 C 18 2, 14 10, 0 28 Z" fill="var(--acc-a, #0a6bcf)" className="animate-pulse" />
        <circle cx="0" cy="-6" r="6.5" fill="#fff" />
      </g>
    </svg>
  );
}

/* ───────────────────────── 3) กำหนดการ (ไทม์ไลน์) ───────────────────────── */

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** หาช่วงที่กำลังเกิดขึ้น (เฉพาะวันงาน และงานวันเดียว) */
function activeIndex(items: ScheduleItem[], startsAt: string | null, endsAt: string | null, now: number | null): number {
  if (now === null || !startsAt) return -1;
  const s = new Date(startsAt);
  const e = endsAt ? new Date(endsAt) : null;
  if (e && dayKey(s) !== dayKey(e)) return -1;
  if (dayKey(new Date(now)) !== dayKey(s)) return -1;
  const nowMin = toMin(formatThai(new Date(now), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }));
  let idx = -1;
  items.forEach((it, i) => {
    if (!it.time) return;
    const start = toMin(it.time);
    const next = items.slice(i + 1).find((x) => x.time);
    const end = it.end ? toMin(it.end) : next ? toMin(next.time) : e ? toMin(time(e)) : start + 60;
    if (nowMin >= start && nowMin < end) idx = i;
  });
  return idx;
}

function ScheduleTimeline({ items, startsAt, endsAt, now }: { items: ScheduleItem[]; startsAt: string | null; endsAt: string | null; now: number | null }) {
  const active = activeIndex(items, startsAt, endsAt, now);
  const total = items.length;

  return (
    <section>
      <SectionTitle
        icon={ListChecks}
        aside={<span className="text-[11px] font-semibold text-[var(--page-text-secondary)]">{total.toLocaleString('th-TH')} ช่วง</span>}
      >
        กำหนดการ
      </SectionTitle>
      <ol className="relative overflow-hidden rounded-2xl border border-[var(--page-border)] bg-[var(--page-card-solid)]">
        {items.map((it, i) => {
          const isActive = i === active;
          const isDone = active >= 0 && i < active;
          return (
            <li
              key={i}
              className={cn(
                'relative grid grid-cols-[4.75rem_1.25rem_minmax(0,1fr)] gap-x-2 px-3 py-3 sm:grid-cols-[5.5rem_1.25rem_minmax(0,1fr)] sm:px-4',
                i > 0 && 'border-t border-[var(--page-border)]'
              )}
              style={isActive ? { background: tint(9) } : undefined}
            >
              {/* เวลา */}
              <div className="pt-0.5 text-right">
                {it.time ? (
                  <>
                    <span className={cn('block text-sm font-extrabold tabular-nums', isActive ? 'signup-accent-text' : 'text-[var(--page-text)]', isDone && 'opacity-50')}>
                      {it.time}
                    </span>
                    {it.end && <span className="block text-[11px] tabular-nums text-[var(--page-text-secondary)]">ถึง {it.end}</span>}
                  </>
                ) : (
                  <span className="text-xs text-[var(--page-text-secondary)]">—</span>
                )}
              </div>

              {/* เส้นไทม์ไลน์ + จุด */}
              <div className="relative flex justify-center">
                <span
                  aria-hidden
                  className={cn('absolute w-0.5', i === 0 ? 'top-2' : '-top-3', i === total - 1 ? 'h-2' : '-bottom-3')}
                  style={{ background: tint(isDone || isActive ? 55 : 22) }}
                />
                <span
                  aria-hidden
                  className={cn(
                    'relative mt-1 flex h-3.5 w-3.5 items-center justify-center rounded-full ring-4 ring-[var(--page-card-solid)]',
                    isActive || isDone ? 'signup-accent-bg' : 'border-2 bg-[var(--page-card-solid)]'
                  )}
                  style={isActive || isDone ? undefined : { borderColor: tint(60) }}
                >
                  {isActive && <span className="signup-accent-bg absolute inline-flex h-full w-full animate-ping rounded-full opacity-60" />}
                </span>
              </div>

              {/* หัวข้อ */}
              <div className={cn('min-w-0', isDone && 'opacity-60')}>
                <p className="break-words text-sm font-bold leading-snug text-[var(--page-text)]">
                  {it.title}
                  {isActive && (
                    <span className="signup-accent-bg ml-2 inline-flex translate-y-[-1px] items-center rounded-full px-2 py-0.5 align-middle text-[10px] font-bold text-white">
                      ตอนนี้
                    </span>
                  )}
                </p>
                {it.note && <p className="mt-0.5 whitespace-pre-line break-words text-xs leading-relaxed text-[var(--page-text-secondary)]">{it.note}</p>}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/* ───────────────────────── 4) การแต่งกาย + สิ่งที่ต้องเตรียม ───────────────────────── */

function PrepCards({ dress, bring }: { dress: string | null; bring: string | null }) {
  const items = splitList(bring);
  return (
    <section className={cn('grid gap-3', dress && bring && 'sm:grid-cols-2')}>
      {dress && (
        <div className="rounded-2xl border border-[var(--page-border)] p-3.5" style={{ background: tint(5) }}>
          <SectionTitle icon={Shirt}>การแต่งกาย</SectionTitle>
          <p className="break-words text-sm font-semibold leading-relaxed text-[var(--page-text)]">{dress}</p>
        </div>
      )}
      {bring && (
        <div className="rounded-2xl border border-[var(--page-border)] p-3.5" style={{ background: tint(5) }}>
          <SectionTitle icon={Backpack}>สิ่งที่ต้องเตรียม</SectionTitle>
          {items.length > 1 ? (
            <ul className="space-y-1.5">
              {items.map((x, i) => (
                <li key={i} className="flex items-start gap-2 text-sm font-semibold text-[var(--page-text)]">
                  <span className="signup-accent-bg mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-white">
                    <Check className="h-3 w-3" strokeWidth={3} />
                  </span>
                  <span className="min-w-0 break-words">{x}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="whitespace-pre-line break-words text-sm font-semibold leading-relaxed text-[var(--page-text)]">{bring}</p>
          )}
        </div>
      )}
    </section>
  );
}

/* ───────────────────────── รวม ───────────────────────── */

/**
 * รายละเอียดงานแบบกราฟิก (ใช้โทนสีของฟอร์มผ่าน --acc-a/b/c):
 * วันเวลา (ปฏิทิน + นับถอยหลัง) → สถานที่ (แผนที่ฝัง + นำทาง) → กำหนดการ (ไทม์ไลน์) → การแต่งกาย/สิ่งที่ต้องเตรียม → ข้อความเพิ่มเติม
 */
export default function EventDetails({ data, className }: { data: EventDetailsData; className?: string }) {
  const now = useNow();
  const schedule = (data.eventSchedule ?? []).filter((x) => x.title.trim());
  const hasPlace = Boolean(data.eventLocation?.trim() || data.eventMapUrl?.trim());

  return (
    <div className={cn('space-y-5', className)}>
      {data.eventStartsAt && <WhenHero data={data} now={now} />}
      {hasPlace && <PlaceCard location={data.eventLocation} mapUrl={data.eventMapUrl} />}
      {schedule.length > 0 && <ScheduleTimeline items={schedule} startsAt={data.eventStartsAt} endsAt={data.eventEndsAt} now={now} />}
      {(data.eventDress || data.eventBring) && <PrepCards dress={data.eventDress} bring={data.eventBring} />}
      {data.description?.trim() && (
        <div
          className={cn(
            'text-sm leading-relaxed text-[var(--page-text-secondary)]',
            (data.eventStartsAt || hasPlace || schedule.length > 0 || data.eventDress || data.eventBring) && 'border-t border-[var(--page-border)] pt-4'
          )}
        >
          <Paragraphs text={data.description} />
        </div>
      )}
    </div>
  );
}
