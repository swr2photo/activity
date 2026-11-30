'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, PartyPopper } from 'lucide-react';
import { formatThai } from '@/lib/datetime';

type OpenForm = { slug: string; title: string; closesAt: string | null; capacity: number | null; active: number };

/** แบนเนอร์ชวนสมัคร — แสดงเมื่อมีฟอร์มสมัครที่กำลังเปิดรับ (เช่น รับน้องปี 1) */
export default function OpenSignupBanner() {
  const [forms, setForms] = useState<OpenForm[]>([]);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetch('/api/signup')
        .then((r) => (r.ok ? r.json() : { forms: [] }))
        .then((j) => !cancelled && setForms(j.forms || []))
        .catch(() => {});
    const t = window.setTimeout(load, 600);
    // อัปเดตจำนวนผู้สมัครแบบสดทุก 30 วินาทีขณะเปิดหน้าอยู่
    const id = window.setInterval(() => document.visibilityState === 'visible' && load(), 30_000);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
      window.clearInterval(id);
    };
  }, []);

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
            <span className="block truncate text-xs font-semibold text-white/80 sm:text-sm">
              สมัครแล้ว {f.active.toLocaleString('th-TH')}
              {f.capacity ? `/${f.capacity.toLocaleString('th-TH')}` : ''} คน
              {f.closesAt ? ` · ปิดรับ ${formatThai(new Date(f.closesAt), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}
            </span>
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
