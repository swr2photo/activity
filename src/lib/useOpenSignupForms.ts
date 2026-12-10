'use client';

/**
 * ฟอร์มสมัครที่แสดงบนหน้า /signup (ฟอร์มเปิดรับ + ปิดรับแล้วแต่กิจกรรมยังไม่จบ)
 * - อัปเดตสดผ่านสัญญาณเรียลไทม์ 'signup-forms' (ต่อ version ท้าย URL เพื่อข้าม CDN cache 30 วิ)
 * - ดึงใหม่ตรงเวลาที่ฟอร์มถัดไปเปิดรับ และเมื่อถึงเวลาปิดรับ (การ์ดปิดรับจะเปลี่ยนเป็นสีเทา ไม่ถูกซ่อน)
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRealtimeSignal } from '@/lib/useRealtimeSignal';
import { describeEligibility, type PublicEligibilityRules } from '@/lib/signupEligibility';
import type { PairKind } from '@/lib/signupBuddy';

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
};
export type UpcomingSignupForm = { slug: string; title: string; opensAt: string | null; role: OpenSignupForm['role'] };

/** ปิดรับสมัครแล้วหรือยัง (ตามเวลาเครื่องผู้ใช้) */
export function closedNow(f: Pick<OpenSignupForm, 'closesAt'>, now = Date.now()): boolean {
  return Boolean(f.closesAt && Date.parse(f.closesAt) <= now);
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

export function useOpenSignupForms({ delayMs = 0 }: { delayMs?: number } = {}) {
  const [forms, setForms] = useState<OpenSignupForm[]>([]);
  const [upcoming, setUpcoming] = useState<UpcomingSignupForm[]>([]);
  const [nextOpensAt, setNextOpensAt] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const mounted = useRef(true);

  const load = useCallback((bust?: number | string) => {
    const url = bust && bust !== -1 ? `/api/signup?v=${encodeURIComponent(String(bust))}` : '/api/signup';
    fetch(url)
      .then((r) => (r.ok ? r.json() : { forms: [], upcoming: [] }))
      .then((j) => {
        if (!mounted.current) return;
        setForms(Array.isArray(j.forms) ? j.forms : []);
        setUpcoming(Array.isArray(j.upcoming) ? j.upcoming : []);
        setNextOpensAt(typeof j.nextOpensAt === 'string' ? j.nextOpensAt : null);
      })
      .catch(() => {})
      .finally(() => mounted.current && setLoaded(true));
  }, []);

  useEffect(() => {
    mounted.current = true;
    const t = window.setTimeout(() => load(), delayMs);
    return () => {
      mounted.current = false;
      window.clearTimeout(t);
    };
  }, [load, delayMs]);

  // อัปเดตสด: มีผู้สมัคร / แอดมินเปิด-ปิดฟอร์ม → ดึงใหม่ทันที
  useRealtimeSignal(['signup-forms'], (v) => load(v));

  // ตรงเวลา: ถึงเวลาเปิดรับของฟอร์มถัดไป → ดึงใหม่ทันที (ใช้เวลาเปิดเป็นคีย์ข้าม CDN cache)
  useEffect(() => {
    if (!nextOpensAt) return;
    const wait = Date.parse(nextOpensAt) - Date.now();
    if (!Number.isFinite(wait) || wait > 2_000_000_000) return;
    const id = window.setTimeout(() => load(`o${Date.parse(nextOpensAt)}`), Math.max(0, wait) + 500);
    return () => window.clearTimeout(id);
  }, [nextOpensAt, load]);

  return { forms, upcoming, loaded, reload: load };
}
