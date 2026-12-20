'use client';

import React from 'react';
import { adminAuth } from '@/lib/firebaseAdminClient';
import { cn } from '@/lib/utils';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import type { SignupApplication, SignupForm } from '@/lib/signup';

export type FormStatus = 'open' | 'upcoming' | 'closed' | 'full';
export type AppStatus = SignupApplication['status'];
export type AdminForm = SignupForm & { activeCount?: number; declinedCount?: number; status?: FormStatus };
export type AdminApplication = Omit<SignupApplication, 'formId'> & { checkinCode?: string };

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const token = await adminAuth.currentUser?.getIdToken();
  const res = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init?.headers || {}) },
    cache: 'no-store',
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((json as any).error || `HTTP ${res.status}`);
  return json as T;
}

/** ข้อมูลที่ PUT /api/admin/signup-forms/:id ต้องการ (ส่งทั้งชุดทุกครั้ง) */
export const toPayload = (f: SignupForm) => ({
  title: f.title,
  slug: f.slug,
  description: f.description,
  isOpen: f.isOpen,
  opensAt: f.opensAt,
  closesAt: f.closesAt,
  eligibility: f.eligibility,
  cohort: f.cohort,
  idPrefixes: f.idPrefixes,
  eligibilityRules: f.eligibilityRules ?? {},
  capacity: f.capacity,
  allowEdit: f.allowEdit,
  editUntil: f.editUntil,
  eventKey: f.eventKey,
  role: f.role,
  pairKind: f.pairKind ?? 'code',
  rsvpEnabled: f.rsvpEnabled,
  rsvpQuestion: f.rsvpQuestion,
  autoApprove: f.autoApprove,
  showCount: f.showCount,
  confirmMessage: f.confirmMessage,
  accent: f.accent,
  contactInfo: f.contactInfo,
  eventStartsAt: f.eventStartsAt,
  eventEndsAt: f.eventEndsAt,
  eventLocation: f.eventLocation,
  eventRoom: f.eventRoom,
  eventMapUrl: f.eventMapUrl,
  eventDress: f.eventDress,
  eventBring: f.eventBring,
  eventSchedule: f.eventSchedule ?? [],
  clueQuestionIds: f.clueQuestionIds,
  clueWindow: f.clueWindow ?? { separate: false, isOpen: false, opensAt: null, closesAt: null, allowedPrefixes: [] },
  linkedActivityCode: f.linkedActivityCode ?? null,
  form: f.form,
});

const csvCell = (v: unknown) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};
export const downloadCsv = (name: string, rows: unknown[][]) => {
  const blob = new Blob(['﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
};

/**
 * รุ่นของนักศึกษาปี 1 ในปีการศึกษาปัจจุบัน (2 หลักท้ายของปี พ.ศ.) — ปีการศึกษาเริ่มราวเดือนมิถุนายน
 * เช่น ธ.ค. 2569 → 69, มี.ค. 2570 → 69
 */
export function firstYearCohort(now = new Date()): number {
  const be = now.getFullYear() + 543;
  return (now.getMonth() >= 5 ? be : be - 1) % 100;
}
/** รุ่น → ชั้นปี เช่น 69 → "ปี 1", 67 → "ปี 3" (นอกช่วงปี 1–8 แสดงเป็นรุ่น) */
export function yearLabel(cohort: number): string {
  const y = firstYearCohort() - cohort + 1;
  return y >= 1 && y <= 8 ? `ปี ${y}` : `รุ่น ${cohort}`;
}

/** datetime-local ↔ ISO (ตามเวลาเครื่อง) */
export const toLocalInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);

export function Field({ label, hint, className, children }: { label: string; hint?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <Label className="text-sm font-semibold">{label}</Label>
      {children}
      {hint && <p className="text-[11px] leading-relaxed text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** กลุ่มการตั้งค่า (หัวข้อ + ไอคอน) */
export function Group({
  icon,
  title,
  description,
  children,
  className,
}: {
  icon: React.ReactNode;
  title: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('rounded-2xl border border-border bg-card/60 p-4 sm:p-5', className)}>
      <header className="mb-4 flex items-start gap-3">
        <span className="flex h-6 shrink-0 items-center text-primary [&_svg]:h-5 [&_svg]:w-5">{icon}</span>
        <div className="min-w-0">
          <h3 className="font-bold leading-tight">{title}</h3>
          {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
        </div>
      </header>
      {children}
    </section>
  );
}

export function ToggleRow({
  title,
  description,
  checked,
  onChange,
}: {
  title: string;
  description?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl px-1 py-2">
      <span className="min-w-0">
        <span className="block text-sm font-semibold">{title}</span>
        {description && <span className="block text-xs text-muted-foreground">{description}</span>}
      </span>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={title} />
    </label>
  );
}

export const selectCls = 'h-10 w-full rounded-xl border border-input bg-background px-3 text-sm';

/** ปุ่มเลือกแบบแบ่งช่อง */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: React.ReactNode }[];
  className?: string;
}) {
  return (
    <div role="radiogroup" className={cn('flex flex-wrap gap-1 rounded-xl bg-muted/60 p-1', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'inline-flex flex-1 items-center justify-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
            value === o.value ? 'bg-background text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground'
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
