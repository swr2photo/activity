'use client';

import React, { useState } from 'react';
import { ArrowRight, X, Zap } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useLoginProviders } from '@/lib/useLoginProviders';
import { normalizeLoginProviders, type LoginProvidersSettings } from '@/lib/loginProviders';
import {
  clearLastLoginAccount,
  formatLastLoginRelativeTh,
  isLastAccountEligible,
  useLastLoginAccount,
  type LastLoginAccount,
  type LastLoginScope,
} from '@/lib/lastLoginAccount';
import type { SignInOptions } from '@/lib/firebaseAuth';
import { optimizeAvatarUrl } from '@/utils/avatar';

export type AuthProviderKind = 'microsoft' | 'google';

/** โลโก้ Microsoft แบบโปร่งใส ไม่มีกล่องพื้นหลัง */
export const MicrosoftLogo: React.FC<{ size?: number; className?: string }> = ({
  size = 20,
  className,
}) => (
  <svg width={size} height={size} viewBox="0 0 23 23" className={cn('shrink-0', className)} aria-hidden>
    <path fill="#f35325" d="M1 1h10v10H1z" />
    <path fill="#81bc06" d="M12 1h10v10H12z" />
    <path fill="#05a6f0" d="M1 12h10v10H1z" />
    <path fill="#ffba08" d="M12 12h10v10H12z" />
  </svg>
);

