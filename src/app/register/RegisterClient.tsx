'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import Image from 'next/image';
import {
  CalendarCheck,
  CalendarX,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Crosshair,
  FileText,
  History,
  KeyRound,
  LayoutList,
  Lock,
  LogOut,
  Map as MapIcon,
  MapPin,
  Pencil,
  PlayCircle,
  Radar,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';

import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import AuroraBackground from '@/components/graphics/AuroraBackground';
import { formatThai } from '@/lib/datetime';
import ScienceOrbit from '@/components/graphics/ScienceOrbit';
import { useLoginProviders } from '@/lib/useLoginProviders';
import { getLoginProvidersHint } from '@/lib/loginProviders';
import { AuthProviderButtons } from '@/components/auth/AuthProviderButtons';
import FullPageError from '@/components/common/FullPageError';
import QrScanDialog from '@/components/common/QrScanDialog';
import { parseVenueQr, venueQrHref, venueQrMatches } from '@/lib/venueQr';
import { useRealtimeSignal } from '@/lib/useRealtimeSignal';
import { missingSessions, missingSessionsMessage, requiredSurveySessions } from '@/lib/surveyAccess';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { BlockSkeleton } from '@/components/ui/loading-skeletons';
import { cn } from '@/lib/utils';
import { glassCardClass, pageColors, pageLayoutClass } from '@/lib/uiTheme';
import { auth } from '@/lib/firebase';
import {
  useAuth,
  isProfileComplete,
  isUniversityEmail,
  updateUserProfile,
  mapAuthError,
  type SignInOptions,
  type UniversityUserProfile,
} from '@/lib/firebaseAuth';
import type { ServerActivityDetail } from '@/lib/activitiesServer';
import { venueLabel } from '@/lib/eventDetails';
import { getSurveyWindowStatus } from '@/lib/surveyWindow';
import { normalizeGeoGuard, toleranceFor, type GeoSample } from '@/lib/geoGuardCore';
import { collectGeoFix, deviceFingerprint, GeoCollectError, getDeviceId, type GeoProgress } from '@/lib/geoCollect';
import { sanitizeRichHtml } from '@/lib/sanitizeHtml';
import {
  dynamicQrExpiredMessage,
  dynamicQrExpiredTitle,
  type DynamicQrExpiredContext,
} from '@/lib/dynamicQrMessages';
import {
  clearDynamicQrClaim,
  readDynamicQrClaim,
  writeDynamicQrClaim,
} from '@/lib/dynamicQrClaimStorage';

// Lazy-load หนักๆ เฉพาะเมื่อจำเป็น (ลด JS หน้า /register ลง >300 KB)
const noopSubscribe = () => () => {};

const GeofenceMap = dynamic(() => import('@/components/maps/GeofenceMap'), {
  ssr: false,
  loading: () => (
    <BlockSkeleton className="h-[320px]" label="กำลังโหลดแผนที่" />
  ),
});

const ProfileEditDialog = dynamic(() => import('@/components/profile/ProfileEditDialog'), {
  ssr: false,
  loading: () => null,
});

const SurveyPopup = dynamic(() => import('@/components/activity/SurveyPopup'), {
  ssr: false,
  loading: () => (
    <BlockSkeleton className="h-40" />
  ),
});

/* ============================= Utils ============================= */
const toRad = (deg: number) => (deg * Math.PI) / 180;
const haversineMeters = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
};

