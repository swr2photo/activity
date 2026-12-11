// components/ActivitiesExplorer.tsx
"use client";

import React, { useDeferredValue, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import type { ActivityListItem } from "@/lib/activitiesList";
import DeferredNavbar from "@/components/DeferredNavbar";
import Footer from "@/components/Footer";
import ActivityCard from "@/components/ActivityCard";
import { BrandLogo } from "@/components/BrandMark";
import HeroCover from "@/components/HeroCover";
import AuroraBackground from "@/components/graphics/AuroraBackground";
import ScienceOrbit from "@/components/graphics/ScienceOrbit";
import EmptyIllustration from "@/components/graphics/EmptyIllustration";
import SccMascot from "@/components/graphics/SccMascot";
import { pokeActivityChanges, subscribeActivityChanges, type LiveStatus } from "@/lib/liveActivities";
import { useRealtimeSignal } from "@/lib/useRealtimeSignal";
import { resolveHeroCover, type ResolvedHeroCover } from "@/lib/heroCover";
import {
  RefreshCw,
  Search,
  Filter,
  X,
} from "lucide-react";
import { glassCardLargeClass } from "@/lib/uiTheme";
import { getDepartmentLabel } from "@/types/admin";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import {
  isRefreshCacheFresh,
  readRefreshCache,
  RefreshCacheKey,
  RefreshCacheTtl,
  writeRefreshCache,
} from "@/lib/refreshCache";
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
  getPaginationItems,
} from "@/components/ui/pagination";

// ค่าปกเริ่มต้นกรณีไม่ได้ส่งมาจาก Server Component
const FALLBACK_HERO_COVER: ResolvedHeroCover = resolveHeroCover(null, {
  videoUrl: process.env.NEXT_PUBLIC_HERO_VIDEO_URL || "",
  posterUrl: process.env.NEXT_PUBLIC_HERO_POSTER_URL || "",
});

// --- Types ---
type StatusKey = "active" | "upcoming" | "full" | "ended" | "inactive";

const STATUS_OPTIONS = [
  { value: "active", label: "เปิดให้ลงทะเบียนแล้ว" },
  { value: "soon", label: "เร็วๆ นี้" },
  { value: "full", label: "เต็มแล้ว" },
  { value: "ended", label: "ผ่านมาแล้ว" },
];
/** จำนวนการ์ดต่อหน้า — เกินนี้แสดง pagination */
const PAGE_SIZE = 9;

const toDate = (d: any): Date =>
  d?.toDate?.() ?? (d instanceof Date ? d : new Date(d));

const getStatus = (
  a: ActivityListItem
): { key: StatusKey; label: string; tone: any } => {
  const now = new Date();
  const start = a.startDateTime ? toDate(a.startDateTime) : null;
  const end = a.endDateTime ? toDate(a.endDateTime) : null;
  if (a.isActive === false)
    return { key: "inactive", label: a.closeReason || "ปิดรับ", tone: "default" };
  if (start && now < start)
    return { key: "upcoming", label: "กำลังจะเปิด", tone: "info" };
  if (end && now > end)
    return { key: "ended", label: "สิ้นสุดแล้ว", tone: "error" };
  if (
    (a.maxParticipants || 0) > 0 &&
    (a.currentParticipants || 0) >= (a.maxParticipants || 0)
  )
    return { key: "full", label: "เต็มแล้ว", tone: "warning" };
  return { key: "active", label: "เปิดรับสมัคร", tone: "success" };
};

const isSoon = (a: ActivityListItem, hours = 24) => {
  if (!a.startDateTime) return false;
  const now = new Date();
  const start = toDate(a.startDateTime);
  const diffMs = start.getTime() - now.getTime();
  return diffMs > 0 && diffMs <= hours * 60 * 60 * 1000;
};

const readCachedActivities = (): ActivityListItem[] | null => {
  const hit = readRefreshCache<ActivityListItem[]>(RefreshCacheKey.homeActivities);
  return hit?.data?.length ? hit.data : null;
};

/** เวลาที่ข้อมูลใน cache ถูกอ่านจากเซิร์ฟเวอร์ (ใช้เริ่ม delta listener ให้ครอบคลุมช่วงที่ข้อมูลอาจเก่า) */
const readCachedSyncedAt = (): number | null => {
  const hit = readRefreshCache<number>(RefreshCacheKey.homeActivitiesSyncedAt);
  return typeof hit?.data === "number" ? hit.data : null;
};
const writeCachedActivities = (list: ActivityListItem[], syncedAt: number) => {
  writeRefreshCache(RefreshCacheKey.homeActivities, list);
  writeRefreshCache(RefreshCacheKey.homeActivitiesSyncedAt, syncedAt);
};

