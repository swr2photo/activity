'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  Flag,
  GraduationCap,
  Loader2,
  RefreshCw,
  SearchCheck,
  Send,
  Sparkles,
  XCircle,
} from 'lucide-react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import AuroraBackground from '@/components/graphics/AuroraBackground';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';
import { AuthProviderButtons } from '@/components/auth/AuthProviderButtons';
import { useLoginProviders } from '@/lib/useLoginProviders';
import { auth } from '@/lib/firebase';
import { notifyAuthError, useAuth } from '@/lib/firebaseAuth';
import { enqueueSnackbar } from '@/lib/toast';
import { cn } from '@/lib/utils';
import {
  AUDIT_FLAG_LABELS,
  DECISION_LABELS,
  PSU_TRANSCRIPT_NOTIFICATIONS_URL,
  UNI_STATUS_LABELS,
  matchPsuTranscriptNotificationText,
  type ActivityTranscriptConfig,
  type TranscriptAuditFlag,
  type TranscriptEffectiveDecision,
  type TranscriptNotificationMatchResult,
  type TranscriptStudentCheckStatus,
  type TranscriptUniStatus,
} from '@/lib/transcriptCore';

interface StudentTranscriptItem {
  activityCode: string;
  activityName: string;
  department: string;
  location: string;
  startDateTime: string | null;
  endDateTime: string | null;
  hasCheckin: boolean;
  checkinAt: string | null;
  hasSurvey: boolean;
  surveyAt: string | null;
  auditFlag: TranscriptAuditFlag;
  flagged: boolean;
  config: ActivityTranscriptConfig;
  adminDecision: 'auto' | 'approved' | 'denied';
  effectiveDecision: TranscriptEffectiveDecision;
  adminReason: string;
  uniStatus: TranscriptUniStatus;
  uniRecordedAt: string | null;
  studentCheckStatus: TranscriptStudentCheckStatus;
  studentCheckedAt: string | null;
  studentCheckNote: string;
  surveyCanFill: boolean;
}

interface StudentTranscriptPayload {
  disabled?: boolean;
  studentId: string;
  email: string;
  summary: {
    totalActivities: number;
    totalHoursApproved: number;
    totalHoursRecorded: number;
    flaggedCount: number;
    recordedCount: number;
    studentConfirmedCount: number;
  };
  items: StudentTranscriptItem[];
}

type FilterMode = 'all' | 'recorded' | 'approved_pending' | 'flagged';

function formatThaiDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('th-TH', {
    day: 'numeric',
    month: 'short',
    year: '2-digit',
  });
}