const toDateSafe = (d: any): Date | null => {
  if (!d) return null;
  if (typeof d?.toDate === 'function') return d.toDate();
  if (d instanceof Date) return d;
  const parsed = new Date(d);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const formatDateTime = (d: any) => {
  const dd = toDateSafe(d);
  if (!dd) return '-';
  return formatThai(dd, { dateStyle: 'medium', timeStyle: 'short' });
};

/** ช่วงเวลา: วันเดียวกันแสดงวันที่ครั้งเดียว เช่น "20 ธ.ค. 2569 · 19:50–20:30" */
const formatDateRange = (start: Parameters<typeof formatDateTime>[0], end: Parameters<typeof formatDateTime>[0]) => {
  const a = toDateSafe(start);
  const b = toDateSafe(end);
  if (!a || !b) return `${formatDateTime(start)} – ${formatDateTime(end)}`;
  if (a.toDateString() !== b.toDateString()) return `${formatDateTime(start)} – ${formatDateTime(end)}`;
  return `${formatThai(a, { dateStyle: 'medium' })} · ${formatThai(a, { timeStyle: 'short' })}–${formatThai(b, { timeStyle: 'short' })} น.`;
};

type StatusKind = 'active' | 'upcoming' | 'full' | 'ended' | 'inactive';

function computeActivityStatus(
  activity: ServerActivityDetail,
  /** id กิจกรรมย่อยจาก QR ของกิจกรรมย่อย */
  sessionScope = ''
): {
  status: StatusKind;
  message: string;
  activeSession?: { id: string; name: string; endDateTime?: any };
  nextSession?: { id: string; name: string; startDateTime?: any };
} {
  const now = new Date();
  if (!activity.isActive) {
    return { status: 'inactive', message: activity.closeReason || 'กิจกรรมนี้ถูกปิดรับลงทะเบียนชั่วคราว' };
  }
  if (activity.maxParticipants > 0 && activity.currentParticipants >= activity.maxParticipants) {
    return { status: 'full', message: 'กิจกรรมนี้มีผู้สมัครครบจำนวนแล้ว' };
  }

  if (Array.isArray(activity.sessions) && activity.sessions.length > 0) {
    // สแกน QR ของกิจกรรมย่อย → สถานะของกิจกรรมย่อยนั้นเท่านั้น
    const scoped = sessionScope ? activity.sessions.find((s) => String(s.id) === sessionScope) : undefined;
    if (scoped) {
      const sStart = toDateSafe(scoped.startDateTime);
      const sEnd = toDateSafe(scoped.endDateTime);
      if (sStart && sEnd && now >= sStart && now <= sEnd) {
        return { status: 'active', message: `กำลังเปิดเช็กอิน: ${scoped.name}`, activeSession: scoped };
      }
      if (sStart && now < sStart) {
        return {
          status: 'upcoming',
          message: `กิจกรรมย่อย "${scoped.name}" จะเปิดเช็กอินในวันที่ ${formatDateTime(scoped.startDateTime)}`,
          nextSession: scoped,
        };
      }
      return { status: 'ended', message: `กิจกรรมย่อย "${scoped.name}" ปิดเช็กอินแล้ว` };
    }
    const sorted = [...activity.sessions].sort((a, b) => {
      const ta = toDateSafe(a.startDateTime)?.getTime() ?? 0;
      const tb = toDateSafe(b.startDateTime)?.getTime() ?? 0;
      return ta - tb;
    });
    const activeSession = sorted.find((s) => {
      const sStart = toDateSafe(s.startDateTime);
      const sEnd = toDateSafe(s.endDateTime);
      return sStart && sEnd && now >= sStart && now <= sEnd;
    });
    if (activeSession) {
      return {
        status: 'active',
        message: `กำลังเปิดเช็กอินรอบ: ${activeSession.name}`,
        activeSession,
      };
    }
    const nextSession = sorted.find((s) => {
      const sStart = toDateSafe(s.startDateTime);
      return sStart && now < sStart;
    });
    if (nextSession) {
      return {
        status: 'upcoming',
        message: `รอบถัดไป (${nextSession.name}) จะเปิดในวันที่ ${formatDateTime(nextSession.startDateTime)}`,
        nextSession,
      };
    }
    const last = sorted[sorted.length - 1];
    return {
      status: 'ended',
      message: `กิจกรรมสิ้นสุดแล้วเมื่อวันที่ ${formatDateTime(last.endDateTime)}`,
    };
  }

  const start = toDateSafe(activity.startDateTime);
  const end = toDateSafe(activity.endDateTime);
  if (start && now < start) {
    return {
      status: 'upcoming',
      message: `กิจกรรมจะเปิดลงทะเบียนในวันที่ ${formatDateTime(start)}`,
    };
  }
  if (end && now > end) {
    return {
      status: 'ended',
      message: `กิจกรรมสิ้นสุดแล้วเมื่อวันที่ ${formatDateTime(end)}`,
    };
  }
  return { status: 'active', message: '' };
}

/* ============================= Main Client Component ============================= */
interface RegisterClientProps {
  activityCode: string;
  initialDt: string;
  /** id กิจกรรมย่อยจาก QR ของกิจกรรมย่อย (?s=) */
  initialSession?: string;
  initialActivity: ServerActivityDetail | null;
}

export default function RegisterClient({
  activityCode,
  initialDt,
  initialSession = '',
  initialActivity,
}: RegisterClientProps) {
  const { user, userData, loading: authLoading, login, loginWithGoogle, logout, refreshUserData } = useAuth();
  const { providers: siteLoginProviders } = useLoginProviders();

  const [activity, setActivity] = useState<ServerActivityDetail | null>(initialActivity);
  const [loadingActivity, setLoadingActivity] = useState(!initialActivity && Boolean(activityCode));
  const [fatalError, setFatalError] = useState('');

  // Dynamic QR state
  const [dtToken, setDtToken] = useState(initialDt);
  const [qrClaim, setQrClaim] = useState('');
  const [qrChecking, setQrChecking] = useState(Boolean(initialActivity?.dynamicQREnabled));
  const [qrExpireMeta, setQrExpireMeta] = useState<DynamicQrExpiredContext | null>(null);
  /** รหัสเวลา (dt) จากการสแกน QR หน้าจอจุดลงทะเบียนในหน้านี้ (แทนการให้ผู้ใช้ออกไปสแกนใหม่) */
  const [scannedDt, setScannedDt] = useState('');
  /** กิจกรรมย่อยของ QR ที่สแกน (ว่าง = QR ของทั้งกิจกรรม) */
  const [sessionScope, setSessionScope] = useState(initialSession);
  const [venueScanOpen, setVenueScanOpen] = useState(false);

  // Registration & survey state
  const [checkingRecord, setCheckingRecord] = useState(false);
  const [hasRegistered, setHasRegistered] = useState(false);
  const [checkedInSessions, setCheckedInSessions] = useState<string[]>([]);
  const [surveyCompleted, setSurveyCompleted] = useState(false);
  const [eligibility, setEligibility] = useState<{
    eligible: boolean;
    code?: string;
    reason: string | null;
    summary?: string;
    openSignupForms?: Array<{ id: string; slug: string; title: string }>;
  } | null>(null);

  // Form / Action state
  const [userCodeInput, setUserCodeInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState('');
  const [justRegisteredMsg, setJustRegisteredMsg] = useState('');
  const [loginBusy, setLoginBusy] = useState<'microsoft' | 'google' | null>(null);

  // Profile dialog
  const [showProfileDialog, setShowProfileDialog] = useState(false);

  // GPS state (ตรวจรอบเดียว ไม่โดน onSnapshot cascade!)
  const [geoLoading, setGeoLoading] = useState(false);
  const [geoError, setGeoError] = useState('');
  const [userPos, setUserPos] = useState<{ lat: number; lng: number; accuracy?: number } | null>(null);
  const [distanceM, setDistanceM] = useState<number | null>(null);
  const [inRadius, setInRadius] = useState(false);
  const [showMap, setShowMap] = useState(false);
  const [showFullDetails, setShowFullDetails] = useState(false);
  const geoReqRef = useRef(0);
  /** ผลตรวจตำแหน่งล่าสุด (หลายค่า + รหัสรอบตรวจจากเซิร์ฟเวอร์) ใช้ส่งตอนยืนยัน */
  const geoFixRef = useRef<{ challenge: string | null; samples: GeoSample[]; at: number } | null>(null);
  const [geoProgress, setGeoProgress] = useState<GeoProgress | null>(null);
  const [geoFailed, setGeoFailed] = useState(false);
  const [useQrFallback, setUseQrFallback] = useState(false);

  // โหลดรายละเอียดกิจกรรมจาก Neon API (ใช้ทั้งกรณี Server prefetch ไม่เจอ และ polling อัปเดตสถานะ)
  const fetchActivityFromApi = useCallback(
    async (withAuth = false) => {
      if (!activityCode) return null;
      const headers: Record<string, string> = {};
      if (withAuth && auth?.currentUser) {
        try {
          const token = await auth.currentUser.getIdToken();
          headers.Authorization = `Bearer ${token}`;
        } catch {
          /* ignore */
        }
      }
      const res = await fetch(`/api/activities/${encodeURIComponent(activityCode)}`, {
        headers,
        cache: 'no-store',
      });
      if (res.status === 404) return { notFound: true as const };
      if (!res.ok) throw new Error('LOAD_FAILED');
      const json = await res.json();
      return {
        notFound: false as const,
        activity: json.activity as Record<string, any>,
        myRecord: json.myRecord as Record<string, any> | null,
        hasSubmittedSurvey: Boolean(json.hasSubmittedSurvey),
        eligibility: (json.eligibility ?? null) as {
          eligible: boolean;
          code?: string;
          reason: string | null;
          summary?: string;
          openSignupForms?: Array<{ id: string; slug: string; title: string }>;
        } | null,
      };
    },
    [activityCode]
  );

  const normalizeApiActivity = useCallback(
    (data: Record<string, any>): ServerActivityDetail => ({
      id: String(data.id || ''),
      activityCode: String(data.activityCode || activityCode),
      activityName: String(data.activityName || activityCode),
      description: String(data.description || ''),
      location: String(data.location || ''),
      venueRoom: data.venueRoom ? String(data.venueRoom) : undefined,
      latitude: typeof data.latitude === 'number' ? data.latitude : 7.007373,
      longitude: typeof data.longitude === 'number' ? data.longitude : 100.4925,
      checkInRadius: typeof data.checkInRadius === 'number' ? data.checkInRadius : 100,
      userCode: String(data.userCode || ''),
      startDateTime: toDateSafe(data.startDateTime)?.getTime() ?? null,
      endDateTime: toDateSafe(data.endDateTime)?.getTime() ?? null,
      isActive: data.isActive !== false,
      maxParticipants: Number(data.maxParticipants || 0),
      currentParticipants: Number(data.currentParticipants || 0),
      requiresUniversityLogin: Boolean(data.requiresUniversityLogin),
      bannerUrl:
        typeof data.bannerUrl === 'string' &&
        (!data.bannerUrl.startsWith('data:') || data.bannerUrl.length < 450_000)
          ? data.bannerUrl
          : undefined,
      bannerColor: data.bannerColor,
      bannerTintColor: data.bannerTintColor,
      bannerTintOpacity: data.bannerTintOpacity,
      bannerAspect: data.bannerAspect || 'cover',
      singleUserMode: Boolean(data.singleUserMode),
      closeReason: data.closeReason || '',
      dynamicQREnabled: Boolean(data.dynamicQREnabled),
      onsiteRegistrationPoint: data.onsiteRegistrationPoint || '',
      customCode: typeof data.customCode === 'string' ? data.customCode : undefined,
      geoGuard: data.geoGuard,
      sessions: data.sessions,
      surveyConfig: data.surveyConfig,
      department: data.department,
      accessRules: data.accessRules,
      accessSummary: typeof data.accessSummary === 'string' ? data.accessSummary : undefined,
    }),
    [activityCode]
  );

  // Fallback load ฝั่ง client เฉพาะกรณี Server prefetch ไม่ได้
  useEffect(() => {
    if (initialActivity || !activityCode) {
      setLoadingActivity(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        setLoadingActivity(true);
        const result = await fetchActivityFromApi(Boolean(auth?.currentUser));
        if (cancelled) return;
        if (!result || result.notFound) {
          setActivity(null);
          setFatalError('ไม่พบรหัสกิจกรรมนี้ในระบบ กรุณาสแกน QR Code ใหม่');
        } else {
          setActivity(normalizeApiActivity(result.activity));
        }
      } catch {
        if (!cancelled) setFatalError('ไม่สามารถโหลดข้อมูลกิจกรรมได้ กรุณาลองใหม่');
      } finally {
        if (!cancelled) setLoadingActivity(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activityCode, initialActivity, fetchActivityFromApi, normalizeApiActivity]);

  // อัปเดตข้อมูลกิจกรรมทั้งหมด (ชื่อ เวลา สถานที่ รอบย่อย แบบประเมิน จำนวนผู้เข้าร่วม ฯลฯ)
  // ทันทีเมื่อแอดมินแก้ไข (สัญญาณเรียลไทม์ 'activities') + สำรองทุก 20 วินาทีเมื่อแท็บเปิดอยู่
  const refreshActivity = useCallback(async () => {
    if (!activityCode) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    try {
      const res = await fetchActivityFromApi(false);
      if (!res || res.notFound || !res.activity) return;
      const next = normalizeApiActivity(res.activity);
      setActivity((prev) => (prev && JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    } catch {
      /* ignore transient network error */
    }
  }, [activityCode, fetchActivityFromApi, normalizeApiActivity]);

  useEffect(() => {
    if (!activity?.activityCode) return;
    const timer = window.setInterval(() => void refreshActivity(), 20_000);
    return () => window.clearInterval(timer);
  }, [activity?.activityCode, refreshActivity]);

  useRealtimeSignal(['activities'], () => void refreshActivity(), { enabled: Boolean(activity?.activityCode), fallbackMs: 0, offlinePollMs: 0 });

  // Dynamic QR validation (ทำงานครั้งเดียว + จำสิทธิ์ claim 15 นาทีไว้ข้ามช่วงล็อกอิน)
  useEffect(() => {
    if (!activity?.dynamicQREnabled) {
      setQrChecking(false);
      setQrExpireMeta(null);
      return;
    }

    let cancelled = false;
    (async () => {
      setQrChecking(true);
      const expireCtx = (reason: DynamicQrExpiredContext['reason']): DynamicQrExpiredContext => ({
        dynamicQREnabled: true,
        onsiteRegistrationPoint: activity.onsiteRegistrationPoint,
        location: venueLabel(activity.venueRoom, activity.location) || activity.location,
        reason,
      });

      const stored = readDynamicQrClaim(activity.activityCode);
      let dt = scannedDt || initialDt || '';
      if (!dt && stored?.dt) {
        dt = stored.dt;
      }
      if (!dt) {
        clearDynamicQrClaim(activity.activityCode);
        if (!cancelled) {
          setQrExpireMeta(expireCtx('missing_dt'));
          setQrChecking(false);
        }
        return;
      }
      setDtToken(dt);

      // ถ้ามี claim ที่ยังไม่หมดอายุและตรงกับ dt -> ใช้ได้เลยไม่ต้องรอเซิร์ฟเวอร์ซ้ำ
      if (stored && stored.dt === dt && stored.claim && stored.expiresAt > Date.now()) {
        if (!cancelled) {
          setQrClaim(stored.claim);
          setQrExpireMeta(null);
          setQrChecking(false);
        }
        return;
      }

      try {
        const claimParam =
          stored && stored.dt === dt && stored.claim
            ? `&claim=${encodeURIComponent(stored.claim)}`
            : '';
        const scopeParam = sessionScope ? `&s=${encodeURIComponent(sessionScope)}` : '';
        const res = await fetch(
          `/api/dynamic-qr/validate?code=${encodeURIComponent(activity.activityCode)}&dt=${encodeURIComponent(dt)}${claimParam}${scopeParam}`,
          { cache: 'no-store' }
        );
        const data = await res.json();
        if (cancelled) return;
        if (data?.valid) {
          if (data.claim && data.claimExpiresAt) {
            writeDynamicQrClaim(activity.activityCode, {
              dt,
              claim: String(data.claim),
              expiresAt: Number(data.claimExpiresAt),
            });
            setQrClaim(String(data.claim));
          }
          setQrExpireMeta(null);
        } else {
          clearDynamicQrClaim(activity.activityCode);
          setQrExpireMeta(expireCtx(data?.reason === 'invalid' ? 'invalid' : 'expired'));
        }
      } catch {
        if (!cancelled) setQrExpireMeta(expireCtx('expired'));
      } finally {
        if (!cancelled) setQrChecking(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activity?.activityCode, activity?.dynamicQREnabled, activity?.location, activity?.venueRoom, activity?.onsiteRegistrationPoint, initialDt, scannedDt, sessionScope]);

  /** สแกน QR หน้าจอจุดลงทะเบียนในหน้านี้ → ใช้รหัสเวลาใหม่ตรวจซ้ำทันที (ไม่ต้องออกจากหน้า) */
  const onVenueScan = useCallback(
    (text: string): string | null => {
      const qr = parseVenueQr(text);
      if (!qr) return 'นี่ไม่ใช่ QR จากจอจุดลงทะเบียน — เล็งไปที่ QR บนจอหน้างาน';
      if (!activity) return null;
      if (!venueQrMatches(qr, { activityCode: activity.activityCode, customCode: activity.customCode })) {
        // QR ของกิจกรรมอื่น → ไปหน้ากิจกรรมนั้น (เส้นทางภายในเว็บนี้เท่านั้น)
        window.location.assign(venueQrHref(qr, window.location.origin));
        return null;
      }
      // เก็บรหัสใหม่ไว้ใน URL ด้วย (รีเฟรชหน้าแล้วไม่กลับไปใช้รหัสเก่าที่หมดอายุ)
      const u = new URL(window.location.href);
      u.searchParams.set('dt', qr.dt);
      if (qr.s) u.searchParams.set('s', qr.s);
      else u.searchParams.delete('s');
      window.history.replaceState(window.history.state, '', u);
      setSessionScope(qr.s ?? '');
      setScannedDt(qr.dt);
      setVenueScanOpen(false);
      return null;
    },
    [activity]
  );

  // คำอธิบายกิจกรรม (HTML จาก Quill) — กรองแท็ก/แอตทริบิวต์อันตรายก่อนแสดง
  // กรองด้วย DOMParser ได้เฉพาะในเบราว์เซอร์ → ฝั่งเซิร์ฟเวอร์ render ว่างไว้ก่อน (ไม่ส่ง HTML ดิบออกไปเลย)
  const isClient = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const descriptionHtml = useMemo(
    () => (isClient ? sanitizeRichHtml(String(activity?.description || '')) : ''),
    [isClient, activity?.description]
  );

  // ตรวจสอบประวัติลงทะเบียนและแบบประเมินของผู้ใช้ผ่าน Neon API
  const checkUserRegistration = useCallback(async () => {
    if (!user?.uid || !activity?.activityCode) {
      setHasRegistered(false);
      setCheckedInSessions([]);
      setSurveyCompleted(false);
      setEligibility(null);
      return;
    }
    setCheckingRecord(true);
    try {
      const res = await fetchActivityFromApi(true);
      if (res && !res.notFound) {
        if (res.myRecord) {
          setHasRegistered(true);
          setCheckedInSessions(
            Array.isArray(res.myRecord.checkedInSessions) ? res.myRecord.checkedInSessions : []
          );
        } else {
          setHasRegistered(false);
          setCheckedInSessions([]);
        }
        setSurveyCompleted(Boolean(res.hasSubmittedSurvey));
        setEligibility(res.eligibility ?? null);
        if (res.activity) {
          setActivity((prev) =>
            prev
              ? {
                  ...prev,
                  accessRules: res.activity.accessRules ?? prev.accessRules,
                  accessSummary: res.activity.accessSummary ?? prev.accessSummary,
                }
              : prev
          );
        }
      }
    } catch {
      // ignore
    } finally {
      setCheckingRecord(false);
    }
  }, [user?.uid, activity?.activityCode, fetchActivityFromApi]);

  useEffect(() => {
    void checkUserRegistration();
  }, [checkUserRegistration]);

  const statusInfo = useMemo(() => (activity ? computeActivityStatus(activity, sessionScope) : null), [activity, sessionScope]);

  const surveyWindow = useMemo(() => {
    const cfg = activity?.surveyConfig;
    return getSurveyWindowStatus({
      enabled: cfg?.enabled,
      questionsLength: cfg?.questions?.length ?? 0,
      openAt: cfg?.openAt,
      closeAt: cfg?.closeAt,
      surveyOpenMinutes: cfg?.surveyOpenMinutes,
      forceOpenUntil: cfg?.forceOpenUntil,
      userForceOpenUntil: cfg?.userForceOpenUntil,
      userId: user?.uid,
      endDateTime: activity?.endDateTime,
      sessions: activity?.sessions || [],
    });
  }, [activity?.surveyConfig, activity?.endDateTime, activity?.sessions, user?.uid]);

  const isCurrentSessionAlreadyCheckedIn = useMemo(() => {
    if (!hasRegistered) return false;
    if (statusInfo?.activeSession) {
      return checkedInSessions.includes(statusInfo.activeSession.id);
    }
    return !activity?.sessions?.length;
  }, [hasRegistered, statusInfo?.activeSession, checkedInSessions, activity?.sessions?.length]);

  const needsProfileSetup = useMemo(
    () => Boolean(user && userData !== null && !isProfileComplete(userData)),
    [user, userData]
  );

  // เปิด ProfileEditDialog อัตโนมัติเมื่อล็อกอินแล้วโปรไฟล์ยังไม่ครบ (Navbar ไม่เปิดซ้ำแล้ว)
  useEffect(() => {
    if (needsProfileSetup) {
      setShowProfileDialog(true);
    }
  }, [needsProfileSetup]);

  const isUniversityOnlyBlocked = useMemo(() => {
    if (!activity?.requiresUniversityLogin || !user?.email) return false;
    return !isUniversityEmail(user.email);
  }, [activity?.requiresUniversityLogin, user?.email]);

  // GPS Check — ผูกกับ primitive lat/lng/radius เท่านั้น ป้องกัน GPS Storm ตอน currentParticipants เปลี่ยน!
  const actLat = activity?.latitude ?? 0;
  const actLng = activity?.longitude ?? 0;
  const actRadius = activity?.checkInRadius ?? 0;
  const needsGps = actRadius > 0 && Number.isFinite(actLat) && Number.isFinite(actLng);

  const geoCfg = useMemo(() => normalizeGeoGuard(activity?.geoGuard), [activity?.geoGuard]);
  const activityCodeForGeo = activity?.activityCode ?? '';

  const triggerGeoCheck = useCallback(async () => {
    if (!needsGps) {
      setInRadius(true);
      setGeoLoading(false);
      setGeoError('');
      return;
    }
    const reqId = ++geoReqRef.current;
    setGeoLoading(true);
    setGeoError('');
    setGeoProgress(null);
    setGeoFailed(false);
    setUseQrFallback(false);

    // ขอรหัสรอบตรวจจากเซิร์ฟเวอร์พร้อมกับเริ่มเก็บพิกัด (พิกัดต้องเก็บหลังเวลานี้ → กันส่งพิกัดเก่าซ้ำ)
    const challengeP = (async () => {
      try {
        const token = await auth.currentUser?.getIdToken();
        const r = await fetch(`/api/register/geo-challenge?code=${encodeURIComponent(activityCodeForGeo)}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: 'no-store',
        });
        return r.ok ? ((await r.json()) as { challenge?: string }).challenge ?? null : null;
      } catch {
        return null;
      }
    })();

    try {
      const fix = await collectGeoFix({
        onProgress: (p) => {
          if (reqId === geoReqRef.current) setGeoProgress(p);
        },
      });
      const challenge = await challengeP;
      if (reqId !== geoReqRef.current) return;
      const { lat, lng, acc } = fix.fused;
      const dist = Math.round(haversineMeters(lat, lng, actLat, actLng));
      const accurate = acc <= geoCfg.maxAccuracyM;
      const ok = accurate && dist <= actRadius + toleranceFor(acc);
      geoFixRef.current = { challenge, samples: fix.samples, at: Date.now() };
      setUserPos({ lat, lng, accuracy: acc });
      setDistanceM(dist);
      setInRadius(ok);
      setGeoLoading(false);
      if (!accurate) {
        setGeoFailed(true);
        setGeoError(`สัญญาณตำแหน่งยังไม่แม่นพอ (±${acc} ม.) — ออกไปที่โล่ง/ใกล้หน้าต่าง เปิด Wi-Fi แล้วกดตรวจใหม่`);
      } else if (!ok) {
        setShowMap(true); // แสดงแผนที่ช่วยนำทางอัตโนมัติเมื่ออยู่นอกรัศมี
      }
    } catch (e) {
      if (reqId !== geoReqRef.current) return;
      geoFixRef.current = null;
      setGeoLoading(false);
      setInRadius(false);
      setGeoFailed(true);
      setGeoError(e instanceof GeoCollectError ? e.message : 'ไม่สามารถระบุตำแหน่งได้ กรุณาเปิด GPS บนอุปกรณ์แล้วลองใหม่');
    }
  }, [needsGps, actLat, actLng, actRadius, activityCodeForGeo, geoCfg.maxAccuracyM]);

  /** ระบบสำรอง: GPS ใช้ไม่ได้ แต่สแกน QR เปลี่ยนรหัสที่หน้างานมาแล้ว (แอดมินเปิดให้ใช้) */
  const canQrFallback = Boolean(
    needsGps && geoCfg.qrFallback && activity?.dynamicQREnabled && dtToken && geoFailed && !geoLoading
  );
  const gpsSatisfied = !needsGps || inRadius || (useQrFallback && canQrFallback);

  const shouldRunGps = Boolean(
    user &&
      !needsProfileSetup &&
      !isUniversityOnlyBlocked &&
      !checkingRecord &&
      !isCurrentSessionAlreadyCheckedIn &&
      statusInfo?.status === 'active' &&
      !qrExpireMeta
  );

  // เรียกตรวจ GPS อัตโนมัติครั้งเดียวเมื่อพร้อมลงทะเบียน
  const gpsAutoStartedRef = useRef(false);
  useEffect(() => {
    if (!shouldRunGps) {
      gpsAutoStartedRef.current = false;
      return;
    }
    if (gpsAutoStartedRef.current) return;
    gpsAutoStartedRef.current = true;
    void triggerGeoCheck();
  }, [shouldRunGps, triggerGeoCheck]);

  const handleLogin = async (provider: 'microsoft' | 'google', opts?: SignInOptions) => {
    setActionError('');
    setLoginBusy(provider);
    try {
      if (provider === 'microsoft') await login(opts);
      else await loginWithGoogle(opts);
    } catch (e: any) {
      setActionError(mapAuthError(e) || e?.message || 'เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setLoginBusy(null);
    }
  };

  const handleSaveProfile = async (updatedData: Partial<UniversityUserProfile>) => {
    if (!user?.uid) return;
    await updateUserProfile(user.uid, updatedData);
    await refreshUserData();
    setShowProfileDialog(false);
  };

  const handleSubmitRegistration = async () => {
    if (!activity || !auth?.currentUser) return;
    setActionError('');

    if (!gpsSatisfied) {
      setActionError('กรุณาอยู่ในรัศมีพื้นที่กิจกรรมและตรวจพิกัดให้ผ่านก่อนกดยืนยัน');
      return;
    }
    const viaFallback = needsGps && useQrFallback && canQrFallback && !inRadius;
    // รหัสรอบตรวจตำแหน่งใช้ได้ 5 นาที — ค้างไว้นานเกิน → ตรวจตำแหน่งใหม่ก่อน
    if (needsGps && !viaFallback && (!geoFixRef.current || Date.now() - geoFixRef.current.at > 4 * 60_000)) {
      setActionError('ตำแหน่งที่ตรวจไว้เก่าเกินไป ระบบกำลังตรวจใหม่ — เมื่อผ่านแล้วกดยืนยันอีกครั้ง');
      void triggerGeoCheck();
      return;
    }

    setSubmitting(true);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const res = await fetch('/api/register', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          activityCode: activity.activityCode,
          activityDocId: activity.id,
          location: userPos && !viaFallback
            ? { latitude: userPos.lat, longitude: userPos.lng, accuracy: userPos.accuracy }
            : null,
          geo:
            needsGps && !viaFallback && geoFixRef.current
              ? {
                  challenge: geoFixRef.current.challenge,
                  samples: geoFixRef.current.samples,
                  clientNow: Date.now(),
                  tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
                }
              : null,
          device: { id: getDeviceId(), fp: await deviceFingerprint() },
          userCode: userCodeInput.trim(),
          dt: dtToken || undefined,
          claim: qrClaim || undefined,
          s: sessionScope || undefined,
          profileOverride: userData
            ? {
                studentId: userData.studentId || '',
                userType: userData.userType || 'university',
                nameTitle: userData.nameTitle || '',
                firstName: userData.firstName || '',
                lastName: userData.lastName || '',
                faculty: userData.faculty || '',
                department: userData.department || '',
                degree: userData.degreeLevel || '',
                institutionName: userData.institutionName || '',
              }
            : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        if (json.code === 'ALREADY_REGISTERED') {
          setHasRegistered(true);
          if (statusInfo?.activeSession) {
            setCheckedInSessions((prev) =>
              prev.includes(statusInfo.activeSession!.id)
                ? prev
                : [...prev, statusInfo.activeSession!.id]
            );
          }
          setJustRegisteredMsg('คุณได้ลงทะเบียนกิจกรรมนี้เรียบร้อยแล้ว');
          return;
        }
        setActionError(json.error || 'ไม่สามารถลงทะเบียนได้ กรุณาลองใหม่');
        return;
      }

      setHasRegistered(true);
      if (Array.isArray(json.checkedInSessions)) {
        setCheckedInSessions(json.checkedInSessions);
      }
      setJustRegisteredMsg(
        json.sessionName
          ? `เช็กอินรอบ "${json.sessionName}" สำเร็จเรียบร้อยแล้ว!`
          : 'ลงทะเบียนเข้าร่วมกิจกรรมสำเร็จเรียบร้อยแล้ว!'
      );
    } catch (e: any) {
      setActionError(e?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ กรุณาลองใหม่');
    } finally {
      setSubmitting(false);
    }
  };

  /* ============================= Error / Loading Screens ============================= */
  if (!activityCode) {
    return (
      <FullPageError
        variant="warning"
        code="NO_ACTIVITY"
        title="ไม่พบรหัสกิจกรรม"
        message="กรุณาสแกน QR Code จากหน้างาน หรือเลือกกิจกรรมจากหน้ารวมกิจกรรม"
        actions={[{ label: 'ดูกิจกรรมทั้งหมด', href: '/' }]}
      />
    );
  }

  if (loadingActivity) {
    return (
      <div className={cn(pageLayoutClass, 'flex min-h-screen flex-col')}>
        <Navbar />
        <div className="relative isolate mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-3 overflow-hidden px-4 py-16">
          <AuroraBackground grid={false} />
          <ScienceOrbit className="h-28 w-28 animate-float" />
          <p className="animate-blink text-sm font-semibold text-muted-foreground">กำลังโหลดข้อมูลกิจกรรม...</p>
        </div>
        <Footer />
      </div>
    );
  }

  if (!activity || fatalError) {
    return (
      <FullPageError
        variant="notfound"
        code="ACTIVITY_NOT_FOUND"
        title="ไม่พบกิจกรรมนี้ในระบบ"
        message={fatalError || 'ลิงก์หรือ QR Code อาจไม่ถูกต้อง หรือกิจกรรมถูกลบออกแล้ว'}
        actions={[{ label: 'กลับหน้าหลัก', href: '/' }]}
      />
    );
  }

  // QR หมดอายุ/ไม่มี → ให้สแกน QR หน้างาน เฉพาะช่วงที่กิจกรรมเปิดรับอยู่
  // (ยังไม่เปิด / ปิดรับ / จบแล้ว / เต็ม → แสดงรายละเอียดกิจกรรมตามปกติพร้อมแจ้งสถานะ และยังทำแบบประเมินได้)
  if (qrExpireMeta && statusInfo?.status === 'active') {
    const point = qrExpireMeta.onsiteRegistrationPoint || qrExpireMeta.location || '';
    return (
      <>
        <FullPageError
          variant="expired"
          code="DYNAMIC_QR_EXPIRED"
          title={dynamicQrExpiredTitle(qrExpireMeta)}
          message={dynamicQrExpiredMessage(qrExpireMeta)}
          actions={[
            { label: 'สแกน QR หน้างาน', onClick: () => setVenueScanOpen(true), kind: 'primary' },
            { label: 'กลับหน้าหลัก', href: '/', kind: 'ghost' },
          ]}
          footerText="กด “สแกน QR หน้างาน” แล้วเล็งกล้องไปที่ QR บนจอจุดลงทะเบียน — ลงทะเบียนต่อได้ทันทีโดยไม่ต้องออกจากหน้านี้"
        />
        <QrScanDialog
          open={venueScanOpen}
          onOpenChange={setVenueScanOpen}
          title="สแกน QR หน้างาน"
          description={`เล็งกล้องไปที่ QR บนจอที่จุดลงทะเบียน${point ? `: ${point}` : ''}`}
          onScan={onVenueScan}
        />
      </>
    );
  }

  /* ============================= Computed UX Helpers ============================= */
  const isAccessBlocked = Boolean(user && !hasRegistered && eligibility && !eligibility.eligible);
  const stepAuthDone = Boolean(user && !needsProfileSetup && !isUniversityOnlyBlocked && !isAccessBlocked);
  const stepGpsDone = stepAuthDone && gpsSatisfied;
  const stepDone = isCurrentSessionAlreadyCheckedIn;

  const seatsLeft =
    activity.maxParticipants > 0
      ? Math.max(0, activity.maxParticipants - activity.currentParticipants)
      : null;

  // กิจกรรมหลายรอบ: ต้องเช็กอินรอบที่แอดมินกำหนดก่อน (ตรงกับการตรวจฝั่งเซิร์ฟเวอร์ใน /api/surveys)
  const sessionsMissing = activity.sessions?.length
    ? missingSessions(requiredSurveySessions(activity.sessions, activity.surveyConfig), checkedInSessions)
    : [];
  const surveyWindowOpen = surveyWindow.label === 'open' || surveyWindow.label === 'forced_open';
  const canDoSurvey = Boolean(user && hasRegistered && !surveyCompleted) && surveyWindowOpen && sessionsMissing.length === 0;
  const surveyBlockedBySessions = Boolean(user && hasRegistered && !surveyCompleted) && surveyWindowOpen && sessionsMissing.length > 0;

  const displayName =
    [userData?.nameTitle, userData?.firstName, userData?.lastName].filter(Boolean).join(' ').trim() ||
    userData?.displayName ||
    user?.displayName ||
    user?.email ||
    '';

  const statusBadgeTone =
    statusInfo?.status === 'active'
      ? 'bg-emerald-500/90 text-white'
      : statusInfo?.status === 'upcoming'
        ? 'bg-sky-500/90 text-white'
        : statusInfo?.status === 'full'
          ? 'bg-amber-500/90 text-white'
          : 'bg-slate-800/80 text-white';

  const statusLabel =
    statusInfo?.status === 'active'
      ? 'เปิดรับลงทะเบียน'
      : statusInfo?.status === 'upcoming'
        ? 'ยังไม่เปิดรับ'
        : statusInfo?.status === 'full'
          ? 'เต็มแล้ว'
          : statusInfo?.status === 'ended'
            ? 'สิ้นสุดแล้ว'
            : 'ปิดรับชั่วคราว';

  return (
    <div className={cn(pageLayoutClass, 'relative flex min-h-screen flex-col')}>
      <Navbar />

      {/* แสงออโรราด้านบนหน้า */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-0 h-[420px] overflow-hidden">
        <AuroraBackground className="mask-fade-b" />
      </div>

      <main className="relative mx-auto w-full max-w-2xl flex-1 px-4 pb-24 pt-4 md:pt-6 lg:pb-12">
        {/* 1. Compact Banner + Essential Summary */}
        <Card className={cn(glassCardClass, 'mb-4 animate-fade-up overflow-hidden border-0 p-0 shadow-[var(--page-shadow-lg)]')}>
          <div
            // มีรูปแบนเนอร์: แสดงเต็มสัดส่วน 16:9 (โปสเตอร์ไม่ถูกตัด) แล้วย้ายชื่อกิจกรรมไปใต้รูป ไม่ทับตัวหนังสือบนโปสเตอร์
            className={cn(
              'relative overflow-hidden',
              activity.bannerUrl ? 'aspect-[16/9] max-h-[340px] w-full' : 'h-[160px] sm:h-[200px]'
            )}
            style={{
              background: activity.bannerColor
                ? `linear-gradient(135deg, ${activity.bannerColor}, color-mix(in srgb, ${activity.bannerColor} 50%, #050914))`
                : 'linear-gradient(120deg, #0a6bcf, #06b6d4 60%, #10b981)',
            }}
          >
            {activity.bannerUrl ? (
              <>
                <Image
                  src={activity.bannerUrl}
                  alt={activity.activityName}
                  fill
                  priority
                  fetchPriority="high"
                  unoptimized={activity.bannerUrl.startsWith('data:') || activity.bannerUrl.startsWith('/api/media/')}
                  sizes="(max-width: 768px) 100vw, 672px"
                  className="animate-[scale-in_1.2s_cubic-bezier(0.16,1,0.3,1)_both]"
                  style={{ objectFit: activity.bannerAspect === 'contain' ? 'contain' : 'cover' }}
                />
                {/* เงาบาง ๆ ด้านบนให้ป้ายสถานะอ่านง่าย (ชื่อกิจกรรมอยู่ใต้รูปแล้ว) */}
                <div className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/45 to-transparent" />
              </>
            ) : (
              <>
                <div aria-hidden className="absolute inset-0 bg-dots text-white opacity-40" />
                <ScienceOrbit
                  tone="light"
                  className="absolute -right-6 -top-8 h-44 w-44 animate-float opacity-80 sm:h-52 sm:w-52"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent" />
              </>
            )}

            <div className="absolute left-3 top-3 flex flex-wrap items-center gap-1.5">
              <Badge className={cn('gap-1 border-0 px-2.5 py-1 text-xs font-bold shadow', statusBadgeTone)}>
                {statusInfo?.status === 'active' ? (
                  <PlayCircle className="h-3.5 w-3.5" />
                ) : statusInfo?.status === 'upcoming' ? (
                  <Clock className="h-3.5 w-3.5" />
                ) : (
                  <Lock className="h-3.5 w-3.5" />
                )}
                {statusLabel}
              </Badge>
              {activity.requiresUniversityLogin && (
                <Badge className="border-0 bg-black/55 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur-sm">
                  เฉพาะบัญชี ม.อ. (@psu.ac.th)
                </Badge>
              )}
            </div>

            {!activity.bannerUrl && (
              <div className="absolute inset-x-0 bottom-0 p-4 text-white">
                <h1 className="line-clamp-2 text-lg font-extrabold leading-snug drop-shadow sm:text-2xl">
                  {activity.activityName}
                </h1>
              </div>
            )}
          </div>
          {activity.bannerUrl && (
            <h1 className="px-3.5 pt-3.5 text-lg font-extrabold leading-snug text-foreground sm:px-5 sm:pt-4 sm:text-2xl">
              {activity.activityName}
            </h1>
          )}

          <CardContent className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3.5 text-xs font-semibold text-muted-foreground sm:px-5">
            {/* ห้องจัดจริงเด่นกว่า ตำแหน่งบนแผนที่เป็นข้อมูลรอง (ใช้ตรวจ GPS) */}
            {activity.venueRoom?.trim() ? (
              <span className="inline-flex w-full flex-col gap-0.5 text-foreground">
                <span className="inline-flex items-center gap-1.5 text-sm font-bold">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                  {activity.venueRoom.trim()}
                </span>
                {activity.location?.trim() && activity.location.trim() !== activity.venueRoom.trim() && (
                  <span className="pl-5 text-[11px] font-medium text-muted-foreground">
                    ตำแหน่งบนแผนที่: {activity.location.trim()}
                  </span>
                )}
              </span>
            ) : (
              activity.location?.trim() && (
                <span className="inline-flex items-center gap-1.5 text-foreground">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                  {activity.location.trim()}
                </span>
              )
            )}
            <span className="inline-flex items-center gap-1.5">
              <CalendarCheck className="h-3.5 w-3.5 text-emerald-500" />
              {formatDateTime(activity.startDateTime)}
            </span>
            {seatsLeft !== null && (
              <span className="inline-flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5 text-sky-500" />
                {activity.currentParticipants}/{activity.maxParticipants} คน
                {seatsLeft > 0 ? ` (เหลือ ${seatsLeft})` : ' (เต็ม)'}
              </span>
            )}
            {(activity.accessRules?.requirePreSignup ||
              (activity.accessRules?.allowedPrefixes?.length ?? 0) > 0 ||
              activity.accessRules?.requireRoster ||
              (activity.accessRules?.audience && activity.accessRules.audience !== 'all')) &&
              activity.accessSummary && (
                <span className="inline-flex w-full items-center gap-1.5 rounded-lg bg-primary/8 px-2.5 py-1.5 text-xs font-semibold text-primary">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  สิทธิ์ผู้เข้าร่วม: {activity.accessSummary}
                </span>
              )}
          </CardContent>
        </Card>

        {/* 2. PRIMARY ACTION CARD — อยู่บนสุดทันที (Action-First 1–2 แตะ) */}
        <Card className={cn(glassCardClass, 'mb-5 animate-fade-up border border-primary/15 shadow-md [animation-delay:120ms]')}>
          <CardContent className="space-y-4 p-4 sm:p-6">
            {/* Step Progress Strip */}
            {statusInfo?.status === 'active' && !stepDone && (
              <div className="grid grid-cols-3 gap-2 rounded-xl bg-muted/50 p-2 text-center text-xs font-bold">
                <div
                  className={cn(
                    'flex items-center justify-center gap-1.5 rounded-lg py-1.5',
                    stepAuthDone ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400' : 'bg-primary/10 text-primary'
                  )}
                >
                  {stepAuthDone ? <CheckCircle2 className="h-3.5 w-3.5" /> : <span>1.</span>}
                  เข้าสู่ระบบ
                </div>
                <div
                  className={cn(
                    'flex items-center justify-center gap-1.5 rounded-lg py-1.5',
                    stepGpsDone
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                      : stepAuthDone
                        ? 'bg-primary/10 text-primary'
                        : 'text-muted-foreground'
                  )}
                >
                  {stepGpsDone ? <CheckCircle2 className="h-3.5 w-3.5" /> : <span>2.</span>}
                  พิกัด GPS
                </div>
                <div
                  className={cn(
                    'flex items-center justify-center gap-1.5 rounded-lg py-1.5',
                    stepGpsDone ? 'bg-primary/10 text-primary' : 'text-muted-foreground'
                  )}
                >
                  <span>3.</span>
                  ยืนยัน
                </div>
              </div>
            )}

            {actionError && (
              <Alert variant="destructive" className="rounded-xl">
                <AlertDescription>{actionError}</AlertDescription>
              </Alert>
            )}

            {qrChecking || authLoading || checkingRecord ? (
              <div className="space-y-3 py-2" aria-busy="true" aria-label="กำลังตรวจสอบสิทธิ์และสถานะการลงทะเบียน">
                <BlockSkeleton className="h-12 rounded-xl" />
                <BlockSkeleton className="h-11 w-2/3 rounded-xl" />
              </div>
            ) : stepDone ? (
              /* State D: ลงทะเบียน / เช็กอินรอบปัจจุบันสำเร็จแล้ว */
              <div className="space-y-4">
                <div className="flex items-start gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4">
                  <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
                  <div className="min-w-0 flex-1">
                    <h2 className="text-base font-extrabold text-emerald-800 dark:text-emerald-300">
                      {justRegisteredMsg || 'ลงทะเบียนเข้าร่วมเรียบร้อยแล้ว'}
                    </h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      บันทึกข้อมูลของ {displayName} ({userData?.studentId || '-'}) เข้าระบบเรียบร้อยแล้ว
                    </p>
                  </div>
                </div>

                {canDoSurvey && activity.surveyConfig && user && (
                  <div>
                    <SurveyPopup
                      activityName={activity.activityName}
                      activityCode={activity.activityCode}
                      activityDocId={activity.id}
                      surveyConfig={activity.surveyConfig}
                      userId={user.uid}
                      userProfile={{
                        studentId: userData?.studentId,
                        firstName: userData?.firstName,
                        lastName: userData?.lastName,
                        department: userData?.department || userData?.institutionName,
                        email: userData?.email || user.email || '',
                      }}
                      onCompleted={() => {
                        setSurveyCompleted(true);
                        setJustRegisteredMsg('ขอบคุณที่ทำแบบประเมิน! บันทึกเรียบร้อยแล้ว');
                      }}
                    />
                  </div>
                )}

                {surveyBlockedBySessions && (
                  <Alert variant="warning" className="rounded-xl">
                    <AlertDescription>{missingSessionsMessage(sessionsMissing)}</AlertDescription>
                  </Alert>
                )}

                {surveyCompleted && (
                  <Alert variant="success" className="rounded-xl">
                    <AlertDescription>คุณทำแบบประเมินของกิจกรรมนี้เรียบร้อยแล้ว ขอบคุณครับ</AlertDescription>
                  </Alert>
                )}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <Button asChild className="h-11 rounded-xl font-bold">
                    <Link href="/my-history">
                      <History className="h-4 w-4" />
                      ดูประวัติและเอกสารของฉัน
                    </Link>
                  </Button>
                  <Button asChild variant="outline" className="h-11 rounded-xl font-bold">
                    <Link href="/">ดูกิจกรรมอื่น</Link>
                  </Button>
                </div>
              </div>
            ) : !user ? (
              /* State A: ยังไม่ได้เข้าสู่ระบบ (แสดงทันทีด้านบนสุด!) */
              <div className="space-y-3">
                <div>
                  <h2 className="font-display text-base font-bold">
                    {statusInfo?.status === 'active'
                      ? 'เข้าสู่ระบบเพื่อลงทะเบียน'
                      : 'เข้าสู่ระบบเพื่อตรวจสอบสิทธิ์ / ทำแบบประเมิน'}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {getLoginProvidersHint(siteLoginProviders, {
                      universityOnly: Boolean(activity.requiresUniversityLogin),
                    })}
                  </p>
                </div>
                <AuthProviderButtons
                  providers={siteLoginProviders}
                  busyProvider={loginBusy}
                  universityOnly={Boolean(activity.requiresUniversityLogin)}
                  onMicrosoft={(opts) => handleLogin('microsoft', opts)}
                  onGoogle={(opts) => handleLogin('google', opts)}
                />
              </div>
            ) : isUniversityOnlyBlocked ? (
              /* State B: ใช้บัญชีนอก ม.อ. กับกิจกรรมเฉพาะ ม.อ. */
              <div className="space-y-3">
                <Alert variant="destructive" className="rounded-xl">
                  <AlertTitle>ต้องใช้บัญชีมหาวิทยาลัย (@psu.ac.th)</AlertTitle>
                  <AlertDescription>
                    บัญชีปัจจุบัน ({user.email}) ไม่ใช่บัญชี @psu.ac.th กรุณาสลับไปใช้บัญชี PSU Microsoft
                  </AlertDescription>
                </Alert>
                <Button variant="outline" className="w-full rounded-xl font-bold" onClick={logout}>
                  <LogOut className="h-4 w-4" />
                  ออกจากระบบเพื่อสลับบัญชี
                </Button>
              </div>
            ) : isAccessBlocked && eligibility ? (
              /* State B2: ไม่ตรงเงื่อนไขสิทธิ์กิจกรรม (เช่น ยังไม่ได้สมัครล่วงหน้า / ชั้นปีไม่ตรง) */
              <div className="space-y-3">
                <Alert variant="warning" className="rounded-xl">
                  <AlertTitle>ยังไม่มีสิทธิ์ลงทะเบียนกิจกรรมนี้</AlertTitle>
                  <AlertDescription>
                    {eligibility.reason || 'บัญชีของคุณไม่ตรงตามเงื่อนไขสิทธิ์ของกิจกรรมนี้'}
                  </AlertDescription>
                </Alert>
                {eligibility.openSignupForms && eligibility.openSignupForms.length > 0 && (
                  <div className="space-y-2">
                    {eligibility.openSignupForms.map((f) => (
                      <Button key={f.id} asChild size="lg" className="h-11 w-full rounded-xl font-bold">
                        <Link href={`/signup/${encodeURIComponent(f.slug)}`}>
                          ไปสมัครเข้าร่วมงานก่อน · {f.title}
                        </Link>
                      </Button>
                    ))}
                  </div>
                )}
                <Button variant="outline" className="w-full rounded-xl font-bold" onClick={logout}>
                  <LogOut className="h-4 w-4" />
                  สลับบัญชี ({user.email})
                </Button>
              </div>
            ) : needsProfileSetup ? (
              /* State C: โปรไฟล์ยังไม่ครบ */
              <div className="space-y-3">
                <Alert variant="warning" className="rounded-xl">
                  <AlertTitle>กรุณากรอกข้อมูลโปรไฟล์ให้ครบก่อนลงทะเบียน</AlertTitle>
                  <AlertDescription>
                    กรอกเพียงครั้งเดียว ระบบจะจำข้อมูลไว้ใช้ลงทะเบียนกิจกรรมถัดไปอัตโนมัติใน 1 แตะ
                  </AlertDescription>
                </Alert>
                <Button
                  size="lg"
                  className="h-12 w-full rounded-xl font-bold"
                  onClick={() => setShowProfileDialog(true)}
                >
                  <Pencil className="h-4 w-4" />
                  กรอกข้อมูลโปรไฟล์
                </Button>
              </div>
            ) : statusInfo?.status !== 'active' ? (
              /* กิจกรรมยังไม่เปิด / เต็ม / ปิดแล้ว — แต่ถ้าเปิดแบบประเมินให้ทำได้เลย */
              <div className="space-y-4">
                <Alert
                  variant={statusInfo?.status === 'upcoming' ? 'info' : 'warning'}
                  className="rounded-xl"
                >
                  <AlertTitle>{statusLabel}</AlertTitle>
                  <AlertDescription>
                    {statusInfo?.message}
                    {activity.dynamicQREnabled && (statusInfo?.status === 'upcoming' || statusInfo?.status === 'inactive')
                      ? ' — เมื่อถึงเวลาเปิด ให้สแกน QR จากจอที่จุดลงทะเบียนหน้างาน'
                      : ''}
                  </AlertDescription>
                </Alert>
                {surveyBlockedBySessions && (
                  <Alert variant="warning" className="rounded-xl">
                    <AlertDescription>{missingSessionsMessage(sessionsMissing)}</AlertDescription>
                  </Alert>
                )}
                {canDoSurvey && activity.surveyConfig && (
                  <SurveyPopup
                    activityName={activity.activityName}
                    activityCode={activity.activityCode}
                    activityDocId={activity.id}
                    surveyConfig={activity.surveyConfig}
                    userId={user.uid}
                    userProfile={{
                      studentId: userData?.studentId,
                      firstName: userData?.firstName,
                      lastName: userData?.lastName,
                      department: userData?.department || userData?.institutionName,
                      email: userData?.email || user.email || '',
                    }}
                    onCompleted={() => {
                      setSurveyCompleted(true);
                      setJustRegisteredMsg('ขอบคุณที่ทำแบบประเมิน! บันทึกเรียบร้อยแล้ว');
                    }}
                  />
                )}
              </div>
            ) : (
              /* State E: พร้อมลงทะเบียน 1-Tap Check-In! */
              <div className="space-y-4">
                {/* 1) Profile Summary Strip (กระชับ 1 กล่อง แทนฟอร์ม 8 ช่องซ้ำซ้อน) */}
                <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/35 p-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-extrabold text-foreground">{displayName}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {userData?.studentId || '-'} ·{' '}
                      {userData?.userType === 'external'
                        ? userData?.institutionName || 'บุคคลภายนอก'
                        : [userData?.faculty, userData?.department]
                            .filter((v): v is string => Boolean(v && v !== 'ไม่ระบุ'))
                            .join(' / ') || 'ม.อ.'}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="shrink-0 rounded-lg text-xs font-bold"
                    onClick={() => setShowProfileDialog(true)}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    แก้ไข
                  </Button>
                </div>

                {/* 2) GPS Verification Strip (ตรวจครั้งเดียว + เปิดแผนที่เฉพาะเมื่อกดหรืออยู่นอกรัศมี) */}
                {needsGps && (
                  <div
                    className={cn(
                      'rounded-xl border p-3',
                      geoLoading
                        ? 'border-sky-500/30 bg-sky-500/5'
                        : inRadius
                          ? 'border-emerald-500/30 bg-emerald-500/10'
                          : 'border-amber-500/40 bg-amber-500/10'
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        {geoLoading ? (
                          <Spinner size="sm" />
                        ) : inRadius ? (
                          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                        ) : (
                          <Crosshair className="h-5 w-5 shrink-0 text-amber-600" />
                        )}
                        <div>
                          <p className="text-sm font-bold">
                            {geoLoading
                              ? geoProgress?.source === 'network'
                                ? 'GPS ไม่ตอบ — กำลังใช้ตำแหน่งจากเครือข่ายแทน...'
                                : geoProgress?.bestAcc != null
                                  ? `กำลังเก็บพิกัด... ความแม่นยำ ±${geoProgress.bestAcc} ม. (${geoProgress.samples} ค่า)`
                                  : 'กำลังค้นหาสัญญาณ GPS...'
                              : geoError
                                ? 'ยังไม่ได้รับพิกัด GPS'
                                : inRadius
                                  ? 'อยู่ในพื้นที่กิจกรรม — พร้อมลงทะเบียน'
                                  : 'อยู่นอกพื้นที่ที่กำหนด'}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {geoError
                              ? geoError
                              : typeof distanceM === 'number'
                                ? `ห่างจากจุดเช็กอินประมาณ ${distanceM} ม. (รัศมี ${actRadius} ม.${userPos?.accuracy ? ` · แม่นยำ ±${Math.round(userPos.accuracy)} ม.` : ''})`
                                : `ต้องอยู่ในรัศมี ${actRadius} เมตร`}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={geoLoading}
                          onClick={() => void triggerGeoCheck()}
                          className="h-8 rounded-lg px-2.5 text-xs font-bold"
                        >
                          <RefreshCw className={cn('h-3.5 w-3.5', geoLoading && 'animate-spin')} />
                          ตรวจใหม่
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setShowMap((v) => !v)}
                          className="h-8 rounded-lg px-2.5 text-xs font-bold"
                        >
                          <MapIcon className="h-3.5 w-3.5" />
                          {showMap ? 'ซ่อนแผนที่' : 'ดูแผนที่'}
                        </Button>
                      </div>
                    </div>

                    {canQrFallback && (
                      <label className="mt-3 flex cursor-pointer items-start gap-2.5 rounded-lg border border-sky-500/30 bg-sky-500/5 p-2.5 text-xs">
                        <input
                          type="checkbox"
                          className="mt-0.5 h-4 w-4 accent-sky-600"
                          checked={useQrFallback}
                          onChange={(e) => setUseQrFallback(e.target.checked)}
                        />
                        <span>
                          <b className="block text-sm">ใช้ QR หน้างานยืนยันแทน GPS</b>
                          คุณสแกน QR ที่จุดลงทะเบียนมาแล้ว — ระบบจะใช้ QR นั้นยืนยันว่าอยู่ที่งาน (บันทึกไว้ให้เจ้าหน้าที่ตรวจสอบ)
                        </span>
                      </label>
                    )}

                    {showMap && (
                      <div className="mt-3">
                        <GeofenceMap
                          center={{ lat: actLat, lng: actLng }}
                          radius={actRadius}
                          userPos={userPos}
                          inRadius={inRadius}
                          onUseCurrentLocation={() => void triggerGeoCheck()}
                          title={activity.activityName}
                          height={280}
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* 3) 1-Tap Submit CTA */}
                <Button
                  type="button"
                  size="lg"
                  disabled={submitting || (needsGps && (!gpsSatisfied || geoLoading))}
                  onClick={handleSubmitRegistration}
                  className="h-13 w-full rounded-xl bg-[#0071e3] text-base font-extrabold text-white shadow-[0_6px_20px_rgba(0,113,227,0.32)] transition-all hover:bg-[#0063c7] disabled:opacity-50"
                >
                  {submitting ? (
                    <>
                      <Spinner size="sm" className="text-white" />
                      กำลังบันทึกการลงทะเบียน...
                    </>
                  ) : statusInfo?.activeSession ? (
                    `ยืนยันเช็กอินรอบ: ${statusInfo.activeSession.name}`
                  ) : (
                    'ยืนยันลงทะเบียนเข้าร่วมกิจกรรม'
                  )}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {/* 3. Multi-session timeline (ถ้ามีหลายรอบ) */}
        {Array.isArray(activity.sessions) && activity.sessions.length > 0 && (
          <Card className={cn(glassCardClass, 'mb-4 border-0 shadow-sm')}>
            <CardContent className="space-y-2.5 p-4 sm:p-5">
              <div className="flex items-center gap-2 text-sm font-extrabold">
                <LayoutList className="h-4 w-4 text-primary" />
                รอบกิจกรรมย่อย ({activity.sessions.length} รอบ)
              </div>
              <div className="space-y-2">
                {activity.sessions.map((s: any, idx: number) => {
                  const done = checkedInSessions.includes(s.id);
                  return (
                    <div
                      key={s.id || idx}
                      className={cn(
                        'flex items-center justify-between gap-3 rounded-xl border p-3 text-sm',
                        done ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-border bg-background/60'
                      )}
                    >
                      <div className="min-w-0">
                        <p className="font-bold">{s.name || `รอบที่ ${idx + 1}`}</p>
                        <p className="text-xs text-muted-foreground">
                          {formatDateRange(s.startDateTime, s.endDateTime)}
                        </p>
                      </div>
                      <Badge variant={done ? 'success' : 'secondary'} className="shrink-0">
                        {done ? 'เช็กอินแล้ว' : 'ยังไม่เช็กอิน'}
                      </Badge>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        )}

        {/* 4. รายละเอียดกิจกรรม (อยู่ด้านล่าง Action Card เพื่อไม่ขวางการเช็กอิน) */}
        <Card className={cn(glassCardClass, 'border-0 shadow-sm')}>
          <CardContent className="p-4 sm:p-5">
            <button
              type="button"
              onClick={() => setShowFullDetails((v) => !v)}
              className="flex w-full items-center justify-between gap-2 text-left"
            >
              <span className="flex items-center gap-2 text-sm font-extrabold">
                <FileText className="h-4 w-4 text-primary" />
                รายละเอียดและกำหนดการกิจกรรม
              </span>
              {showFullDetails ? (
                <ChevronUp className="h-4 w-4 text-muted-foreground" />
              ) : (
                <ChevronDown className="h-4 w-4 text-muted-foreground" />
              )}
            </button>

            <div className={cn('mt-3 space-y-3', !showFullDetails && 'hidden sm:block')}>
              <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
                <div className="flex items-center gap-2 rounded-lg bg-muted/40 p-2.5">
                  <CalendarCheck className="h-4 w-4 shrink-0 text-emerald-500" />
                  <div>
                    <p className="text-muted-foreground">เริ่มกิจกรรม</p>
                    <p className="font-bold text-foreground">{formatDateTime(activity.startDateTime)}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 rounded-lg bg-muted/40 p-2.5">
                  <CalendarX className="h-4 w-4 shrink-0 text-rose-500" />
                  <div>
                    <p className="text-muted-foreground">สิ้นสุดกิจกรรม</p>
                    <p className="font-bold text-foreground">{formatDateTime(activity.endDateTime)}</p>
                  </div>
                </div>
              </div>

              {needsGps && (
                <div className="flex items-start gap-1.5 text-xs text-muted-foreground">
                  <Radar className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    จุดตรวจ GPS: {activity.location || 'ตามพิกัดที่กำหนด'} (รัศมี {actRadius} เมตร)
                    {activity.venueRoom?.trim() ? ` · ห้อง / จุดจัดกิจกรรม: ${activity.venueRoom.trim()}` : ''}
                  </span>
                </div>
              )}

              {activity.description ? (
                <div
                  className="prose prose-sm max-w-none border-t border-border pt-3 text-sm leading-relaxed text-muted-foreground dark:prose-invert [&_a]:text-primary [&_a]:underline [&_img]:max-w-full [&_img]:rounded-xl [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:mb-2 [&_ul]:list-disc [&_ul]:pl-5"
                  dangerouslySetInnerHTML={{ __html: descriptionHtml }}
                />
              ) : (
                <p className="border-t border-border pt-3 text-xs text-muted-foreground">
                  ไม่มีคำอธิบายเพิ่มเติม
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      </main>

      <ProfileEditDialog
        open={showProfileDialog}
        onClose={() => {
          if (needsProfileSetup) return;
          setShowProfileDialog(false);
        }}
        user={user}
        userData={userData}
        onSave={handleSaveProfile}
        isFirstTimeSetup={needsProfileSetup}
      />

      <Footer />
    </div>
  );
}
