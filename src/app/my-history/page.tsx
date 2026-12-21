// app/my-history/page.tsx
'use client';

import React, { useEffect, useMemo, useState, useDeferredValue, startTransition } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';
import { HistoryIcon } from '@/components/icons/history';
import { cn } from '@/lib/utils';
import { auth } from '../../lib/firebase';
import { notifyAuthError, useAuth } from '../../lib/firebaseAuth';
import { getSurveyWindowStatus, surveyStatusLabelTh } from '../../lib/surveyWindow';
import { hasExternalSurveyEnabled } from '@/lib/externalSurveyCore';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import AuroraBackground from '@/components/graphics/AuroraBackground';
import ScienceOrbit from '@/components/graphics/ScienceOrbit';
import EmptyIllustration from '@/components/graphics/EmptyIllustration';
import { useLoginProviders } from '@/lib/useLoginProviders';
import { AuthProviderButtons } from '@/components/auth/AuthProviderButtons';
import { formatThai } from '@/lib/datetime';
import Link from 'next/link';
import Image from 'next/image';
import { useAlertDialog } from '@/components/providers/ConfirmDialogProvider';
import { optimizeAvatarUrl } from '@/utils/avatar';
import { LinkedActivityPhaseBadge } from '@/components/event/LinkedActivityJourneyCard';
import type { LinkedActivitySummary } from '@/lib/signupActivityLink';
import { venueLabel } from '@/lib/eventDetails';
import { GraduationCap } from 'lucide-react';

function utf8ToBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return btoa(bin);
}

type RegistrationRecord = {
  id: string;
  kind?: 'activity' | 'signup';
  activityCode: string;
  activityDocId?: string;
  activityName?: string;
  studentId: string;
  firstName: string;
  lastName: string;
  department: string;
  institutionName?: string;
  timestamp: Date;
  location?: string;
  bannerUrl?: string;
  surveyEnabled?: boolean;
  surveyCompleted?: boolean;
  surveyStatus?: 'disabled' | 'not_started' | 'open' | 'expired' | 'forced_open';
  surveyStatusLabel?: string;
  files?: any[];
  sessions?: any[];
  signupSlug?: string;
  signupRole?: string;
  signupPairKind?: 'code' | 'raffle';
  signupStatus?: 'submitted' | 'approved' | 'rejected';
  signupAttending?: boolean;
  signupCheckedInAt?: string | null;
  eventStartsAt?: string | null;
  linkedActivity?: LinkedActivitySummary | null;
};

type FilterKey = 'all' | 'signup' | 'survey' | 'files';

function signupRoleLabel(role?: string, pairKind?: 'code' | 'raffle') {
  if (role === 'junior') return pairKind === 'raffle' ? 'น้องฉลาก' : 'น้องรหัส';
  if (role === 'senior') return pairKind === 'raffle' ? 'พี่ฉลาก' : 'พี่รหัส';
  if (role === 'staff') return 'สต๊าฟ';
  return 'สมัครงาน';
}

const formatDate = (d: Date) =>
  formatThai(d, { year: 'numeric', month: 'long', day: 'numeric' });

const formatTime = (d: Date) =>
  formatThai(d, { hour: '2-digit', minute: '2-digit' });

const formatShortDate = (d: Date) =>
  formatThai(d, { day: 'numeric', month: 'short', year: '2-digit' });

function looksLikeRawActivityCode(value: string) {
  const s = (value || '').trim();
  if (!s) return true;
  if (/^[0-9A-F]{16,}$/i.test(s)) return true;
  if (/^[0-9A-Z_-]{20,}$/i.test(s) && !/\s/.test(s)) return true;
  return false;
}

function displayActivityTitle(record: RegistrationRecord) {
  const name = (record.activityName || '').trim();
  const code = (record.activityCode || '').trim();
  if (name && !looksLikeRawActivityCode(name)) return name;
  if (code && !looksLikeRawActivityCode(code) && name !== code) return code;
  return 'กิจกรรมที่ลงทะเบียน';
}

function countFiles(r: RegistrationRecord) {
  const main = r.files?.length || 0;
  const sess = (r.sessions || []).reduce((n, s) => n + (s.files?.length || 0), 0);
  return main + sess;
}

