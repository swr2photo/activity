// components/ActivityCard.tsx
'use client';

import React, { memo, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { ArrowRight, Clock, Users, MapPin, FlaskConical } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { getDepartmentLabel } from '@/types/admin';
import { cn } from '@/lib/utils';
import { TH_LOCALE, thDateFormat } from '@/lib/datetime';

type ActivityCardProps = {
  id: string;
  activityCode: string;
  activityName: string;
  location?: string;
  startDateTime?: any;
  endDateTime?: any;
  maxParticipants?: number;
  currentParticipants?: number;
  bannerUrl?: string;
  bannerColor?: string;
  status: { key: string; label: string; tone: string };
  canOpen: boolean;
  bannerAspect?: string;
  department?: string;
  priority?: boolean;
};

const toDate = (d: any): Date | null => {
  if (!d) return null;
  const dd: Date = d?.toDate?.() ?? (d instanceof Date ? d : new Date(d));
  return Number.isNaN(dd.getTime()) ? null : dd;
};

// สร้าง formatter ครั้งเดียว + ล็อกเวลาไทย ให้ SSR (UTC) และ client ได้ข้อความตรงกัน
const dateFmt = thDateFormat({ day: 'numeric', month: 'short', year: '2-digit' });
const timeFmt = thDateFormat({ hour: '2-digit', minute: '2-digit' });
const dayKeyFmt = thDateFormat({ year: 'numeric', month: '2-digit', day: '2-digit' });

/** วันเวลาแบบอ่านง่าย: วันเดียวกัน → บรรทัดเดียว / ข้ามวัน → สองบรรทัด */
function whenLines(start: Date | null, end: Date | null): string[] {
  if (!start) return ['ยังไม่กำหนดเวลา'];
  const s = `${dateFmt.format(start)} · ${timeFmt.format(start)}`;
  if (!end) return [`${s} น.`];
  if (dayKeyFmt.format(start) === dayKeyFmt.format(end)) return [`${s}–${timeFmt.format(end)} น.`];
  return [`${s} น.`, `ถึง ${dateFmt.format(end)} · ${timeFmt.format(end)} น.`];
}

const STATUS_DOT: Record<string, string> = {
  active: 'bg-emerald-500',
  upcoming: 'bg-sky-500',
  full: 'bg-amber-500',
  ended: 'bg-slate-400',
};

/** พื้นหลังเมื่อไม่มีรูปแบนเนอร์ — ไล่สีนุ่ม ๆ ไม่มีลวดลายรก */
function BannerFallback({ color }: { color?: string }) {
  return (
    <div
      className="absolute inset-0 overflow-hidden"
      style={{
        background: color
          ? `linear-gradient(135deg, color-mix(in srgb, ${color} 78%, #ffffff) 0%, ${color} 100%)`
          : 'linear-gradient(135deg, #3b8fe0 0%, #0a6bcf 55%, #0891b2 100%)',
      }}
    >
      <div className="absolute -right-10 -top-12 h-40 w-40 rounded-full bg-white/10 transition-transform duration-700 group-hover:scale-110" />
      <div className="absolute inset-0 flex items-center justify-center">
        <FlaskConical className="h-12 w-12 text-white/75 transition-transform duration-700 group-hover:-rotate-6" />
      </div>
    </div>
  );
}

const ActivityCard: React.FC<ActivityCardProps> = ({
  activityCode,
  activityName,
  location,
  startDateTime,
  endDateTime,
  maxParticipants,
  currentParticipants,
  bannerUrl,
  bannerColor,
  status,
  canOpen,
  bannerAspect = 'cover',
  department,
  priority = false,
}) => {
  const [imageLoaded, setImageLoaded] = useState(priority);
  const [imageError, setImageError] = useState(false);

  const start = toDate(startDateTime);
  const end = toDate(endDateTime);
  const when = whenLines(start, end);

  const cur = currentParticipants || 0;
  const max = maxParticipants || 0;
  const hasCapacity = max > 0;
  const percent = hasCapacity ? Math.min(100, Math.round((cur / max) * 100)) : 0;
  const almostFull = percent >= 90;
  const showDept =
    department && !['all', 'ทุกสังกัด', 'ไม่ระบุ'].includes(department.trim().toLowerCase());

  const href = `/register?activity=${encodeURIComponent(activityCode)}`;

  return (
    <Card
      className={cn(
        'group relative flex h-full flex-col overflow-hidden rounded-3xl border border-[var(--page-border)] bg-card shadow-[var(--page-shadow)] transition-[translate,box-shadow,border-color] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-1 hover:border-primary/25 hover:shadow-[var(--page-shadow-lg)]',
        !canOpen && 'opacity-[0.94]'
      )}
    >
      {/* ภาพปก — มีแค่สถานะและสังกัด (ไม่มีปฏิทิน/รหัสกิจกรรมบังรูป) */}
      <div className="relative aspect-[16/9] overflow-hidden bg-muted">
        {bannerUrl && !imageError ? (
          <>
            <div className="absolute inset-0" style={{ backgroundColor: bannerColor || 'hsl(var(--muted))' }} />
            <div
              className={cn(
                'absolute inset-0 transition-[scale,opacity] duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.04]',
                imageLoaded ? 'opacity-100' : 'opacity-0'
              )}
            >
              <Image
                src={bannerUrl}
                alt={activityName}
                fill
                priority={priority}
                fetchPriority={priority ? 'high' : 'auto'}
                unoptimized={bannerUrl.startsWith('data:')}
                sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 400px"
                style={{ objectFit: bannerAspect as any }}
                onLoad={() => setImageLoaded(true)}
                onError={() => setImageError(true)}
              />
            </div>
            {!imageLoaded && <Skeleton className="absolute inset-0 h-full w-full rounded-none" />}
          </>
        ) : (
          <BannerFallback color={bannerColor} />
        )}

        {/* เงาบาง ๆ ด้านบนให้ป้ายอ่านง่ายบนทุกภาพ */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/25 to-transparent" />

        <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-white/92 px-2.5 py-1 text-[0.72rem] font-bold text-slate-800 shadow-sm backdrop-blur-md dark:bg-slate-950/75 dark:text-slate-100">
          <span className={cn('h-1.5 w-1.5 rounded-full', STATUS_DOT[status.key] ?? 'bg-slate-400', status.key === 'active' && 'animate-pulse')} />
          {status.label}
        </span>

        {showDept && (
          <span className="absolute right-3 top-3 max-w-[48%] truncate rounded-full bg-white/92 px-2.5 py-1 text-[0.7rem] font-semibold text-slate-700 shadow-sm backdrop-blur-md dark:bg-slate-950/75 dark:text-slate-200">
            {getDepartmentLabel(department!)}
          </span>
        )}
      </div>

      {/* เนื้อหา */}
      <div className="flex flex-grow flex-col p-4 md:p-5">
        <h3 className="line-clamp-2 min-h-[2.6em] text-[1.02rem] font-bold leading-snug text-[var(--page-text)] transition-colors duration-300 group-hover:text-primary md:text-[1.08rem]">
          {activityName}
        </h3>

        <ul className="mt-3 space-y-2 text-[0.83rem] text-[var(--page-text-secondary)]">
          <li className="flex items-start gap-2">
            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-primary/70" />
            <span className="min-w-0">
              {when.map((line, i) => (
                <span key={i} className={cn('block', i === 0 && 'font-semibold text-[var(--page-text)]')}>
                  {line}
                </span>
              ))}
            </span>
          </li>
          {location && (
            <li className="flex items-center gap-2">
              <MapPin className="h-4 w-4 shrink-0 text-primary/70" />
              <span className="truncate">{location}</span>
            </li>
          )}
        </ul>

        {hasCapacity && (
          <div className="mt-4">
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-semibold text-[var(--page-text-secondary)]">
                <Users className="h-3.5 w-3.5" />
                ผู้สมัคร
              </span>
              <span className={cn('font-bold tabular-nums', almostFull ? 'text-rose-600 dark:text-rose-400' : 'text-[var(--page-text)]')}>
                {cur.toLocaleString(TH_LOCALE)} / {max.toLocaleString(TH_LOCALE)}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className={cn('h-full origin-left animate-grow-x rounded-full', almostFull ? 'bg-rose-500' : 'bg-primary/70')}
                style={{ width: `${percent}%` }}
              />
            </div>
          </div>
        )}

        <div className="mt-auto pt-5">
          {canOpen ? (
            <Button asChild className="h-11 w-full rounded-xl text-[0.92rem] font-bold">
              <Link href={href} prefetch={false}>
                ลงทะเบียนเข้าร่วม
                <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-0.5" />
              </Link>
            </Button>
          ) : (
            <Button asChild variant="outline" className="h-11 w-full rounded-xl border-[var(--page-border)] text-[0.92rem] font-semibold">
              <Link href={href} prefetch={false}>
                ดูรายละเอียด
              </Link>
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
};

/** memo: การ์ดไม่ re-render เมื่อพิมพ์ค้นหาแล้วผลลัพธ์เดิมยังอยู่ */
const sameProps = (a: ActivityCardProps, b: ActivityCardProps) => {
  for (const k of Object.keys(b) as (keyof ActivityCardProps)[]) {
    if (k === "status") {
      if (a.status.key !== b.status.key || a.status.label !== b.status.label) return false;
    } else if (a[k] !== b[k]) {
      return false;
    }
  }
  return Object.keys(a).length === Object.keys(b).length;
};

export default memo(ActivityCard, sameProps);
