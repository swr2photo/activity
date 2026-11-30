'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  Check,
  ClipboardPenLine,
  Copy,
  Download,
  ExternalLink,
  Inbox,
  PartyPopper,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { adminAuth } from '@/lib/firebaseAdminClient';
import { cn } from '@/lib/utils';
import { formatThai } from '@/lib/datetime';
import { enqueueSnackbar } from '@/lib/toast';
import { formatAnswerForDisplay, type SurveyQuestion, type SurveySection } from '@/lib/surveyModel';
import { useConfirm } from '@/components/providers/ConfirmDialogProvider';
import { PageHeader } from './shared/PageHeader';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import CountUp from '@/components/graphics/CountUp';
import EmptyIllustration from '@/components/graphics/EmptyIllustration';

const SurveyBuilder = dynamic(() => import('./SurveyBuilder'), {
  ssr: false,
  loading: () => <Skeleton className="h-64 rounded-2xl" />,
});

type Eligibility = 'roster' | 'psu' | 'anyone';
type FormStatus = 'open' | 'upcoming' | 'closed' | 'full';
type AppStatus = 'submitted' | 'approved' | 'rejected' | 'cancelled';

type SignupForm = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  isOpen: boolean;
  opensAt: string | null;
  closesAt: string | null;
  eligibility: Eligibility;
  cohort: number | null;
  capacity: number | null;
  allowEdit: boolean;
  form: { sections?: SurveySection[]; questions: SurveyQuestion[] };
  activeCount?: number;
  status?: FormStatus;
};

type Application = {
  id: number;
  studentId: string | null;
  email: string | null;
  title: string | null;
  firstName: string | null;
  lastName: string | null;
  answers: Record<string, string | string[]>;
  otherAnswers: Record<string, string>;
  status: AppStatus;
  adminNote: string | null;
  createdAt: string;
  updatedAt: string;
};

type NotApplied = { student_id: string; title: string | null; first_name: string; last_name: string; linked: boolean };

const STATUS_LABEL: Record<FormStatus, { label: string; variant: 'success' | 'info' | 'secondary' | 'warning' }> = {
  open: { label: 'เปิดรับสมัคร', variant: 'success' },
  upcoming: { label: 'รอเปิด', variant: 'info' },
  closed: { label: 'ปิดรับ', variant: 'secondary' },
  full: { label: 'เต็มแล้ว', variant: 'warning' },
};
const APP_STATUS: Record<AppStatus, { label: string; cls: string }> = {
  submitted: { label: 'ส่งแล้ว', cls: 'bg-sky-500/12 text-sky-700 dark:text-sky-400' },
  approved: { label: 'อนุมัติ', cls: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400' },
  rejected: { label: 'ไม่ผ่าน', cls: 'bg-rose-500/12 text-rose-700 dark:text-rose-400' },
  cancelled: { label: 'ยกเลิกเอง', cls: 'bg-muted text-muted-foreground' },
};
const ELIGIBILITY_LABEL: Record<Eligibility, string> = {
  roster: 'เฉพาะนักศึกษาในรายชื่อ',
  psu: 'บัญชี ม.อ. (@psu.ac.th) ทุกคน',
  anyone: 'ทุกคนที่เข้าสู่ระบบ',
};

/** datetime-local ↔ ISO (ตามเวลาเครื่อง) */
const toLocalInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);

