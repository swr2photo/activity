'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, PartyPopper } from 'lucide-react';
import { formatThai } from '@/lib/datetime';
import { useRealtimeSignal } from '@/lib/useRealtimeSignal';

type OpenForm = {
  slug: string;
  title: string;
  closesAt: string | null;
  capacity: number | null;
  /** null = ฟอร์มตั้งค่าไม่แสดงจำนวนผู้สมัคร */
  active: number | null;
  role?: 'participant' | 'junior' | 'senior';
};

const ROLE_TAG: Record<string, string> = { junior: 'น้องใหม่', senior: 'รุ่นพี่' };

/** บรรทัดรายละเอียดใต้ชื่อฟอร์ม — ข้ามส่วนที่ไม่มีข้อมูล (เช่น ซ่อนจำนวนผู้สมัคร) */
function detailLine(f: OpenForm): string {
  const parts: string[] = [];
  if (f.role && ROLE_TAG[f.role]) parts.push(`สำหรับ${ROLE_TAG[f.role]}`);
  if (typeof f.active === 'number') {
    parts.push(`สมัครแล้ว ${f.active.toLocaleString('th-TH')}${f.capacity ? `/${f.capacity.toLocaleString('th-TH')}` : ''} คน`);
  }
  if (f.closesAt) {
    parts.push(`ปิดรับ ${formatThai(new Date(f.closesAt), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`);
  }
  return parts.join(' · ') || 'เปิดรับสมัครแล้ว';
}

/** แบนเนอร์ชวนสมัคร — แสดงเมื่อมีฟอร์มสมัครที่กำลังเปิดรับ (เช่น รับน้องปี 1) */
export default function OpenSignupBanner() {
  const [forms, setForms] = useState<OpenForm[]>([]);
  const [nextOpensAt, setNextOpensAt] = useState<string | null>(null);
  const mounted = useRef(true);

  /**
   * version มาจากสัญญาณเรียลไทม์ — ต่อท้าย URL เพื่อข้าม CDN cache (30 วิ) ได้ทันที
   * และทุกเครื่องที่ได้สัญญาณเดียวกันใช้ URL เดียวกัน → CDN ตอบแทน ไม่ยิงฐานข้อมูลพร้อมกันหมด
   */
  const load = useCallback((bust?: number | string) => {
    const url = bust && bust !== -1 ? `/api/signup?v=${encodeURIComponent(String(bust))}` : '/api/signup';
    fetch(url)
      .then((r) => (r.ok ? r.json() : { forms: [] }))
      .then((j) => {
        if (!mounted.current) return;
        setForms(j.forms || []);
        setNextOpensAt(typeof j.nextOpensAt === 'string' ? j.nextOpensAt : null);
      })
      .catch(() => {});
  }, []);

  // ตรงเวลา: ถึงเวลาเปิดรับของฟอร์มถัดไป → ดึงใหม่ทันที (ใช้เวลาเปิดเป็นคีย์ข้าม CDN cache)
  useEffect(() => {
    if (!nextOpensAt) return;
    const wait = Date.parse(nextOpensAt) - Date.now();
    if (!Number.isFinite(wait) || wait > 2_000_000_000) return;
    const id = window.setTimeout(() => load(`o${Date.parse(nextOpensAt)}`), Math.max(0, wait) + 500);
    return () => window.clearTimeout(id);
  }, [nextOpensAt, load]);

  useEffect(() => {
    mounted.current = true;
    const t = window.setTimeout(() => load(), 600);
    return () => {
      mounted.current = false;
      window.clearTimeout(t);
    };
  }, [load]);

  // อัปเดตสด: มีผู้สมัคร / แอดมินเปิด-ปิดฟอร์ม → ดึงใหม่ทันที
  useRealtimeSignal(['signup-forms'], (v) => load(v));

  // ตรงเวลา: ซ่อนฟอร์มที่ถึงเวลาปิดรับทันที ไม่ต้องรอข้อมูลรอบถัดไป
  useEffect(() => {
    const now = Date.now();
    const next = forms
      .map((f) => (f.closesAt ? Date.parse(f.closesAt) : NaN))
      .filter((t) => Number.isFinite(t) && t > now)
      .sort((a, b) => a - b)[0];
    if (next === undefined || next - now > 2_000_000_000) return;
    const id = window.setTimeout(() => {
      setForms((list) => list.filter((f) => !f.closesAt || Date.parse(f.closesAt) > Date.now()));
    }, next - now + 50);
    return () => window.clearTimeout(id);
  }, [forms]);

  if (forms.length === 0) return null;

  return (
    <div className="stagger mb-4 space-y-2">
      {forms.map((f, i) => (
        <Link
          key={f.slug}
          href={`/signup/${f.slug}`}
          style={{ '--i': i } as React.CSSProperties}
          className="motion-trigger card-lift group relative flex items-center gap-4 overflow-hidden rounded-3xl border border-transparent bg-brand-gradient p-4 text-white shadow-[var(--page-shadow-lg)] sm:p-5"
        >
          <span aria-hidden className="absolute -right-10 -top-16 h-44 w-44 rounded-full bg-white/10 transition-transform duration-700 group-hover:scale-125" />
          <span className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/20 backdrop-blur-md">
            <PartyPopper className="mi mi-wiggle mi-loop h-6 w-6" />
          </span>
          <span className="relative min-w-0 flex-1">
            <span className="block truncate text-base font-extrabold sm:text-lg">{f.title}</span>
            <span className="block truncate text-xs font-semibold text-white/80 sm:text-sm">{detailLine(f)}</span>
          </span>
          <span className="relative hidden items-center gap-1.5 rounded-full bg-white px-4 py-2 text-sm font-bold text-slate-900 sm:inline-flex">
            สมัครเลย
            <ArrowRight className="mi mi-nudge h-4 w-4" />
          </span>
          <ArrowRight className="mi mi-nudge relative h-5 w-5 sm:hidden" />
        </Link>
      ))}
    </div>
  );
}