/**
 * ใช้เฉพาะตอนผู้ใช้กดรีเฟรชหรือ server โหลดครั้งแรกไม่สำเร็จ
 * หน้าแรกไม่ fallback ไป Firestore ฝั่ง browser เพื่อไม่ให้ดึง Firebase SDK เข้าหน้า public
 */
const loadActivities = async (): Promise<{ list: ActivityListItem[]; syncedAt: number }> => {
  const res = await fetch("/api/activities");
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = (await res.json()) as { activities?: ActivityListItem[]; syncedAt?: number };
  if (!Array.isArray(json.activities)) throw new Error("bad payload");
  // API อาจมาจาก CDN cache — ถ้าไม่มี syncedAt ให้ถือว่าเก่าได้ถึง 6 นาที (s-maxage + stale-while-revalidate)
  const syncedAt = typeof json.syncedAt === "number" ? json.syncedAt : Date.now() - 6 * 60_000;
  return { list: json.activities, syncedAt };
};

type ActivitiesExplorerProps = {
  initialActivities: ActivityListItem[] | null;
  /** เวลาที่เซิร์ฟเวอร์อ่าน initialActivities จาก Firestore */
  initialSyncedAt?: number | null;
  /** ภาพหรือวิดีโอปกหน้าแรก (โหลดจาก System Settings ฝั่งเซิร์ฟเวอร์) */
  initialHeroCover?: ResolvedHeroCover;
};

