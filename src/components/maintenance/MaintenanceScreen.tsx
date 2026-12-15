'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardPenLine,
  Eye,
  History,
  Home,
  Info,
  PowerOff,
  RefreshCw,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import { BrandLogo } from '@/components/BrandMark';
import DeferredNavbar from '@/components/DeferredNavbar';
import Footer from '@/components/Footer';
import ThemeToggle from '@/components/common/ThemeToggle';
import AuroraBackground from '@/components/graphics/AuroraBackground';
import ScienceOrbit from '@/components/graphics/ScienceOrbit';
import SccMascot from '@/components/graphics/SccMascot';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type MaintenanceScreenProps = {
  mode: 'site' | 'activities';
  title: string;
  message: string;
  resumeAt?: string | null;
  contactNote?: string;
  showAlternativeLinks?: boolean;
  /** แสดงแถบแจ้งเตือนโหมดตัวอย่างเมื่อแอดมินกดเปิดดูตัวอย่าง */
  isPreview?: boolean;
  /** กรณีเปิด /maintenance โดยตรงขณะที่เว็บไซต์เปิดใช้งานปกติแล้ว */
  isAlreadyOpen?: boolean;
};

type CountdownParts = {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  reached: boolean;
};

function splitRemaining(diffMs: number): CountdownParts {
  if (diffMs <= 0) {
    return { days: 0, hours: 0, minutes: 0, seconds: 0, reached: true };
  }
  const totalSec = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSec / 86_400);
  const hours = Math.floor((totalSec % 86_400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  return { days, hours, minutes, seconds, reached: false };
}

function formatThaiResumeDate(iso: string): string | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  try {
    const datePart = new Intl.DateTimeFormat('th-TH', {
      timeZone: 'Asia/Bangkok',
      weekday: 'short',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(d);
    const timePart = new Intl.DateTimeFormat('th-TH', {
      timeZone: 'Asia/Bangkok',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d);
    return `${datePart} เวลา ${timePart} น.`;
  } catch {
    return d.toLocaleString('th-TH');
  }
}

export default function MaintenanceScreen({
  mode,
  title,
  message,
  resumeAt = null,
  contactNote = '',
  showAlternativeLinks = true,
  isPreview = false,
  isAlreadyOpen = false,
}: MaintenanceScreenProps) {
  const isSiteMode = mode === 'site';
  const [reloading, setReloading] = useState(false);
  const [countdown, setCountdown] = useState<CountdownParts | null>(null);

  const resumeLabel = useMemo(
    () => (resumeAt ? formatThaiResumeDate(resumeAt) : null),
    [resumeAt]
  );

  useEffect(() => {
    if (!resumeAt) return;
    const targetMs = Date.parse(resumeAt);
    if (!Number.isFinite(targetMs)) return;

    const tick = () => setCountdown(splitRemaining(targetMs - Date.now()));
    const initId = window.setTimeout(tick, 0);
    const id = window.setInterval(tick, 1000);
    return () => {
      window.clearTimeout(initId);
      window.clearInterval(id);
    };
  }, [resumeAt]);

  const handleReload = () => {
    setReloading(true);
    window.location.reload();
  };

  const cardBody = (
    <div className="relative z-10 mx-auto flex w-full max-w-2xl flex-col items-center">
      {isPreview && (
        <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-sky-500/30 bg-sky-500/12 px-4 py-1.5 text-xs font-semibold text-sky-700 shadow-xs backdrop-blur-md dark:text-sky-300">
          <Eye className="h-3.5 w-3.5" />
          โหมดตัวอย่าง ({isSiteMode ? 'ปิดเว็บไซต์ชั่วคราวทั้งเว็บ' : 'ปิดปรับปรุงหน้ากิจกรรม'})
        </div>
      )}

      <div className="w-full overflow-hidden rounded-3xl border border-[var(--page-border)] bg-[var(--page-card-solid)] shadow-[var(--page-shadow-lg)] backdrop-blur-xl">
        {/* ส่วนหัวพร้อม Mascot และแถบสถานะ */}
        <div
          className={cn(
            'relative overflow-hidden border-b border-[var(--page-border)] px-6 pb-7 pt-8 text-center sm:px-10',
            isAlreadyOpen
              ? 'bg-gradient-to-br from-emerald-500/12 via-teal-500/8 to-transparent'
              : isSiteMode
                ? 'bg-gradient-to-br from-rose-500/12 via-amber-500/8 to-transparent'
                : 'bg-gradient-to-br from-amber-500/14 via-sky-500/8 to-transparent'
          )}
        >
          <ScienceOrbit className="pointer-events-none absolute -right-10 -top-10 h-44 w-44 opacity-45" />

          <div className="relative mx-auto flex flex-col items-center">
            <span
              className={cn(
                'inline-flex items-center gap-2 rounded-full border px-3.5 py-1 text-xs font-bold tracking-wide',
                isAlreadyOpen
                  ? 'border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                  : isSiteMode
                    ? 'border-rose-500/30 bg-rose-500/12 text-rose-700 dark:text-rose-300'
                    : 'border-amber-500/35 bg-amber-500/12 text-amber-800 dark:text-amber-300'
              )}
            >
              <span
                className={cn(
                  'h-2 w-2 rounded-full',
                  isAlreadyOpen
                    ? 'bg-emerald-500'
                    : isSiteMode
                      ? 'animate-pulse bg-rose-500'
                      : 'animate-pulse bg-amber-500'
                )}
              />
              {isAlreadyOpen ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  เว็บไซต์เปิดให้บริการตามปกติแล้ว
                </>
              ) : isSiteMode ? (
                <>
                  <PowerOff className="h-3.5 w-3.5" />
                  ปิดให้บริการชั่วคราว
                </>
              ) : (
                <>
                  <Wrench className="h-3.5 w-3.5" />
                  กำลังปิดปรับปรุงหน้ากิจกรรม
                </>
              )}
            </span>

            <div className="mt-4 flex items-center justify-center">
              <div
                className={cn(
                  'relative flex h-28 w-28 items-center justify-center rounded-3xl border shadow-sm sm:h-32 sm:w-32',
                  isAlreadyOpen
                    ? 'border-emerald-500/20 bg-emerald-500/8'
                    : isSiteMode
                      ? 'border-rose-500/20 bg-rose-500/8'
                      : 'border-amber-500/25 bg-amber-500/8'
                )}
              >
                <SccMascot
                  mood={isAlreadyOpen ? 'success' : 'maintenance'}
                  className="h-24 w-24 sm:h-28 sm:w-28"
                />
              </div>
            </div>

            <h1 className="mt-5 font-display text-2xl font-extrabold tracking-tight text-[var(--page-text)] sm:text-3xl">
              {isAlreadyOpen ? 'ระบบกลับมาเปิดใช้งานแล้ว' : title}
            </h1>

            <p className="mt-2.5 max-w-lg whitespace-pre-line text-sm leading-relaxed text-[var(--page-text-secondary)] sm:text-[0.95rem]">
              {isAlreadyOpen
                ? 'การปิดปรับปรุงเสร็จสิ้นแล้ว คุณสามารถกดปุ่มด้านล่างเพื่อเข้าสู่เว็บไซต์ได้ทันที'
                : message}
            </p>
          </div>
        </div>

        {/* เนื้อหาด้านล่าง: เวลานับถอยหลัง + ช่องทางติดต่อ + ปุ่มดำเนินการ */}
        <div className="space-y-5 px-6 py-6 sm:px-10 sm:py-7">
          {!isAlreadyOpen && resumeLabel && (
            <div className="rounded-2xl border border-[var(--page-border)] bg-[var(--page-bg)]/80 p-4 text-center sm:p-5">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-primary">
                <CalendarClock className="h-4 w-4" />
                คาดว่าจะกลับมาเปิดให้บริการ
              </div>
              <p className="mt-1 text-sm font-bold text-[var(--page-text)] sm:text-base">
                {resumeLabel}
              </p>

              {countdown && !countdown.reached && (
                <div className="mt-4 grid grid-cols-4 gap-2 sm:gap-3">
                  {[
                    { value: countdown.days, label: 'วัน' },
                    { value: countdown.hours, label: 'ชั่วโมง' },
                    { value: countdown.minutes, label: 'นาที' },
                    { value: countdown.seconds, label: 'วินาที' },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="rounded-xl border border-[var(--page-border)] bg-[var(--page-card-solid)] px-2 py-2.5 shadow-2xs"
                    >
                      <div className="font-mono text-xl font-extrabold tabular-nums text-[var(--page-text)] sm:text-2xl">
                        {String(item.value).padStart(2, '0')}
                      </div>
                      <div className="mt-0.5 text-[11px] font-semibold text-[var(--page-text-secondary)]">
                        {item.label}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {countdown?.reached && (
                <p className="mt-2.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  ถึงเวลาที่กำหนดไว้แล้ว ลองกด “ตรวจสอบสถานะอีกครั้ง” ด้านล่างได้เลย
                </p>
              )}
            </div>
          )}

          {!isAlreadyOpen && contactNote && (
            <div className="flex items-start gap-3 rounded-2xl border border-primary/20 bg-primary/5 px-4 py-3.5 text-sm leading-relaxed text-[var(--page-text)]">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <p className="whitespace-pre-line">{contactNote}</p>
            </div>
          )}

          {/* ปุ่มลัดไปยังส่วนอื่นที่ยังเปิดใช้งาน (เฉพาะโหมดปิดปรับปรุงหน้ากิจกรรม) */}
          {!isSiteMode && !isAlreadyOpen && showAlternativeLinks && (
            <div className="space-y-2.5">
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--page-text-secondary)]">
                บริการอื่นที่ยังเปิดใช้งานตามปกติ
              </p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <Link
                  href="/signup"
                  className="group flex items-center justify-between gap-3 rounded-2xl border border-[var(--page-border)] bg-[var(--page-bg)]/70 p-3.5 transition-all hover:border-primary/40 hover:bg-primary/5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                      <ClipboardPenLine className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-bold text-[var(--page-text)]">
                        สมัครเข้าร่วมงาน
                      </div>
                      <div className="truncate text-xs text-[var(--page-text-secondary)]">
                        ฟอร์มสมัครและงานรับน้อง
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                </Link>

                <Link
                  href="/my-history"
                  className="group flex items-center justify-between gap-3 rounded-2xl border border-[var(--page-border)] bg-[var(--page-bg)]/70 p-3.5 transition-all hover:border-primary/40 hover:bg-primary/5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/12 text-sky-600 dark:text-sky-400">
                      <History className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-bold text-[var(--page-text)]">
                        ประวัติของฉัน
                      </div>
                      <div className="truncate text-xs text-[var(--page-text-secondary)]">
                        ดูรายการที่เคยลงทะเบียนไว้
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                </Link>
              </div>
            </div>
          )}

          {/* ปุ่มดำเนินการหลัก */}
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            {isAlreadyOpen ? (
              <Button asChild className="gap-2">
                <Link href="/">
                  <Home className="h-4 w-4" />
                  เข้าสู่หน้าแรก
                </Link>
              </Button>
            ) : (
              <Button onClick={handleReload} disabled={reloading} className="gap-2">
                <RefreshCw className={cn('h-4 w-4', reloading && 'animate-spin')} />
                {reloading ? 'กำลังตรวจสอบ...' : 'ตรวจสอบสถานะอีกครั้ง'}
              </Button>
            )}
          </div>

          {/* ลิงก์เข้าสู่หน้าแอดมิน */}
          <div className="border-t border-[var(--page-border)] pt-3.5 text-center">
            <Link
              href="/admin"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground transition-colors hover:text-primary"
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              สำหรับผู้ดูแลระบบ (เข้าสู่หน้า Admin)
            </Link>
          </div>
        </div>
      </div>
    </div>
  );

  // โหมดปิดปรับปรุงหน้ากิจกรรม: คง Navbar + Footer ไว้เพื่อให้สลับไปหน้าอื่นที่ยังเปิดอยู่ได้สะดวก
  if (!isSiteMode) {
    return (
      <div className="flex min-h-dvh flex-col bg-[var(--page-bg)] text-[var(--page-text)]">
        <DeferredNavbar />
        <main className="relative flex flex-1 flex-col items-center justify-center overflow-hidden px-4 py-12 sm:py-16">
          <AuroraBackground grid={false} />
          {cardBody}
        </main>
        <Footer />
      </div>
    );
  }

  // โหมดปิดเว็บไซต์ชั่วคราวทั้งเว็บ: หน้าเต็มจอสะอาดตา ไม่มีเมนูสาธารณะ
  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-[var(--page-bg)] text-[var(--page-text)]">
      <AuroraBackground grid={false} />

      <header className="relative z-10 mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-4 sm:px-6">
        <div className="inline-flex items-center gap-2.5 rounded-full border border-[var(--page-border)] bg-[var(--page-card-solid)]/90 px-3.5 py-1.5 shadow-2xs backdrop-blur-md">
          <BrandLogo size={20} />
          <span className="font-display text-xs font-extrabold tracking-wide text-[var(--page-text)]">
            SCC EVENT · PSU
          </span>
        </div>
        <ThemeToggle appearance="plain" />
      </header>

      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-4 pb-12 pt-2 sm:pb-16">
        {cardBody}
      </main>

      <footer className="relative z-10 pb-6 text-center text-xs text-[var(--page-text-secondary)]">
        ชุมนุมคอมพิวเตอร์ คณะวิทยาศาสตร์ มหาวิทยาลัยสงขลานครินทร์
      </footer>
    </div>
  );
}
