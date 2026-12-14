// components/admin/DepartmentDashboard.tsx
'use client';

import React, { useEffect, useState } from 'react';
import {
  CalendarDays,
  TrendingUp,
  Users,
  Activity,
  BarChart3,
  Clock,
  ArrowUpRight,
  Plus,
  PieChart,
  RefreshCw,
} from 'lucide-react';
import {
  collection,
  getCountFromServer,
} from 'firebase/firestore';
import { adminFetchJson } from '@/lib/adminApiClient';

import { AdminProfile, DEPARTMENT_LABELS, type AdminDepartment } from '../../types/admin';
import {
  getActivitiesByDepartment,
  subscribeActivities,
  type Activity as ActivityType,
} from '../../lib/adminFirebase';
import { adminDb as db } from '../../lib/firebaseAdminClient';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import CountUp from '@/components/graphics/CountUp';
import EmptyIllustration from '@/components/graphics/EmptyIllustration';
import { cn } from '@/lib/utils';
import type { IconMotion } from '@/components/icons/MotionIcon';
import { ClipboardList, QrCode } from 'lucide-react';

const QUICK_ACTIONS: {
  id: string;
  label: string;
  hint: string;
  target: string;
  icon: React.ElementType;
  motion: IconMotion;
}[] = [
  { id: 'create', label: 'จัดการกิจกรรม', hint: 'สร้าง / แก้ไข / เปิดปิดรับ', target: 'activities', icon: Plus, motion: 'spin' },
  { id: 'attend', label: 'ตรวจรายชื่อ', hint: 'ผู้ลงทะเบียนทุกกิจกรรม', target: 'activity-list', icon: ClipboardList, motion: 'wiggle' },
  { id: 'qr', label: 'ลิงก์ย่อ & QR', hint: 'Dynamic QR หน้างาน', target: 'short-links', icon: QrCode, motion: 'pulse' },
  { id: 'links', label: 'ผลแบบประเมิน', hint: 'สรุปความพึงพอใจ', target: 'survey-results', icon: BarChart3, motion: 'rise' },
];

interface DepartmentDashboardProps {
  currentAdmin: AdminProfile;
  onNavigate?: (section: string) => void;
}

interface DashboardData {
  totalActivities: number;
  activeActivities: number;
  totalUsers: number;
  todayRegistrations: number;
  totalParticipants: number;
  recentActivities: ActivityType[];
  topActivities: (ActivityType & { participantCount: number })[];
}

/** cache ในหน่วยความจำ — กลับมาที่แดชบอร์ดภายใน 60 วินาทีไม่ต้อง query ซ้ำ */
const CACHE_TTL_MS = 60_000;
const dashboardCache = new Map<string, { at: number; data: DashboardData }>();

/**
 * ใช้ getCountFromServer() + ฟิลด์ currentParticipants บนกิจกรรม
 * แทนการดาวน์โหลด activityRecords และ universityUsers ทั้งฐานข้อมูล
 */
/** ตัวเลขที่นับจากฝั่งเซิร์ฟเวอร์ (Neon DB สำหรับยอดลงทะเบียน + Firebase สำหรับจำนวนผู้ใช้) */
const getDashboardCounts = async (department: AdminDepartment) => {
  const [usersCountSnap, dashRes] = await Promise.all([
    getCountFromServer(collection(db, 'universityUsers')).catch(() => null),
    adminFetchJson<{ summary?: { todayRecords?: number } }>(
      `/api/admin/dashboard?department=${encodeURIComponent(department)}`
    ).catch(() => null),
  ]);
  return {
    totalUsers: usersCountSnap?.data().count ?? 0,
    todayRegistrations: Number(dashRes?.summary?.todayRecords ?? 0),
  };
};

/** คำขอที่กำลังรอผล — เปิดหน้า/สลับแท็บซ้อนกันใช้ผลเดียวกัน ไม่ยิงซ้ำ */
const dashboardInflight = new Map<string, Promise<DashboardData>>();

const getDepartmentDashboardData = (department: AdminDepartment): Promise<DashboardData> => {
  const pending = dashboardInflight.get(department);
  if (pending) return pending;
  const p = Promise.all([getActivitiesByDepartment(department), getDashboardCounts(department)])
    .then(([activities, counts]) => ({ ...counts, ...summarizeActivities(activities) }))
    .finally(() => dashboardInflight.delete(department));
  dashboardInflight.set(department, p);
  return p;
};

