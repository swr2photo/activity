// components/Navbar.tsx
'use client';

import React, { useEffect, useLayoutEffect, useRef, useState, useCallback, startTransition } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { usePathname, useRouter } from 'next/navigation';
import {
  Bell,
  FlaskConical,
  Home,
  ScanLine,
  UserRound,
  Shield,
  ShieldCheck,
  LogIn,
  LogOut,
  Settings,
  History,
  X,
  ArrowRight,
  CalendarDays,
  ClipboardPenLine,
  GraduationCap,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { BrandLogo, BrandWordmark } from '@/components/BrandMark';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Spinner } from '@/components/ui/spinner';
import { useAdminAuth } from '../hooks/useAdminAuth';
import { useAuth, updateUserProfile, isProfileComplete, notifyAuthError, type SignInOptions } from '../lib/firebaseAuth';
import ThemeToggle from './common/ThemeToggle';
import { pageColors } from '@/lib/uiTheme';
import { cn } from '@/lib/utils';
import { optimizeAvatarUrl } from '@/utils/avatar';
import type { IconMotion } from '@/components/icons/MotionIcon';
import NotificationCenter from '@/components/notifications/NotificationCenter';
import { useNotifications } from '@/lib/notify';
import { resolveScanTarget } from '@/lib/scanTarget';
import { useUserNotifications } from '@/lib/useUserNotifications';
import { useLoginProviders } from '@/lib/useLoginProviders';
import { getLoginProvidersHint } from '@/lib/loginProviders';
import { openTwoFactorSetupDialog } from '@/components/auth/TwoFactorGuard';
import {
  GoogleLogo,
  LastLoginAccountCard,
  MicrosoftLogo,
} from '@/components/auth/AuthProviderButtons';
import {
  clearLastLoginAccount,
  isLastAccountEligible,
  useLastLoginAccount,
} from '@/lib/lastLoginAccount';

const ProfileEditDialog = dynamic(() => import('./profile/ProfileEditDialog'), {
  ssr: false,
  loading: () => null,
});

const QrScanDialog = dynamic(() => import('./common/QrScanDialog'), {
  ssr: false,
  loading: () => null,
});

const TwoFactorGuard = dynamic(() => import('./auth/TwoFactorGuard'), {
  ssr: false,
  loading: () => null,
});

const glassNavBarClass = cn(
  'backdrop-blur-[20px] backdrop-saturate-180',
  'bg-[color-mix(in_srgb,var(--page-card-solid)_86%,transparent)]',
  'border-[var(--page-border)]',
  'shadow-[var(--page-shadow)]'
);

/** สถานะการเลื่อนหน้า: scrolled = พ้นขอบบน, hidden = กำลังเลื่อนลง (ซ่อนแถบบนเพื่อให้พื้นที่อ่าน) */
function useScrollState() {
  const [scrolled, setScrolled] = useState(false);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    let lastY = window.scrollY;
    let ticking = false;
    const read = () => {
      const y = window.scrollY;
      setScrolled(y > 24);
      if (Math.abs(y - lastY) > 8) {
        setHidden(y > lastY && y > 320);
        lastY = y;
      }
      ticking = false;
    };
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(read);
    };
    read();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  return { scrolled, hidden };
}

/** เส้นแบ่งโซนเมนู */
const NavZoneDivider = ({ className }: { className?: string }) => (
  <span
    aria-hidden
    className={cn('mx-1 hidden h-8 w-px shrink-0 bg-[var(--page-border)] sm:block', className)}
  />
);

type NavLinkItem = {
  label: string;
  path: string;
  icon: typeof Home;
  activeIcon: typeof Home;
  motion: IconMotion;
  match: (p: string) => boolean;
};

function MobileNavLink({ link, active }: { link: NavLinkItem; active: boolean }) {
  const Icon = active ? link.activeIcon : link.icon;
  return (
    <Link
      href={link.path}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'motion-trigger flex min-w-0 flex-col items-center gap-0.5 pb-0.5 no-underline transition-colors',
        active ? 'text-primary' : 'text-muted-foreground'
      )}
    >
      <span
        key={active ? 'on' : 'off'}
        className={cn('inline-flex rounded-xl px-3.5 py-1 transition-colors duration-300', active && 'animate-pop-in bg-primary/12')}
      >
        <Icon className={cn('mi h-5 w-5', `mi-${link.motion}`)} />
      </span>
      <span className={cn('max-w-full truncate text-[0.62rem] font-extrabold', active ? 'opacity-100' : 'opacity-70')}>{link.label}</span>
    </Link>
  );
}

