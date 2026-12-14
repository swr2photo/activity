'use client';

/**
 * ฟอร์มสมัครที่แสดงบนหน้า /signup — เปิดรับอยู่ / ปิดรับแล้ว / กิจกรรมผ่านไปแล้ว (สองแบบหลังเป็นการ์ดสีเทา)
 * - แสดงจาก cache ใน sessionStorage ทันทีตอนกลับมาที่หน้า แล้วค่อยดึงข้อมูลล่าสุดเบื้องหลัง
 * - อัปเดตสดผ่านสัญญาณเรียลไทม์ 'signup-forms' (ต่อ version ท้าย URL เพื่อข้าม CDN cache 30 วิ)
 * - ดึงใหม่ตรงเวลาที่ฟอร์มถัดไปเปิดรับ / เมื่อกลับมาที่แท็บหลังซ่อนไว้นาน
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useRealtimeSignal } from '@/lib/useRealtimeSignal';
import { describeEligibility, type PublicEligibilityRules } from '@/lib/signupEligibility';
import type { PairKind } from '@/lib/signupBuddy';
import { readRefreshCache, RefreshCacheKey, writeRefreshCache } from '@/lib/refreshCache';

export type OpenSignupForm = {
  slug: string;
  title: string;
  description: string | null;
  closesAt: string | null;
  capacity: number | null;
  /** null = ฟอร์มตั้งค่าไม่แสดงจำนวนผู้สมัคร */
  active: number | null;
  role: 'participant' | 'junior' | 'senior';
  pairKind?: PairKind;
  accent: string;
  eligibility: 'roster' | 'prefix' | 'psu' | 'anyone';
  cohort: number | null;
  idPrefixes: string[];
  eligibilityRules?: PublicEligibilityRules;
  eligibilitySummary?: string;
  /** รูปหัวฟอร์ม (null = ใช้กราฟิกตามโทนสี) */
  coverUrl: string | null;
  eventStartsAt: string | null;
  eventEndsAt: string | null;
  eventLocation: string | null;
  /** ห้อง / จุดจัดงานจริง */
  eventRoom?: string | null;
};
export type UpcomingSignupForm = { slug: string; title: string; opensAt: string | null; role: OpenSignupForm['role'] };

/** open = รับสมัครอยู่ · closed = ปิดรับแล้วแต่กิจกรรมยังไม่จบ · ended = กิจกรรมผ่านไปแล้ว */
export type SignupPhase = 'open' | 'closed' | 'ended';

const DAY = 86_400_000;

/** ปิดรับสมัครแล้วหรือยัง (ตามเวลาเครื่องผู้ใช้) */
export function closedNow(f: Pick<OpenSignupForm, 'closesAt'>, now = Date.now()): boolean {
  return Boolean(f.closesAt && Date.parse(f.closesAt) <= now);
}

/** เวลาที่ถือว่ากิจกรรมสิ้นสุด — ตรงกับ ended_at ใน GET /api/signup */
export function signupEndedAt(f: Pick<OpenSignupForm, 'closesAt' | 'eventStartsAt' | 'eventEndsAt'>): number | null {
  if (f.eventEndsAt) return Date.parse(f.eventEndsAt);
  if (f.eventStartsAt) return Date.parse(f.eventStartsAt) + DAY;
  if (f.closesAt) return Date.parse(f.closesAt) + 7 * DAY;
  return null;
}

export function signupPhase(
  f: Pick<OpenSignupForm, 'closesAt' | 'eventStartsAt' | 'eventEndsAt'>,
  now = Date.now()
): SignupPhase {
  if (!closedNow(f, now)) return 'open';
  const end = signupEndedAt(f);
  return end !== null && Number.isFinite(end) && end <= now ? 'ended' : 'closed';
}

/** เวลาถัดไปที่การ์ดใดการ์ดหนึ่งจะเปลี่ยนสถานะ (ปิดรับ → สิ้นสุด) */
export function nextPhaseChange(forms: OpenSignupForm[], now = Date.now()): number | null {
  let next = Infinity;
  for (const f of forms) {
    for (const t of [f.closesAt ? Date.parse(f.closesAt) : NaN, signupEndedAt(f) ?? NaN]) {
      if (Number.isFinite(t) && t > now && t < next) next = t;
    }
  }
  return Number.isFinite(next) ? next : null;
}

export const SIGNUP_ROLE_LABEL: Record<OpenSignupForm['role'], string> = {
  participant: 'ทั่วไป',
  junior: 'น้องรหัส',
  senior: 'พี่รหัส',
};

