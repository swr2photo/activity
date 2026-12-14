import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { CheckCircle2, ExternalLink, GlobeLock, Home, ShieldAlert, Wifi } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  checkIpAgainstPsuSettings,
  extractClientIpFromHeaders,
  PRIMARY_PUBLIC_ORIGIN,
} from '@/lib/psuNetworkAccess';
import { getPsuNetworkAccessCached } from '@/lib/psuNetworkServer';
import { CopyIpButton, ReloadPageButton } from './RetryClient';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'จำกัดการเข้าถึงเฉพาะเครือข่าย ม.อ. | SCC Event',
  robots: { index: false, follow: false },
};

type Props = {
  searchParams: Promise<{ reason?: string }>;
};

export default async function PsuNetworkOnlyPage({ searchParams }: Props) {
  const [sp, h, settings] = await Promise.all([
    searchParams,
    headers(),
    getPsuNetworkAccessCached(),
  ]);

  const isVercelHostBlocked = sp.reason === 'vercel_host';
  const clientIp = extractClientIpFromHeaders((name) => h.get(name));
  const ipCheck = clientIp ? checkIpAgainstPsuSettings(clientIp, settings) : null;
  const isAllowedNow = Boolean(!isVercelHostBlocked && ipCheck?.allowed);

  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center bg-[var(--page-bg)] px-4 py-12 text-[var(--page-text)]">
      <div className="w-full max-w-lg overflow-hidden rounded-3xl border border-[var(--page-border)] bg-[var(--page-card-solid)] shadow-[var(--page-shadow-lg)]">
        {/* ส่วนหัว */}
        <div className="border-b border-[var(--page-border)] bg-gradient-to-br from-sky-500/12 via-blue-500/8 to-transparent px-6 py-6 text-center sm:px-8">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/12 text-primary shadow-sm">
            {isVercelHostBlocked ? <GlobeLock className="h-7 w-7" /> : <Wifi className="h-7 w-7" />}
          </div>
          <h1 className="mt-4 text-xl font-extrabold tracking-tight sm:text-2xl">
            {isVercelHostBlocked
              ? 'กรุณาเข้าใช้งานผ่านโดเมนหลัก'
              : 'เปิดให้เข้าใช้งานเฉพาะเครือข่าย ม.อ.'}
          </h1>
          <p className="mt-1.5 text-sm text-[var(--page-text-secondary)]">
            {isVercelHostBlocked
              ? 'ระบบปิดการเข้าถึงผ่านลิงก์สำรอง (*.vercel.app) เพื่อความปลอดภัย กรุณาเข้าผ่านโดเมนหลักของชมรม'
              : 'ระบบนี้จำกัดการเข้าถึงเฉพาะเครือข่ายมหาวิทยาลัยสงขลานครินทร์ (Sritrang’NET · AS9464)'}
          </p>
        </div>

        {/* เนื้อหาคำแนะนำ */}
        <div className="space-y-4 px-6 py-6 sm:px-8">
          {!isVercelHostBlocked && settings.customMessage && (
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm leading-relaxed text-amber-950 dark:text-amber-200">
              {settings.customMessage}
            </div>
          )}

          {!isVercelHostBlocked && (
            <div className="space-y-2.5 rounded-2xl bg-[var(--page-bg)]/85 p-4 text-sm">
              <p className="font-bold text-foreground">วิธีเข้าใช้งาน:</p>
              <ol className="list-decimal space-y-1.5 pl-5 text-[var(--page-text-secondary)]">
                <li>
                  เชื่อมต่อ <b className="text-foreground">PSU Wi-Fi</b> หรือสาย LAN ภายในมหาวิทยาลัยสงขลานครินทร์
                </li>
                <li>
                  หากอยู่นอกมหาวิทยาลัย กรุณาเชื่อมต่อ <b className="text-foreground">PSU VPN</b> ก่อน แล้วกดปุ่มลองใหม่ด้านล่าง
                </li>
                <li>
                  หากต่อ PSU Wi-Fi แล้วยังเข้าไม่ได้ กรุณาคัดลอกหมายเลข IP ด้านล่างแจ้งผู้ดูแลระบบเพื่อเพิ่มช่วง IP
                </li>
              </ol>
            </div>
          )}

          {clientIp && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--page-border)] bg-background/70 px-4 py-3 text-xs">
              <div>
                <span className="text-muted-foreground">หมายเลข IP ปัจจุบันของคุณ</span>
                <div className="mt-0.5 flex flex-wrap items-center gap-2">
                  <p className="font-mono text-sm font-bold text-foreground">{clientIp}</p>
                  {isAllowedNow && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="h-3 w-3" />
                      อยู่ในเครือข่าย ม.อ. แล้ว
                      {ipCheck?.matchedRule ? ` (${ipCheck.matchedRule})` : ''}
                    </span>
                  )}
                </div>
              </div>
              <CopyIpButton ip={clientIp} />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            {isVercelHostBlocked ? (
              <Button asChild className="gap-2">
                <a href={PRIMARY_PUBLIC_ORIGIN}>
                  ไปที่ event.psuscc.club
                  <ExternalLink className="h-4 w-4" />
                </a>
              </Button>
            ) : isAllowedNow ? (
              <>
                <Button asChild className="gap-2">
                  <Link href="/">
                    <Home className="h-4 w-4" />
                    เข้าสู่เว็บไซต์
                  </Link>
                </Button>
                <ReloadPageButton />
              </>
            ) : (
              <ReloadPageButton />
            )}
          </div>

          {!isVercelHostBlocked && settings.allowAdminOutsidePsu && (
            <div className="border-t border-[var(--page-border)] pt-3 text-center">
              <Link
                href="/admin"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground transition-colors hover:text-primary"
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                สำหรับผู้ดูแลระบบ (เข้าสู่หน้า Admin)
              </Link>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
