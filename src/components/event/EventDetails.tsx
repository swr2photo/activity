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

/* ───────────────────────── 1) แถบวันเวลา (โทนอ่อน + หน้าปัดนาฬิกาแสดงช่วงเวลางาน) ───────────────────────── */

/** "17:30" → นาทีบนหน้าปัด 12 ชม. */
const dialMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return ((h % 12) * 60 + m) % 720;
};
const polar = (r: number, min: number) => {
  const a = (min / 720) * Math.PI * 2 - Math.PI / 2;
  return { x: 100 + r * Math.cos(a), y: 100 + r * Math.sin(a) };
};

/** หน้าปัดนาฬิกา: เข็มชี้เวลาเริ่ม + ส่วนโค้งแสดงช่วงเวลาของงาน (เฉพาะงานไม่เกิน 12 ชม.) */
function ClockArt({ start, end, className }: { start: Date; end: Date | null; className?: string }) {
  const sMin = dialMin(time(start));
  const durMin = end ? Math.round((end.getTime() - start.getTime()) / 60_000) : 0;
  const showArc = durMin > 0 && durMin < 720;
  const a0 = polar(84, sMin);
  const a1 = polar(84, sMin + durMin);
  const hourHand = polar(46, sMin);
  const minuteHand = polar(66, (sMin % 60) * 12);
  return (
    <svg aria-hidden viewBox="0 0 200 200" className={className}>
      <circle cx="100" cy="100" r="96" fill="var(--page-card-solid)" fillOpacity="0.55" />
      <circle cx="100" cy="100" r="96" fill="none" stroke="var(--acc-a, #0a6bcf)" strokeOpacity="0.18" strokeWidth="2" />
      {Array.from({ length: 60 }, (_, i) => {
        const major = i % 5 === 0;
        const p0 = polar(major ? 74 : 79, i * 12);
        const p1 = polar(88, i * 12);
        return (
          <line
            key={i}
            x1={p0.x}
            y1={p0.y}
            x2={p1.x}
            y2={p1.y}
            stroke="var(--acc-a, #0a6bcf)"
            strokeOpacity={major ? 0.35 : 0.14}
            strokeWidth={major ? 2.4 : 1.2}
            strokeLinecap="round"
          />
        );
      })}
      {showArc && (
        <path
          d={`M${a0.x} ${a0.y} A84 84 0 ${durMin > 360 ? 1 : 0} 1 ${a1.x} ${a1.y}`}
          fill="none"
          stroke="var(--acc-a, #0a6bcf)"
          strokeOpacity="0.42"
          strokeWidth="9"
          strokeLinecap="round"
        />
      )}
      <line x1="100" y1="100" x2={hourHand.x} y2={hourHand.y} stroke="var(--page-text)" strokeOpacity="0.55" strokeWidth="5" strokeLinecap="round" />
      <line x1="100" y1="100" x2={minuteHand.x} y2={minuteHand.y} stroke="var(--page-text)" strokeOpacity="0.4" strokeWidth="3" strokeLinecap="round" />
      <circle cx="100" cy="100" r="5.5" fill="var(--acc-a, #0a6bcf)" />
    </svg>
  );
}

function WhenHero({ data, now }: { data: EventDetailsData; now: number | null }) {
  const s = new Date(data.eventStartsAt!);
  const e = data.eventEndsAt ? new Date(data.eventEndsAt) : null;
  const multiDay = e ? dayKey(s) !== dayKey(e) : false;
  const p = dateParts(s);
  const phase = now !== null ? eventPhase(data.eventStartsAt, data.eventEndsAt, now) : null;
  const cal = googleCalendarUrl(data);

  return (
    <div
      className="relative isolate overflow-hidden rounded-2xl border p-4 sm:p-5"
      style={{ borderColor: tint(20), background: `linear-gradient(120deg, ${tint(11)}, ${tint(4)} 55%, transparent)` }}
    >
      {/* หน้าปัดนาฬิกาแสดงเวลางาน (กราฟิกประกอบด้านขวา) */}
      <ClockArt
        start={s}
        end={multiDay ? null : e}
        className="pointer-events-none absolute -right-8 top-1/2 -z-10 h-44 w-44 -translate-y-1/2 opacity-90 sm:-right-4 sm:h-52 sm:w-52"
      />

      <div className="flex items-center gap-4 pr-16 sm:pr-40">
        {/* ปฏิทินฉีก */}
        <div
          className="w-[72px] shrink-0 overflow-hidden rounded-2xl border bg-[var(--page-card-solid)] text-center shadow-sm sm:w-[80px]"
          style={{ borderColor: tint(22) }}
        >
          <div className="signup-accent-text py-1 text-[11px] font-bold tracking-wide" style={{ background: tint(13) }}>
            {p.month}
          </div>
          <div className="pt-1 text-[1.9rem] font-extrabold leading-none tabular-nums text-[var(--page-text)] sm:text-[2.15rem]">{p.day}</div>
          <div className="pb-1.5 pt-0.5 text-[11px] font-semibold text-[var(--page-text-secondary)]">{p.weekday}</div>
        </div>

        <div className="min-w-0 flex-1">
          {phase && (
            <span
              className={cn(
                'mb-1.5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold',
                phase.phase === 'live'
                  ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                  : phase.phase === 'past'
                    ? 'bg-muted text-muted-foreground'
                    : 'signup-accent-text'
              )}
              style={phase.phase === 'live' || phase.phase === 'past' ? undefined : { background: tint(12) }}
            >
              {phase.phase === 'live' && (
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-70" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                </span>
              )}
              {phase.label}
            </span>
          )}
          <p className="truncate text-sm font-semibold text-[var(--page-text-secondary)]">{fullDate(s)}</p>
          {multiDay && e && <p className="truncate text-xs text-[var(--page-text-secondary)]">ถึง {fullDate(e)}</p>}
          <p className="mt-0.5 flex items-center gap-1.5 text-xl font-extrabold tabular-nums text-[var(--page-text)] sm:text-2xl">
            <Clock className="signup-accent-text h-5 w-5 shrink-0" />
            {time(s)}
            {e && !multiDay ? `–${time(e)}` : ''} น.
          </p>
        </div>
      </div>

      {cal && (
        <div className="mt-3.5 flex flex-wrap gap-2">
          <a
            href={cal}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(pill, 'border bg-[var(--page-card-solid)] text-[var(--page-text)] shadow-sm hover:bg-[var(--page-bg)]')}
            style={{ borderColor: tint(22) }}
          >
            <CalendarPlus className="signup-accent-text mi mi-pop h-4 w-4" />
            เพิ่มลงปฏิทิน
          </a>
        </div>
      )}
    </div>
  );
}