const Navbar: React.FC = () => {
  const pathname = usePathname();
  const [isTabletOrMobile, setIsTabletOrMobile] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1023px)');
    const update = () => setIsTabletOrMobile(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  const { scrolled, hidden } = useScrollState();
  // หน้าแรก + ยังอยู่บนสุด → แถบโปร่งใสกลืนกับ hero สีเข้ม
  const overHero = pathname === '/' && !scrolled && !isTabletOrMobile;

  const { currentAdmin, refetch } = useAdminAuth({
    defer: !pathname?.startsWith('/admin'),
  });
  const { user, userData, loading: authLoading, login: userLogin, loginWithGoogle, logout: userLogout, refreshUserData } = useAuth();
  // การแจ้งเตือนของฉัน (สมัครแล้ว / ลงทะเบียนแล้ว / แบบประเมินเปิด ฯลฯ) — แสดงในกระดิ่ง แท็บ "จากระบบ"
  const myNotifs = useUserNotifications(user?.uid ?? null);
  const feedProps = user
    ? { feed: myNotifs.items, feedUnread: myNotifs.unread, onClose: () => void myNotifs.markRead() }
    : {};
  const { providers: loginProviders, transcriptSystemEnabled } = useLoginProviders();
  const lastLoginAccount = useLastLoginAccount('user');
  const eligibleLastLogin = isLastAccountEligible(lastLoginAccount, {
    providers: loginProviders,
  })
    ? lastLoginAccount
    : null;
  const router = useRouter();
  // ปุ่มสแกน QR กิจกรรม (กลาง navbar) + หน้าต่างแจ้งเตือนที่เปิดจากเมนู "ฉัน" บนมือถือ
  const [scanOpen, setScanOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const { history: sessionNotices } = useNotifications();
  const unreadTotal = sessionNotices.filter((n) => !n.read).length + (user ? myNotifs.unread : 0);
  const onNavScan = (text: string): string | null => {
    const target = resolveScanTarget(text, window.location.origin);
    if ('error' in target) return target.error;
    setScanOpen(false);
    const u = new URL(target.href);
    router.push(`${u.pathname}${u.search}`);
    return null;
  };
  const [logoutDialogOpen, setLogoutDialogOpen] = useState(false);
  const [profileDialogOpen, setProfileDialogOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginProvider, setLoginProvider] = useState<'microsoft' | 'google' | null>(null);

  const openProfileDialog = () => {
    setMenuOpen(false);
    requestAnimationFrame(() => {
      startTransition(() => setProfileDialogOpen(true));
    });
  };

  const preloadProfileDialog = () => {
    void import('./profile/ProfileEditDialog');
  };

  const handleMicrosoftLogin = async (opts?: SignInOptions) => {
    setLoginBusy(true);
    setLoginProvider('microsoft');
    try {
      setLoginOpen(false);
      await userLogin(opts);
    } catch (err) {
      notifyAuthError(err);
    } finally {
      setLoginBusy(false);
      setLoginProvider(null);
    }
  };

  const handleGoogleLogin = async (opts?: SignInOptions) => {
    setLoginBusy(true);
    setLoginProvider('google');
    try {
      setLoginOpen(false);
      await loginWithGoogle(opts);
    } catch (err) {
      notifyAuthError(err);
    } finally {
      setLoginBusy(false);
      setLoginProvider(null);
    }
  };

  useEffect(() => {
    if (pathname?.startsWith('/admin')) refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const handleSaveProfile = useCallback(async (updates: any) => {
    if (user?.uid) {
      const { isActive: _a, isVerified: _v, ...safe } = updates || {};
      await updateUserProfile(user.uid, safe);
      await refreshUserData();
    }
  }, [user?.uid, refreshUserData]);

  const navLinks: NavLinkItem[] = [
    { label: 'หน้าแรก', path: '/', icon: Home, activeIcon: Home, motion: 'pop', match: (p: string) => p === '/' },
    {
      label: 'กิจกรรม',
      path: '/activities',
      icon: CalendarDays,
      activeIcon: CalendarDays,
      motion: 'flip',
      match: (p: string) =>
        p === '/activities' || p.startsWith('/register') || p.startsWith('/r/'),
    },
    {
      label: 'สมัครงาน',
      path: '/signup',
      icon: ClipboardPenLine,
      activeIcon: ClipboardPenLine,
      motion: 'wiggle',
      match: (p: string) => p.startsWith('/signup') || p.startsWith('/card/'),
    },
    ...(transcriptSystemEnabled
      ? [
          {
            label: 'ทรานสคริปต์',
            path: '/transcript',
            icon: GraduationCap,
            activeIcon: GraduationCap,
            motion: 'rise' as IconMotion,
            match: (p: string) => p.startsWith('/transcript'),
          },
        ]
      : []),
  ];

  // ตัวไฮไลต์เลื่อนตามเมนูที่เลือก (วัดตำแหน่งจริงของลิงก์)
  const navRef = useRef<HTMLDivElement>(null);
  const [indicator, setIndicator] = useState<{ x: number; w: number } | null>(null);
  const activeIndex = navLinks.findIndex((l) => l.match(pathname || ''));
  useLayoutEffect(() => {
    const host = navRef.current;
    if (!host) return;
    const measure = () => {
      const el = host.querySelector<HTMLElement>('[data-nav-active="true"]');
      setIndicator(el ? { x: el.offsetLeft, w: el.offsetWidth } : null);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(host);
    return () => ro.disconnect();
  }, [activeIndex, navLinks.length, isTabletOrMobile]);

  const handleConfirmLogout = async () => {
    setLogoutDialogOpen(false);
    await userLogout();
  };

  const getDisplayName = () => {
    if (userData?.username?.trim()) return userData.username.trim();
    if (userData?.nameTitle && userData?.firstName && userData?.lastName) {
      return `${userData.nameTitle}${userData.firstName} ${userData.lastName}`;
    }
    if (userData?.displayName) return userData.displayName;
    if (userData?.firstName && userData?.lastName) return `${userData.firstName} ${userData.lastName}`;
    if (user?.displayName) return user.displayName.split(' ')[0];
    if (user?.email) return user.email.split('@')[0];
    return 'ผู้ใช้';
  };

  const getSubtitle = () => {
    if (userData?.userType === 'external') {
      if (userData.institutionName?.trim()) return userData.institutionName.trim();
      return 'บุคคลภายนอก — กรุณากรอกข้อมูล';
    }
    if (userData?.department && userData.department !== 'ไม่ระบุ') return userData.department;
    return 'กรุณากรอกข้อมูลส่วนตัว';
  };

  useEffect(() => {
    // หน้า /register จัดการ ProfileEditDialog เอง — ป้องกันเปิดซ้อน 2 Modal
    if (pathname?.startsWith('/register')) return;
    if (user && userData && !isProfileComplete(userData)) {
      setProfileDialogOpen(true);
    }
  }, [user, userData, pathname]);

  const getAvatarSrc = () =>
    optimizeAvatarUrl(user?.photoURL || userData?.photoURL, isTabletOrMobile ? 64 : 96);

  const getAvatarLetter = () =>
    userData?.firstName?.charAt(0).toUpperCase() ||
    getDisplayName().charAt(0).toUpperCase();

  const profileMenu = user ? (
    <DropdownMenu
      open={menuOpen}
      onOpenChange={(open) => {
        setMenuOpen(open);
        if (open) void import('./profile/ProfileEditDialog');
      }}
    >
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={cn(
            'flex cursor-pointer items-center gap-2 rounded-lg outline-none',
            isTabletOrMobile
              ? 'flex-col gap-1 text-muted-foreground'
              : cn('py-1 pl-2 pr-0.5', overHero ? 'hover:bg-white/12' : 'hover:bg-accent/60')
          )}
          onMouseEnter={preloadProfileDialog}
          onFocus={preloadProfileDialog}
        >
          {isTabletOrMobile ? (
            <>
              <span className="relative">
                <Avatar className="h-7 w-7">
                  <AvatarImage src={getAvatarSrc()} alt="" referrerPolicy="no-referrer" />
                  <AvatarFallback className="text-xs">{!getAvatarSrc() && getAvatarLetter()}</AvatarFallback>
                </Avatar>
                {unreadTotal > 0 && (
                  <span className="absolute -right-1.5 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full border-2 border-[var(--page-card-solid)] bg-rose-500 px-1 text-[9px] font-bold tabular-nums text-white">
                    {unreadTotal > 9 ? '9+' : unreadTotal}
                  </span>
                )}
              </span>
              <span className="text-[0.62rem] font-extrabold opacity-70">ฉัน</span>
            </>
          ) : (
            <>
              <div className="hidden min-w-0 max-w-[160px] flex-col items-end justify-center leading-tight sm:flex">
                <span className="w-full truncate text-right text-sm font-bold">{getDisplayName()}</span>
                <span className="w-full truncate text-right text-[0.7rem] font-medium text-muted-foreground">
                  {getSubtitle()}
                </span>
              </div>
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Avatar className={cn('h-9 w-9 border-2 shadow-sm sm:h-10 sm:w-10', overHero ? 'border-white/35' : 'border-border/50')}>
                      <AvatarImage src={getAvatarSrc()} alt="" referrerPolicy="no-referrer" />
                      <AvatarFallback>{!getAvatarSrc() && getAvatarLetter()}</AvatarFallback>
                    </Avatar>
                  </TooltipTrigger>
                  <TooltipContent>จัดการบัญชี</TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={isTabletOrMobile ? 'center' : 'end'}
        side={isTabletOrMobile ? 'top' : 'bottom'}
        className="min-w-[260px] sm:min-w-[300px] rounded-xl border-[var(--page-border)] bg-[var(--page-card)] shadow-[var(--page-shadow)] backdrop-blur-md"
      >
        <div className="border-b border-border px-4 py-3">
          <div className="flex items-center gap-3">
            <Avatar className="h-12 w-12 shadow-md">
              <AvatarImage src={getAvatarSrc()} alt="" referrerPolicy="no-referrer" />
              <AvatarFallback>{!getAvatarSrc() && getAvatarLetter()}</AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <p className="font-bold leading-tight">{getDisplayName()}</p>
              <p className="break-all text-xs leading-tight text-muted-foreground">{user.email}</p>
              {userData?.department && userData.department !== 'ไม่ระบุ' && (
                <p className="mt-1 block text-xs leading-tight text-muted-foreground">{userData.department}</p>
              )}
              {userData?.studentId && (
                <p className="mt-1 block font-mono text-xs font-bold text-primary">รหัส: {userData.studentId}</p>
              )}
            </div>
          </div>
        </div>

        {isTabletOrMobile && (
          <DropdownMenuItem
            onClick={() => {
              setMenuOpen(false);
              // เปิดหน้าต่างแจ้งเตือนหลังเมนูปิดแล้ว (กันเมนูสองอันชนกัน)
              window.setTimeout(() => setNotifOpen(true), 120);
            }}
            className="mt-1 cursor-pointer py-3"
          >
            <Bell className="h-4 w-4" />
            <span className="flex-1 font-medium">การแจ้งเตือน</span>
            {unreadTotal > 0 && (
              <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white">{unreadTotal}</span>
            )}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem asChild className={cn('cursor-pointer py-3', !isTabletOrMobile && 'mt-1')}>
          <Link href="/my-history" className="flex items-center gap-2">
            <History className="h-4 w-4" />
            <span className="font-medium">ประวัติการลงทะเบียน</span>
          </Link>
        </DropdownMenuItem>
        {transcriptSystemEnabled && (
          <DropdownMenuItem asChild className="cursor-pointer py-3">
            <Link href="/transcript" className="flex items-center gap-2">
              <GraduationCap className="h-4 w-4 text-primary" />
              <span className="font-medium">ทรานสคริปต์กิจกรรม</span>
            </Link>
          </DropdownMenuItem>
        )}
        {currentAdmin && (
          <DropdownMenuItem asChild className="cursor-pointer py-3">
            <Link href="/admin" className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-primary" />
              <span className="font-medium">ระบบผู้ดูแล (Admin)</span>
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={openProfileDialog} className="cursor-pointer py-3">
          <Settings className="h-4 w-4" />
          <span className="font-medium">ตั้งค่าโปรไฟล์</span>
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => {
            setMenuOpen(false);
            openTwoFactorSetupDialog();
          }}
          className="cursor-pointer py-3"
        >
          <ShieldCheck className="h-4 w-4 text-primary" />
          <div className="flex flex-col">
            <span className="font-medium">ยืนยันตัวตนสองชั้น (2FA)</span>
            <span className="text-xs text-muted-foreground">Authenticator / Email OTP</span>
          </div>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <div className="space-y-1.5 px-3 py-2.5">
          <span className="block text-sm font-medium">ธีม</span>
          <ThemeToggle variant="segmented" showLabels className="flex w-full" />
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => {
            setMenuOpen(false);
            setLogoutDialogOpen(true);
          }}
          className="cursor-pointer py-3 text-destructive focus:text-destructive"
        >
          <LogOut className="h-4 w-4 text-destructive" />
          <div className="flex flex-col">
            <span className="font-medium">ออกจากระบบ</span>
            <span className="text-xs text-muted-foreground">ออกจากบัญชีปัจจุบัน</span>
          </div>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  ) : null;

  const hideBar = hidden && !isTabletOrMobile && !menuOpen && !loginOpen;

  return (
    <>
      <header
        className={cn(
          'fixed left-0 right-0 z-50 transition-[background-color,border-color,box-shadow,translate] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]',
          isTabletOrMobile
            ? cn(glassNavBarClass, 'bottom-0 top-auto rounded-t-[1.35rem] border-t pb-[env(safe-area-inset-bottom)]')
            : cn(
                'top-0 border-b',
                overHero ? 'border-transparent bg-transparent text-white' : glassNavBarClass,
                hideBar && '-translate-y-full'
              )
        )}
      >
        <div className="mx-auto max-w-6xl px-3 sm:px-4">
          <div
            className={cn(
              'flex items-center',
              isTabletOrMobile ? 'h-[74px] gap-2' : 'h-[4.25rem] gap-3'
            )}
          >
            {/* ========== Desktop ========== */}
            {!isTabletOrMobile && (
              <>
                {/* Zone A — Brand */}
                <Link
                  href="/"
                  className="motion-trigger group flex min-w-0 shrink-0 items-center gap-3 no-underline"
                  aria-label="SCC Event หน้าแรก"
                >
                  <BrandLogo
                    size={40}
                    tone={overHero ? 'light' : 'auto'}
                    priority
                    className="transition-[filter,rotate] duration-500 group-hover:rotate-[-6deg]"
                  />
                  <BrandWordmark
                    textClassName={cn(
                      'transition-colors',
                      overHero ? 'text-white [text-shadow:0_1px_12px_rgba(2,6,23,0.45)]' : 'text-[var(--page-text)]'
                    )}
                  />
                </Link>

                {/* Zone B — Primary navigation (ไฮไลต์เลื่อนตามหน้าที่เลือก) */}
                <nav aria-label="เมนูหลัก" className="flex min-w-0 flex-1 items-center justify-center">
                  <div
                    ref={navRef}
                    className={cn(
                      'relative inline-flex items-center gap-0.5 rounded-2xl border p-1 transition-colors duration-500',
                      overHero
                        ? 'border-white/20 bg-slate-950/35 shadow-[0_8px_24px_-12px_rgba(2,6,23,0.65)] backdrop-blur-md'
                        : 'border-[var(--page-border)] bg-[color-mix(in_srgb,var(--page-bg)_70%,transparent)]'
                    )}
                  >
                    {indicator && (
                      <span
                        aria-hidden
                        className={cn(
                          'absolute bottom-1 left-0 top-1 rounded-xl transition-[translate,width,background-color] duration-500 ease-[cubic-bezier(0.34,1.25,0.64,1)]',
                          overHero
                            ? 'bg-white/20 shadow-none'
                            : 'bg-[var(--page-card-solid)] shadow-[0_1px_3px_rgba(15,23,42,0.08),0_6px_16px_-8px_rgba(10,107,207,0.45)]'
                        )}
                        style={{ width: indicator.w, translate: `${indicator.x}px 0` }}
                      />
                    )}
                    {navLinks.map((link) => {
                      const active = link.match(pathname || '');
                      const Icon = link.icon;
                      return (
                        <Link
                          key={link.label}
                          href={link.path}
                          aria-current={active ? 'page' : undefined}
                          data-nav-active={active}
                          className={cn(
                            'motion-trigger relative z-[1] flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-sm font-bold no-underline transition-colors duration-300',
                            active
                              ? overHero
                                ? 'text-white'
                                : 'text-primary'
                              : overHero
                                ? 'text-white/78 hover:text-white'
                                : 'text-muted-foreground hover:text-[var(--page-text)]'
                          )}
                        >
                          <Icon className={cn('mi h-4 w-4', `mi-${link.motion}`)} />
                          {link.label}
                        </Link>
                      );
                    })}
                  </div>
                </nav>

                {/* Zone C — Utilities / account */}
                <div
                  className={cn(
                    'flex shrink-0 items-center gap-1.5',
                    overHero && 'text-white [&_.text-muted-foreground]:text-white/75'
                  )}
                >
                  <div
                    className={cn(
                      'flex items-center gap-0.5 rounded-2xl border p-1 transition-colors duration-500',
                      overHero
                        ? 'border-white/20 bg-slate-950/35 shadow-[0_8px_24px_-12px_rgba(2,6,23,0.65)] backdrop-blur-md'
                        : 'border-[var(--page-border)] bg-[color-mix(in_srgb,var(--page-bg)_70%,transparent)]'
                    )}
                  >
                    {/* เข้าสู่ระบบแล้ว: ธีมอยู่ในเมนูโปรไฟล์ / Admin มีทางลัดแยก */}
                    {!user && <ThemeToggle className={cn(overHero && 'text-white/85 hover:bg-white/15 hover:text-white')} />}
                    {currentAdmin && (
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Link
                              href="/admin"
                              aria-label="ระบบผู้ดูแล"
                              aria-current={pathname?.startsWith('/admin') ? 'page' : undefined}
                              className={cn(
                                'flex h-9 w-9 items-center justify-center rounded-xl transition-colors',
                                pathname?.startsWith('/admin')
                                  ? 'bg-primary/12 text-primary'
                                  : overHero
                                    ? 'text-white/85 hover:bg-white/15 hover:text-white'
                                    : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                              )}
                            >
                              <Shield className="h-[18px] w-[18px]" />
                            </Link>
                          </TooltipTrigger>
                          <TooltipContent>ระบบผู้ดูแล</TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    )}
                    <NotificationCenter {...feedProps} className={cn('h-9 w-9', overHero && 'text-white/85 hover:bg-white/15 hover:text-white')} />
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setScanOpen(true)}
                    className={cn(
                      'motion-trigger h-10 gap-1.5 rounded-xl px-3.5 font-bold',
                      overHero
                        ? 'border-white/25 bg-white/10 text-white backdrop-blur-md hover:bg-white/20 hover:text-white'
                        : 'border-primary/30 text-primary hover:bg-primary/[0.07] hover:text-primary'
                    )}
                  >
                    <ScanLine className="mi mi-pop h-4 w-4" />
                    สแกน QR
                  </Button>

                  {authLoading ? (
                    <div
                      className="h-10 w-10 shrink-0 animate-pulse rounded-full bg-muted"
                      aria-hidden
                      title="กำลังตรวจสอบสถานะเข้าสู่ระบบ"
                    />
                  ) : user ? (
                    profileMenu
                  ) : (
                    <Button
                      onClick={() => setLoginOpen(true)}
                      disabled={loginBusy}
                      className={cn(
                        'motion-trigger h-10 rounded-xl px-5 font-bold',
                        overHero && 'bg-[#ffffff] text-slate-950 shadow-[0_8px_24px_-8px_rgba(2,6,23,0.55)] hover:bg-[#f8fafc]'
                      )}
                    >
                      <LogIn className="mi mi-nudge h-4 w-4" />
                      เข้าสู่ระบบ
                    </Button>
                  )}
                </div>
              </>
            )}

            {/* ========== Mobile / iPad bottom bar: 5 ช่อง — สแกนอยู่กลาง ========== */}
            {isTabletOrMobile && (
              <nav aria-label="เมนูหลัก" className="mx-auto grid w-full max-w-lg grid-cols-5 items-end">
                {navLinks.slice(0, 2).map((link) => (
                  <MobileNavLink key={link.label} link={link} active={link.match(pathname || '')} />
                ))}

                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => setScanOpen(true)}
                    aria-label="สแกน QR กิจกรรม"
                    className="motion-trigger group -mt-6 flex flex-col items-center gap-1"
                  >
                    <span className="flex h-14 w-14 items-center justify-center rounded-[1.15rem] bg-primary text-primary-foreground shadow-[0_10px_24px_-10px_color-mix(in_srgb,var(--primary)_80%,transparent)] ring-4 ring-[var(--page-card-solid)] transition-transform group-active:scale-95">
                      <ScanLine className="mi mi-pop h-6 w-6" />
                    </span>
                    <span className="text-[0.62rem] font-extrabold text-primary">สแกน</span>
                  </button>
                </div>

                {navLinks.slice(2, 3).map((link) => (
                  <MobileNavLink key={link.label} link={link} active={link.match(pathname || '')} />
                ))}

                <div className="relative flex justify-center pb-0.5">
                  {authLoading ? (
                    <div className="flex flex-col items-center gap-0.5" aria-hidden>
                      <div className="h-7 w-7 animate-pulse rounded-full bg-muted" />
                      <span className="text-[0.62rem] font-extrabold text-muted-foreground opacity-40">…</span>
                    </div>
                  ) : user ? (
                    profileMenu
                  ) : (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button type="button" className="motion-trigger relative flex flex-col items-center gap-0.5 text-muted-foreground">
                          <span className="relative flex h-7 w-7 items-center justify-center">
                            <UserRound className="h-5 w-5" />
                            {unreadTotal > 0 && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-[var(--page-card-solid)] bg-rose-500" />}
                          </span>
                          <span className="text-[0.62rem] font-extrabold opacity-70">บัญชี</span>
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent side="top" align="end" className="min-w-[250px] rounded-xl">
                        <div className="px-3 pb-2 pt-3">
                          <Button className="h-11 w-full rounded-xl font-bold" disabled={loginBusy} onClick={() => setLoginOpen(true)}>
                            <LogIn className="h-4 w-4" />
                            เข้าสู่ระบบ
                          </Button>
                        </div>
                        <DropdownMenuItem onClick={() => window.setTimeout(() => setNotifOpen(true), 120)} className="cursor-pointer py-3">
                          <Bell className="h-4 w-4" />
                          <span className="flex-1 font-medium">การแจ้งเตือน</span>
                          {unreadTotal > 0 && (
                            <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white">{unreadTotal}</span>
                          )}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <div className="space-y-1.5 px-3 py-2.5">
                          <span className="block text-sm font-medium">ธีม</span>
                          <ThemeToggle variant="segmented" showLabels className="flex w-full" />
                        </div>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                  {/* หน้าต่างแจ้งเตือน (เปิดจากเมนูบัญชี) — ยึดตำแหน่งกับช่องนี้ */}
                  <NotificationCenter
                    {...feedProps}
                    open={notifOpen}
                    onOpenChange={setNotifOpen}
                    triggerHidden
                    side="top"
                    align="end"
                  />
                </div>
              </nav>
            )}
          </div>
        </div>

        {/* Login Popup */}
        <Dialog open={loginOpen} onOpenChange={(o) => !loginBusy && setLoginOpen(o)}>
          <DialogContent
            className="flex w-[calc(100%-2rem)] max-w-md flex-col gap-0 overflow-hidden rounded-3xl border-[var(--page-border)] bg-[var(--page-card-solid)] p-0 shadow-[var(--page-shadow)] [&>button]:hidden"
            style={{ maxWidth: 416 }}
            onInteractOutside={(e) => loginBusy && e.preventDefault()}
          >
            <div className="relative min-w-0 px-6 pb-3 pt-7">
              <button
                type="button"
                aria-label="ปิด"
                disabled={loginBusy}
                onClick={() => setLoginOpen(false)}
                className="absolute right-3.5 top-3.5 cursor-pointer rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>

              <div className="flex flex-col items-center gap-2.5 text-center">
                <BrandLogo size={40} />
                <DialogHeader className="space-y-1 text-center sm:text-center">
                  <DialogTitle className="font-display text-xl font-extrabold tracking-tight" style={{ color: pageColors.textPrimary }}>
                    {eligibleLastLogin ? 'ยินดีต้อนรับกลับมา' : 'เข้าสู่ระบบ'}
                  </DialogTitle>
                  <DialogDescription className="text-xs leading-relaxed sm:text-sm" style={{ color: pageColors.textSecondary }}>
                    {eligibleLastLogin
                      ? 'กดที่บัญชีล่าสุดเพื่อเข้าใช้งานทันที หรือสลับบัญชีด้านล่าง'
                      : 'เลือกช่องทางเข้าสู่ระบบสำหรับ PSU SCC Event'}
                  </DialogDescription>
                </DialogHeader>
              </div>
            </div>

            <div className="min-w-0 space-y-3 px-6 pb-6 pt-1">
              {eligibleLastLogin && (
                <>
                  <LastLoginAccountCard
                    account={eligibleLastLogin}
                    busy={loginBusy && loginProvider === eligibleLastLogin.provider}
                    onContinue={() => {
                      const opts: SignInOptions = {
                        loginHint: eligibleLastLogin.email,
                        fast: true,
                      };
                      if (eligibleLastLogin.provider === 'microsoft') {
                        void handleMicrosoftLogin(opts);
                      } else {
                        void handleGoogleLogin(opts);
                      }
                    }}
                    onForget={() => clearLastLoginAccount('user')}
                  />
                  <div className="flex items-center gap-3 pt-0.5">
                    <span className="h-px flex-1 bg-[var(--page-border)]" />
                    <span className="text-[11px] font-semibold" style={{ color: pageColors.textSecondary }}>
                      หรือเข้าด้วยบัญชีอื่น
                    </span>
                    <span className="h-px flex-1 bg-[var(--page-border)]" />
                  </div>
                </>
              )}

              <div className="space-y-2.5">
                {loginProviders.microsoft && (
                  <button
                    type="button"
                    disabled={loginBusy}
                    onClick={() => void handleMicrosoftLogin()}
                    className={cn(
                      'group flex w-full cursor-pointer items-center gap-3.5 rounded-2xl border px-4 py-3.5 text-left transition-all duration-200',
                      !eligibleLastLogin
                        ? 'border-primary/35 bg-primary/[0.05] hover:-translate-y-0.5 hover:border-primary/60 hover:bg-primary/[0.09]'
                        : 'border-[var(--page-border)] bg-[color-mix(in_srgb,var(--page-bg)_50%,transparent)] hover:-translate-y-0.5 hover:border-primary/45 hover:bg-accent/55',
                      loginBusy && loginProvider !== 'microsoft' && 'opacity-55',
                      loginBusy && 'cursor-wait'
                    )}
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center">
                      {loginProvider === 'microsoft' ? <Spinner size="sm" /> : <MicrosoftLogo size={22} />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-display text-[0.95rem] font-extrabold leading-tight" style={{ color: pageColors.textPrimary }}>
                        Microsoft
                      </p>
                      <p className="mt-0.5 block text-xs font-medium" style={{ color: pageColors.textSecondary }}>
                        บัญชีมหาวิทยาลัย @psu.ac.th
                      </p>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground opacity-60 transition-all group-hover:translate-x-0.5 group-hover:text-primary group-hover:opacity-100" />
                  </button>
                )}

                {loginProviders.google && (
                  <button
                    type="button"
                    disabled={loginBusy}
                    onClick={() => void handleGoogleLogin()}
                    className={cn(
                      'group flex w-full cursor-pointer items-center gap-3.5 rounded-2xl border px-4 py-3.5 text-left transition-all duration-200',
                      !loginProviders.microsoft && !eligibleLastLogin
                        ? 'border-primary/35 bg-primary/[0.05] hover:-translate-y-0.5 hover:border-primary/60 hover:bg-primary/[0.09]'
                        : 'border-[var(--page-border)] bg-[color-mix(in_srgb,var(--page-bg)_50%,transparent)] hover:-translate-y-0.5 hover:border-primary/45 hover:bg-accent/55',
                      loginBusy && loginProvider !== 'google' && 'opacity-55',
                      loginBusy && 'cursor-wait'
                    )}
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center">
                      {loginProvider === 'google' ? <Spinner size="sm" /> : <GoogleLogo size={22} />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-display text-[0.95rem] font-extrabold leading-tight" style={{ color: pageColors.textPrimary }}>
                        Google
                      </p>
                      <p className="mt-0.5 block text-xs font-medium" style={{ color: pageColors.textSecondary }}>
                        ม.อ. หรือบุคคลภายนอก
                      </p>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground opacity-60 transition-all group-hover:translate-x-0.5 group-hover:text-primary group-hover:opacity-100" />
                  </button>
                )}
              </div>

              <p className="pt-1 text-center text-[11px] leading-relaxed" style={{ color: pageColors.textSecondary }}>
                {getLoginProvidersHint(loginProviders)}
              </p>
            </div>
          </DialogContent>
        </Dialog>

        {/* Logout Confirmation */}
        <Dialog open={logoutDialogOpen} onOpenChange={setLogoutDialogOpen}>
          <DialogContent className="rounded-[20px] sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="font-extrabold">ยืนยันการออกจากระบบ?</DialogTitle>
              <DialogDescription>
                คุณแน่ใจหรือไม่ว่าต้องการออกจากระบบบัญชี {user?.email}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="gap-2">
              <Button variant="ghost" onClick={() => setLogoutDialogOpen(false)} className="font-semibold text-muted-foreground">
                ยกเลิก
              </Button>
              <Button variant="destructive" onClick={handleConfirmLogout} className="rounded-xl font-bold">
                ออกจากระบบ
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <ProfileEditDialog
          open={profileDialogOpen}
          isFirstTimeSetup={Boolean(user && userData && !isProfileComplete(userData))}
          onClose={() => {
            if (user && userData && !isProfileComplete(userData)) return;
            setProfileDialogOpen(false);
          }}
          user={user}
          userData={userData}
          onSave={handleSaveProfile}
        />

        {scanOpen && (
          <QrScanDialog
            open={scanOpen}
            onOpenChange={setScanOpen}
            title="สแกน QR กิจกรรม"
            description="สแกน QR ลงทะเบียนที่จอหน้างาน หรือ QR ของกิจกรรม/ฟอร์มสมัคร ระบบจะพาไปหน้านั้นให้"
            onScan={onNavScan}
          />
        )}

        {user && <TwoFactorGuard suppressPrompt={profileDialogOpen} />}
      </header>
      {/* เว้นที่ใต้แถบบน — หน้าแรกให้ hero ลอดใต้แถบโปร่งใสแทน */}
      {pathname !== '/' && <div aria-hidden className="hidden h-[4.25rem] shrink-0 lg:block" />}
    </>
  );
};

export default Navbar;