function HistoryPageSkeleton() {
  return (
    <div className="flex-grow pb-12 pt-2 lg:pb-8 lg:pt-0">
      <div className="sticky top-0 z-20 border-b border-[var(--page-border)] bg-[color-mix(in_srgb,var(--page-bg)_88%,transparent)] pb-3 pt-3 backdrop-blur-[16px] backdrop-saturate-160 lg:top-16 lg:pt-2.5">
        <div className="mx-auto max-w-3xl px-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <Skeleton className="h-11 w-11 shrink-0 rounded-full" />
              <div className="min-w-0 flex-1">
                <Skeleton className="mb-1.5 h-5 w-[48%]" />
                <Skeleton className="h-3.5 w-[32%]" />
              </div>
            </div>
            <Skeleton className="h-[34px] w-[34px] rounded-[10px]" />
          </div>
          <Skeleton className="mb-3 h-11 w-full rounded-[14px]" />
          <div className="flex gap-2">
            <Skeleton className="h-8 w-22 rounded-[10px]" />
            <Skeleton className="h-8 w-32 rounded-[10px]" />
            <Skeleton className="h-8 w-24 rounded-[10px]" />
          </div>
        </div>
      </div>
      <div className="mx-auto mt-6 max-w-3xl space-y-3 px-4">
        {[1, 2, 3, 4, 5].map((i) => (
          <div
            key={i}
            className="rounded-2xl border border-[var(--page-border)] bg-[var(--page-card-solid)] p-4"
          >
            <div className="flex items-center gap-4">
              <Skeleton className="h-14 w-14 shrink-0 rounded-xl" />
              <div className="min-w-0 flex-grow">
                <Skeleton className={cn('mb-2 h-5', i % 3 === 0 ? 'w-[80%]' : i % 3 === 1 ? 'w-[70%]' : 'w-[60%]')} />
                <Skeleton className="mb-1.5 h-4 w-[40%]" />
                <Skeleton className="h-3.5 w-[28%]" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const MyHistoryPage: React.FC = () => {
  const { user, userData, loading: authLoading, login: userLogin, loginWithGoogle } = useAuth();
  const { providers: loginProviders, transcriptSystemEnabled } = useLoginProviders();
  const alertDialog = useAlertDialog();

  const [records, setRecords] = useState<RegistrationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadNonce, setReloadNonce] = useState(0);
  const [searchText, setSearchText] = useState('');
  const deferredSearch = useDeferredValue(searchText);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});
  const lastFetchKeyRef = React.useRef<string>('');

  const handleAuthDownload = async (fileUrl: string) => {
    try {
      const currentUser = auth.currentUser;
      if (!currentUser) {
        await alertDialog('ต้องเข้าสู่ระบบ', 'กรุณาเข้าสู่ระบบก่อนดาวน์โหลดไฟล์', 'warning');
        return;
      }
      const token = await currentUser.getIdToken();
      const encodedUrl = utf8ToBase64(fileUrl);
      const res = await fetch(`/api/download?file=${encodeURIComponent(encodedUrl)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        await alertDialog('ดาวน์โหลดไม่สำเร็จ', err?.error || 'ดาวน์โหลดไม่สำเร็จ', 'warning');
        return;
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const popup = window.open(blobUrl, '_blank', 'noopener,noreferrer');
      if (!popup) {
        // Fallback กรณีมือถือ/Safari บล็อก popup หลัง async fetch
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = 'document';
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
    } catch (e: any) {
      console.error('Download error:', e);
      await alertDialog('เกิดข้อผิดพลาด', 'เกิดข้อผิดพลาดในการดาวน์โหลด', 'warning');
    }
  };

  useEffect(() => {
    if (!user?.uid) {
      lastFetchKeyRef.current = '';
      setLoading(false);
      setLoadError('');
      setRecords([]);
      return;
    }

    const fetchKey = `${user.uid}:${userData?.studentId || ''}:${reloadNonce}`;
    if (lastFetchKeyRef.current === fetchKey) return;
    lastFetchKeyRef.current = fetchKey;

    let cancelled = false;

    const fetchRecords = async () => {
      setLoading(true);
      setLoadError('');
      try {
        const currentUser = auth?.currentUser;
        if (!currentUser) {
          // รอ Firebase Auth ฟื้นเซสชันจริงก่อน (กรณีกำลังแสดง auth shell cache)
          lastFetchKeyRef.current = '';
          setLoading(false);
          return;
        }
        const runFetch = async (forceRefresh: boolean) => {
          const token = await currentUser.getIdToken(forceRefresh);
          return fetch('/api/my-history', {
            headers: { Authorization: `Bearer ${token}` },
            cache: 'no-store',
          });
        };

        let res = await runFetch(false);
        if (res.status === 401) {
          res = await runFetch(true);
        }
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (!cancelled) {
            setLoadError(
              typeof json?.error === 'string' && json.error
                ? json.error
                : 'ไม่สามารถโหลดประวัติการลงทะเบียนได้ กรุณาลองใหม่อีกครั้ง'
            );
          }
          lastFetchKeyRef.current = '';
          return;
        }
        if (cancelled) return;

        const completedSurveyCodes = new Set<string>(
          Array.isArray(json.surveyActivityCodes)
            ? json.surveyActivityCodes.map((c: string) => String(c || '').toUpperCase())
            : []
        );
        const activitiesByCode: Record<string, any> = json.activitiesByCode || {};

        const rawRecords: RegistrationRecord[] = (Array.isArray(json.records) ? json.records : []).map(
          (data: any) => {
            const ts = new Date(data.timestamp || Date.now());
            const codeKey = String(data.activityCode || '').trim().toUpperCase();
            const actData = activitiesByCode[codeKey];
            const cfg = actData?.surveyConfig || {};
            const win = actData
              ? getSurveyWindowStatus({
                  enabled: cfg.enabled,
                  questionsLength: cfg.questions?.length ?? 0,
                  hasExternalForm: hasExternalSurveyEnabled(cfg),
                  openAt: cfg.openAt,
                  closeAt: cfg.closeAt,
                  surveyOpenMinutes: cfg.surveyOpenMinutes,
                  forceOpenUntil: cfg.forceOpenUntil,
                  userForceOpenUntil: cfg.userForceOpenUntil,
                  userId: user?.uid,
                  endDateTime: actData.endDateTime,
                  sessions: actData.sessions || [],
                })
              : null;

            const metaName = actData?.activityName || '';
            const recName = data.activityName || '';
            const resolvedName =
              (metaName && !looksLikeRawActivityCode(metaName) ? metaName : '') ||
              (recName && !looksLikeRawActivityCode(recName) ? recName : '') ||
              metaName ||
              recName ||
              '';

            return {
              id: String(data.id),
              kind: 'activity' as const,
              activityCode: String(data.activityCode || ''),
              activityDocId: data.activityDocId || actData?.id || '',
              activityName: resolvedName,
              studentId: String(data.studentId || ''),
              firstName: String(data.firstName || ''),
              lastName: String(data.lastName || ''),
              department: String(data.department || ''),
              institutionName: String(data.institutionName || ''),
              timestamp: Number.isNaN(ts.getTime()) ? new Date() : ts,
              location: venueLabel(actData?.venueRoom, actData?.location) || undefined,
              bannerUrl: actData?.bannerUrl || undefined,
              surveyEnabled: Boolean(cfg.enabled),
              surveyCompleted: completedSurveyCodes.has(codeKey),
              surveyStatus: win?.label,
              surveyStatusLabel: win ? surveyStatusLabelTh(win) : undefined,
              files: actData?.files || actData?.attachedFiles || [],
              sessions: actData?.sessions || [],
            };
          }
        );

        const existingActivityCodes = new Set(rawRecords.map((r) => r.activityCode.trim().toUpperCase()).filter(Boolean));
        const signupMapped: RegistrationRecord[] = (
          Array.isArray(json.signupRecords) ? json.signupRecords : []
        ).map((s: any) => {
          const ts = new Date(s.checkedInAt || s.createdAt || Date.now());
          const slug = String(s.slug || '');
          const coverVer = s.coverVersion != null ? Number(s.coverVersion) : null;
          const linked: LinkedActivitySummary | null = s.linkedActivity ?? null;
          const linkedCode = linked?.activityCode?.toUpperCase() || '';
          const alreadyHasActCard = Boolean(linkedCode && existingActivityCodes.has(linkedCode));
          return {
            id: `signup:${String(s.id)}`,
            kind: 'signup' as const,
            activityCode: linked?.activityCode || String(s.eventKey || slug || ''),
            activityName: String(s.formTitle || 'กิจกรรมสมัครเข้าร่วม'),
            studentId: String(s.studentId || ''),
            firstName: String(s.firstName || ''),
            lastName: String(s.lastName || ''),
            department: '',
            timestamp: Number.isNaN(ts.getTime()) ? new Date() : ts,
            location: s.eventLocation ? String(s.eventLocation) : linked?.location || undefined,
            bannerUrl:
              slug && coverVer
                ? `/api/signup-cover/${encodeURIComponent(slug)}?v=${encodeURIComponent(String(coverVer))}`
                : undefined,
            surveyEnabled: Boolean(linked?.surveyEnabled && linked.hasRegisteredActivity && !alreadyHasActCard),
            surveyCompleted: Boolean(linked?.surveyCompleted),
            surveyStatus: linked?.surveyStatus,
            signupSlug: slug,
            signupRole: String(s.role || 'participant'),
            signupPairKind: s.pairKind === 'raffle' ? 'raffle' : 'code',
            signupStatus:
              s.status === 'approved' || s.status === 'rejected' ? s.status : 'submitted',
            signupAttending: s.attending !== false,
            signupCheckedInAt: s.checkedInAt ? String(s.checkedInAt) : null,
            eventStartsAt: s.eventStartsAt ? String(s.eventStartsAt) : null,
            linkedActivity: linked,
          };
        });

        const merged = [...rawRecords, ...signupMapped];
        merged.sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
        setRecords(merged);
      } catch (e) {
        console.error('Error fetching history:', e);
        if (!cancelled) {
          setLoadError('เกิดข้อผิดพลาดในการเชื่อมต่อ กรุณาลองใหม่อีกครั้ง');
        }
        lastFetchKeyRef.current = '';
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    fetchRecords();
    return () => {
      cancelled = true;
    };
  }, [user, userData?.studentId, reloadNonce]);

  const signupCount = useMemo(
    () => records.filter((r) => r.kind === 'signup').length,
    [records]
  );
  const surveyPendingCount = useMemo(
    () =>
      records.filter(
        (r) =>
          r.surveyEnabled &&
          !r.surveyCompleted &&
          (r.surveyStatus === 'open' || r.surveyStatus === 'forced_open')
      ).length,
    [records]
  );
  const withFilesCount = useMemo(() => records.filter((r) => countFiles(r) > 0).length, [records]);

  const filteredRecords = useMemo(() => {
    let list = records;
    if (filter === 'signup') {
      list = list.filter((r) => r.kind === 'signup');
    } else if (filter === 'survey') {
      list = list.filter(
        (r) =>
          r.surveyEnabled &&
          !r.surveyCompleted &&
          (r.surveyStatus === 'open' || r.surveyStatus === 'forced_open' || r.surveyStatus === 'not_started')
      );
    } else if (filter === 'files') {
      list = list.filter((r) => countFiles(r) > 0);
    }
    const s = deferredSearch.trim().toLowerCase();
    if (!s) return list;
    return list.filter(
      (r) =>
        r.activityCode.toLowerCase().includes(s) ||
        (r.activityName || '').toLowerCase().includes(s) ||
        (r.location || '').toLowerCase().includes(s) ||
        r.department.toLowerCase().includes(s) ||
        (r.kind === 'signup' && signupRoleLabel(r.signupRole, r.signupPairKind).toLowerCase().includes(s))
    );
  }, [records, deferredSearch, filter]);

  const groupedByDate = useMemo(() => {
    const groups: { key: string; label: string; items: RegistrationRecord[] }[] = [];
    const map = new Map<string, RegistrationRecord[]>();
    filteredRecords.forEach((r) => {
      const dateKey = r.timestamp.toDateString();
      if (!map.has(dateKey)) map.set(dateKey, []);
      map.get(dateKey)!.push(r);
    });
    map.forEach((items, key) => {
      groups.push({ key, label: formatDate(items[0].timestamp), items });
    });
    return groups;
  }, [filteredRecords]);

  const toggleExpand = (id: string) => {
    setExpandedCards((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const pageShell = (children: React.ReactNode) => (
    <div className="flex min-h-screen flex-col bg-[var(--page-bg)] text-[var(--page-text)]">
      <Navbar />
      {children}
      <Footer />
    </div>
  );

  if (authLoading || (user && loading)) {
    return pageShell(<HistoryPageSkeleton />);
  }

  if (!user) {
    return pageShell(
      <div className="relative isolate flex flex-grow items-center justify-center overflow-hidden px-4 py-20">
        <AuroraBackground />
        <div className="relative w-full max-w-[420px] animate-scale-in rounded-3xl border border-[var(--page-border)] bg-[var(--page-card-solid)] p-8 text-center shadow-[var(--page-shadow-lg)] sm:p-10">
          <div className="relative mx-auto mb-6 flex h-24 w-24 items-center justify-center">
            <ScienceOrbit className="absolute inset-0 h-full w-full opacity-70" />
            <div className="relative flex h-14 w-14 animate-float items-center justify-center rounded-[18px] bg-brand-gradient shadow-[0_12px_28px_-10px_rgba(10,107,207,0.7)]">
              <HistoryIcon.History className="h-7 w-7 text-white" />
            </div>
          </div>
          <h1 className="mb-2 text-xl font-extrabold tracking-tight sm:text-2xl">ประวัติการลงทะเบียน</h1>
          <p className="mb-6 text-sm leading-relaxed text-[var(--page-text-secondary)]">
            เข้าสู่ระบบเพื่อดูกิจกรรมที่เคยลงทะเบียน เอกสาร และแบบประเมินที่ค้างอยู่
          </p>
          <AuthProviderButtons
            providers={loginProviders}
            onMicrosoft={(opts) => userLogin(opts).catch(notifyAuthError)}
            onGoogle={(opts) => loginWithGoogle(opts).catch(notifyAuthError)}
          />
        </div>
      </div>
    );
  }

  return pageShell(
    <div className="flex-grow pb-24 pt-2 lg:pb-8 lg:pt-0">
      <div className="sticky top-0 z-20 border-b border-[var(--page-border)] bg-[color-mix(in_srgb,var(--page-bg)_88%,transparent)] pb-3 pt-3 backdrop-blur-[16px] backdrop-saturate-160 lg:top-16 lg:pt-2.5">
        <div className="mx-auto max-w-3xl px-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <Avatar className="h-11 w-11 shrink-0 border-2 border-[color-mix(in_srgb,#0a6bcf_35%,transparent)]">
                <AvatarImage
                  src={optimizeAvatarUrl(user?.photoURL || userData?.photoURL, 96)}
                  alt=""
                  referrerPolicy="no-referrer"
                />
                <AvatarFallback>
                  {(userData?.firstName?.charAt(0) || user?.displayName?.charAt(0) || '?').toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <h1 className="truncate text-base font-extrabold tracking-tight leading-tight sm:text-lg">
                  {userData?.username?.trim() ||
                    userData?.displayName ||
                    [userData?.firstName, userData?.lastName].filter(Boolean).join(' ') ||
                    user?.displayName ||
                    'ผู้ใช้'}
                </h1>
                <p className="block truncate text-xs font-semibold text-[var(--page-text-secondary)]">
                  {userData?.department && userData.department !== 'ไม่ระบุ'
                    ? userData.department
                    : userData?.faculty && userData.faculty !== 'ไม่ระบุ'
                      ? userData.faculty
                      : '—'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {transcriptSystemEnabled && (
                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="h-[34px] rounded-[10px] gap-1.5 border-[var(--page-border)] bg-[var(--page-card)] text-xs font-bold"
                >
                  <Link href="/transcript">
                    <GraduationCap className="size-3.5 text-primary" />
                    <span className="hidden sm:inline">ทรานสคริปต์</span>
                  </Link>
                </Button>
              )}
              <Button asChild variant="outline" size="icon" className="shrink-0 border-[var(--page-border)] bg-[var(--page-card)]" aria-label="กลับหน้าแรก">
                <Link href="/">
                  <HistoryIcon.Back />
                </Link>
              </Button>
            </div>
          </div>

          <div className="relative">
            <HistoryIcon.Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--page-text-secondary)]" />
            <Input
              placeholder="ค้นหาชื่อ รหัส หรือสถานที่…"
              value={searchText}
              onChange={(e) => startTransition(() => setSearchText(e.target.value))}
              className="h-11 rounded-[14px] border-[var(--page-border)] bg-[var(--page-card-solid)] pl-10 pr-10 text-[0.95rem]"
            />
            {searchText && (
              <button
                type="button"
                aria-label="ล้างคำค้น"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 hover:bg-accent"
                onClick={() => setSearchText('')}
              >
                <HistoryIcon.Clear size="lg" />
              </button>
            )}
          </div>

          <div className="mt-3 flex gap-2 overflow-x-auto pb-0.5 scrollbar-none">
            {(
              [
                { key: 'all' as FilterKey, label: 'ทั้งหมด', count: records.length },
                { key: 'signup' as FilterKey, label: 'สมัครงาน / รับน้อง', count: signupCount },
                { key: 'survey' as FilterKey, label: 'ค้างแบบประเมิน', count: surveyPendingCount },
                { key: 'files' as FilterKey, label: 'มีเอกสาร', count: withFilesCount },
              ] as const
            ).map((f) => {
              const active = filter === f.key;
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setFilter(f.key)}
                  className={cn(
                    'h-8 shrink-0 rounded-full border px-3.5 text-[0.8rem] font-bold transition-[background-color,border-color,color,box-shadow,scale] duration-300 active:scale-95',
                    active
                      ? 'border-transparent bg-brand-gradient text-white shadow-[0_6px_16px_-6px_rgba(10,107,207,0.6)]'
                      : 'border-[var(--page-border)] bg-[var(--page-card-solid)] text-[var(--page-text)] hover:bg-[color-mix(in_srgb,var(--page-card)_80%,#0a6bcf)]'
                  )}
                >
                  {f.label}{f.count ? ` (${f.count})` : ''}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="mx-auto mt-6 max-w-3xl px-4">
        {loadError && (
          <Alert variant="destructive" className="mb-4 rounded-2xl">
            <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
              <span>{loadError}</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="rounded-xl font-semibold"
                onClick={() => setReloadNonce((n) => n + 1)}
              >
                ลองใหม่อีกครั้ง
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {filteredRecords.length === 0 ? (
          <div className="animate-scale-in px-4 py-16 text-center">
            <EmptyIllustration
              kind={records.length === 0 ? 'calendar' : 'search'}
              className="mx-auto mb-4 h-36 w-52 text-[var(--page-text)]"
            />
            <h2 className="mb-2 text-lg font-extrabold">
              {records.length === 0
                ? 'ยังไม่มีประวัติ'
                : filter === 'signup'
                  ? 'ยังไม่มีประวัติสมัครงาน'
                  : filter === 'survey'
                    ? 'ไม่มีแบบประเมินค้าง'
                    : filter === 'files'
                      ? 'ไม่พบเอกสารแนบ'
                      : 'ไม่พบผลลัพธ์'}
            </h2>
            <p className="mb-6 text-sm text-[var(--page-text-secondary)]">
              {records.length === 0
                ? 'เมื่อลงทะเบียนกิจกรรมแล้ว จะแสดงที่นี่ทันที'
                : 'ลองเปลี่ยนตัวกรองหรือคำค้นหา'}
            </p>
            {records.length === 0 ? (
              <Button asChild className="shine rounded-xl bg-brand-gradient px-8 font-bold text-white hover:bg-transparent">
                <Link href="/">ดูกิจกรรมทั้งหมด</Link>
              </Button>
            ) : (
              <Button
                variant="outline"
                className="rounded-xl font-bold"
                onClick={() => {
                  setFilter('all');
                  setSearchText('');
                }}
              >
                ล้างตัวกรอง
              </Button>
            )}
          </div>
        ) : (
          <div className="stagger space-y-6">
            {groupedByDate.map((group, gi) => (
              <div key={group.key} style={{ '--i': gi } as React.CSSProperties}>
                <div className="mb-3 flex items-center gap-2 px-1">
                  <HistoryIcon.DayGroup className="text-[var(--page-text-secondary)]" size="md" />
                  <span className="text-xs font-extrabold text-[var(--page-text-secondary)]">{group.label}</span>
                  <span className="text-xs text-[var(--page-text-secondary)] opacity-70">· {group.items.length}</span>
                </div>

                <div className="space-y-3">
                    {group.items.map((record) => {
                      const fileCount = countFiles(record);
                      const surveyOpen =
                        record.surveyStatus === 'open' || record.surveyStatus === 'forced_open';
                      const needsSurvey = Boolean(
                        record.surveyEnabled && !record.surveyCompleted && surveyOpen
                      );
                      const surveyPendingLater = Boolean(
                        record.surveyEnabled &&
                          !record.surveyCompleted &&
                          (record.surveyStatus === 'not_started' || record.surveyStatus === 'expired')
                      );
                      const expanded = Boolean(expandedCards[record.id]);
                      const hasDetails = fileCount > 0 || (record.sessions && record.sessions.length > 0);
                      const isSignup = record.kind === 'signup';
                      const safeBannerUrl =
                        record.bannerUrl &&
                        (record.bannerUrl.startsWith('/api/signup-cover/') ||
                          (record.bannerUrl.startsWith('data:image/') && record.bannerUrl.length < 450_000) ||
                          record.bannerUrl.includes('firebasestorage.googleapis.com') ||
                          record.bannerUrl.includes('lh3.googleusercontent.com'))
                          ? record.bannerUrl
                          : undefined;
                      const eventDateObj =
                        isSignup && record.eventStartsAt ? new Date(record.eventStartsAt) : null;
                      const validEventDate =
                        eventDateObj && !Number.isNaN(eventDateObj.getTime()) ? eventDateObj : null;

                      return (
                        <div key={record.id}>
                          <div
                            className={cn(
                              'overflow-hidden rounded-2xl bg-[var(--page-card-solid)] transition-[border-color,box-shadow]',
                              'hover:shadow-[0_10px_28px_rgba(0,0,0,0.06)]',
                              needsSurvey
                                ? 'border border-[color-mix(in_srgb,#e8a317_55%,var(--page-border))]'
                                : 'border border-[var(--page-border)]'
                            )}
                          >
                            <div className="p-4 sm:p-4">
                              <div className="flex items-start gap-3">
                                <div className="shrink-0">
                                  {safeBannerUrl ? (
                                    <div className="relative h-[52px] w-[52px] overflow-hidden rounded-xl sm:h-[60px] sm:w-[60px]">
                                      {safeBannerUrl.startsWith('/api/') ? (
                                        <img
                                          src={safeBannerUrl}
                                          alt=""
                                          className="h-full w-full object-cover"
                                        />
                                      ) : (
                                        <Image src={safeBannerUrl} alt="" fill sizes="60px" style={{ objectFit: 'cover' }} />
                                      )}
                                    </div>
                                  ) : (
                                    <div
                                      className="flex h-[52px] w-[52px] items-center justify-center rounded-xl sm:h-[60px] sm:w-[60px]"
                                      style={{
                                        background: isSignup
                                          ? 'linear-gradient(145deg, #4f46e5 0%, #0a6bcf 100%)'
                                          : 'linear-gradient(145deg, #0a6bcf 0%, #1aa35a 100%)',
                                      }}
                                    >
                                      <HistoryIcon.ActivityThumb className="text-white" />
                                    </div>
                                  )}
                                </div>

                                <div className="min-w-0 flex-grow">
                                  <p className="mb-1 text-[0.95rem] font-extrabold leading-tight tracking-tight sm:text-[1.02rem]">
                                    {displayActivityTitle(record)}
                                  </p>
                                  {!isSignup &&
                                    looksLikeRawActivityCode(record.activityName || record.activityCode) &&
                                    record.activityCode && (
                                      <p className="mb-1 block font-mono text-[0.7rem] text-[var(--page-text-secondary)]">
                                        รหัส {record.activityCode.slice(0, 8)}…
                                      </p>
                                    )}

                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[var(--page-text-secondary)]">
                                    <span className="inline-flex items-center gap-1 text-xs font-semibold">
                                      <HistoryIcon.Time />
                                      {isSignup && record.signupCheckedInAt ? 'เช็กอิน ' : ''}
                                      {formatShortDate(record.timestamp)} · {formatTime(record.timestamp)}
                                    </span>
                                    {validEventDate && (
                                      <span className="inline-flex items-center gap-1 text-xs font-semibold">
                                        วันงาน {formatShortDate(validEventDate)}
                                      </span>
                                    )}
                                    {record.location && (
                                      <span
                                        title={record.location}
                                        className="inline-flex max-w-[220px] items-center gap-1 truncate text-xs font-semibold sm:max-w-[280px]"
                                      >
                                        <HistoryIcon.Location />
                                        {record.location}
                                      </span>
                                    )}
                                    {(record.institutionName || record.department) && (
                                      <span className="inline-flex max-w-[180px] items-center gap-1 truncate text-xs font-semibold sm:max-w-[220px]">
                                        <HistoryIcon.Affiliation />
                                        {record.institutionName || record.department}
                                      </span>
                                    )}
                                  </div>

                                  <div className="mt-2 flex flex-wrap gap-1.5">
                                    {isSignup ? (
                                      <>
                                        <Badge
                                          className={cn(
                                            'h-6 gap-1 rounded-lg border-0 text-[0.7rem] font-bold',
                                            record.signupRole === 'junior'
                                              ? 'bg-[rgba(20,184,166,0.14)] text-teal-700 dark:text-teal-300'
                                              : record.signupRole === 'senior'
                                                ? 'bg-[rgba(99,102,241,0.14)] text-indigo-700 dark:text-indigo-300'
                                                : 'bg-[rgba(10,107,207,0.12)] text-[#0a6bcf] dark:text-sky-300'
                                          )}
                                        >
                                          {signupRoleLabel(record.signupRole, record.signupPairKind)}
                                        </Badge>
                                        {record.signupCheckedInAt ? (
                                          <Badge className="h-6 gap-1 rounded-lg border-0 bg-[rgba(26,163,90,0.12)] text-[0.7rem] font-bold text-[#1a7a45] dark:text-emerald-300">
                                            <HistoryIcon.Registered />
                                            เช็กอินเข้างานแล้ว
                                          </Badge>
                                        ) : record.signupAttending === false ? (
                                          <Badge variant="secondary" className="h-6 gap-1 rounded-lg text-[0.7rem] font-bold">
                                            แจ้งไม่เข้าร่วม
                                          </Badge>
                                        ) : record.signupStatus === 'approved' ? (
                                          <Badge className="h-6 gap-1 rounded-lg border-0 bg-[rgba(26,163,90,0.12)] text-[0.7rem] font-bold text-[#1a7a45] dark:text-emerald-300">
                                            <HistoryIcon.Registered />
                                            อนุมัติแล้ว
                                          </Badge>
                                        ) : record.signupStatus === 'rejected' ? (
                                          <Badge className="h-6 gap-1 rounded-lg border-0 bg-rose-500/12 text-[0.7rem] font-bold text-rose-700 dark:text-rose-300">
                                            ไม่ผ่านการอนุมัติ
                                          </Badge>
                                        ) : (
                                          <Badge className="h-6 gap-1 rounded-lg border-0 bg-[rgba(10,107,207,0.12)] text-[0.7rem] font-bold text-[#0a6bcf] dark:text-sky-300">
                                            <HistoryIcon.Registered className="text-[#0a6bcf] dark:text-sky-300" />
                                            ส่งใบสมัครแล้ว
                                          </Badge>
                                        )}
                                        {record.linkedActivity && record.signupAttending !== false && (
                                          <LinkedActivityPhaseBadge
                                            phase={record.linkedActivity.phase}
                                            label={record.linkedActivity.phaseLabel}
                                            className="h-6 rounded-lg text-[0.7rem]"
                                          />
                                        )}
                                      </>
                                    ) : (
                                      <>
                                        <Badge className="h-6 gap-1 rounded-lg border-0 bg-[rgba(26,163,90,0.12)] text-[0.7rem] font-bold text-[#1a7a45]">
                                          <HistoryIcon.Registered />
                                          ลงทะเบียนแล้ว
                                        </Badge>
                                        {fileCount > 0 && (
                                          <button type="button" onClick={() => toggleExpand(record.id)}>
                                            <Badge className="h-6 cursor-pointer gap-1 rounded-lg border-0 bg-[rgba(10,107,207,0.1)] text-[0.7rem] font-bold text-[#0a6bcf]">
                                              <HistoryIcon.Docs />
                                              เอกสาร {fileCount}
                                            </Badge>
                                          </button>
                                        )}
                                        {record.surveyEnabled && record.surveyCompleted && (
                                          <Badge variant="secondary" className="h-6 gap-1 rounded-lg text-[0.7rem] font-bold">
                                            <HistoryIcon.SurveyDone />
                                            ทำแบบประเมินแล้ว
                                          </Badge>
                                        )}
                                      </>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                                {isSignup && record.signupSlug && (
                                  <Button
                                    asChild
                                    size="sm"
                                    className="flex-1 rounded-[10px] bg-[#0a6bcf] py-2 text-[0.8rem] font-bold text-white shadow-none hover:bg-[#0858ad] hover:shadow-none"
                                  >
                                    <Link href={`/signup/${record.signupSlug}`}>
                                      <HistoryIcon.OpenFile className="text-white" />
                                      ดูสถานะ / บัตรเข้างาน
                                    </Link>
                                  </Button>
                                )}
                                {isSignup && record.linkedActivity?.phase === 'checkin_open' && (
                                  <Button
                                    asChild
                                    size="sm"
                                    className="flex-1 rounded-[10px] bg-emerald-600 py-2 text-[0.8rem] font-extrabold text-white shadow-none hover:bg-emerald-700 hover:shadow-none"
                                  >
                                    <Link href={record.linkedActivity.registerUrl}>
                                      <HistoryIcon.Registered className="text-white" />
                                      ลงทะเบียนเข้าร่วมงาน
                                    </Link>
                                  </Button>
                                )}
                                {isSignup && record.linkedActivity?.phase === 'survey_open' && !needsSurvey && (
                                  <Button
                                    asChild
                                    size="sm"
                                    className="flex-1 rounded-[10px] bg-[#e8a317] py-2 text-[0.8rem] font-extrabold text-[#1d1d1f] shadow-none hover:bg-[#d4920f] hover:shadow-none"
                                  >
                                    <Link href={record.linkedActivity.registerUrl}>
                                      <HistoryIcon.SurveyAction />
                                      ทำแบบประเมินกิจกรรม
                                    </Link>
                                  </Button>
                                )}
                                {needsSurvey && (
                                  <Button
                                    asChild
                                    size="sm"
                                    className="flex-1 rounded-[10px] bg-[#e8a317] py-2 text-[0.8rem] font-extrabold text-[#1d1d1f] shadow-none hover:bg-[#d4920f] hover:shadow-none"
                                  >
                                    <Link href={`/register?activity=${record.activityCode}`}>
                                      <HistoryIcon.SurveyAction />
                                      {record.surveyStatus === 'forced_open'
                                        ? 'ทำแบบประเมิน (ขยายเวลา)'
                                        : 'ทำแบบประเมิน (เปิดอยู่)'}
                                    </Link>
                                  </Button>
                                )}
                                {surveyPendingLater && (
                                  <Button asChild size="sm" variant="outline" className="flex-1 rounded-[10px] py-2 text-[0.8rem] font-bold">
                                    <Link href={`/register?activity=${record.activityCode}`}>
                                      <HistoryIcon.SurveyAction />
                                      {record.surveyStatus === 'not_started'
                                        ? 'แบบประเมินยังไม่เปิด'
                                        : 'หมดเวลาทำแบบประเมิน'}
                                    </Link>
                                  </Button>
                                )}
                                {hasDetails && (
                                  <Button
                                    size="sm"
                                    variant={needsSurvey ? 'outline' : 'default'}
                                    className={cn(
                                      'rounded-[10px] py-2 text-[0.8rem] font-bold',
                                      !needsSurvey && 'flex-1 bg-[#0a6bcf] shadow-none hover:bg-[#0858ad] hover:shadow-none'
                                    )}
                                    onClick={() => toggleExpand(record.id)}
                                  >
                                    {expanded ? 'ซ่อนรายละเอียด' : fileCount > 0 ? `เอกสาร (${fileCount})` : 'รายละเอียด'}
                                    <HistoryIcon.Expand className={cn(!expanded && 'rotate-180')} />
                                  </Button>
                                )}
                              </div>
                            </div>

                            {expanded && (
                              <div className="border-t border-[var(--page-border)] bg-[color-mix(in_srgb,var(--page-bg)_65%,transparent)] px-4 pb-4 pt-2">
                                {record.files && record.files.length > 0 && (
                                  <div className="mt-2">
                                    <p className="mb-2 flex items-center gap-1 text-xs font-extrabold">
                                      <HistoryIcon.Docs />
                                      เอกสารกิจกรรม
                                    </p>
                                    <div className="space-y-1.5">
                                      {record.files.map((file: any) => (
                                        <FileRow key={file.id} file={file} onDownload={handleAuthDownload} />
                                      ))}
                                    </div>
                                  </div>
                                )}

                                {record.sessions && record.sessions.length > 0 && (
                                  <div className="mt-4">
                                    <p className="mb-2 block text-xs font-extrabold">กิจกรรมย่อย / รอบ</p>
                                    <div className="space-y-2">
                                      {record.sessions.map((sess: any) => (
                                        <div
                                          key={sess.id}
                                          className="rounded-xl border border-[var(--page-border)] bg-[var(--page-card-solid)] p-3"
                                        >
                                          <p className="text-sm font-bold">{sess.name}</p>
                                          {sess.files && sess.files.length > 0 ? (
                                            <div className="mt-2 space-y-1.5">
                                              {sess.files.map((file: any) => (
                                                <FileRow key={file.id} file={file} onDownload={handleAuthDownload} dense />
                                              ))}
                                            </div>
                                          ) : (
                                            <p className="mt-1 block text-xs text-[var(--page-text-secondary)]">ไม่มีเอกสารแนบ</p>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}

                                {(!record.files || record.files.length === 0) &&
                                  (!record.sessions || record.sessions.length === 0) && (
                                    <p className="block py-4 text-center text-xs text-[var(--page-text-secondary)]">
                                      ไม่มีเอกสารแนบหรือข้อมูลกิจกรรมย่อย
                                    </p>
                                  )}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

function FileRow({
  file,
  onDownload,
  dense,
}: {
  file: any;
  onDownload: (url: string) => void;
  dense?: boolean;
}) {
  return (
    <div
      className={cn(
        'rounded-xl border border-[var(--page-border)] bg-[var(--page-card-solid)]',
        dense ? 'p-2' : 'p-3'
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-grow">
          <p className={cn('truncate font-bold', dense ? 'text-xs' : 'text-sm')}>{file.name}</p>
          {file.description && (
            <p className="mt-0.5 block truncate text-xs text-[var(--page-text-secondary)]">{file.description}</p>
          )}
        </div>
        {file.type === 'text' ? (
          <p className="max-w-[45%] whitespace-pre-wrap break-words text-xs text-[var(--page-text-secondary)]">
            {file.url}
          </p>
        ) : (
          <Button
            size="sm"
            variant="outline"
            className={cn('shrink-0 rounded-lg font-bold', dense ? 'px-2 text-[0.72rem]' : 'px-3 text-[0.8rem]')}
            {...(file.type === 'link'
              ? { asChild: true }
              : { onClick: () => onDownload(file.url) })}
          >
            {file.type === 'link' ? (
              <a href={file.url} target="_blank" rel="noopener noreferrer">
                <HistoryIcon.OpenFile />
                เปิด
              </a>
            ) : (
              <>
                <HistoryIcon.OpenFile />
                เปิด
              </>
            )}
          </Button>
        )}
      </div>
    </div>
  );
}

export default MyHistoryPage;