async function api<T>(path: string, init?: RequestInit): Promise<T> {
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

const csvCell = (v: unknown) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};
const downloadCsv = (name: string, rows: unknown[][]) => {
  const blob = new Blob(['﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
};

/** ระบบสมัครเข้าร่วมงาน (เช่น รับน้องปี 1) — สร้างฟอร์ม, ตั้งคำถามเพิ่มเติม, ดู/อนุมัติผู้สมัคร */
export default function SignupFormsPanel() {
  const confirm = useConfirm();
  const [forms, setForms] = useState<SignupForm[] | null>(null);
  const [configured, setConfigured] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const loadForms = useCallback(async () => {
    try {
      const res = await api<{ configured?: boolean; forms: SignupForm[] }>('/api/admin/signup-forms');
      setConfigured(res.configured !== false);
      setForms(res.forms);
      setSelectedId((cur) => cur ?? res.forms[0]?.id ?? null);
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'โหลดฟอร์มไม่สำเร็จ', { variant: 'error' });
      setForms([]);
    }
  }, []);

  useEffect(() => {
    void loadForms();
  }, [loadForms]);

  const createForm = async (preset: 'freshmen' | 'blank') => {
    setCreating(true);
    try {
      const body =
        preset === 'freshmen'
          ? { title: 'สมัครเข้าร่วมงานรับน้องปี 1 (รหัส 69)', slug: `rubnong-69-${Date.now().toString(36).slice(-4)}`, eligibility: 'roster', cohort: 69 }
          : { title: 'ฟอร์มสมัครใหม่', slug: `signup-${Date.now().toString(36)}`, eligibility: 'psu' };
      const res = await api<{ form: SignupForm }>('/api/admin/signup-forms', { method: 'POST', body: JSON.stringify(body) });
      enqueueSnackbar('สร้างฟอร์มแล้ว — ตั้งค่าและเพิ่มคำถาม แล้วเปิดรับสมัคร', { variant: 'success' });
      await loadForms();
      setSelectedId(res.form.id);
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'สร้างฟอร์มไม่สำเร็จ', { variant: 'error' });
    } finally {
      setCreating(false);
    }
  };

  const selected = forms?.find((f) => f.id === selectedId) ?? null;

  return (
    <div className="w-full min-w-0 space-y-5">
      <PageHeader
        title="สมัครเข้าร่วมงาน"
        subtitle="สร้างฟอร์มสมัคร เช่น รับน้องปี 1 — กำหนดคำถามเพิ่มเติม ช่วงเวลา และดูรายชื่อผู้สมัคร"
        icon={<ClipboardPenLine className="h-6 w-6" />}
        actions={
          <>
            <Button onClick={() => void createForm('freshmen')} disabled={creating || !configured} className="motion-trigger shine">
              <PartyPopper className="mi mi-wiggle h-4 w-4" />
              สร้างฟอร์มรับน้องปี 1
            </Button>
            <Button variant="outline" onClick={() => void createForm('blank')} disabled={creating || !configured} className="motion-trigger">
              <Plus className="mi mi-spin h-4 w-4" />
              ฟอร์มว่าง
            </Button>
          </>
        }
      />

      {!configured && (
        <Card className="rounded-2xl">
          <CardContent className="p-5 text-sm text-muted-foreground">
            ยังไม่ได้เชื่อมฐานข้อมูล Neon — ระบบสมัครเก็บข้อมูลใน Neon (Postgres)
          </CardContent>
        </Card>
      )}

      {forms === null ? (
        <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
          <Skeleton className="h-60 rounded-2xl" />
          <Skeleton className="h-96 rounded-2xl" />
        </div>
      ) : forms.length === 0 ? (
        configured && (
          <div className="rounded-3xl border border-dashed border-border py-14 text-center text-sm text-muted-foreground">
            <EmptyIllustration kind="inbox" className="mx-auto mb-3 h-28 w-40 text-foreground" />
            ยังไม่มีฟอร์ม — กด “สร้างฟอร์มรับน้องปี 1” เพื่อเริ่ม
          </div>
        )
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[18rem_1fr]">
          {/* รายการฟอร์ม */}
          <div className="stagger space-y-2 lg:sticky lg:top-20">
            {forms.map((f, i) => {
              const st = STATUS_LABEL[f.status ?? 'closed'];
              const active = f.id === selectedId;
              return (
                <button
                  key={f.id}
                  type="button"
                  style={{ '--i': i } as React.CSSProperties}
                  onClick={() => setSelectedId(f.id)}
                  className={cn(
                    'card-lift w-full rounded-2xl border bg-card p-3.5 text-left shadow-sm',
                    active ? 'border-primary ring-2 ring-primary/20' : 'border-border'
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="line-clamp-2 text-sm font-bold">{f.title}</p>
                    <Badge variant={st.variant} className="shrink-0 text-[10px]">{st.label}</Badge>
                  </div>
                  <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground">/signup/{f.slug}</p>
                  <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                    <Users className="h-3.5 w-3.5" />
                    {f.activeCount ?? 0}
                    {f.capacity ? ` / ${f.capacity}` : ''} คน
                  </p>
                </button>
              );
            })}
          </div>

          {selected && (
            <FormEditor
              key={selected.id}
              form={selected}
              onSaved={() => void loadForms()}
              onDeleted={async () => {
                setSelectedId(null);
                await loadForms();
              }}
              confirm={confirm}
            />
          )}
        </div>
      )}
    </div>
  );
}

function FormEditor({
  form,
  onSaved,
  onDeleted,
  confirm,
}: {
  form: SignupForm;
  onSaved: () => void;
  onDeleted: () => void;
  confirm: ReturnType<typeof useConfirm>;
}) {
  const [tab, setTab] = useState<'settings' | 'questions' | 'applicants'>('settings');
  const [draft, setDraft] = useState<SignupForm>(form);
  const [saving, setSaving] = useState(false);
  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(form), [draft, form]);
  const set = <K extends keyof SignupForm>(k: K, v: SignupForm[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const publicUrl = typeof window !== 'undefined' ? `${window.location.origin}/signup/${draft.slug}` : `/signup/${draft.slug}`;

  const save = async () => {
    setSaving(true);
    try {
      await api(`/api/admin/signup-forms/${form.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          title: draft.title,
          slug: draft.slug,
          description: draft.description,
          isOpen: draft.isOpen,
          opensAt: draft.opensAt,
          closesAt: draft.closesAt,
          eligibility: draft.eligibility,
          cohort: draft.cohort,
          capacity: draft.capacity,
          allowEdit: draft.allowEdit,
          form: draft.form,
        }),
      });
      enqueueSnackbar('บันทึกฟอร์มแล้ว', { variant: 'success' });
      onSaved();
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'บันทึกไม่สำเร็จ', { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    const ok = await confirm({
      title: 'ลบฟอร์มนี้?',
      description: `ฟอร์ม "${form.title}" และใบสมัครทั้งหมด ${form.activeCount ?? 0} รายการจะถูกลบถาวร กู้คืนไม่ได้`,
      confirmText: 'ลบถาวร',
      cancelText: 'ยกเลิก',
      variant: 'destructive',
    });
    if (!ok) return;
    try {
      await api(`/api/admin/signup-forms/${form.id}`, { method: 'DELETE' });
      enqueueSnackbar('ลบฟอร์มแล้ว', { variant: 'success' });
      onDeleted();
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'ลบไม่สำเร็จ', { variant: 'error' });
    }
  };

  return (
    <Card className="min-w-0 overflow-hidden rounded-3xl">
      <div className="flex flex-wrap items-center gap-2 border-b border-border bg-muted/30 p-2">
        {(
          [
            { k: 'settings', label: 'ตั้งค่า' },
            { k: 'questions', label: `คำถามเพิ่มเติม (${draft.form.questions.length})` },
            { k: 'applicants', label: `ผู้สมัคร (${form.activeCount ?? 0})` },
          ] as const
        ).map((t) => (
          <button
            key={t.k}
            type="button"
            onClick={() => setTab(t.k)}
            className={cn(
              'rounded-xl px-3.5 py-2 text-sm font-semibold transition-colors',
              tab === t.k ? 'bg-background text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {t.label}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-2 pr-1">
          {dirty && <span className="hidden text-xs font-semibold text-amber-600 sm:inline">ยังไม่ได้บันทึก</span>}
          {tab !== 'applicants' && (
            <Button size="sm" onClick={() => void save()} disabled={saving || !dirty} className="motion-trigger">
              <Save className="mi mi-pop h-4 w-4" />
              {saving ? 'กำลังบันทึก…' : 'บันทึก'}
            </Button>
          )}
        </div>
      </div>

      <CardContent className="p-4 sm:p-6">
        {tab === 'settings' && (
          <div className="animate-section space-y-5">
            {/* ลิงก์สาธารณะ */}
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-muted/40 p-3 text-sm">
              <span className="font-semibold">ลิงก์สมัคร:</span>
              <code className="min-w-0 flex-1 truncate rounded-lg bg-background px-2 py-1 text-xs">{publicUrl}</code>
              <Button
                size="sm"
                variant="outline"
                className="motion-trigger"
                onClick={async () => {
                  await navigator.clipboard.writeText(publicUrl).catch(() => {});
                  enqueueSnackbar('คัดลอกลิงก์แล้ว', { variant: 'success', autoHideDuration: 2000 });
                }}
              >
                <Copy className="mi mi-pop h-3.5 w-3.5" />
                คัดลอก
              </Button>
              <Button size="sm" variant="outline" asChild className="motion-trigger">
                <a href={`/signup/${form.slug}`} target="_blank" rel="noopener">
                  <ExternalLink className="mi mi-nudge h-3.5 w-3.5" />
                  เปิด
                </a>
              </Button>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-2xl border border-border p-4">
              <div>
                <p className="font-bold">เปิดรับสมัคร</p>
                <p className="text-xs text-muted-foreground">ปิดไว้ระหว่างเตรียมฟอร์ม — เปิดเมื่อพร้อมให้นักศึกษาสมัคร</p>
              </div>
              <Switch checked={draft.isOpen} onCheckedChange={(v) => set('isOpen', v)} aria-label="เปิดรับสมัคร" />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="ชื่อฟอร์ม" className="sm:col-span-2">
                <Input value={draft.title} onChange={(e) => set('title', e.target.value)} maxLength={150} />
              </Field>
              <Field label="ลิงก์ (slug)" hint="a-z, 0-9, - เท่านั้น">
                <Input
                  value={draft.slug}
                  onChange={(e) => set('slug', e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                  maxLength={40}
                />
              </Field>
              <Field label="จำนวนรับสูงสุด" hint="เว้นว่าง = ไม่จำกัด">
                <Input
                  type="number"
                  min={1}
                  value={draft.capacity ?? ''}
                  onChange={(e) => set('capacity', e.target.value ? Number(e.target.value) : null)}
                />
              </Field>
              <Field label="เปิดรับตั้งแต่" hint="เว้นว่าง = ทันทีที่เปิด">
                <Input type="datetime-local" value={toLocalInput(draft.opensAt)} onChange={(e) => set('opensAt', fromLocalInput(e.target.value))} />
              </Field>
              <Field label="ปิดรับเมื่อ" hint="เว้นว่าง = ไม่มีกำหนด">
                <Input type="datetime-local" value={toLocalInput(draft.closesAt)} onChange={(e) => set('closesAt', fromLocalInput(e.target.value))} />
              </Field>
              <Field label="ผู้มีสิทธิ์สมัคร">
                <select
                  value={draft.eligibility}
                  onChange={(e) => set('eligibility', e.target.value as Eligibility)}
                  className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
                >
                  {(Object.keys(ELIGIBILITY_LABEL) as Eligibility[]).map((k) => (
                    <option key={k} value={k}>
                      {ELIGIBILITY_LABEL[k]}
                    </option>
                  ))}
                </select>
              </Field>
              {draft.eligibility === 'roster' && (
                <Field label="รุ่น (2 หลักแรกของรหัส)" hint="เช่น 69 = นักศึกษาปี 1">
                  <Input
                    type="number"
                    min={50}
                    max={99}
                    value={draft.cohort ?? ''}
                    onChange={(e) => set('cohort', e.target.value ? Number(e.target.value) : null)}
                  />
                </Field>
              )}
              <Field label="รายละเอียดงาน" className="sm:col-span-2">
                <Textarea
                  rows={4}
                  value={draft.description ?? ''}
                  onChange={(e) => set('description', e.target.value)}
                  placeholder="วัน เวลา สถานที่ สิ่งที่ต้องเตรียม ฯลฯ"
                />
              </Field>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-2xl border border-border p-4">
              <div>
                <p className="font-bold">อนุญาตให้แก้ไขคำตอบหลังส่ง</p>
                <p className="text-xs text-muted-foreground">ผู้สมัครแก้ไขได้จนกว่าจะปิดรับสมัคร</p>
              </div>
              <Switch checked={draft.allowEdit} onCheckedChange={(v) => set('allowEdit', v)} aria-label="อนุญาตให้แก้ไข" />
            </div>

            <div className="flex justify-end border-t border-border pt-4">
              <Button variant="ghost" onClick={() => void remove()} className="motion-trigger text-rose-600 hover:bg-rose-500/10 hover:text-rose-600">
                <Trash2 className="mi mi-shake h-4 w-4" />
                ลบฟอร์ม
              </Button>
            </div>
          </div>
        )}

        {tab === 'questions' && (
          <div className="animate-section space-y-3">
            <p className="text-sm text-muted-foreground">
              ชื่อ-นามสกุลและรหัสนักศึกษาดึงจากบัญชีให้อัตโนมัติ — เพิ่มเฉพาะข้อมูลอื่นที่ต้องการ เช่น ชื่อเล่น เบอร์โทร ไซซ์เสื้อ
              แพ้อาหาร/ยา ผู้ติดต่อฉุกเฉิน
            </p>
            <SurveyBuilder
              value={{ title: draft.title, sections: draft.form.sections, questions: draft.form.questions }}
              onChange={(next) => set('form', { sections: next.sections, questions: next.questions })}
            />
          </div>
        )}

        {tab === 'applicants' && <Applicants form={form} />}
      </CardContent>
    </Card>
  );
}

function Field({ label, hint, className, children }: { label: string; hint?: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <Label className="text-sm font-semibold">{label}</Label>
      {children}
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Applicants({ form }: { form: SignupForm }) {
  const [apps, setApps] = useState<Application[] | null>(null);
  const [notApplied, setNotApplied] = useState<NotApplied[]>([]);
  const [filter, setFilter] = useState<'all' | AppStatus | 'not_applied'>('all');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [expanded, setExpanded] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (silent = false) => {
      try {
        const res = await api<{ applications: Application[]; notApplied: NotApplied[] }>(
          `/api/admin/signup-forms/${form.id}/applications`
        );
        setApps(res.applications);
        setNotApplied(res.notApplied || []);
      } catch (e: any) {
        if (!silent) enqueueSnackbar(e?.message || 'โหลดผู้สมัครไม่สำเร็จ', { variant: 'error' });
        setApps((a) => a ?? []);
      }
    },
    [form.id]
  );

  useEffect(() => {
    void load();
    // อัปเดตสด: ดึงใหม่ทุก 15 วินาทีขณะเปิดหน้าอยู่
    const id = window.setInterval(() => document.visibilityState === 'visible' && void load(true), 15_000);
    return () => window.clearInterval(id);
  }, [load]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { submitted: 0, approved: 0, rejected: 0, cancelled: 0 };
    apps?.forEach((a) => (c[a.status] = (c[a.status] || 0) + 1));
    return c;
  }, [apps]);

  const s = q.trim().toLowerCase();
  const list = useMemo(() => {
    if (!apps) return [];
    return apps.filter(
      (a) =>
        (filter === 'all' ? a.status !== 'cancelled' : a.status === filter) &&
        (!s || `${a.studentId} ${a.firstName} ${a.lastName} ${a.email}`.toLowerCase().includes(s))
    );
  }, [apps, filter, s]);
  const notAppliedList = useMemo(
    () => notApplied.filter((r) => !s || `${r.student_id} ${r.first_name} ${r.last_name}`.toLowerCase().includes(s)),
    [notApplied, s]
  );

  const setStatus = async (ids: number[], status: AppStatus) => {
    if (!ids.length) return;
    setBusy(true);
    try {
      await api(`/api/admin/signup-forms/${form.id}/applications`, { method: 'PATCH', body: JSON.stringify({ ids, status }) });
      enqueueSnackbar(`อัปเดต ${ids.length} รายการเป็น "${APP_STATUS[status].label}"`, { variant: 'success' });
      setSelected(new Set());
      await load(true);
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'อัปเดตไม่สำเร็จ', { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = () => {
    const qs = form.form.questions;
    if (filter === 'not_applied') {
      downloadCsv(`ยังไม่สมัคร_${form.slug}.csv`, [
        ['รหัสนักศึกษา', 'คำนำหน้า', 'ชื่อ', 'นามสกุล', 'เคยเข้าระบบ'],
        ...notAppliedList.map((r) => [r.student_id, r.title, r.first_name, r.last_name, r.linked ? 'ใช่' : 'ยังไม่เคย']),
      ]);
      return;
    }
    downloadCsv(`ผู้สมัคร_${form.slug}.csv`, [
      ['รหัสนักศึกษา', 'คำนำหน้า', 'ชื่อ', 'นามสกุล', 'อีเมล', 'สถานะ', 'สมัครเมื่อ', ...qs.map((x) => x.question)],
      ...list.map((a) => [
        a.studentId,
        a.title,
        a.firstName,
        a.lastName,
        a.email,
        APP_STATUS[a.status].label,
        formatThai(new Date(a.createdAt), { dateStyle: 'medium', timeStyle: 'short' }),
        ...qs.map((x) => formatAnswerForDisplay(x, a.answers[x.id], a.otherAnswers[x.id])),
      ]),
    ]);
  };

  if (apps === null) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-14 rounded-xl" />
        ))}
      </div>
    );
  }

  return (
    <div className="animate-section space-y-4">
      <div className="stagger grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          { k: 'all', label: 'สมัครแล้ว', value: (apps.length || 0) - counts.cancelled, cls: 'from-blue-500 to-cyan-500' },
          { k: 'approved', label: 'อนุมัติ', value: counts.approved, cls: 'from-emerald-500 to-teal-500' },
          { k: 'submitted', label: 'รอตรวจ', value: counts.submitted, cls: 'from-sky-500 to-indigo-500' },
          ...(form.eligibility === 'roster'
            ? [{ k: 'not_applied', label: 'ยังไม่สมัคร', value: notApplied.length, cls: 'from-amber-500 to-orange-500' }]
            : [{ k: 'cancelled', label: 'ยกเลิกเอง', value: counts.cancelled, cls: 'from-slate-400 to-slate-500' }]),
        ].map((c, i) => (
          <button
            key={c.k}
            type="button"
            style={{ '--i': i } as React.CSSProperties}
            onClick={() => setFilter(c.k as typeof filter)}
            className={cn(
              'relative overflow-hidden rounded-2xl border bg-card p-3 text-left transition-colors',
              filter === c.k ? 'border-primary ring-2 ring-primary/20' : 'border-border hover:border-primary/40'
            )}
          >
            <span aria-hidden className={cn('absolute inset-x-0 top-0 h-1 bg-gradient-to-r', c.cls)} />
            <p className="text-2xl font-extrabold tabular-nums">
              <CountUp value={c.value} />
            </p>
            <p className="text-xs font-semibold text-muted-foreground">{c.label}</p>
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหารหัส ชื่อ หรืออีเมล…" className="pl-9" />
        </div>
        <Button variant="outline" onClick={() => void load()} className="motion-trigger">
          <RefreshCw className="mi mi-spin h-4 w-4" />
          รีเฟรช
        </Button>
        <Button variant="outline" onClick={exportCsv} className="motion-trigger text-emerald-600">
          <Download className="mi mi-bounce h-4 w-4" />
          CSV
        </Button>
      </div>

      {selected.size > 0 && filter !== 'not_applied' && (
        <div className="flex animate-fade-down flex-wrap items-center gap-2 rounded-2xl border border-primary/30 bg-primary/5 p-2.5 text-sm">
          <span className="px-1 font-semibold">เลือก {selected.size} รายการ</span>
          <Button size="sm" disabled={busy} onClick={() => void setStatus([...selected], 'approved')} className="bg-emerald-600 text-white hover:bg-emerald-700">
            <Check className="h-3.5 w-3.5" /> อนุมัติ
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void setStatus([...selected], 'rejected')}>
            <X className="h-3.5 w-3.5" /> ไม่ผ่าน
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void setStatus([...selected], 'submitted')}>
            คืนเป็นรอตรวจ
          </Button>
          <button type="button" className="ml-auto px-2 text-xs text-muted-foreground hover:underline" onClick={() => setSelected(new Set())}>
            ล้างการเลือก
          </button>
        </div>
      )}

      {filter === 'not_applied' ? (
        notAppliedList.length === 0 ? (
          <EmptyState text="ทุกคนในรายชื่อสมัครแล้ว 🎉" />
        ) : (
          <div className="overflow-hidden rounded-2xl border border-border">
            <div className="max-h-[60vh] divide-y divide-border overflow-y-auto">
              {notAppliedList.map((r) => (
                <div key={r.student_id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <UserPlus className="h-4 w-4 shrink-0 text-amber-500" />
                  <span className="min-w-0 flex-1 truncate font-semibold">
                    {r.title ?? ''}
                    {r.first_name} {r.last_name}
                  </span>
                  <span className="font-mono text-xs text-muted-foreground">{r.student_id}</span>
                  <span className="hidden w-28 text-right text-[11px] text-muted-foreground sm:block">
                    {r.linked ? 'เคยเข้าระบบ' : 'ยังไม่เคยเข้าระบบ'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )
      ) : list.length === 0 ? (
        <EmptyState text="ยังไม่มีผู้สมัครในหมวดนี้" />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border">
          <div className="max-h-[65vh] divide-y divide-border overflow-y-auto">
            {list.map((a) => {
              const open = expanded === a.id;
              return (
                <div key={a.id} className={cn('text-sm', open && 'bg-primary/[0.03]')}>
                  <div className="flex items-center gap-3 px-4 py-2.5">
                    <input
                      type="checkbox"
                      aria-label="เลือก"
                      checked={selected.has(a.id)}
                      onChange={(e) =>
                        setSelected((prev) => {
                          const n = new Set(prev);
                          if (e.target.checked) n.add(a.id);
                          else n.delete(a.id);
                          return n;
                        })
                      }
                      className="h-4 w-4 accent-[hsl(var(--primary))]"
                    />
                    <button type="button" onClick={() => setExpanded(open ? null : a.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">
                          {a.title ?? ''}
                          {a.firstName} {a.lastName}
                        </span>
                        <span className="block truncate font-mono text-xs text-muted-foreground">{a.studentId || a.email}</span>
                      </span>
                      <span className={cn('shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold', APP_STATUS[a.status].cls)}>
                        {APP_STATUS[a.status].label}
                      </span>
                      <span className="hidden w-32 shrink-0 text-right text-[11px] text-muted-foreground sm:block">
                        {formatThai(new Date(a.createdAt), { dateStyle: 'short', timeStyle: 'short' })}
                      </span>
                    </button>
                  </div>
                  {open && (
                    <div className="animate-fade-down space-y-2 border-t border-border px-4 py-3 pl-11">
                      {form.form.questions.length === 0 ? (
                        <p className="text-xs text-muted-foreground">ฟอร์มนี้ไม่มีคำถามเพิ่มเติม</p>
                      ) : (
                        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
                          {form.form.questions.map((qq) => (
                            <div key={qq.id} className="min-w-0">
                              <dt className="text-[11px] font-semibold text-muted-foreground">{qq.question}</dt>
                              <dd className="break-words">{formatAnswerForDisplay(qq, a.answers[qq.id], a.otherAnswers[qq.id]) || '—'}</dd>
                            </div>
                          ))}
                        </dl>
                      )}
                      <div className="flex flex-wrap gap-2 pt-1">
                        <Button size="sm" disabled={busy || a.status === 'approved'} onClick={() => void setStatus([a.id], 'approved')} className="h-8 bg-emerald-600 text-white hover:bg-emerald-700">
                          <Check className="h-3.5 w-3.5" /> อนุมัติ
                        </Button>
                        <Button size="sm" variant="outline" disabled={busy || a.status === 'rejected'} onClick={() => void setStatus([a.id], 'rejected')} className="h-8">
                          <X className="h-3.5 w-3.5" /> ไม่ผ่าน
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-border py-10 text-center text-sm text-muted-foreground">
      <Inbox className="mx-auto mb-2 h-8 w-8 animate-float opacity-50" />
      {text}
    </div>
  );
}