const HomePage: React.FC<ActivitiesExplorerProps> = ({
  initialActivities,
  initialSyncedAt = null,
  initialHeroCover = FALLBACK_HERO_COVER,
}) => {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const isActivitiesPage = pathname === "/activities";

  const [loading, setLoading] = useState(initialActivities === null);
  const [activities, setActivities] = useState<ActivityListItem[]>(
    initialActivities ?? []
  );
  const [error, setError] = useState("");
  const [qText, setQText] = useState("");
  const deferredQText = useDeferredValue(qText);

  const [statuses, setStatuses] = useState<string[]>(() =>
    searchParams.get("status") === "active" ? ["active"] : []
  );
  const [departmentFilters, setDepartmentFilters] = useState<string[]>([]);

  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [page, setPage] = useState(1);

  // จุดเริ่มของ delta listener = เวลาที่ข้อมูลที่แสดงอยู่ถูกอ่านจากเซิร์ฟเวอร์ (ไม่ใช่เวลาที่เปิดหน้า)
  const syncedAtRef = React.useRef<number>(initialSyncedAt ?? Date.now());
  /** เริ่ม listener ใหม่จาก syncedAtRef (หลังแทนที่รายการทั้งชุดด้วยข้อมูลที่อาจเก่ากว่าที่ได้รับสดไปแล้ว) */
  const restartLiveRef = React.useRef<(() => void) | null>(null);

  const fetchActivities = async (opts?: { force?: boolean }) => {
    const force = opts?.force === true;
    const cachedList = readCachedActivities();
    const hasCache = Boolean(cachedList?.length);
    const fresh = isRefreshCacheFresh(
      RefreshCacheKey.homeActivities,
      RefreshCacheTtl.homeActivities
    );

    // รีเฟรชหน้า + cache ยังสด → ไม่โหลด Firestore ซ้ำ (กดปุ่มรีเฟรช = force)
    if (!force && hasCache && fresh) {
      setActivities(cachedList!);
      syncedAtRef.current = Math.min(syncedAtRef.current, readCachedSyncedAt() ?? Date.now() - RefreshCacheTtl.homeActivities);
      setLoading(false);
      return;
    }

    try {
      // มี cache อยู่แล้ว → อัปเดตเงียบ ๆ ไม่กระพริบ skeleton
      if (!hasCache) setLoading(true);
      setError("");
      const { list, syncedAt } = await loadActivities();
      setActivities(list);
      writeCachedActivities(list, syncedAt);
      syncedAtRef.current = syncedAt;
      restartLiveRef.current?.();
    } catch (e) {
      if (!hasCache) setError("ไม่สามารถโหลดรายการกิจกรรมได้");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialActivities !== null) {
      writeCachedActivities(initialActivities, syncedAtRef.current);
      setLoading(false);
      return;
    }

    const cached = readCachedActivities();
    if (cached?.length) {
      setActivities(cached);
      syncedAtRef.current = readCachedSyncedAt() ?? Date.now() - RefreshCacheTtl.homeActivities;
      setLoading(false);
    }
    void fetchActivities();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialActivities]);

  // ── อัปเดตแบบเรียลไทม์ ──────────────────────────────────────────────
  // ฟังเฉพาะกิจกรรมที่เปลี่ยนหลังโหลดหน้า (delta) แล้วรวมเข้ารายการ + ไฮไลต์การ์ดที่เพิ่งเปลี่ยน
  const [liveStatus, setLiveStatus] = useState<LiveStatus>("connecting");
  const [flashIds, setFlashIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    let stop: (() => void) | null = null;
    let hiddenAt = 0;

    const mergeChanges = (changed: ActivityListItem[]) => {
      setActivities((prev) => {
        const map = new Map(prev.map((a) => [a.id, a] as const));
        changed.forEach((c) => map.set(c.id, { ...map.get(c.id), ...c }));
        const next = Array.from(map.values());
        writeCachedActivities(next, Date.now());
        return next;
      });
      syncedAtRef.current = Date.now();
      setFlashIds(new Set(changed.map((c) => c.id)));
      window.setTimeout(() => setFlashIds(new Set()), 2400);
    };

    const start = () => {
      if (stop) return;
      stop = subscribeActivityChanges(syncedAtRef.current, mergeChanges, setLiveStatus);
    };
    const pause = () => {
      stop?.();
      stop = null;
    };
    restartLiveRef.current = () => {
      if (!stop) return;
      pause();
      start();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        // ซ่อนแท็บไว้นาน → ดึงรายการ lean ใหม่ทั้งชุด (ครอบคลุมกรณีลบกิจกรรม) แล้วฟังต่อ
        if (hiddenAt && Date.now() - hiddenAt > 120_000) {
          void fetchActivities({ force: true });
        }
        start();
      } else {
        hiddenAt = Date.now();
        pause();
      }
    };

    // เริ่มหลังหน้าพร้อม (idle) — ไม่แย่งทรัพยากรตอนโหลดครั้งแรก
    const w = window as typeof window & {
      requestIdleCallback?: (cb: IdleRequestCallback, opts?: IdleRequestOptions) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const idle = w.requestIdleCallback
      ? w.requestIdleCallback(() => document.visibilityState === "visible" && start(), { timeout: 3000 })
      : window.setTimeout(() => document.visibilityState === "visible" && start(), 1500);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      if (w.cancelIdleCallback) w.cancelIdleCallback(idle as number);
      else window.clearTimeout(idle as number);
      document.removeEventListener("visibilitychange", onVisibility);
      restartLiveRef.current = null;
      pause();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // แอดมินสร้าง/แก้/ปิดกิจกรรม → สัญญาณเรียลไทม์ → ดึงการเปลี่ยนแปลงทันที (สำรองด้วย delta poll ทุก 25 วินาที)
  useRealtimeSignal(["activities"], () => pokeActivityChanges(), { fallbackMs: 0, offlinePollMs: 0 });

  // ตรงเวลา: สถานะ (กำลังจะเปิด → เปิดรับ → สิ้นสุด) คำนวณจากเวลาปัจจุบัน
  // ตั้งเวลาให้คำนวณใหม่พอดีตอนกิจกรรมถัดไปเริ่ม/จบ ไม่ต้องรอข้อมูลใหม่หรือรีเฟรชหน้า
  useEffect(() => {
    const now = Date.now();
    let next = Infinity;
    for (const a of activities) {
      for (const v of [a.startDateTime, a.endDateTime]) {
        if (!v) continue;
        const t = toDate(v).getTime();
        if (Number.isFinite(t) && t > now && t < next) next = t;
      }
    }
    if (!Number.isFinite(next) || next - now > 2_000_000_000) return;
    const id = window.setTimeout(() => setActivities((prev) => [...prev]), next - now + 50);
    return () => window.clearTimeout(id);
  }, [activities]);

  const counts = useMemo(() => {
    const c = { all: activities.length, active: 0, soon: 0 };
    activities.forEach((a) => {
      const s = getStatus(a).key;
      if (s === "active") c.active++;
      if (s === "upcoming" && isSoon(a, 24)) c.soon++;
    });
    return c;
  }, [activities]);

  const availableDepartments = useMemo(() => {
    const deps = new Set(
      activities
        .map((a) => (a.department || "").trim())
        .filter((d) => {
          const normalized = d.toLowerCase();
          return (
            d &&
            d !== "ไม่ระบุ" &&
            d !== "ทุกสังกัด" &&
            normalized !== "all"
          );
        })
    );
    return Array.from(deps).sort((a, b) =>
      getDepartmentLabel(a).localeCompare(getDepartmentLabel(b), "th")
    );
  }, [activities]);

  const filteredAndSorted = useMemo(() => {
    const t = deferredQText.trim().toLowerCase();
    const withStatus = activities.map((a) => ({
      activity: a,
      status: getStatus(a),
      soon: isSoon(a, 24),
    }));
    const filtered = withStatus.filter(({ activity: a, status: sObj, soon }) => {
      const matchSearch =
        !t ||
        a.activityCode.toLowerCase().includes(t) ||
        a.activityName.toLowerCase().includes(t) ||
        (a.location || "").toLowerCase().includes(t);

      let sStr = sObj.key as string;
      if (sStr === "upcoming" && soon) sStr = "soon";

      const matchStatus = statuses.length === 0 || statuses.includes(sStr);
      const matchDepartment =
        departmentFilters.length === 0 ||
        departmentFilters.includes(a.department || "ไม่ระบุ");

      return matchSearch && matchStatus && matchDepartment;
    });
    const rank = (s: StatusKey) =>
      s === "active" ? 0 : s === "upcoming" ? 1 : s === "full" ? 2 : 3;
    return filtered.sort((a, b) => rank(a.status.key) - rank(b.status.key));
  }, [activities, deferredQText, statuses, departmentFilters]);

  // sync ?status= จาก URL (เช่น /activities?status=active)
  useEffect(() => {
    const s = searchParams.get("status");
    if (s === "active") setStatuses(["active"]);
  }, [searchParams]);

  // เปลี่ยนตัวกรอง/ค้นหา → กลับหน้า 1
  useEffect(() => {
    setPage(1);
  }, [qText, statuses, departmentFilters]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedActivities = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredAndSorted.slice(start, start + PAGE_SIZE);
  }, [filteredAndSorted, currentPage]);

  const goToPage = (p: number) => {
    const next = Math.max(1, Math.min(totalPages, p));
    setPage(next);
    if (typeof window !== "undefined") {
      document.getElementById("activities")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const activeFilterCount = statuses.length + departmentFilters.length;

  const scrollToActivities = () => {
    document
      .getElementById("activities")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const [refreshing, setRefreshing] = useState(false);
  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await fetchActivities({ force: true });
    } finally {
      setRefreshing(false);
    }
  };

  const renderFilterSidebar = (idPrefix: string) => (
    <div className="p-2 md:p-4">
      {/* Status */}
      <p className="mb-3 text-sm font-bold text-[var(--page-text)]">สถานะ</p>
      <div className="flex flex-col gap-2">
        {STATUS_OPTIONS.map((stat) => (
          <div key={stat.value} className="flex items-center gap-2">
            <Checkbox
              id={`${idPrefix}-stat-${stat.value}`}
              checked={statuses.includes(stat.value)}
              onCheckedChange={(checked) => {
                if (checked) setStatuses((prev) => [...prev, stat.value]);
                else
                  setStatuses((prev) => prev.filter((s) => s !== stat.value));
              }}
              className="border-[var(--page-border)] data-[state=checked]:border-[#34c759] data-[state=checked]:bg-[#34c759]"
            />
            <Label
              htmlFor={`${idPrefix}-stat-${stat.value}`}
              className="cursor-pointer text-sm font-medium text-[var(--page-text)] opacity-85"
            >
              {stat.label}
            </Label>
          </div>
        ))}
      </div>

      {/* Department */}
      {availableDepartments.length > 0 && (
        <div className="mt-4">
          <p className="mb-3 text-sm font-bold text-[var(--page-text)]">
            สังกัด / คณะ
          </p>
          <div className="mb-8 flex flex-col gap-2">
            {availableDepartments.map((dep) => (
              <div key={dep} className="flex items-center gap-2">
                <Checkbox
                  id={`${idPrefix}-dep-${dep}`}
                  checked={departmentFilters.includes(dep)}
                  onCheckedChange={(checked) => {
                    if (checked)
                      setDepartmentFilters((prev) => [...prev, dep]);
                    else
                      setDepartmentFilters((prev) =>
                        prev.filter((d) => d !== dep)
                      );
                  }}
                  className="border-[var(--page-border)] data-[state=checked]:border-[#0071e3] data-[state=checked]:bg-[#0071e3]"
                />
                <Label
                  htmlFor={`${idPrefix}-dep-${dep}`}
                  className="cursor-pointer text-sm font-semibold text-[var(--page-text)] opacity-90"
                >
                  {getDepartmentLabel(dep)}
                </Label>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div
      className={cn(
        "flex min-h-screen flex-col",
        isActivitiesPage ? "bg-[var(--page-bg)]" : "home-shell"
      )}
    >
      <DeferredNavbar />

      {/* ===================== Hero — แบนเนอร์เต็มความกว้างพร้อมช่องค้นหากลางปก ===================== */}
      {!isActivitiesPage && (
      <section className="home-hero relative z-[1] isolate overflow-hidden">
        <HeroCover cover={initialHeroCover} />

        <Link
          href="/"
          aria-label="SCC Event หน้าแรก"
          className="motion-trigger absolute left-4 top-4 z-10 inline-flex items-center gap-2 rounded-full border border-white/20 bg-slate-950/40 px-3 py-2 text-xs font-black tracking-wide text-white shadow-lg backdrop-blur-md lg:hidden"
        >
          <BrandLogo size={18} tone="light" />
          SCC EVENT
        </Link>

        <div className="relative mx-auto flex min-h-[340px] w-full max-w-4xl flex-col items-center justify-center px-5 pb-12 pt-20 text-center sm:min-h-[370px] sm:px-6 md:min-h-[400px] md:pb-14 md:pt-28 lg:min-h-[420px] lg:pt-32">
          <p className="animate-fade-down font-display text-[0.72rem] font-bold uppercase tracking-[0.22em] text-emerald-300 sm:text-xs">
            {!loading && counts.active > 0
              ? `PSU SCC EVENTS · เปิดรับสมัคร ${counts.active} กิจกรรม`
              : "PSU SCC EVENTS"}
          </p>

          <h1
            className="mt-2.5 animate-[hero-title-in_0.8s_var(--ease-out-expo)_backwards] font-display font-bold leading-[1.18] tracking-[-0.015em] text-white [text-shadow:0_4px_24px_rgba(2,6,23,0.48)]"
            style={{ fontSize: "clamp(1.85rem, 4.4vw, 3.15rem)" }}
          >
            ระบบจัดการกิจกรรม <span className="text-gradient-hero">SCC</span>
          </h1>

          <p className="mx-auto mt-2.5 max-w-xl animate-fade-up text-sm font-normal leading-relaxed text-slate-200/90 [animation-delay:110ms] [text-shadow:0_1px_12px_rgba(2,6,23,0.45)] sm:text-[0.98rem]">
            ค้นพบและลงทะเบียนกิจกรรมชุมนุมคอมพิวเตอร์ คณะวิทยาศาสตร์ ม.อ. ในไม่กี่คลิก
          </p>

          {/* ช่องค้นหากลางปก */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              scrollToActivities();
            }}
            className="mx-auto mt-6 w-full max-w-[560px] animate-fade-up [animation-delay:180ms]"
          >
            <div className="group relative flex items-center">
              <Search className="pointer-events-none absolute left-4 h-5 w-5 text-slate-400 transition-colors group-focus-within:text-[#0b63ce] dark:text-slate-400 dark:group-focus-within:text-sky-400" />
              <input
                type="search"
                enterKeyHint="search"
                placeholder="ค้นหากิจกรรมหรือสถานที่..."
                value={qText}
                onChange={(e) => setQText(e.target.value)}
                aria-label="ค้นหากิจกรรมหรือสถานที่"
                className="h-12 w-full rounded-xl border border-white/30 bg-[#ffffff] pl-11 pr-11 text-[0.95rem] font-medium text-slate-900 shadow-[0_18px_40px_-14px_rgba(2,6,23,0.58)] outline-none transition-all placeholder:text-slate-400 focus:ring-4 focus:ring-sky-400/35 dark:border-white/15 dark:bg-[#0f172a]/92 dark:text-slate-100 dark:placeholder:text-slate-400 sm:h-[52px]"
              />
              {qText && (
                <button
                  type="button"
                  onClick={() => setQText("")}
                  aria-label="ล้างคำค้นหา"
                  className="absolute right-3 flex h-7 w-7 animate-pop-in items-center justify-center rounded-full bg-slate-100 text-slate-500 transition-colors hover:bg-sky-500/15 hover:text-[#0b63ce] dark:bg-slate-800 dark:text-slate-300"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </form>
        </div>
      </section>
      )}

      {/* หัวข้อหน้ารวมกิจกรรม */}
      {isActivitiesPage && (
        <div className="relative z-[2] isolate overflow-hidden border-b border-[var(--page-border)] bg-[var(--page-bg)] pb-6 pt-8 md:pb-10 md:pt-12">
          <AuroraBackground grid={false} />
          <ScienceOrbit className="pointer-events-none absolute -right-6 -top-6 hidden h-48 w-48 animate-float opacity-70 md:block" />
          <div className="relative mx-auto w-full max-w-[1400px] px-4">
            <p className="mb-2 animate-fade-down text-sm font-semibold text-[var(--page-text-secondary)]">
              <Link href="/" className="hover:text-[var(--page-text)] hover:underline">
                หน้าแรก
              </Link>
              {" / "}
              กิจกรรม
            </p>
            <h1 className="animate-fade-up text-3xl font-extrabold tracking-tight text-[var(--page-text)] md:text-4xl">
              กิจกรรม<span className="text-gradient-brand">ทั้งหมด</span>
            </h1>
            <p className="mt-2 animate-fade-up text-sm text-[var(--page-text-secondary)] [animation-delay:120ms] md:text-base">
              ค้นหา กรอง และเรียกดูกิจกรรมที่เปิดรับสมัคร
            </p>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div
        id="activities"
        className="relative z-[2] flex-grow scroll-mt-20 bg-[var(--page-bg)]"
      >
        <div
          className={cn(
            "mx-auto mb-24 w-full max-w-[1400px] px-4",
            isActivitiesPage ? "mt-6 md:mt-8" : "pt-6 md:pt-7"
          )}
        >
          <div>
            <div>
              {/* หน้าแรก: แถบกรองด่วนกระชับ (ช่องค้นหาอยู่กลางปกแล้ว) / หน้า /activities: การ์ดค้นหาเต็ม */}
              {isActivitiesPage ? (
                <Card
                  className={cn(
                    glassCardLargeClass,
                    "animate-fade-up p-3 shadow-[var(--page-shadow)] md:p-4"
                  )}
                >
                  <div className="mb-3 flex flex-wrap items-center gap-1.5">
                    {[
                      { key: "all", label: `ทั้งหมด ${counts.all}` },
                      { key: "active", label: `เปิดรับ ${counts.active}` },
                      { key: "soon", label: `เร็ว ๆ นี้ ${counts.soon}` },
                    ].map((pill) => {
                      const isSelected =
                        pill.key === "all"
                          ? statuses.length === 0
                          : statuses.length === 1 && statuses[0] === pill.key;
                      return (
                        <button
                          key={pill.key}
                          type="button"
                          onClick={() =>
                            setStatuses(pill.key === "all" ? [] : [pill.key])
                          }
                          aria-pressed={isSelected}
                          className={cn(
                            "rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-[background-color,border-color,color,scale] duration-300 active:scale-95",
                            isSelected
                              ? "border-primary/30 bg-primary/10 text-primary"
                              : "border-[var(--page-border)] text-[var(--page-text-secondary)] hover:text-[var(--page-text)]"
                          )}
                        >
                          {pill.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="group relative w-full flex-1">
                      <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[var(--page-text-secondary)] transition-colors group-focus-within:text-primary" />
                      <Input
                        type="search"
                        enterKeyHint="search"
                        placeholder="ค้นหากิจกรรมหรือสถานที่"
                        value={qText}
                        onChange={(e) => setQText(e.target.value)}
                        className="h-12 rounded-xl border-[var(--page-border)] bg-[var(--page-card-solid)] pl-11 pr-10 text-base text-[var(--page-text)] shadow-none"
                      />
                      {qText && (
                        <button
                          type="button"
                          onClick={() => setQText("")}
                          aria-label="ล้างคำค้นหา"
                          className="absolute right-3 top-1/2 flex h-7 w-7 -translate-y-1/2 animate-pop-in items-center justify-center rounded-full bg-muted text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Button
                        variant="outline"
                        onClick={() => setMobileFilterOpen(true)}
                        aria-label="ตัวกรอง"
                        className="relative flex h-12 rounded-xl border-[var(--page-border)] bg-[var(--page-card-solid)] px-3 text-[var(--page-text)] sm:px-4"
                      >
                        <Filter className="h-4 w-4" />
                        <span className="hidden sm:inline">ตัวกรอง</span>
                        {activeFilterCount > 0 && (
                          <Badge className="absolute -right-2 -top-2 h-5 min-w-5 animate-pop-in justify-center rounded-full px-1.5 text-[0.65rem]">
                            {activeFilterCount}
                          </Badge>
                        )}
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        onClick={handleRefresh}
                        disabled={refreshing}
                        aria-label="รีเฟรชรายการกิจกรรม"
                        title={
                          liveStatus === "offline"
                            ? "ไม่ได้เชื่อมต่อการอัปเดตอัตโนมัติ — กดเพื่อดึงข้อมูลล่าสุด"
                            : "รีเฟรชรายการกิจกรรม"
                        }
                        className="group h-12 w-12 rounded-xl border-[var(--page-border)] bg-[var(--page-card-solid)] text-[var(--page-text)] hover:bg-[var(--page-bg)] hover:text-primary"
                      >
                        <RefreshCw
                          className={cn(
                            "h-5 w-5 transition-transform duration-500 group-hover:rotate-180",
                            refreshing && "animate-spin"
                          )}
                        />
                      </Button>
                    </div>
                  </div>
                </Card>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { key: "all", label: `ทั้งหมด ${counts.all}` },
                      { key: "active", label: `เปิดรับ ${counts.active}` },
                      { key: "soon", label: `เร็ว ๆ นี้ ${counts.soon}` },
                    ].map((pill) => {
                      const isSelected =
                        pill.key === "all"
                          ? statuses.length === 0
                          : statuses.length === 1 && statuses[0] === pill.key;
                      return (
                        <button
                          key={pill.key}
                          type="button"
                          onClick={() =>
                            setStatuses(pill.key === "all" ? [] : [pill.key])
                          }
                          aria-pressed={isSelected}
                          className={cn(
                            "rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-[background-color,border-color,color,scale] duration-300 active:scale-95 sm:text-[0.8rem]",
                            isSelected
                              ? "border-primary/35 bg-primary/10 text-primary shadow-xs"
                              : "border-[var(--page-border)] bg-[var(--page-card-solid)] text-[var(--page-text-secondary)] hover:text-[var(--page-text)]"
                          )}
                        >
                          {pill.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setMobileFilterOpen(true)}
                      aria-label="ตัวกรอง"
                      className="relative flex h-9 rounded-xl border-[var(--page-border)] bg-[var(--page-card-solid)] px-3 text-xs font-semibold text-[var(--page-text)] sm:px-3.5"
                    >
                      <Filter className="h-3.5 w-3.5" />
                      <span>ตัวกรอง</span>
                      {activeFilterCount > 0 && (
                        <Badge className="ml-0.5 h-4 min-w-4 animate-pop-in justify-center rounded-full px-1 text-[0.65rem]">
                          {activeFilterCount}
                        </Badge>
                      )}
                    </Button>
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={handleRefresh}
                      disabled={refreshing}
                      aria-label="รีเฟรชรายการกิจกรรม"
                      title={
                        liveStatus === "offline"
                          ? "ไม่ได้เชื่อมต่อการอัปเดตอัตโนมัติ — กดเพื่อดึงข้อมูลล่าสุด"
                          : "รีเฟรชรายการกิจกรรม"
                      }
                      className="group h-9 w-9 rounded-xl border-[var(--page-border)] bg-[var(--page-card-solid)] text-[var(--page-text)] hover:bg-[var(--page-bg)] hover:text-primary"
                    >
                      <RefreshCw
                        className={cn(
                          "h-4 w-4 transition-transform duration-500 group-hover:rotate-180",
                          refreshing && "animate-spin"
                        )}
                      />
                    </Button>
                  </div>
                </div>
              )}

              {/* Activity Cards List */}
              <div className="mt-8">
                {loading ? (
                  <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                    {[1, 2, 3, 4, 5, 6].map((i) => (
                      <div
                        key={i}
                        className="overflow-hidden rounded-[28px] border border-[var(--page-border)] bg-[var(--page-card-solid)]"
                      >
                        <Skeleton className="h-[150px] rounded-none" />
                        <div className="space-y-3 p-5">
                          <Skeleton className="h-6 w-[78%] rounded-lg" />
                          <Skeleton className="h-4 w-[45%] rounded-lg" />
                          <Skeleton className="h-20 w-full rounded-xl" />
                          <Skeleton className="h-11 w-full rounded-xl" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : error ? (
                  <div
                    role="alert"
                    className="relative mx-auto max-w-2xl animate-scale-in overflow-hidden rounded-3xl border border-rose-200/85 bg-gradient-to-br from-rose-50/95 via-[#ffffff] to-sky-50/60 p-6 shadow-[0_18px_48px_-22px_rgba(225,29,72,0.22)] dark:border-rose-500/25 dark:from-rose-950/35 dark:via-[var(--page-card-solid)] dark:to-sky-950/20 sm:p-7"
                  >
                    <div
                      aria-hidden
                      className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-rose-400/10 blur-2xl"
                    />
                    <div className="relative flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left">
                      <SccMascot mood="error" className="h-28 w-28 shrink-0 sm:h-32 sm:w-32" />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/12 px-3 py-0.5 font-display text-[11px] font-bold tracking-wide text-rose-600 dark:text-rose-300">
                          เชื่อมต่อไม่สำเร็จ
                        </span>
                        <h2 className="font-display text-lg font-bold text-[var(--page-text)] sm:text-xl">
                          {error}
                        </h2>
                        <p className="text-sm leading-relaxed text-[var(--page-text-secondary)]">
                          อาจเกิดจากสัญญาณอินเทอร์เน็ตหรือเซิร์ฟเวอร์ขัดข้องชั่วคราว ลองโหลดข้อมูลใหม่อีกครั้งได้เลย
                        </p>
                        <div className="pt-2">
                          <Button
                            type="button"
                            onClick={() => fetchActivities({ force: true })}
                            className="motion-trigger h-10 rounded-full bg-gradient-to-r from-rose-500 to-rose-600 px-6 font-display text-sm font-bold text-[#ffffff] shadow-[0_10px_24px_-8px_rgba(225,29,72,0.55)] hover:brightness-110"
                          >
                            <RefreshCw className="mi mi-spin h-4 w-4" />
                            ลองใหม่อีกครั้ง
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : filteredAndSorted.length === 0 ? (
                  <div className="animate-scale-in">
                    <div className="py-16 text-center md:py-24">
                      <EmptyIllustration className="mx-auto mb-4 h-40 w-56 text-[var(--page-text)]" />
                      <h2 className="mb-2 text-xl font-bold text-[var(--page-text)]">
                        ไม่พบกิจกรรม
                      </h2>
                      <p className="mb-6 text-base text-[var(--page-text-secondary)]">
                        ลองคำค้นอื่น หรือดูทั้งหมด
                      </p>
                      <Button
                        variant="outline"
                        className="rounded-xl px-8 py-5 font-semibold"
                        onClick={() => {
                          setQText("");
                          setStatuses([]);
                          setDepartmentFilters([]);
                        }}
                      >
                        ล้างตัวกรอง
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div>
                    {/* key ตามหน้า/ตัวกรอง → การ์ดเล่นแอนิเมชันเรียงลำดับใหม่ทุกครั้งที่ผลลัพธ์เปลี่ยน */}
                    <div
                      key={`${currentPage}-${statuses.join(",")}-${departmentFilters.join(",")}`}
                      className="stagger grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4"
                    >
                      {pagedActivities.map(({ activity: a, status }, idx) => (
                        <div
                          key={a.id}
                          className={cn(
                            "h-full rounded-[28px] transition-shadow duration-700",
                            flashIds.has(a.id) && "animate-[live-flash_2.4s_ease-out] shadow-[0_0_0_3px_color-mix(in_srgb,var(--brand-2)_55%,transparent)]"
                          )}
                          style={{ "--i": idx } as React.CSSProperties}
                        >
                          <ActivityCard
                            {...a}
                            status={status}
                            canOpen={status.key === "active"}
                            priority={currentPage === 1 && idx < 3}
                          />
                        </div>
                      ))}
                    </div>

                    {filteredAndSorted.length > PAGE_SIZE && (
                      <div className="mt-10 flex flex-col items-center gap-3">
                        <p className="text-sm text-[var(--page-text-secondary)]">
                          {(currentPage - 1) * PAGE_SIZE + 1}–{Math.min(currentPage * PAGE_SIZE, filteredAndSorted.length)} จาก{" "}
                          {filteredAndSorted.length}
                        </p>
                        <Pagination>
                          <PaginationContent>
                            <PaginationItem>
                              <PaginationPrevious
                                onClick={() => goToPage(currentPage - 1)}
                                disabled={currentPage <= 1}
                              />
                            </PaginationItem>
                            {getPaginationItems(currentPage, totalPages).map((item, idx) =>
                              item === "ellipsis" ? (
                                <PaginationItem key={`e-${idx}`}>
                                  <PaginationEllipsis />
                                </PaginationItem>
                              ) : (
                                <PaginationItem key={item}>
                                  <PaginationLink
                                    isActive={item === currentPage}
                                    onClick={() => goToPage(item)}
                                  >
                                    {item}
                                  </PaginationLink>
                                </PaginationItem>
                              )
                            )}
                            <PaginationItem>
                              <PaginationNext
                                onClick={() => goToPage(currentPage + 1)}
                                disabled={currentPage >= totalPages}
                              />
                            </PaginationItem>
                          </PaginationContent>
                        </Pagination>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Filter Panel */}
      {mobileFilterOpen && (
        <div className="fixed inset-0 z-[60]">
          <div
            className="absolute inset-0 animate-fade-in bg-slate-950/50 backdrop-blur-[4px]"
            onClick={() => setMobileFilterOpen(false)}
          />
          <div role="dialog" aria-modal="true" aria-label="ตัวกรอง" className="absolute inset-y-0 right-0 flex w-[min(320px,88vw)] animate-slide-in-right flex-col rounded-l-3xl border-l border-[var(--page-border)] bg-[var(--page-card-solid)] text-[var(--page-text)] shadow-2xl">
            <div className="p-4">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-lg font-extrabold">ตัวกรอง</h2>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setMobileFilterOpen(false)}
                  aria-label="ปิดตัวกรอง"
                >
                  <X className="h-5 w-5" />
                </Button>
              </div>
              <Separator className="mb-4" />
              <div className="max-h-[calc(100dvh-180px)] overflow-y-auto">
                {renderFilterSidebar("mobile")}
              </div>
              <div className="mt-8 pb-8">
                <Button
                  className="w-full rounded-xl py-5 font-bold"
                  onClick={() => setMobileFilterOpen(false)}
                >
                  ดู {filteredAndSorted.length} กิจกรรม
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      <Footer />

    </div>
  );
};

export default function ActivitiesExplorer({
  initialActivities,
  initialSyncedAt,
  initialHeroCover,
}: ActivitiesExplorerProps) {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[var(--page-bg)]">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        </div>
      }
    >
      <HomePage
        initialActivities={initialActivities}
        initialSyncedAt={initialSyncedAt}
        initialHeroCover={initialHeroCover}
      />
    </React.Suspense>
  );
}
