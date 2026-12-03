'use client';

import Link from 'next/link';
import { ArrowRight, ClipboardPenLine } from 'lucide-react';
import { SIGNUP_ROLE_LABEL, useOpenSignupForms } from '@/lib/useOpenSignupForms';

/**
 * การ์ดเล็กบนหน้าแรก: บอกว่ามีงานเปิดรับสมัครกี่งาน แล้วพาไปหน้า /signup
 * (สีเรียบ ไม่แย่งความสนใจจากรายการกิจกรรม — รายละเอียดทั้งหมดอยู่ในหน้า /signup)
 */
export default function OpenSignupBanner() {
  const { forms } = useOpenSignupForms({ delayMs: 600 });
  if (forms.length === 0) return null;

  const names = forms
    .slice(0, 3)
    .map((f) => (f.role !== 'participant' ? `${SIGNUP_ROLE_LABEL[f.role]}: ${f.title}` : f.title));

  return (
    <Link
      href="/signup"
      className="motion-trigger card-lift group mb-4 flex animate-fade-up items-center gap-3 rounded-2xl border border-[var(--page-border)] bg-card p-3 shadow-[var(--page-shadow)] sm:gap-4 sm:p-4"
    >
      <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <ClipboardPenLine className="mi mi-wiggle h-5 w-5" />
        <span aria-hidden className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-card bg-emerald-500" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold text-[var(--page-text)] sm:text-base">
          เปิดรับสมัคร {forms.length} งาน
        </span>
        <span className="block truncate text-xs text-[var(--page-text-secondary)] sm:text-sm">
          {names.join(' · ')}
          {forms.length > 3 ? ` และอีก ${forms.length - 3} งาน` : ''}
        </span>
      </span>
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--page-border)] px-3 py-1.5 text-xs font-semibold text-[var(--page-text)] transition-colors group-hover:border-primary/40 group-hover:text-primary sm:text-sm">
        <span className="hidden sm:inline">ดูและสมัคร</span>
        <ArrowRight className="mi mi-nudge h-4 w-4" />
      </span>
    </Link>
  );
}