/** สรุปตัวเลขที่คำนวณจากรายการกิจกรรม (ใช้ทั้งตอนโหลดครั้งแรกและตอนได้ข้อมูลสด) */
const summarizeActivities = (activities: ActivityType[]) => {
  const totalActivities = activities.length;
  const activeActivities = activities.filter((a) => a.isActive).length;
  const totalParticipants = activities.reduce((sum, a) => sum + Number(a.currentParticipants || 0), 0);

  const createdTime = (a: ActivityType) =>
    a.createdAt?.getTime() ?? a.startDateTime?.getTime() ?? a.endDateTime?.getTime() ?? 0;

  const recentActivities = [...activities]
    .sort((a, b) => createdTime(b) - createdTime(a))
    .slice(0, 5);

  const topActivities = activities
    .map((a) => ({ ...a, participantCount: Number(a.currentParticipants || 0) }))
    .sort((a, b) => b.participantCount - a.participantCount)
    .slice(0, 5);

  return {
    totalActivities,
    activeActivities,
    totalParticipants,
    recentActivities,
    topActivities,
  };
};

/** การ์ดตัวเลข — ไอคอนเล็กสีธีม ไม่มีกล่องพื้นหลัง */
function KPICard({
  title,
  value,
  icon: Icon,
  index,
  hint,
  motion = 'pop',
  onClick,
}: {
  title: string;
  value: number;
  icon: React.ElementType;
  index: number;
  hint?: string;
  motion?: IconMotion;
  onClick?: () => void;
}) {
  const Comp = onClick ? 'button' : 'div';
  return (
    <Comp
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      style={{ '--i': index } as React.CSSProperties}
      className={cn(
        'motion-trigger group flex h-full w-full flex-col rounded-2xl border border-border bg-card p-4 text-left shadow-sm transition-colors sm:p-5',
        onClick && 'cursor-pointer hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2 text-xs font-semibold text-muted-foreground sm:text-sm">
          <Icon className={cn('mi h-4 w-4 shrink-0 text-primary', `mi-${motion}`)} />
          <span className="truncate">{title}</span>
        </span>
        {onClick && (
          <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
        )}
      </div>
      <p className="mt-2 text-3xl font-extrabold tabular-nums tracking-tight text-foreground sm:text-[2rem]">
        <CountUp value={value} />
      </p>
      {hint && <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{hint}</p>}
    </Comp>
  );
}

/** โดนัทสัดส่วนกิจกรรมเปิด/ปิด — SVG ล้วน วาดเข้าด้วยแอนิเมชัน */
function StatusDonut({ active, total }: { active: number; total: number }) {
  const inactive = Math.max(0, total - active);
  const pct = total > 0 ? active / total : 0;
  const R = 52;
  const C = 2 * Math.PI * R;
  return (
    <div className="flex flex-col items-center gap-5">
      <div className="relative h-36 w-36 shrink-0">
        <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90" aria-hidden>
          <circle cx="70" cy="70" r={R} fill="none" stroke="hsl(var(--muted))" strokeWidth="16" />
          <circle
            cx="70"
            cy="70"
            r={R}
            fill="none"
            stroke="hsl(var(--primary))"
            strokeWidth="16"
            strokeLinecap="round"
            strokeDasharray={C}
            style={{ '--draw-length': C, '--draw-to': C * (1 - pct) } as React.CSSProperties}
            strokeDashoffset={C * (1 - pct)}
            className="animate-draw"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-3xl font-extrabold tabular-nums text-foreground">
            <CountUp value={Math.round(pct * 100)} />%
          </span>
          <span className="text-xs font-semibold text-muted-foreground">เปิดรับอยู่</span>
        </div>
      </div>
      <ul className="w-full max-w-[240px] space-y-2 text-sm">
        <li className="flex items-center justify-between gap-3 border-b border-border pb-2">
          <span className="flex items-center gap-2 font-semibold text-foreground">
            <span className="h-2.5 w-2.5 rounded-full bg-primary" />
            เปิดรับ
          </span>
          <span className="font-extrabold tabular-nums">{active.toLocaleString()}</span>
        </li>
        <li className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 font-semibold text-muted-foreground">
            <span className="h-2.5 w-2.5 rounded-full bg-muted-foreground/40" />
            ปิดแล้ว
          </span>
          <span className="font-extrabold tabular-nums">{inactive.toLocaleString()}</span>
        </li>
      </ul>
    </div>
  );
}

const relativeTime = new Intl.RelativeTimeFormat('th', { numeric: 'auto' });
const formatRelative = (d?: Date) => {
  if (!d) return 'ไม่ระบุ';
  const diffDays = Math.round((d.getTime() - Date.now()) / 86_400_000);
  if (Math.abs(diffDays) < 30) return relativeTime.format(diffDays, 'day');
  return d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });
};