export default function StudentTranscriptPage() {
  const { user, loading: authLoading, login, loginWithGoogle } = useAuth();
  const { providers: loginProviders, transcriptSystemEnabled } = useLoginProviders();

  const [data, setData] = useState<StudentTranscriptPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [busyCode, setBusyCode] = useState<string | null>(null);

  // ตัวช่วยตรวจข้อความจาก https://transcript.psu.ac.th/main/notifications
  const [checkerOpen, setCheckerOpen] = useState(false);
  const [pastedText, setPastedText] = useState('');
  const [matchedResults, setMatchedResults] = useState<TranscriptNotificationMatchResult[]>([]);
  const [checkedOnce, setCheckedOnce] = useState(false);

  // กล่องแจ้งยังไม่ขึ้นพร้อมหมายเหตุ
  const [missingNoteFor, setMissingNoteFor] = useState<string | null>(null);
  const [missingNoteDraft, setMissingNoteDraft] = useState('');

  const fetchMyTranscript = useCallback(async () => {
    const cur = auth?.currentUser;
    if (!cur) return;
    setLoading(true);
    setError('');
    try {
      const token = await cur.getIdToken();
      const res = await fetch('/api/transcript/me', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const json = (await res.json().catch(() => null)) as StudentTranscriptPayload & { error?: string };
      if (!res.ok) throw new Error(json?.error || 'โหลดข้อมูลทรานสคริปต์ไม่สำเร็จ');
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'โหลดข้อมูลทรานสคริปต์ไม่สำเร็จ');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!user || !transcriptSystemEnabled) return;
    let cancelled = false;
    const run = async () => {
      const cur = auth?.currentUser;
      if (!cur) return;
      try {
        const token = await cur.getIdToken();
        const res = await fetch('/api/transcript/me', {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        const json = (await res.json().catch(() => null)) as StudentTranscriptPayload & { error?: string };
        if (!res.ok) throw new Error(json?.error || 'โหลดข้อมูลทรานสคริปต์ไม่สำเร็จ');
        if (!cancelled) {
          setData(json);
          setError('');
        }
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : 'โหลดข้อมูลทรานสคริปต์ไม่สำเร็จ');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void Promise.resolve().then(() => {
      if (!cancelled) setLoading(true);
      return run();
    });
    return () => {
      cancelled = true;
    };
  }, [user, transcriptSystemEnabled]);

  const handleUpdateCheckStatus = async (
    activityCode: string,
    status: TranscriptStudentCheckStatus,
    note = ''
  ) => {
    const cur = auth?.currentUser;
    if (!cur) return;
    setBusyCode(activityCode);
    try {
      const token = await cur.getIdToken();
      const res = await fetch('/api/transcript/me', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ activityCode, status, note }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) throw new Error(json?.error || 'บันทึกสถานะไม่สำเร็จ');
      setMissingNoteFor(null);
      setMissingNoteDraft('');
      enqueueSnackbar(
        status === 'confirmed'
          ? 'บันทึกว่าขึ้นในทรานสคริปต์ ม.อ. แล้ว'
          : status === 'missing'
            ? 'ส่งแจ้งแอดมินว่ายังไม่พบในทรานสคริปต์ ม.อ. แล้ว'
            : 'ล้างสถานะการตรวจสอบแล้ว',
        { variant: 'success' }
      );
      await fetchMyTranscript();
    } catch (e) {
      enqueueSnackbar(e instanceof Error ? e.message : 'บันทึกสถานะไม่สำเร็จ', { variant: 'error' });
    } finally {
      setBusyCode(null);
    }
  };

  const handleRunSmartPasteCheck = () => {
    if (!data?.items?.length) return;
    const matches = matchPsuTranscriptNotificationText(
      pastedText,
      data.items.map((it) => ({
        activityCode: it.activityCode,
        activityName: it.activityName,
        transcriptTitle: it.config.transcriptTitle,
        transcriptCode: it.config.transcriptCode,
      }))
    );
    setMatchedResults(matches);
    setCheckedOnce(true);
    if (matches.length > 0) {
      enqueueSnackbar(`ตรวจพบกิจกรรมตรงกับการแจ้งเตือน ม.อ. ${matches.length} รายการ`, { variant: 'success' });
    } else {
      enqueueSnackbar('ยังไม่พบชื่อหรือรหัสกิจกรรมที่ตรงกับข้อความที่วาง', { variant: 'warning' });
    }
  };

  const handleConfirmAllMatched = async () => {
    const cur = auth?.currentUser;
    if (!cur || matchedResults.length === 0) return;
    setBusyCode('__batch__');
    try {
      const token = await cur.getIdToken();
      const res = await fetch('/api/transcript/me', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'confirm_matched',
          activityCodes: matchedResults.map((m) => m.activityCode),
          note: 'ยืนยันจากการตรวจข้อความแจ้งเตือน transcript.psu.ac.th',
        }),
      });
      const json = (await res.json().catch(() => null)) as { updated?: number; error?: string } | null;
      if (!res.ok) throw new Error(json?.error || 'บันทึกไม่สำเร็จ');
      enqueueSnackbar(`ยืนยันว่าบันทึกในทรานสคริปต์ ม.อ. แล้ว ${json?.updated || matchedResults.length} กิจกรรม`, {
        variant: 'success',
      });
      setPastedText('');
      setMatchedResults([]);
      setCheckedOnce(false);
      setCheckerOpen(false);
      await fetchMyTranscript();
    } catch (e) {
      enqueueSnackbar(e instanceof Error ? e.message : 'บันทึกไม่สำเร็จ', { variant: 'error' });
    } finally {
      setBusyCode(null);
    }
  };

  const filteredItems = useMemo(() => {
    const list = data?.items ?? [];
    if (filter === 'recorded') {
      return list.filter((it) => it.uniStatus === 'recorded' || it.studentCheckStatus === 'confirmed');
    }
    if (filter === 'approved_pending') {
      return list.filter(
        (it) =>
          it.effectiveDecision === 'approved' &&
          it.uniStatus !== 'recorded' &&
          it.studentCheckStatus !== 'confirmed'
      );
    }
    if (filter === 'flagged') {
      return list.filter((it) => it.flagged || it.effectiveDecision !== 'approved');
    }
    return list;
  }, [data?.items, filter]);

  return (
    <div className="relative flex min-h-screen flex-col bg-[var(--page-bg)] text-[var(--page-text)]">
      <AuroraBackground />
      <Navbar />

      <main className="relative z-10 mx-auto w-full max-w-4xl flex-1 px-4 pb-24 pt-6 sm:pt-8 space-y-5">
        {/* Page Header */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary mb-2">
              <GraduationCap className="size-3.5" />
              ระบบตรวจสอบทรานสคริปต์กิจกรรม
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
              ตรวจสอบสิทธิ์ & สถานะบันทึกทรานสคริปต์ ม.อ.
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              เช็กความครบถ้วนของการเช็กอินและแบบประเมินแต่ละกิจกรรม พร้อมตรวจสอบว่ามหาวิทยาลัยบันทึกชั่วโมงเข้าระบบทรานสคริปต์แล้วหรือยัง
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <Button asChild variant="outline" size="sm" className="h-9 rounded-xl text-xs">
              <Link href="/my-history">ประวัติกิจกรรม</Link>
            </Button>
            {user && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={loading}
                onClick={() => void fetchMyTranscript()}
                className="h-9 rounded-xl gap-1.5 text-xs"
              >
                <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
                รีเฟรช
              </Button>
            )}
          </div>
        </div>

        {/* Global Disabled Gate / Auth Gate */}
        {!transcriptSystemEnabled || data?.disabled ? (
          <div className="rounded-3xl border border-border bg-card p-8 text-center space-y-3 shadow-sm">
            <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
              <GraduationCap className="size-7" />
            </div>
            <h2 className="text-lg font-bold text-foreground">ระบบตรวจสอบทรานสคริปต์ปิดให้บริการชั่วคราว</h2>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              ผู้ดูแลระบบปิดการเข้าถึงระบบทรานสคริปต์ชั่วคราว คุณยังสามารถดูประวัติการเข้าร่วมกิจกรรมและตรวจสอบชั่วโมงได้ที่ระบบของมหาวิทยาลัยโดยตรง
            </p>
            <div className="flex flex-wrap justify-center gap-2 pt-2">
              <Button asChild variant="outline" size="sm" className="rounded-xl">
                <Link href="/my-history">ดูประวัติกิจกรรม</Link>
              </Button>
              <Button
                type="button"
                size="sm"
                className="rounded-xl gap-1.5"
                onClick={() => window.open(PSU_TRANSCRIPT_NOTIFICATIONS_URL, '_blank', 'noopener,noreferrer')}
              >
                <ExternalLink className="size-3.5" />
                เปิด transcript.psu.ac.th
              </Button>
            </div>
          </div>
        ) : authLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-28 rounded-2xl" />
            <Skeleton className="h-44 rounded-2xl" />
          </div>
        ) : !user ? (
          <div className="rounded-3xl border border-border bg-card p-6 sm:p-8 text-center space-y-4 shadow-sm">
            <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <GraduationCap className="size-7" />
            </div>
            <div className="space-y-1">
              <h2 className="text-lg font-bold text-foreground">เข้าสู่ระบบเพื่อตรวจสอบทรานสคริปต์ของคุณ</h2>
              <p className="text-sm text-muted-foreground">
                กรุณาเข้าสู่ระบบด้วยบัญชีมหาวิทยาลัย (@psu.ac.th) เพื่อดูสถานะการเช็กอิน แบบประเมิน และชั่วโมงทรานสคริปต์ของแต่ละกิจกรรม
              </p>
            </div>
            <div className="mx-auto max-w-sm">
              <AuthProviderButtons
                providers={loginProviders}
                onMicrosoft={async (opts) => {
                  try {
                    await login(opts);
                  } catch (e) {
                    notifyAuthError(e);
                  }
                }}
                onGoogle={async (opts) => {
                  try {
                    await loginWithGoogle(opts);
                  } catch (e) {
                    notifyAuthError(e);
                  }
                }}
              />
            </div>
          </div>
        ) : (
          <>
            {/* PSU Transcript Official Portal Check Box */}
            <section className="rounded-2xl border border-indigo-500/35 bg-card p-4 sm:p-5 shadow-xs space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <h2 className="text-sm sm:text-base font-extrabold text-foreground flex items-center gap-2">
                    <SearchCheck className="size-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    เช็กการบันทึกจากระบบทรานสคริปต์มหาวิทยาลัยของตัวเอง
                  </h2>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    เปิดหน้าแจ้งเตือนของระบบทรานสคริปต์ ม.อ. (<code className="font-mono">transcript.psu.ac.th/main/notifications</code>) ด้วยบัญชี PSU Passport ของคุณเอง แล้วก๊อปข้อความแจ้งเตือนมาวางให้ระบบช่วยเทียบ หรือกดยืนยันรายกิจกรรมด้านล่างได้ทันที
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() =>
                      window.open(PSU_TRANSCRIPT_NOTIFICATIONS_URL, '_blank', 'noopener,noreferrer')
                    }
                    className="h-9 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold gap-1.5"
                  >
                    <ExternalLink className="size-3.5" />
                    เปิดหน้าแจ้งเตือน transcript.psu.ac.th
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={checkerOpen ? 'secondary' : 'outline'}
                    onClick={() => setCheckerOpen((v) => !v)}
                    className="h-9 rounded-xl text-xs gap-1.5"
                  >
                    <Sparkles className="size-3.5 text-indigo-500" />
                    {checkerOpen ? 'ซ่อนตัวช่วยตรวจเทียบ' : 'วางข้อความแจ้งเตือนช่วยตรวจเทียบ'}
                  </Button>
                </div>
              </div>

              {checkerOpen && (
                <div className="rounded-xl border border-dashed border-indigo-500/35 bg-indigo-500/[0.035] p-3.5 space-y-3">
                  <div className="text-xs text-foreground space-y-1">
                    <p className="font-semibold">วิธีตรวจเทียบอัตโนมัติ (ปลอดภัย ไม่ต้องกรอกรหัสผ่าน PSU Passport ในเว็บนี้):</p>
                    <ol className="list-decimal pl-5 text-muted-foreground space-y-0.5">
                      <li>กดปุ่ม <strong>“เปิดหน้าแจ้งเตือน transcript.psu.ac.th”</strong> ด้านบนแล้วเข้าสู่ระบบ ม.อ. ตามปกติ</li>
                      <li>คลุมดำหรือกด <kbd className="rounded border px-1 font-mono text-[10px]">Ctrl+A</kbd> แล้ว <kbd className="rounded border px-1 font-mono text-[10px]">Ctrl+C</kbd> ข้อความแจ้งเตือนในหน้านั้น</li>
                      <li>นำมาวางในช่องด้านล่าง แล้วกด <strong>“ตรวจเทียบกับกิจกรรมของฉัน”</strong></li>
                    </ol>
                  </div>
                  <textarea
                    rows={4}
                    value={pastedText}
                    onChange={(e) => setPastedText(e.target.value)}
                    placeholder="วางข้อความจากหน้า https://transcript.psu.ac.th/main/notifications ที่นี่..."
                    className="w-full rounded-xl border border-input bg-background p-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={!pastedText.trim() || !data?.items?.length}
                      onClick={handleRunSmartPasteCheck}
                      className="h-9 rounded-xl text-xs font-bold gap-1.5"
                    >
                      <SearchCheck className="size-3.5" />
                      ตรวจเทียบกับกิจกรรมของฉัน
                    </Button>
                    {matchedResults.length > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        disabled={busyCode === '__batch__'}
                        onClick={handleConfirmAllMatched}
                        className="h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold gap-1.5"
                      >
                        {busyCode === '__batch__' ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <Check className="size-3.5" />
                        )}
                        ยืนยันว่าบันทึกใน ม.อ. แล้ว ({matchedResults.length} กิจกรรม)
                      </Button>
                    )}
                  </div>

                  {checkedOnce && (
                    <div className="rounded-xl border border-border bg-background p-3 text-xs space-y-1.5">
                      {matchedResults.length === 0 ? (
                        <p className="text-muted-foreground">
                          ยังไม่พบชื่อหรือรหัสกิจกรรมในข้อความที่วาง — หากกิจกรรมขึ้นในหน้าอื่นของทรานสคริปต์ สามารถกดปุ่มยืนยันเองที่การ์ดกิจกรรมด้านล่างได้ครับ
                        </p>
                      ) : (
                        <>
                          <p className="font-bold text-emerald-700 dark:text-emerald-300">
                            พบกิจกรรมที่บันทึกแล้วในแจ้งเตือน ม.อ. ({matchedResults.length} รายการ):
                          </p>
                          <ul className="space-y-1">
                            {matchedResults.map((m) => (
                              <li key={m.activityCode} className="flex flex-wrap items-center gap-1.5">
                                <Badge variant="secondary" className="font-mono text-[10px]">
                                  {m.activityCode}
                                </Badge>
                                <span className="text-foreground break-words">{m.matchedLine}</span>
                              </li>
                            ))}
                          </ul>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Summary KPI Cards */}
            {data && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-2xl border border-border bg-card p-3.5">
                  <p className="text-[11px] font-medium text-muted-foreground">กิจกรรมทั้งหมด</p>
                  <p className="mt-1 text-2xl font-extrabold text-foreground tabular-nums">
                    {data.summary.totalActivities}
                  </p>
                  <p className="text-[10px] text-muted-foreground font-mono">
                    {data.studentId || data.email || 'บัญชีของฉัน'}
                  </p>
                </div>
                <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/[0.04] p-3.5">
                  <p className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                    บันทึกใน ม.อ. แล้ว
                  </p>
                  <p className="mt-1 text-2xl font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                    {data.summary.totalHoursRecorded} <span className="text-xs font-semibold">ชม.</span>
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    แอดมินยืนยัน {data.summary.recordedCount} · เช็กเอง {data.summary.studentConfirmedCount}
                  </p>
                </div>
                <div className="rounded-2xl border border-primary/30 bg-card p-3.5">
                  <p className="text-[11px] font-medium text-muted-foreground">ผ่านเกณฑ์/อนุมัติส่ง</p>
                  <p className="mt-1 text-2xl font-extrabold text-primary tabular-nums">
                    {data.summary.totalHoursApproved} <span className="text-xs font-semibold">ชม.</span>
                  </p>
                  <p className="text-[10px] text-muted-foreground">รวมชั่วโมงที่ผ่านเกณฑ์</p>
                </div>
                <div className="rounded-2xl border border-amber-500/35 bg-amber-500/[0.04] p-3.5">
                  <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                    ติดเงื่อนไข / รอตรวจ
                  </p>
                  <p className="mt-1 text-2xl font-extrabold text-amber-700 dark:text-amber-300 tabular-nums">
                    {data.summary.flaggedCount}
                  </p>
                  <p className="text-[10px] text-muted-foreground">ขาดเช็กอินหรือแบบประเมิน</p>
                </div>
              </div>
            )}

            {error && (
              <Alert variant="destructive" className="rounded-2xl">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            {/* Filter Bar */}
            {data && data.items.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['all', `ทั้งหมด (${data.items.length})`],
                    ['recorded', 'บันทึกใน ม.อ. แล้ว'],
                    ['approved_pending', 'อนุมัติแล้ว · รอบันทึก'],
                    ['flagged', `ติดเงื่อนไข (${data.summary.flaggedCount})`],
                  ] as Array<[FilterMode, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFilter(key)}
                    className={cn(
                      'rounded-full border px-3.5 py-1.5 text-xs font-bold transition-colors cursor-pointer',
                      filter === key
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-card text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            {/* Activities List */}
            {loading && !data ? (
              <div className="space-y-3">
                <Skeleton className="h-36 rounded-2xl" />
                <Skeleton className="h-36 rounded-2xl" />
              </div>
            ) : !data || filteredItems.length === 0 ? (
              <div className="rounded-2xl border border-border bg-card p-12 text-center text-muted-foreground">
                <GraduationCap className="mx-auto size-10 opacity-30 mb-3" />
                <p className="font-semibold text-foreground">ยังไม่มีรายการกิจกรรมในหมวดนี้</p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredItems.map((it) => {
                  const isRecorded = it.uniStatus === 'recorded' || it.studentCheckStatus === 'confirmed';
                  const isBusy = busyCode === it.activityCode;
                  const showMissingForm = missingNoteFor === it.activityCode;

                  return (
                    <article
                      key={it.activityCode}
                      className={cn(
                        'rounded-2xl border bg-card p-4 sm:p-5 shadow-xs space-y-3',
                        isRecorded
                          ? 'border-emerald-500/40'
                          : it.flagged
                            ? 'border-amber-500/40'
                            : 'border-border'
                      )}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h3 className="font-bold text-base text-foreground break-words">
                              {it.config.transcriptTitle || it.activityName}
                            </h3>
                            <Badge variant="outline" className="font-mono text-[10px]">
                              {it.config.transcriptCode || it.activityCode}
                            </Badge>
                            {it.config.hours > 0 && (
                              <Badge variant="secondary" className="text-[11px] font-bold">
                                {it.config.hours} ชั่วโมง
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground flex flex-wrap gap-x-2 gap-y-0.5">
                            {it.config.transcriptCategory && <span>{it.config.transcriptCategory}</span>}
                            {it.config.academicTerm && <span>· ภาคเรียน {it.config.academicTerm}</span>}
                            {it.startDateTime && <span>· {formatThaiDate(it.startDateTime)}</span>}
                          </p>
                        </div>

                        {/* Overall University Status Pill */}
                        <div className="flex flex-wrap gap-1.5 shrink-0">
                          {it.uniStatus === 'recorded' ? (
                            <Badge className="bg-emerald-600 text-white text-xs gap-1">
                              <CheckCircle2 className="size-3.5" />
                              แอดมินยืนยัน: ม.อ. บันทึกแล้ว
                            </Badge>
                          ) : it.uniStatus === 'submitted' ? (
                            <Badge className="bg-sky-600 text-white text-xs gap-1">
                              <Send className="size-3.5" />
                              ส่งรายชื่อให้ ม.อ. แล้ว
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className={cn(
                                'text-xs',
                                it.effectiveDecision === 'approved'
                                  ? 'border-emerald-500/50 text-emerald-700 dark:text-emerald-300'
                                  : it.effectiveDecision === 'denied'
                                    ? 'border-rose-500/50 text-rose-700 dark:text-rose-300'
                                    : 'border-amber-500/50 text-amber-700 dark:text-amber-300'
                              )}
                            >
                              {DECISION_LABELS[it.effectiveDecision]}
                            </Badge>
                          )}
                        </div>
                      </div>

                      {/* Check-in & Survey Audit Strip */}
                      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border/70 bg-muted/30 px-3 py-2 text-xs">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 font-semibold',
                            it.hasCheckin ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                          )}
                        >
                          {it.hasCheckin ? <CheckCircle2 className="size-3.5" /> : <XCircle className="size-3.5" />}
                          {it.hasCheckin ? `เช็กอินแล้ว (${formatThaiDate(it.checkinAt)})` : 'ไม่พบประวัติเช็กอิน'}
                        </span>
                        <span className="text-muted-foreground">·</span>
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 font-semibold',
                            it.hasSurvey ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-300'
                          )}
                        >
                          {it.hasSurvey ? <ClipboardCheck className="size-3.5" /> : <AlertTriangle className="size-3.5" />}
                          {it.hasSurvey ? `ทำแบบประเมินแล้ว (${formatThaiDate(it.surveyAt)})` : 'ยังไม่พบการทำแบบประเมิน'}
                        </span>
                        {it.flagged && (
                          <Badge className="ml-auto bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/35 text-[10px] gap-1">
                            <Flag className="size-3" />
                            {AUDIT_FLAG_LABELS[it.auditFlag]}
                          </Badge>
                        )}
                      </div>

                      {/* Helpful Action / Admin Reason */}
                      {it.surveyCanFill && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/[0.05] px-3 py-2 text-xs">
                          <span className="font-medium text-foreground">
                            แบบประเมินของกิจกรรมนี้ยังเปิดอยู่ — ทำแบบประเมินให้ครบเพื่อให้ผ่านเกณฑ์ทรานสคริปต์
                          </span>
                          <Button asChild size="sm" className="h-7 rounded-lg text-xs">
                            <Link href={`/register?code=${encodeURIComponent(it.activityCode)}`}>
                              ไปทำแบบประเมิน
                            </Link>
                          </Button>
                        </div>
                      )}

                      {(it.adminReason || it.config.note) && (
                        <div className="text-xs text-muted-foreground space-y-0.5">
                          {it.adminReason && (
                            <p>
                              หมายเหตุจากผู้ดูแล: <strong className="text-foreground">{it.adminReason}</strong>
                            </p>
                          )}
                          {it.config.note && <p>ประกาศกิจกรรม: {it.config.note}</p>}
                        </div>
                      )}

                      {/* Student Self-Verification Bar */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5 text-xs">
                        <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                          <span>สถานะที่คุณเช็กจาก transcript.psu.ac.th:</span>
                          {it.studentCheckStatus === 'confirmed' ? (
                            <span className="font-bold text-emerald-700 dark:text-emerald-300">
                              ✓ ขึ้นในระบบ ม.อ. แล้ว
                            </span>
                          ) : it.studentCheckStatus === 'missing' ? (
                            <span className="font-bold text-rose-700 dark:text-rose-300">
                              ⚠ แจ้งแอดมินแล้วว่ายังไม่ขึ้น
                              {it.studentCheckNote ? ` (${it.studentCheckNote})` : ''}
                            </span>
                          ) : (
                            <span>ยังไม่เช็ก ({UNI_STATUS_LABELS[it.uniStatus]})</span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {it.studentCheckStatus !== 'confirmed' && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isBusy}
                              onClick={() => void handleUpdateCheckStatus(it.activityCode, 'confirmed')}
                              className="h-8 rounded-lg text-[11px] gap-1 border-emerald-500/45 text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300"
                            >
                              {isBusy ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
                              ยืนยันว่าขึ้นใน ม.อ. แล้ว
                            </Button>
                          )}
                          {it.studentCheckStatus !== 'missing' && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isBusy}
                              onClick={() => {
                                setMissingNoteFor(showMissingForm ? null : it.activityCode);
                                setMissingNoteDraft(it.studentCheckNote || '');
                              }}
                              className="h-8 rounded-lg text-[11px] gap-1 border-rose-500/40 text-rose-700 hover:bg-rose-500/10 dark:text-rose-300"
                            >
                              <AlertTriangle className="size-3" />
                              ยังไม่ขึ้นใน ม.อ. (แจ้งแอดมิน)
                            </Button>
                          )}
                          {it.studentCheckStatus !== 'unchecked' && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={isBusy}
                              onClick={() => void handleUpdateCheckStatus(it.activityCode, 'unchecked')}
                              className="h-8 rounded-lg text-[11px] text-muted-foreground"
                            >
                              ล้างสถานะ
                            </Button>
                          )}
                        </div>
                      </div>

                      {showMissingForm && (
                        <div className="flex flex-col sm:flex-row gap-2 pt-1">
                          <Input
                            value={missingNoteDraft}
                            onChange={(e) => setMissingNoteDraft(e.target.value)}
                            placeholder="ระบุรายละเอียดเพิ่มเติม (ไม่บังคับ) เช่น เช็กในแจ้งเตือนเมื่อวันนี้ยังไม่ขึ้น"
                            className="h-8 flex-1 rounded-lg text-xs"
                          />
                          <div className="flex gap-1.5 shrink-0">
                            <Button
                              type="button"
                              size="sm"
                              disabled={isBusy}
                              onClick={() =>
                                void handleUpdateCheckStatus(it.activityCode, 'missing', missingNoteDraft)
                              }
                              className="h-8 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs"
                            >
                              ส่งแจ้งแอดมิน
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setMissingNoteFor(null)}
                              className="h-8 rounded-lg text-xs"
                            >
                              ยกเลิก
                            </Button>
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}
      </main>

      <Footer />
    </div>
  );
}