/** ใครสมัครได้ (ข้อความสั้น) */
export function eligibilityText(
  f: Pick<OpenSignupForm, 'eligibility' | 'cohort' | 'idPrefixes' | 'eligibilityRules' | 'eligibilitySummary'>
): string {
  if (f.eligibilitySummary) return f.eligibilitySummary;
  return describeEligibility({
    eligibility: f.eligibility,
    cohort: f.cohort,
    idPrefixes: f.idPrefixes,
    rules: f.eligibilityRules,
  });
}

type Payload = { forms: OpenSignupForm[]; upcoming: UpcomingSignupForm[]; nextOpensAt: string | null };
const EMPTY: Payload = { forms: [], upcoming: [], nextOpensAt: null };

const readCached = (): Payload | null => {
  const hit = readRefreshCache<Payload>(RefreshCacheKey.signupForms);
  return hit && Array.isArray(hit.data?.forms) ? hit.data : null;
};
const noopSubscribe = () => () => {};

export function useOpenSignupForms({ delayMs = 0 }: { delayMs?: number } = {}) {
  // false ระหว่าง SSR/hydrate → อ่าน cache หลัง hydrate เท่านั้น (HTML ฝั่งเซิร์ฟเวอร์ตรงกันเสมอ)
  const isClient = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const cached = useMemo(() => (isClient ? readCached() : null), [isClient]);
  const [fetched, setFetched] = useState<Payload | null>(null);
  const [settled, setSettled] = useState(false);
  const mounted = useRef(true);
  const seq = useRef(0);

  const load = useCallback((bust?: number | string) => {
    const url = bust && bust !== -1 ? `/api/signup?v=${encodeURIComponent(String(bust))}` : '/api/signup';
    const mine = ++seq.current;
    return fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((j) => {
        // คำขอที่ช้ากว่าคำขอใหม่ → ทิ้ง (กันข้อมูลเก่าทับข้อมูลใหม่)
        if (!mounted.current || mine !== seq.current) return;
        const next: Payload = {
          forms: Array.isArray(j.forms) ? j.forms : [],
          upcoming: Array.isArray(j.upcoming) ? j.upcoming : [],
          nextOpensAt: typeof j.nextOpensAt === 'string' ? j.nextOpensAt : null,
        };
        setFetched(next);
        writeRefreshCache(RefreshCacheKey.signupForms, next);
      })
      .catch(() => {})
      .finally(() => {
        if (mounted.current) setSettled(true);
      });
  }, []);

  useEffect(() => {
    mounted.current = true;
    // มี cache → แสดงทันทีแล้วดึงล่าสุดเบื้องหลังเลย ไม่ต้องรอ delay
    const t = window.setTimeout(() => void load(), readCached() ? 0 : delayMs);
    return () => {
      mounted.current = false;
      window.clearTimeout(t);
    };
  }, [load, delayMs]);

  const data: Payload = fetched ?? cached ?? EMPTY;
  const loaded = settled || cached !== null;
  const fresh = fetched !== null;

  // อัปเดตสด: มีผู้สมัคร / แอดมินเปิด-ปิดฟอร์ม → ดึงใหม่ทันที
  useRealtimeSignal(['signup-forms'], (v) => void load(v));

  // ตรงเวลา: ถึงเวลาเปิดรับของฟอร์มถัดไป → ดึงใหม่ทันที (ใช้เวลาเปิดเป็นคีย์ข้าม CDN cache)
  const { nextOpensAt } = data;
  useEffect(() => {
    if (!nextOpensAt) return;
    const wait = Date.parse(nextOpensAt) - Date.now();
    if (!Number.isFinite(wait) || wait > 2_000_000_000) return;
    const id = window.setTimeout(() => void load(`o${Date.parse(nextOpensAt)}`), Math.max(0, wait) + 500);
    return () => window.clearTimeout(id);
  }, [nextOpensAt, load]);

  // กลับมาที่แท็บหลังซ่อนไว้เกิน 2 นาที → ดึงใหม่เงียบ ๆ (เผื่อพลาดสัญญาณเรียลไทม์ระหว่างพักเครื่อง)
  useEffect(() => {
    let hiddenAt = 0;
    const onVis = () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 120_000) void load(`r${Math.floor(Date.now() / 30_000)}`);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [load]);

  return { forms: data.forms, upcoming: data.upcoming, loaded, fresh, reload: load };
}