/** โลโก้ Google แบบโปร่งใส ไม่มีกล่องพื้นหลัง */
export const GoogleLogo: React.FC<{ size?: number; className?: string }> = ({
  size = 20,
  className,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={cn('shrink-0', className)} aria-hidden>
    <path
      fill="#4285F4"
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
    />
    <path
      fill="#34A853"
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
    />
    <path
      fill="#FBBC05"
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
    />
    <path
      fill="#EA4335"
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
    />
  </svg>
);

export function ProviderGlyph({
  provider,
  size = 20,
  className,
}: {
  provider: AuthProviderKind;
  size?: number;
  className?: string;
}) {
  return provider === 'microsoft' ? (
    <MicrosoftLogo size={size} className={className} />
  ) : (
    <GoogleLogo size={size} className={className} />
  );
}

/** การ์ดบัญชีที่เข้าสู่ระบบล่าสุด — กดทีเดียวส่ง login_hint เข้าใช้งานเร็วขึ้น */
export function LastLoginAccountCard({
  account,
  busy,
  onContinue,
  onForget,
  compact = false,
}: {
  account: LastLoginAccount;
  busy: boolean;
  onContinue: () => void;
  onForget: () => void;
  compact?: boolean;
}) {
  const avatarSrc = optimizeAvatarUrl(account.photoURL, 80);
  const initial = (account.displayName || account.email || 'U').charAt(0).toUpperCase();
  const providerName = account.provider === 'microsoft' ? 'Microsoft' : 'Google';
  const relTime = formatLastLoginRelativeTh(account.lastLoginAt);

  return (
    <div className="w-full min-w-0 space-y-1.5">
      <button
        type="button"
        disabled={busy}
        onClick={onContinue}
        className={cn(
          'group flex w-full min-w-0 cursor-pointer items-center gap-3 overflow-hidden rounded-2xl border border-primary/35 text-left transition-all duration-200',
          'bg-gradient-to-br from-primary/[0.09] via-sky-500/[0.05] to-transparent',
          'hover:-translate-y-0.5 hover:border-primary/60 hover:shadow-[0_12px_28px_-14px_rgba(11,99,206,0.45)]',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50',
          'disabled:pointer-events-none disabled:opacity-65',
          compact ? 'px-3 py-2.5' : 'px-3.5 py-3'
        )}
      >
        <div className="relative shrink-0">
          <Avatar className={cn('border border-primary/25 shadow-xs', compact ? 'h-9 w-9' : 'h-10 w-10')}>
            <AvatarImage src={avatarSrc} alt="" referrerPolicy="no-referrer" />
            <AvatarFallback className="bg-primary/12 font-display text-sm font-extrabold text-primary">
              {initial}
            </AvatarFallback>
          </Avatar>
          <span
            aria-hidden
            className="absolute -bottom-0.5 -right-0.5 inline-flex items-center justify-center drop-shadow-xs"
          >
            <ProviderGlyph provider={account.provider} size={14} />
          </span>
        </div>

        <div className="min-w-0 flex-1 overflow-hidden">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="min-w-0 truncate font-display text-sm font-extrabold leading-tight text-[var(--page-text)]">
              {account.displayName}
            </span>
            <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-primary/14 px-2 py-0.5 text-[10px] font-bold text-primary">
              <Zap className="h-2.5 w-2.5" />
              ล่าสุด
            </span>
          </div>
          <p className="mt-0.5 truncate text-xs text-[var(--page-text-secondary)]">
            {account.email}
          </p>
          <p className="mt-0.5 truncate text-[11px] font-medium text-[var(--page-text-secondary)] opacity-80">
            เข้าสู่ระบบเร็วด้วย {providerName} · {relTime}
          </p>
        </div>

        <span
          aria-hidden
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-[#ffffff] shadow-xs transition-transform duration-200 group-hover:translate-x-0.5"
        >
          {busy ? <Spinner size="sm" className="text-[#ffffff]" /> : <ArrowRight className="h-4 w-4" />}
        </span>
      </button>

      <div className="flex justify-end px-1">
        <button
          type="button"
          disabled={busy}
          onClick={onForget}
          className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-[var(--page-text-secondary)] transition-colors hover:text-[var(--page-text)]"
        >
          <X className="h-3 w-3" />
          ลืมบัญชีนี้จากเครื่องนี้
        </button>
      </div>
    </div>
  );
}

type AuthProviderButtonsProps = {
  onMicrosoft: (opts?: SignInOptions) => Promise<unknown> | void;
  onGoogle: (opts?: SignInOptions) => Promise<unknown> | void;
  /** กำหนดสถานะโหลดจากภายนอกได้ ถ้าไม่ส่งจะจัดการสถานะโหลดให้อัตโนมัติ */
  busyProvider?: AuthProviderKind | null;
  /** แทนค่า providers จาก useLoginProviders() ถ้าต้องการ */
  providers?: LoginProvidersSettings;
  /** stack = เรียงแนวตั้งเต็มความกว้าง, row = เรียงแนวนอนกระชับ */
  layout?: 'stack' | 'row';
  size?: 'sm' | 'md' | 'lg';
  universityOnly?: boolean;
  microsoftLabel?: string;
  googleLabel?: string;
  /** 'user' หรือ 'admin' สำหรับแยกประวัติบัญชีล่าสุด */
  accountScope?: LastLoginScope;
  /** แสดงการ์ดบัญชีที่เข้าสู่ระบบล่าสุด (ค่าเริ่มต้น true สำหรับ layout stack) */
  showLastAccount?: boolean;
  className?: string;
};

/**
 * ปุ่มเข้าสู่ระบบด้วย Microsoft และ Google — ไอคอนโปร่งใสไร้พื้นหลัง
 * พร้อมการ์ด "เข้าสู่ระบบต่ออย่างรวดเร็ว" แสดงบัญชีที่ล็อกอินล่าสุดอัตโนมัติ
 */
export function AuthProviderButtons({
  onMicrosoft,
  onGoogle,
  busyProvider,
  providers: providersProp,
  layout = 'stack',
  size = 'lg',
  universityOnly = false,
  microsoftLabel,
  googleLabel,
  accountScope = 'user',
  showLastAccount = true,
  className,
}: AuthProviderButtonsProps) {
  const { providers: hookProviders } = useLoginProviders();
  const lastAccount = useLastLoginAccount(accountScope);
  const [internalBusy, setInternalBusy] = useState<AuthProviderKind | null>(null);

  const available = normalizeLoginProviders(providersProp ?? hookProviders);
  const busy = busyProvider !== undefined ? busyProvider : internalBusy;

  const eligibleLast =
    showLastAccount && isLastAccountEligible(lastAccount, { providers: available, universityOnly })
      ? lastAccount
      : null;

  const run = async (kind: AuthProviderKind, opts?: SignInOptions) => {
    if (busy !== null) return;
    if (busyProvider === undefined) setInternalBusy(kind);
    try {
      if (kind === 'microsoft') await onMicrosoft(opts);
      else await onGoogle(opts);
    } finally {
      if (busyProvider === undefined) setInternalBusy(null);
    }
  };

  const msText =
    microsoftLabel ??
    (size === 'sm'
      ? 'PSU Microsoft'
      : 'เข้าสู่ระบบด้วย PSU Microsoft (@psu.ac.th)');

  const googleText =
    googleLabel ??
    (size === 'sm'
      ? 'Google'
      : universityOnly
        ? 'เข้าสู่ระบบด้วย Google (@psu.ac.th)'
        : available.microsoft
          ? 'เข้าสู่ระบบด้วย Google (ม.อ. / บุคคลภายนอก)'
          : 'เข้าสู่ระบบด้วย Google');

  const heightClass =
    size === 'sm'
      ? 'h-9 px-3.5 text-xs rounded-xl'
      : size === 'md'
        ? 'h-11 px-4 text-sm rounded-xl'
        : 'h-12 px-5 text-sm rounded-2xl';
  const iconSize = size === 'sm' ? 16 : 20;

  return (
    <div className={cn('space-y-3', className)}>
      {layout === 'stack' && eligibleLast && (
        <>
          <LastLoginAccountCard
            account={eligibleLast}
            busy={busy === eligibleLast.provider}
            compact={size === 'sm'}
            onContinue={() =>
              void run(eligibleLast.provider, {
                loginHint: eligibleLast.email,
                fast: true,
              })
            }
            onForget={() => clearLastLoginAccount(accountScope)}
          />
          <div className="flex items-center gap-3">
            <span className="h-px flex-1 bg-[var(--page-border)]" />
            <span className="text-[11px] font-semibold text-[var(--page-text-secondary)]">
              หรือสลับบัญชี / ช่องทางอื่น
            </span>
            <span className="h-px flex-1 bg-[var(--page-border)]" />
          </div>
        </>
      )}

      <div
        className={cn(
          layout === 'row' ? 'flex flex-wrap items-center gap-2' : 'flex flex-col gap-2.5'
        )}
      >
        {available.microsoft && (
          <Button
            type="button"
            variant="outline"
            disabled={busy !== null}
            onClick={() =>
              void run(
                'microsoft',
                layout === 'row' && eligibleLast?.provider === 'microsoft'
                  ? { loginHint: eligibleLast.email, fast: true }
                  : undefined
              )
            }
            className={cn(
              'group justify-center gap-2.5 font-display font-bold transition-all duration-200',
              layout === 'stack' ? 'w-full' : 'shrink-0',
              heightClass,
              !eligibleLast && layout === 'stack'
                ? 'border-primary/35 bg-primary/[0.06] text-[var(--page-text)] shadow-xs hover:-translate-y-px hover:border-primary/60 hover:bg-primary/[0.11]'
                : 'border-[var(--page-border)] bg-[var(--page-card-solid)] text-[var(--page-text)] hover:-translate-y-px hover:border-primary/45 hover:bg-accent/60'
            )}
          >
            {busy === 'microsoft' ? (
              <Spinner size="sm" />
            ) : (
              <MicrosoftLogo size={iconSize} />
            )}
            <span className="truncate">
              {busy === 'microsoft' ? 'กำลังเข้าสู่ระบบ...' : msText}
            </span>
            {layout === 'row' && eligibleLast?.provider === 'microsoft' && (
              <span className="rounded-full bg-primary/14 px-1.5 py-0.5 text-[10px] font-bold text-primary">
                ล่าสุด
              </span>
            )}
          </Button>
        )}

        {available.google && (
          <Button
            type="button"
            variant="outline"
            disabled={busy !== null}
            onClick={() =>
              void run(
                'google',
                layout === 'row' && eligibleLast?.provider === 'google'
                  ? { loginHint: eligibleLast.email, fast: true }
                  : undefined
              )
            }
            className={cn(
              'group justify-center gap-2.5 font-display font-bold transition-all duration-200',
              layout === 'stack' ? 'w-full' : 'shrink-0',
              heightClass,
              !available.microsoft && !eligibleLast && layout === 'stack'
                ? 'border-primary/35 bg-primary/[0.06] text-[var(--page-text)] shadow-xs hover:-translate-y-px hover:border-primary/60 hover:bg-primary/[0.11]'
                : 'border-[var(--page-border)] bg-[var(--page-card-solid)] text-[var(--page-text)] hover:-translate-y-px hover:border-primary/45 hover:bg-accent/60'
            )}
          >
            {busy === 'google' ? (
              <Spinner size="sm" />
            ) : (
              <GoogleLogo size={iconSize} />
            )}
            <span className="truncate">
              {busy === 'google' ? 'กำลังเข้าสู่ระบบ...' : googleText}
            </span>
            {layout === 'row' && eligibleLast?.provider === 'google' && (
              <span className="rounded-full bg-primary/14 px-1.5 py-0.5 text-[10px] font-bold text-primary">
                ล่าสุด
              </span>
            )}
          </Button>
        )}
      </div>
    </div>
  );
}