export const DepartmentDashboard: React.FC<DepartmentDashboardProps> = ({
  currentAdmin,
  onNavigate,
}) => {
  const cached = dashboardCache.get(currentAdmin.department);
  const [data, setData] = useState<DashboardData | null>(cached?.data ?? null);
  const [loading, setLoading] = useState(!cached);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const hit = dashboardCache.get(currentAdmin.department);
    if (reloadKey === 0 && hit && Date.now() - hit.at < CACHE_TTL_MS) {
      setData(hit.data);
      setLoading(false);
      return;
    }
    (async () => {
      try {
        if (!hit) setLoading(true);
        else setRefreshing(true);
        setError(null);
        const result = await getDepartmentDashboardData(currentAdmin.department);
        dashboardCache.set(currentAdmin.department, { at: Date.now(), data: result });
        if (!cancelled) setData(result);
      } catch (e: any) {
        if (!cancelled) setError(e?.message || 'ไม่สามารถดึงข้อมูลแดชบอร์ดได้');
      } finally {
        if (!cancelled) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [currentAdmin.department, reloadKey]);

  // ── ข้อมูลสด ──
  // กิจกรรม: ฟัง Firestore แบบเรียลไทม์ (เปิด/ปิดรับ, จำนวนผู้เข้าร่วม อัปเดตทันที)
  // ลงทะเบียนวันนี้: นับใหม่ทันทีที่จำนวนผู้เข้าร่วมของกิจกรรมเปลี่ยน (มีคนลงทะเบียน) + ตอนขึ้นวันใหม่
  // ผู้ใช้ทั้งหมด: นับใหม่ทุก 60 วินาทีขณะแท็บเปิดอยู่
  useEffect(() => {
    const dept = currentAdmin.department;
    let disposed = false;
    let lastParticipants: number | null = null;
    let countTimer: number | null = null;
    const tick = async () => {
      if (disposed || document.visibilityState !== 'visible') return;
      const c = await getDashboardCounts(dept);
      if (!disposed) setData((prev) => (prev ? { ...prev, ...c } : prev));
    };
    // รวมการลงทะเบียนที่เข้ามาติด ๆ กันให้นับใหม่ครั้งเดียว
    const tickSoon = () => {
      if (countTimer !== null) return;
      countTimer = window.setTimeout(() => {
        countTimer = null;
        void tick();
      }, 800);
    };
    const unsub = subscribeActivities(dept, (list) => {
      const s = summarizeActivities(list);
      setData((prev) => (prev ? { ...prev, ...s } : prev));
      const hit = dashboardCache.get(dept);
      if (hit) dashboardCache.set(dept, { at: hit.at, data: { ...hit.data, ...s } });
      if (lastParticipants !== null && s.totalParticipants !== lastParticipants) tickSoon();
      lastParticipants = s.totalParticipants;
    });
    const id = window.setInterval(() => void tick(), 60_000);
    const midnight = new Date();
    midnight.setHours(24, 0, 1, 0);
    const dayId = window.setTimeout(() => void tick(), midnight.getTime() - Date.now());
    return () => {
      disposed = true;
      unsub();
      window.clearInterval(id);
      window.clearTimeout(dayId);
      if (countTimer !== null) window.clearTimeout(countTimer);
    };
  }, [currentAdmin.department]);

  if (loading || !data) {
    if (error) {
      return (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      );
    }
    return (
      <div className="space-y-6">
        <Skeleton className="h-20 w-full rounded-2xl" />
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {[...Array(4)].map((_, i) => (
            <Skeleton key={i} className="h-28 rounded-2xl" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Skeleton className="h-80 rounded-3xl" />
          <Skeleton className="h-80 rounded-3xl lg:col-span-2" />
        </div>
      </div>
    );
  }

  const deptLabel = DEPARTMENT_LABELS[currentAdmin.department] ?? currentAdmin.department;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'สวัสดีตอนเช้า' : hour < 17 ? 'สวัสดีตอนบ่าย' : 'สวัสดีตอนเย็น';

  return (
    <div className="w-full min-w-0 max-w-full space-y-5 overflow-x-clip pb-10 sm:space-y-6">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {/* หัวหน้า: ทักทาย + งานหลักที่ทำบ่อย (สีตามธีม ไม่มีพื้นหลังภาพ) */}
      <header className="flex min-w-0 animate-fade-up flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">
            {greeting},{' '}
            <span className="font-semibold text-foreground">{currentAdmin.firstName || currentAdmin.displayName}</span>
          </p>
          <h1 className="mt-0.5 break-words text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
            แดชบอร์ด <span className="text-primary">{deptLabel}</span>
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" onClick={() => onNavigate?.('activities')} className="rounded-xl font-bold">
            <Plus className="h-4 w-4" />
            จัดการกิจกรรม
          </Button>
          <Button type="button" variant="outline" onClick={() => onNavigate?.('activity-list')} className="rounded-xl font-semibold">
            <ClipboardList className="h-4 w-4" />
            ดูผู้ลงทะเบียน
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="รีเฟรชข้อมูล"
            title="รีเฟรชข้อมูล"
            disabled={refreshing}
            onClick={() => setReloadKey((k) => k + 1)}
            className="rounded-xl text-muted-foreground"
          >
            <RefreshCw className={cn('h-4 w-4', refreshing && 'animate-spin')} />
          </Button>
        </div>
      </header>

      {/* ตัวเลขหลัก — เรียงจากสิ่งที่ดูบ่อยที่สุด */}
      <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KPICard
          index={0}
          title="ลงทะเบียนวันนี้"
          value={data.todayRegistrations}
          icon={TrendingUp}
          motion="nudge"
          hint={`รวมผู้เข้าร่วมทุกกิจกรรม ${data.totalParticipants.toLocaleString('th-TH')} คน`}
          onClick={onNavigate ? () => onNavigate('activity-list') : undefined}
        />
        <KPICard
          index={1}
          title="เปิดรับอยู่"
          value={data.activeActivities}
          icon={Activity}
          motion="pulse"
          hint={`จากทั้งหมด ${data.totalActivities.toLocaleString('th-TH')} กิจกรรม`}
          onClick={onNavigate ? () => onNavigate('activities') : undefined}
        />
        <KPICard
          index={2}
          title="กิจกรรมทั้งหมด"
          value={data.totalActivities}
          icon={CalendarDays}
          motion="flip"
          onClick={onNavigate ? () => onNavigate('activities') : undefined}
        />
        <KPICard
          index={3}
          title="ผู้ใช้ในระบบ"
          value={data.totalUsers}
          icon={Users}
          motion="rise"
          onClick={onNavigate ? () => onNavigate('users') : undefined}
        />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* ซ้าย: งานที่ดูบ่อย — กิจกรรมล่าสุด + อันดับผู้เข้าร่วม */}
        <div className="min-w-0 space-y-5 lg:col-span-2">
          <Card className="reveal overflow-hidden rounded-2xl">
            <CardHeader className="flex-row items-center justify-between space-y-0 border-b border-border px-5 py-3.5">
              <CardTitle className="flex items-center gap-2 text-base font-bold text-foreground">
                <Clock className="h-4 w-4 text-primary" />
                กิจกรรมล่าสุด
              </CardTitle>
              {onNavigate && (
                <Button variant="ghost" size="sm" onClick={() => onNavigate('activities')} className="h-8 text-xs text-primary">
                  ดูทั้งหมด
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Button>
              )}
            </CardHeader>
            <CardContent className="p-0">
              {data.recentActivities.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-10 text-muted-foreground">
                  <EmptyIllustration kind="inbox" className="h-24 w-36 text-foreground" />
                  <p className="mt-2 text-sm">ยังไม่มีกิจกรรมล่าสุด</p>
                </div>
              ) : (
                <ul className="stagger divide-y divide-border">
                  {data.recentActivities.map((a, i) => (
                    <li key={a.id} style={{ '--i': i } as React.CSSProperties}>
                      <button
                        type="button"
                        onClick={onNavigate ? () => onNavigate('activities') : undefined}
                        className="flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-muted/50"
                      >
                        <span
                          className={cn('h-2 w-2 shrink-0 rounded-full', a.isActive ? 'bg-emerald-500' : 'bg-muted-foreground/40')}
                          aria-hidden
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-foreground">{a.activityName}</span>
                          <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                            <Users className="h-3.5 w-3.5" /> {a.currentParticipants ?? 0} คน
                            <span aria-hidden>·</span>
                            {formatRelative(a.createdAt)}
                          </span>
                        </span>
                        <Badge variant={a.isActive ? 'success' : 'secondary'} className="shrink-0 rounded-full text-[11px]">
                          {a.isActive ? 'เปิดรับ' : 'ปิดแล้ว'}
                        </Badge>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card className="reveal overflow-hidden rounded-2xl">
            <CardHeader className="border-b border-border px-5 py-3.5">
              <CardTitle className="flex items-center gap-2 text-base font-bold text-foreground">
                <BarChart3 className="h-4 w-4 text-primary" />
                ผู้เข้าร่วมสูงสุด
              </CardTitle>
            </CardHeader>
            <CardContent className="p-5">
              {data.topActivities.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">ยังไม่มีข้อมูลผู้เข้าร่วม</p>
              ) : (
                <ol className="space-y-3.5">
                  {data.topActivities.map((a, i) => {
                    const maxParticipants = data.topActivities[0].participantCount || 1;
                    const percent = Math.min(100, Math.round((a.participantCount / maxParticipants) * 100));
                    return (
                      <li key={a.id} className="flex items-center gap-3">
                        <span
                          className={cn(
                            'w-5 shrink-0 text-center text-sm font-extrabold tabular-nums',
                            i === 0 ? 'text-primary' : 'text-muted-foreground'
                          )}
                        >
                          {i + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="mb-1 flex items-center justify-between gap-2">
                            <p className="truncate text-sm font-semibold text-foreground">{a.activityName}</p>
                            <p className="shrink-0 text-sm font-bold tabular-nums text-foreground">
                              <CountUp value={a.participantCount} />{' '}
                              <span className="text-xs font-medium text-muted-foreground">คน</span>
                            </p>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                            <div
                              className={cn('h-full origin-left animate-grow-x rounded-full', i === 0 ? 'bg-primary' : 'bg-primary/45')}
                              style={{ width: `${percent}%`, animationDelay: `${150 + i * 90}ms` }}
                            />
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>

        {/* ขวา: ทางลัด + สัดส่วนสถานะ */}
        <div className="min-w-0 space-y-5">
          {onNavigate && (
            <Card className="reveal overflow-hidden rounded-2xl">
              <CardHeader className="border-b border-border px-5 py-3.5">
                <CardTitle className="flex items-center justify-between text-base font-bold text-foreground">
                  ทางลัด
                  <span className="hidden text-[11px] font-medium text-muted-foreground lg:inline">
                    <kbd className="rounded border border-border px-1 font-sans text-[10px] font-semibold">Ctrl K</kbd> ค้นหาเมนู
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className="p-1.5">
                <div className="grid grid-cols-2 gap-1 lg:grid-cols-1">
                  {QUICK_ACTIONS.map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => onNavigate(q.target)}
                      className="motion-trigger group flex min-w-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-muted/60"
                    >
                      <q.icon className={cn('mi h-4 w-4 shrink-0 text-primary', `mi-${q.motion}`)} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-foreground">{q.label}</span>
                        <span className="hidden truncate text-xs text-muted-foreground sm:block">{q.hint}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          <Card className="reveal overflow-hidden rounded-2xl">
            <CardHeader className="border-b border-border px-5 py-3.5">
              <CardTitle className="flex items-center gap-2 text-base font-bold text-foreground">
                <PieChart className="h-4 w-4 text-primary" />
                สถานะกิจกรรม
              </CardTitle>
            </CardHeader>
            <CardContent className="p-5">
              {data.totalActivities === 0 ? (
                <div className="py-4 text-center text-muted-foreground">
                  <EmptyIllustration kind="calendar" className="mx-auto h-24 w-36 text-foreground" />
                  <p className="mt-2 text-sm">ยังไม่มีกิจกรรม</p>
                </div>
              ) : (
                <StatusDonut active={data.activeActivities} total={data.totalActivities} />
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
};

export default DepartmentDashboard;