/* ───────────────────────── 2) สถานที่ + แผนที่ ───────────────────────── */

function PlaceCard({ location, room, mapUrl }: { location: string | null; room?: string | null; mapUrl: string | null }) {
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
              title={`แผนที่: ${location?.trim() || room?.trim() || 'สถานที่จัดงาน'}`}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              onLoad={() => setLoadedSrc(embed)}
              className={cn('absolute inset-0 h-full w-full border-0 transition-opacity duration-500', loaded ? 'opacity-100' : 'opacity-0')}
            />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3 p-3.5 sm:p-4">
          <span className="signup-accent-text flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ background: tint(12) }}>
            <MapPin className="h-5 w-5" />
          </span>
          {/* ห้อง/จุดจัดงานจริง (เด่น) แยกจากตำแหน่งบนแผนที่ (รอง) — กันเข้าใจผิดว่าชื่อหมุดคือห้องจัดงาน */}
          <div className="min-w-0 flex-1">
            {room?.trim() ? (
              <>
                <p className="text-[11px] font-semibold text-[var(--page-text-secondary)]">ห้อง / จุดจัดกิจกรรม</p>
                <p className="break-words text-sm font-bold leading-snug text-[var(--page-text)]">{room.trim()}</p>
                {location?.trim() && location.trim() !== room.trim() && (
                  <p className="mt-1 break-words text-xs leading-snug text-[var(--page-text-secondary)]">
                    ตำแหน่งบนแผนที่: {location.trim()}
                  </p>
                )}
              </>
            ) : (
              <p className="break-words text-sm font-semibold leading-snug text-[var(--page-text)]">{location?.trim() || 'ดูตำแหน่งบนแผนที่'}</p>
            )}
          </div>
          {link && (
            <a
              href={link}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(pill, 'bg-[var(--acc-a,#0a6bcf)] text-white shadow-sm hover:brightness-110')}
            >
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
                    isActive || isDone ? 'bg-[var(--acc-a,#0a6bcf)]' : 'border-2 bg-[var(--page-card-solid)]'
                  )}
                  style={isActive || isDone ? undefined : { borderColor: tint(60) }}
                >
                  {isActive && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--acc-a,#0a6bcf)] opacity-50" />}
                </span>
              </div>

              {/* หัวข้อ */}
              <div className={cn('min-w-0', isDone && 'opacity-60')}>
                <p className="break-words text-sm font-bold leading-snug text-[var(--page-text)]">
                  {it.title}
                  {isActive && (
                    <span className="ml-2 inline-flex translate-y-[-1px] items-center rounded-full bg-[var(--acc-a,#0a6bcf)] px-2 py-0.5 align-middle text-[10px] font-bold text-white">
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
                  <span className="signup-accent-text mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full" style={{ background: tint(16) }}>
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
  const hasPlace = Boolean(data.eventLocation?.trim() || data.eventRoom?.trim() || data.eventMapUrl?.trim());

  return (
    <div className={cn('space-y-5', className)}>
      {data.eventStartsAt && <WhenHero data={data} now={now} />}
      {hasPlace && <PlaceCard location={data.eventLocation} room={data.eventRoom} mapUrl={data.eventMapUrl} />}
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
