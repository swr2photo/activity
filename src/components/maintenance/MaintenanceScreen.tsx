'use client';

import React, { useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import {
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

/**
 * ฉากกราฟิกแบบไร้กรอบ (Open-canvas) สไตล์เดียวกับหน้า 404
 * - วงโคจรเส้นประ + ฟันเฟืองหมุนนุ่มนวล + ดาวประกาย + แสงรัศมีนุ่มด้านหลังน้อง SCC Bot
 * - โหมดปิดเว็บทั้งเว็บ (503): วางตัวเลข 5 [SCC Bot] 3 ขนาดใหญ่แบบหน้า 404
 * - โหมดปิดปรับปรุงหน้ากิจกรรม: ฉากเวิร์กชอปวงโคจรพร้อมเฟืองคู่และประกายไฟรอบน้อง SCC Bot
 */
function MaintenanceHeroGraphic({
  mode,
  isAlreadyOpen,
}: {
  mode: 'site' | 'activities';
  isAlreadyOpen: boolean;
}) {
  const uid = useId().replace(/:/g, '');
  const ringGradId = `maint-ring-${uid}`;
  const gearGradAId = `maint-gear-a-${uid}`;
  const gearGradBId = `maint-gear-b-${uid}`;
  const isSiteMode = mode === 'site';

  return (
    <div className="relative mx-auto mb-3 flex h-48 w-full max-w-[440px] items-center justify-center select-none sm:h-52 md:h-56">
      {/* แสงรัศมีนุ่มลอยกลางอากาศ (ไม่มีกรอบ) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 h-52 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full opacity-80 sm:h-60 sm:w-80"
        style={{
          background: isAlreadyOpen
            ? 'radial-gradient(closest-side, rgba(16, 185, 129, 0.22), rgba(20, 184, 166, 0.08) 55%, transparent 100%)'
            : isSiteMode
              ? 'radial-gradient(closest-side, rgba(14, 165, 233, 0.20), rgba(245, 158, 11, 0.11) 52%, transparent 100%)'
              : 'radial-gradient(closest-side, rgba(245, 158, 11, 0.20), rgba(14, 165, 233, 0.12) 55%, transparent 100%)',
        }}
      />

      {/* เลเยอร์ SVG วงโคจร ฟันเฟืองหมุน และประกายดาว */}
      <svg
        viewBox="0 0 420 220"
        fill="none"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
      >
        <defs>
          <linearGradient id={ringGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={isAlreadyOpen ? '#10b981' : '#0b63ce'} stopOpacity="0.45" />
            <stop offset="50%" stopColor="#0ea5e9" stopOpacity="0.3" />
            <stop offset="100%" stopColor={isAlreadyOpen ? '#14b8a6' : '#f59e0b'} stopOpacity="0.45" />
          </linearGradient>
          <linearGradient id={gearGradAId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#0ea5e9" stopOpacity="0.48" />
            <stop offset="100%" stopColor="#0b63ce" stopOpacity="0.22" />
          </linearGradient>
          <linearGradient id={gearGradBId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#fbbf24" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.24" />
          </linearGradient>
        </defs>

        {/* วงโคจรเอียงนุ่ม ๆ */}
        <g transform="translate(210 112)">
          <ellipse
            rx="156"
            ry="54"
            transform="rotate(-10)"
            stroke={`url(#${ringGradId})`}
            strokeWidth="1.5"
            strokeDasharray="5 7"
          />
          <ellipse
            rx="126"
            ry="42"
            transform="rotate(14)"
            stroke={`url(#${ringGradId})`}
            strokeWidth="1.2"
            strokeOpacity="0.7"
          />
        </g>

        {/* ฟันเฟืองหมุนเบา ๆ ด้านซ้ายบนและขวาล่าง (ซ่อนเมื่อระบบเปิดแล้ว) */}
        {!isAlreadyOpen && (
          <>
            <g transform="translate(66 56)">
              <g className="origin-center animate-spin-slow" style={{ transformBox: 'fill-box' }}>
                <path
                  d="M0 -22 L4 -22 L5.5 -16.5 A16 16 0 0 1 10.5 -14.4 L15.3 -17.3 L18.1 -14.5 L15.2 -9.7 A16 16 0 0 1 17.3 -4.7 L22.8 -3.2 L22.8 0.8 L17.3 2.3 A16 16 0 0 1 15.2 7.3 L18.1 12.1 L15.3 14.9 L10.5 12 A16 16 0 0 1 5.5 14.1 L4 19.6 L0 19.6 L-1.5 14.1 A16 16 0 0 1 -6.5 12 L-11.3 14.9 L-14.1 12.1 L-11.2 7.3 A16 16 0 0 1 -13.3 2.3 L-18.8 0.8 L-18.8 -3.2 L-13.3 -4.7 A16 16 0 0 1 -11.2 -9.7 L-14.1 -14.5 L-11.3 -17.3 L-6.5 -14.4 A16 16 0 0 1 -1.5 -16.5 Z"
                  fill={`url(#${gearGradAId})`}
                />
                <circle cx="2" cy="-1.2" r="7" fill="var(--page-bg)" />
              </g>
            </g>

            <g transform="translate(352 152)">
              <g className="origin-center animate-spin-slower" style={{ transformBox: 'fill-box' }}>
                <path
                  d="M0 -18 L3.2 -18 L4.4 -13.5 A13 13 0 0 1 8.6 -11.8 L12.5 -14.2 L14.8 -11.9 L12.4 -8 A13 13 0 0 1 14.1 -3.8 L18.6 -2.6 L18.6 0.6 L14.1 1.8 A13 13 0 0 1 12.4 6 L14.8 9.9 L12.5 12.2 L8.6 9.8 A13 13 0 0 1 4.4 11.5 L3.2 16 L0 16 L-1.2 11.5 A13 13 0 0 1 -5.4 9.8 L-9.3 12.2 L-11.6 9.9 L-9.2 6 A13 13 0 0 1 -10.9 1.8 L-15.4 0.6 L-15.4 -2.6 L-10.9 -3.8 A13 13 0 0 1 -9.2 -8 L-11.6 -11.9 L-9.3 -14.2 L-5.4 -11.8 A13 13 0 0 1 -1.2 -13.5 Z"
                  fill={`url(#${gearGradBId})`}
                />
                <circle cx="1.6" cy="-1" r="5.5" fill="var(--page-bg)" />
              </g>
            </g>
          </>
        )}

        {/* ประกายดาว 4 แฉก + จุดลอยรอบฉาก */}
        <g className="animate-float">
          <path
            d="M342 42 L345 49 L352 52 L345 55 L342 62 L339 55 L332 52 L339 49 Z"
            fill={isAlreadyOpen ? '#10b981' : '#f59e0b'}
            opacity="0.72"
          />
          <circle cx="96" cy="166" r="3.5" fill="#0ea5e9" opacity="0.55" />
          <circle cx="320" cy="180" r="2.6" fill="#14b8a6" opacity="0.55" />
        </g>
        <g className="animate-float-slow">
          <path
            d="M78 134 L80 139 L85 141 L80 143 L78 148 L76 143 L71 141 L76 139 Z"
            fill="#0ea5e9"
            opacity="0.65"
          />
          <circle cx="304" cy="36" r="2.8" fill="#6366f1" opacity="0.45" />
          <circle cx="122" cy="40" r="2.2" fill="#f59e0b" opacity="0.55" />
        </g>

        {/* เงาพื้นจาง ๆ ใต้ตัวมาสคอตให้ดูลอยมีมิติ */}
        <ellipse
          cx="210"
          cy="192"
          rx="58"
          ry="8"
          fill="currentColor"
          className="text-sky-900/10 dark:text-sky-300/12"
        />
      </svg>

      {/* องค์ประกอบหลักตรงกลาง */}
      {isSiteMode && !isAlreadyOpen ? (
        <div className="relative z-10 flex items-center justify-center">
          <span className="text-gradient-brand animate-gradient-x font-display text-[6.6rem] font-extrabold leading-none tracking-tighter sm:text-[7.6rem] md:text-[8.8rem]">
            5
          </span>
          <SccMascot
            mood="maintenance"
            className="mx-0.5 h-36 w-36 drop-shadow-[0_14px_26px_rgba(11,99,206,0.18)] sm:mx-1 sm:h-40 sm:w-40 md:h-44 md:w-44"
          />
          <span className="text-gradient-brand animate-gradient-x font-display text-[6.6rem] font-extrabold leading-none tracking-tighter sm:text-[7.6rem] md:text-[8.8rem]">
            3
          </span>
        </div>
      ) : (
        <div className="relative z-10 flex items-center justify-center">
          <SccMascot
            mood={isAlreadyOpen ? 'success' : 'maintenance'}
            className="h-40 w-40 drop-shadow-[0_16px_30px_rgba(11,99,206,0.2)] sm:h-44 sm:w-44 md:h-48 md:w-48"
          />
        </div>
      )}
    </div>
  );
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

  const heroContent = (
    <div className="relative z-10 mx-auto w-full max-w-[600px] animate-scale-in text-center">
      {/* แถบโหมดตัวอย่าง (เฉพาะตอนแอดมินเปิด preview) */}
      {isPreview && (
        <div className="mb-3 flex justify-center">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-500/12 px-3.5 py-1 text-xs font-semibold text-sky-700 backdrop-blur-md dark:text-sky-300">
            <Eye className="h-3.5 w-3.5" />
            โหมดตัวอย่าง ({isSiteMode ? 'ปิดเว็บไซต์ชั่วคราวทั้งเว็บ' : 'ปิดปรับปรุงหน้ากิจกรรม'})
          </span>
        </div>
      )}

      {/* ป้ายสถานะทรงแคปซูลโปร่งแสง (ไม่มีกรอบสี่เหลี่ยม) */}
      <div className="mb-1 flex justify-center animate-fade-down">
        <span
          className={cn(
            'inline-flex items-center gap-2 rounded-full px-3.5 py-1 text-xs font-bold tracking-wide backdrop-blur-md',
            isAlreadyOpen
              ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
              : isSiteMode
                ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300'
                : 'bg-amber-500/14 text-amber-800 dark:text-amber-300'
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
      </div>

      {/* กราฟิกกลางหน้าแบบไร้กรอบ (คล้ายหน้า 404) */}
      <MaintenanceHeroGraphic mode={mode} isAlreadyOpen={isAlreadyOpen} />

      {/* หัวข้อและข้อความที่แอดมินกำหนด */}
      <h1 className="animate-fade-up font-display text-2xl font-extrabold tracking-tight text-foreground [animation-delay:110ms] md:text-3xl">
        {isAlreadyOpen ? 'ระบบกลับมาเปิดใช้งานแล้ว' : title}
      </h1>

      <p className="mx-auto mt-2.5 max-w-lg animate-fade-up whitespace-pre-line text-sm leading-relaxed text-muted-foreground [animation-delay:180ms] md:text-base">
        {isAlreadyOpen
          ? 'การปิดปรับปรุงเสร็จสิ้นแล้ว คุณสามารถกดปุ่มด้านล่างเพื่อเข้าสู่เว็บไซต์ได้ทันที'
          : message}
      </p>

      {/* เวลานับถอยหลังแบบลอยอิสระ (ไม่มีกรอบสี่เหลี่ยม) */}
      {!isAlreadyOpen && resumeLabel && (
        <div className="mt-6 animate-fade-up [animation-delay:220ms]">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
            <CalendarClock className="h-3.5 w-3.5" />
            คาดว่าจะเปิดให้บริการ · {resumeLabel}
          </p>

          {countdown && !countdown.reached && (
            <div className="mt-3 flex items-center justify-center gap-2 sm:gap-3.5">
              {[
                { value: countdown.days, label: 'วัน' },
                { value: countdown.hours, label: 'ชั่วโมง' },
                { value: countdown.minutes, label: 'นาที' },
                { value: countdown.seconds, label: 'วินาที' },
              ].map((item, idx) => (
                <React.Fragment key={item.label}>
                  {idx > 0 && (
                    <span className="-mt-4 font-display text-xl font-bold text-muted-foreground/45 sm:text-2xl">
                      :
                    </span>
                  )}
                  <div className="flex min-w-[3.4rem] flex-col items-center sm:min-w-[4rem]">
                    <span className="text-gradient-brand font-mono text-2xl font-extrabold tabular-nums leading-none sm:text-3xl">
                      {String(item.value).padStart(2, '0')}
                    </span>
                    <span className="mt-1 text-[11px] font-medium text-muted-foreground">
                      {item.label}
                    </span>
                  </div>
                </React.Fragment>
              ))}
            </div>
          )}

          {countdown?.reached && (
            <p className="mt-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              ถึงเวลาที่กำหนดไว้แล้ว ลองกด “ตรวจสอบสถานะอีกครั้ง” ด้านล่างได้เลย
            </p>
          )}
        </div>
      )}

      {/* ข้อความช่องทางติดต่อเพิ่มเติม (ทรงแคปซูลจาง ๆ) */}
      {!isAlreadyOpen && contactNote && (
        <div className="mt-5 flex justify-center animate-fade-up [animation-delay:250ms]">
          <p className="inline-flex max-w-md items-start gap-2 rounded-full bg-primary/8 px-4 py-2 text-left text-xs leading-relaxed text-foreground/85 backdrop-blur-sm sm:text-center">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
            <span className="whitespace-pre-line">{contactNote}</span>
          </p>
        </div>
      )}

      {/* ปุ่มดำเนินการทรงโค้งมนสไตล์เดียวกับหน้า 404 */}
      <div className="mt-8 flex animate-fade-up flex-col justify-center gap-2.5 [animation-delay:280ms] sm:flex-row sm:flex-wrap">
        {isAlreadyOpen ? (
          <Button asChild className="shine h-11 rounded-full px-7">
            <Link href="/">
              <Home className="h-4 w-4" />
              เข้าสู่หน้าหลัก
            </Link>
          </Button>
        ) : (
          <Button onClick={handleReload} disabled={reloading} className="shine h-11 rounded-full px-7">
            <RefreshCw className={cn('h-4 w-4', reloading && 'animate-spin')} />
            {reloading ? 'กำลังตรวจสอบ...' : 'ตรวจสอบสถานะอีกครั้ง'}
          </Button>
        )}

        {!isSiteMode && !isAlreadyOpen && showAlternativeLinks && (
          <>
            <Button asChild variant="outline" className="h-11 rounded-full bg-background/60 px-6 backdrop-blur-sm">
              <Link href="/signup">
                <ClipboardPenLine className="h-4 w-4" />
                สมัครเข้าร่วมงาน
              </Link>
            </Button>
            <Button asChild variant="outline" className="h-11 rounded-full bg-background/60 px-6 backdrop-blur-sm">
              <Link href="/my-history">
                <History className="h-4 w-4" />
                ประวัติของฉัน
              </Link>
            </Button>
          </>
        )}
      </div>

      {/* ลิงก์สำหรับผู้ดูแลระบบ (เรียบง่าย ไม่มีเส้นกรอบ) */}
      <div className="mt-8 animate-fade-up [animation-delay:340ms]">
        <Link
          href="/admin"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground/80 transition-colors hover:text-primary"
        >
          <ShieldAlert className="h-3.5 w-3.5" />
          สำหรับผู้ดูแลระบบ (เข้าสู่หน้า Admin)
        </Link>
      </div>
    </div>
  );

  // โหมดปิดปรับปรุงหน้ากิจกรรม: คง Navbar + Footer ไว้ให้สลับไปหน้าอื่นได้สะดวก
  if (!isSiteMode) {
    return (
      <div className="flex min-h-[100svh] flex-col bg-[var(--page-bg)] text-[var(--page-text)]">
        <DeferredNavbar />
        <main className="relative isolate grid flex-1 place-items-center overflow-hidden px-4 py-14 sm:py-16">
          <AuroraBackground />
          {heroContent}
        </main>
        <Footer />
      </div>
    );
  }

  // โหมดปิดเว็บไซต์ชั่วคราวทั้งเว็บ: เต็มจอไร้กรอบสไตล์เดียวกับหน้า 404
  return (
    <div className="relative isolate flex min-h-[100svh] flex-col overflow-hidden bg-[var(--page-bg)] text-[var(--page-text)]">
      <AuroraBackground />

      <header className="relative z-10 mx-auto flex w-full max-w-5xl items-center justify-between px-5 py-5 sm:px-8">
        <div className="inline-flex items-center gap-2 text-xs font-extrabold tracking-wide text-foreground/85">
          <BrandLogo size={22} />
          <span className="font-display">SCC EVENT</span>
        </div>
        <ThemeToggle appearance="plain" />
      </header>

      <main className="relative z-10 grid flex-1 place-items-center px-4 pb-12 pt-2">
        {heroContent}
      </main>

      <footer className="relative z-10 pb-6 text-center text-xs text-muted-foreground/75">
        ชุมนุมคอมพิวเตอร์ คณะวิทยาศาสตร์ มหาวิทยาลัยสงขลานครินทร์
      </footer>
    </div>
  );
}
