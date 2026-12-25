'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  Check,
  CheckCircle2,
  ClipboardPenLine,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  Inbox,
  Lightbulb,
  Megaphone,
  MessageSquareHeart,
  Network,
  PartyPopper,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  IdCard,
  BadgeCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatThai } from '@/lib/datetime';
import { enqueueSnackbar } from '@/lib/toast';
import { formatAnswerForDisplay, type SurveyAnswerValue } from '@/lib/surveyModel';
import { SurveyFields } from '@/components/activity/SurveyFields';
import { clearLocalDraft, formatDraftTime, loadLocalDraft, saveLocalDraft } from '@/lib/formDraft';
import { ACCENT_OPTIONS, ACCENT_PALETTE, accentVars } from '@/lib/signupTheme';
import EventDetails, { hasEventDetails } from '@/components/event/EventDetails';
import { ContactAnswerLinks } from '@/components/event/ContactLinksBar';
import { useRealtimeSignal } from '@/lib/useRealtimeSignal';
import type { FormRole } from '@/lib/signup';
import { buddyRoleLabel, DEFAULT_CLUE_WINDOW, pairLabels, type ClueWindow, type PairKind } from '@/lib/signupBuddy';
import { guessNicknameQuestionId } from '@/lib/eventCardDesign';
import { openBarcodeRosterPrint } from '@/lib/printBarcodeRoster';
import { extractStudentId } from '@/lib/scan/studentCode';
import BarcodeBadge from './BarcodeBadge';
import { useConfirm } from '@/components/providers/ConfirmDialogProvider';
import { PageHeader } from './shared/PageHeader';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { CustomSelect } from '@/components/ui/custom-select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import CountUp from '@/components/graphics/CountUp';
import EmptyIllustration from '@/components/graphics/EmptyIllustration';
import EligibilityConfigurator from './signup/EligibilityConfigurator';
import PlaceSearchInput from '@/components/maps/PlaceSearchInput';
import ScheduleEditor from './signup/ScheduleEditor';
import {
  api,
  downloadCsv,
  Field,
  fromLocalInput,
  Group,
  Segmented,
  toLocalInput,
  toPayload,
  ToggleRow,
  firstYearCohort,
  yearLabel,
  type AdminApplication,
  type AdminForm,
  type AppStatus,
  type FormStatus,
} from './signup/shared';
import type { PendingCover } from './signup/CoverUploader';
import {
  AddApplicationDialog,
  ImportApplicationsDialog,
} from './signup/SignupApplicationModals';
import { DateTimeField } from '@/components/ui/date-time-field';

const SurveyBuilder = dynamic(() => import('./SurveyBuilder'), { ssr: false, loading: () => <Skeleton className="h-64 rounded-2xl" /> });
const SheetsShare = dynamic(() => import('./signup/SheetsShare'), { ssr: false, loading: () => <Skeleton className="h-80 rounded-2xl" /> });
const EventMatchPanel = dynamic(() => import('./signup/EventMatchPanel'), { ssr: false, loading: () => <Skeleton className="h-96 rounded-2xl" /> });
const CoverUploader = dynamic(() => import('./signup/CoverUploader'), { ssr: false, loading: () => <Skeleton className="aspect-[16/6] w-full rounded-xl" /> });
const AnnouncementsPanel = dynamic(() => import('./signup/AnnouncementsPanel'), { ssr: false, loading: () => <Skeleton className="h-64 rounded-2xl" /> });
const EventCardDesigner = dynamic(() => import('./signup/EventCardDesigner'), { ssr: false, loading: () => <Skeleton className="h-[32rem] rounded-2xl" /> });
const ApplicantCardDialog = dynamic(() => import('./signup/ApplicantCardDialog'), { ssr: false });
const SpecialCardsPanel = dynamic(() => import('./signup/SpecialCardsPanel'), { ssr: false, loading: () => <Skeleton className="h-96 rounded-2xl" /> });
const MasterSheetPanel = dynamic(() => import('./signup/MasterSheetPanel'), { ssr: false, loading: () => <Skeleton className="h-96 rounded-2xl" /> });

type NotApplied = { student_id: string; title: string | null; first_name: string; last_name: string; linked: boolean };
type ActivityOption = {
  activityCode: string;
  activityName: string;
  startDateTime?: string | null;
  endDateTime?: string | null;
  isActive?: boolean;
  surveyConfig?: { enabled?: boolean; questions?: unknown[] } | null;
};

const STATUS_LABEL: Record<FormStatus, { label: string; variant: 'success' | 'info' | 'secondary' | 'warning' }> = {
  open: { label: 'เปิดรับสมัคร', variant: 'success' },
  upcoming: { label: 'รอเปิด', variant: 'info' },
  closed: { label: 'ปิดรับ', variant: 'secondary' },
  full: { label: 'เต็มแล้ว', variant: 'warning' },
};
const APP_STATUS: Record<AppStatus, { label: string; cls: string }> = {
  submitted: { label: 'ส่งแล้ว', cls: 'bg-primary/12 text-primary ' },
  approved: { label: 'อนุมัติ', cls: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400' },
  rejected: { label: 'ไม่ผ่าน', cls: 'bg-rose-500/12 text-rose-700 dark:text-rose-400' },
  cancelled: { label: 'ยกเลิกเอง', cls: 'bg-muted text-muted-foreground' },
};
const ROLE_UI: Record<FormRole, { label: string; cls: string }> = {
  participant: { label: 'ทั่วไป', cls: 'bg-slate-500/12 text-muted-foreground ' },
  junior: { label: 'น้องรหัส', cls: 'bg-primary/12 text-primary ' },
  senior: { label: 'พี่รหัส', cls: 'bg-primary/12 text-primary ' },
};
const DEFAULT_RSVP = 'จะเข้าร่วมงานรับน้องหรือไม่?';

/** ระบบสมัครเข้าร่วมงาน — ฟอร์มน้อง/พี่, ตั้งค่าละเอียด, แชร์ Google Sheets, จับคู่พี่-น้อง และบัตรเข้างาน */
export default function SignupFormsPanel() {
  const [forms, setForms] = useState<AdminForm[] | null>(null);
  const [activities, setActivities] = useState<ActivityOption[]>([]);
  const [configured, setConfigured] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [view, setView] = useState<'forms' | 'sheets' | 'announcements'>('forms');
  const [sheetEventKey, setSheetEventKey] = useState<string>('');

  const loadForms = useCallback(async () => {
    try {
      const res = await api<{ configured?: boolean; forms: AdminForm[] }>('/api/admin/signup-forms');
      setConfigured(res.configured !== false);
      setForms(res.forms);
      setSelectedId((cur) => (cur && res.forms.some((f) => f.id === cur) ? cur : res.forms[0]?.id ?? null));
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'โหลดฟอร์มไม่สำเร็จ', { variant: 'error' });
      setForms((f) => f ?? []);
    }
  }, []);

  useEffect(() => {
    void loadForms();
  }, [loadForms]);
  useEffect(() => {
    let alive = true;
    api<{ activities?: ActivityOption[] }>('/api/admin/activities')
      .then((res) => {
        if (alive && Array.isArray(res.activities)) setActivities(res.activities);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  // อัปเดตสด: จำนวนผู้สมัคร/สถานะฟอร์มเปลี่ยน → ดึงรายการใหม่ทันที
  useRealtimeSignal(['signup-forms'], () => void loadForms());

  const patchForm = (next: AdminForm) => setForms((list) => list?.map((f) => (f.id === next.id ? { ...f, ...next } : f)) ?? null);
  const eventKeys = useMemo(() => [...new Set((forms ?? []).map((f) => f.eventKey).filter(Boolean) as string[])], [forms]);
  const selected = forms?.find((f) => f.id === selectedId) ?? null;

  return (
    <div className="w-full min-w-0 space-y-5">
      <PageHeader
        title="สมัครเข้าร่วมงาน"
        subtitle="ฟอร์มน้องรหัส–พี่รหัสได้ทุกชั้นปี ตั้งค่าละเอียด แชร์ Google Sheets จับคู่สายรหัส ออกบัตรเข้างาน และประกาศข่าว"
        icon={<ClipboardPenLine className="h-6 w-6" />}
        actions={
          view === 'forms' ? (
            <Button onClick={() => setCreateOpen(true)} disabled={!configured} className="motion-trigger shine">
              <Plus className="mi mi-spin h-4 w-4" />
              สร้างฟอร์ม
            </Button>
          ) : undefined
        }
      />

      <div role="tablist" aria-label="มุมมอง" className="flex max-w-full gap-1 overflow-x-auto rounded-2xl border border-border bg-muted/40 p-1 [scrollbar-width:none] sm:inline-flex [&::-webkit-scrollbar]:hidden">
        {(
          [
            { k: 'forms', label: 'ฟอร์มสมัคร', icon: ClipboardPenLine },
            { k: 'sheets', label: 'ชีตรวม Sheets', icon: FileSpreadsheet },
            { k: 'announcements', label: 'ประกาศ', icon: Megaphone },
          ] as const
        ).map((t) => (
          <button
            key={t.k}
            type="button"
            role="tab"
            aria-selected={view === t.k}
            onClick={() => setView(t.k)}
            className={cn(
              'motion-trigger inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 text-sm font-semibold transition-colors sm:px-4',
              view === t.k ? 'bg-background text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <t.icon className="mi mi-wiggle h-4 w-4" />
            {t.label}
          </button>
        ))}
      </div>

      {view === 'sheets' && configured && (
        <MasterSheetPanel
          eventKey={sheetEventKey || eventKeys[0] || '_all'}
          eventKeys={eventKeys}
          onSelectEventKey={setSheetEventKey}
        />
      )}

      {view === 'announcements' && configured && <AnnouncementsPanel forms={forms ?? []} eventKeys={eventKeys} />}

      <CreateFormDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        forms={forms ?? []}
        eventKeys={eventKeys}
        onCreated={async (id) => {
          await loadForms();
          setSelectedId(id);
        }}
      />

      {!configured && (
        <Card className="rounded-2xl">
          <CardContent className="p-5 text-sm text-muted-foreground">ยังไม่ได้เชื่อมฐานข้อมูล PostgreSQL — ระบบสมัครเก็บข้อมูลใน PostgreSQL (DATABASE_URL)</CardContent>
        </Card>
      )}

      {view !== 'forms' ? null : forms === null ? (
        <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
          <Skeleton className="h-60 rounded-2xl" />
          <Skeleton className="h-96 rounded-2xl" />
        </div>
      ) : forms.length === 0 ? (
        configured && (
          <div className="rounded-3xl border border-dashed border-border py-14 text-center text-sm text-muted-foreground">
            <EmptyIllustration kind="inbox" className="mx-auto mb-3 h-28 w-40 text-foreground" />
            ยังไม่มีฟอร์ม — กด “สร้างฟอร์ม” เพื่อเริ่ม
          </div>
        )
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[18rem_1fr]">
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
                    'card-lift w-full rounded-2xl border p-3.5 text-left transition-all cursor-pointer',
                    active
                      ? 'border-primary bg-primary/[0.04] ring-2 ring-primary/15 shadow-xs'
                      : 'border-border bg-card hover:border-primary/30 hover:bg-muted/25 shadow-xs'
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="line-clamp-2 text-sm font-bold">{f.title}</p>
                    <Badge variant={st.variant} className="shrink-0 text-[10px]">
                      {st.label}
                    </Badge>
                  </div>
                  <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground">/signup/{f.slug}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                    <span className={cn('rounded-md px-1.5 py-0.5 text-[10px] font-bold', ROLE_UI[f.role].cls)}>
                      {f.role === 'participant' ? ROLE_UI[f.role].label : buddyRoleLabel(f.role, f.pairKind)}
                    </span>
                    {f.eventKey && <span className="truncate rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10px]">{f.eventKey}</span>}
                    <span className="ml-auto flex items-center gap-1">
                      <Users className="h-3.5 w-3.5" />
                      {f.activeCount ?? 0}
                      {f.capacity ? `/${f.capacity}` : ''}
                      {f.rsvpEnabled && f.declinedCount ? <span className="font-normal"> · ไม่มา {f.declinedCount}</span> : null}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {selected && (
            <FormEditor
              key={selected.id}
              form={selected}
              eventKeys={eventKeys}
              activities={activities}
              onSaved={patchForm}
              onFormChange={patchForm}
              onDeleted={async () => {
                setSelectedId(null);
                await loadForms();
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------------------------- สร้างฟอร์ม ---------------------------------- */

type Preset = 'junior' | 'senior' | 'general';
const PRESETS: Record<Preset, { icon: React.ElementType; title: string; desc: string; cohort: number | null }> = {
  junior: { icon: PartyPopper, title: 'น้องรหัส', desc: 'รุ่นน้อง ชั้นปีใดก็ได้ — ตอบรับเข้าร่วม + ข้อมูลน้อง', cohort: firstYearCohort() },
  senior: { icon: GraduationCap, title: 'พี่รหัส', desc: 'รุ่นพี่ ชั้นปีใดก็ได้ — ตอบรับเข้าร่วม + คำใบ้ให้น้องรหัส', cohort: firstYearCohort() - 1 },
  general: { icon: FileText, title: 'ทั่วไป', desc: 'ฟอร์มว่างสำหรับงานอื่น ๆ', cohort: null },
};

function CreateFormDialog({
  open,
  onOpenChange,
  forms,
  eventKeys,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  forms: AdminForm[];
  eventKeys: string[];
  onCreated: (id: string) => Promise<void>;
}) {
  const [preset, setPreset] = useState<Preset>('senior');
  const [cohort, setCohort] = useState(firstYearCohort() - 1);
  // น้องรหัสปี 1 ตรวจจากรายชื่อที่นำเข้าได้ / ชั้นปีอื่นตรวจจากรหัสนักศึกษาที่ขึ้นต้นตามรุ่น
  const [useRoster, setUseRoster] = useState(false);
  const [eventKey, setEventKey] = useState('');
  const [linkId, setLinkId] = useState('');
  const [busy, setBusy] = useState(false);

  // ฟอร์มเดิมที่ยังไม่อยู่ในงานใด — เสนอให้เชื่อมเป็นอีกฝั่งของงานนี้ (เช่น ฟอร์มรับน้องปี 1 ที่สร้างไว้ก่อน)
  const linkable = useMemo(() => forms.filter((f) => !f.eventKey && f.role === 'participant'), [forms]);

  useEffect(() => {
    if (!open) return;
    setEventKey((k) => k || eventKeys[0] || `sairahat-${firstYearCohort()}`);
    const guess = linkable.find((f) => f.cohort === 69 || /รับน้อง/.test(f.title));
    setLinkId(guess?.id ?? '');
  }, [open, eventKeys, linkable]);
  useEffect(() => setCohort(PRESETS[preset].cohort ?? 0), [preset]);
  useEffect(() => setUseRoster(preset === 'junior' && cohort === firstYearCohort()), [preset, cohort]);

  const create = async () => {
    setBusy(true);
    try {
      const rand = Date.now().toString(36).slice(-4);
      const key = eventKey.trim().toLowerCase().replace(/[^a-z0-9-]/g, '') || null;
      const body =
        preset === 'junior'
          ? {
              title: `น้องรหัส ${cohort} (${yearLabel(cohort)}) ลงทะเบียนเข้าร่วมงาน`,
              slug: `nong-${cohort}-${rand}`,
              ...(useRoster ? { eligibility: 'roster', cohort } : { eligibility: 'prefix', idPrefixes: [String(cohort)] }),
              role: 'junior',
              eventKey: key,
              rsvpEnabled: true,
            }
          : preset === 'senior'
            ? {
                title: `พี่รหัส ${cohort} (${yearLabel(cohort)}) ลงทะเบียนเข้าร่วมงาน`,
                slug: `pee-${cohort}-${rand}`,
                eligibility: 'prefix',
                idPrefixes: [String(cohort)],
                role: 'senior',
                eventKey: key,
                rsvpEnabled: true,
              }
            : { title: 'ฟอร์มสมัครใหม่', slug: `signup-${Date.now().toString(36)}`, eligibility: 'psu', role: 'participant' };
      const res = await api<{ form: AdminForm }>('/api/admin/signup-forms', { method: 'POST', body: JSON.stringify(body) });

      const link = preset !== 'general' && key ? linkable.find((f) => f.id === linkId) : undefined;
      if (link) {
        await api(`/api/admin/signup-forms/${link.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            ...toPayload(link),
            role: preset === 'senior' ? 'junior' : 'senior',
            eventKey: key,
            rsvpEnabled: true,
            rsvpQuestion: link.rsvpQuestion || DEFAULT_RSVP,
          }),
        });
      }
      enqueueSnackbar(link ? `สร้างฟอร์มแล้ว และเชื่อม “${link.title}” เข้างานเดียวกัน` : 'สร้างฟอร์มแล้ว — ตรวจคำถามแล้วเปิดรับสมัคร', { variant: 'success' });
      onOpenChange(false);
      await onCreated(res.form.id);
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'สร้างฟอร์มไม่สำเร็จ', { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>สร้างฟอร์มใหม่</DialogTitle>
          <DialogDescription>เลือกชุดเริ่มต้น — คำถามและการตั้งค่าทั้งหมดแก้ไขต่อได้</DialogDescription>
        </DialogHeader>

        <div className="grid gap-2 sm:grid-cols-3">
          {(Object.keys(PRESETS) as Preset[]).map((k) => {
            const p = PRESETS[k];
            return (
              <button
                key={k}
                type="button"
                onClick={() => setPreset(k)}
                className={cn(
                  'motion-trigger rounded-2xl border p-3 text-left transition-colors',
                  preset === k ? 'border-primary bg-primary/5 ring-2 ring-primary/20' : 'border-border hover:border-primary/40'
                )}
              >
                <p.icon className="mi mi-wiggle mb-2 h-6 w-6 text-primary" />
                <p className="text-sm font-bold">{p.title}</p>
                <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{p.desc}</p>
              </button>
            );
          })}
        </div>

        {preset !== 'general' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label={preset === 'senior' ? 'รุ่นพี่รหัส (2 หลักแรกของรหัส)' : 'รุ่นน้องรหัส (2 หลักแรกของรหัส)'}
              hint={cohort >= 50 ? `รหัส ${cohort} = ${yearLabel(cohort)}` : undefined}
            >
              <Input type="number" min={50} max={99} value={cohort} onChange={(e) => setCohort(Number(e.target.value) || 0)} />
            </Field>
            <Field label="รหัสงาน" hint="ฟอร์มน้องและพี่ที่ใช้รหัสงานเดียวกันจะจับคู่และใช้บัตรร่วมกัน">
              <Input list="event-keys" value={eventKey} onChange={(e) => setEventKey(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))} />
              <datalist id="event-keys">
                {eventKeys.map((k) => (
                  <option key={k} value={k} />
                ))}
              </datalist>
            </Field>
            {preset === 'junior' && (
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border p-3 text-sm sm:col-span-2">
                <input type="checkbox" checked={useRoster} onChange={(e) => setUseRoster(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]" />
                <span>
                  <span className="block font-semibold">ตรวจสิทธิ์จากรายชื่อนักศึกษาที่นำเข้า</span>
                  <span className="block text-xs text-muted-foreground">ปิดไว้ = รับทุกคนที่รหัสขึ้นต้นด้วย {cohort || '…'} (ใช้กับชั้นปีที่ยังไม่ได้นำเข้ารายชื่อ)</span>
                </span>
              </label>
            )}
            {linkable.length > 0 && (
              <Field
                label={`เชื่อมฟอร์มเดิมเป็นฟอร์ม${preset === 'senior' ? 'น้องรหัส' : 'พี่รหัส'}ของงานนี้`}
                hint="ฟอร์มที่เลือกจะถูกตั้งบทบาทและรหัสงาน และเปิดตัวเลือกตอบรับเข้าร่วม (ข้อมูลผู้สมัครเดิมอยู่ครบ)"
                className="sm:col-span-2"
              >
                <CustomSelect
                  portal={false}
                  value={linkId}
                  onChange={setLinkId}
                  placeholder="ไม่เชื่อม"
                  options={[
                    { value: '', label: 'ไม่เชื่อม' },
                    ...linkable.map((f) => ({
                      value: f.id,
                      label: f.title,
                      badge: `${f.activeCount ?? 0} คน`,
                    })),
                  ]}
                />
              </Field>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            ยกเลิก
          </Button>
          <Button onClick={() => void create()} disabled={busy || (preset !== 'general' && (!eventKey || cohort < 50))} className="motion-trigger shine">
            <Plus className="mi mi-spin h-4 w-4" />
            {busy ? 'กำลังสร้าง…' : 'สร้างฟอร์ม'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------------------------- แก้ไขฟอร์ม ---------------------------------- */

type Tab = 'settings' | 'questions' | 'applicants' | 'share' | 'match' | 'card';

function FormEditor({
  form,
  eventKeys,
  activities,
  onSaved,
  onFormChange,
  onDeleted,
}: {
  form: AdminForm;
  eventKeys: string[];
  activities: ActivityOption[];
  onSaved: (f: AdminForm) => void;
  onFormChange: (f: AdminForm) => void;
  onDeleted: () => void;
}) {
  const confirm = useConfirm();
  const [tab, setTab] = useState<Tab>('settings');
  const draftStorageKey = `signup_form_draft_v1:${form.id}`;
  const [draftRestoredAt, setDraftRestoredAt] = useState<number | null>(null);
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  const [draft, setDraft] = useState<AdminForm>(() => {
    const saved = loadLocalDraft<ReturnType<typeof toPayload>>(draftStorageKey);
    const serverUpdatedMs = form.updatedAt ? Date.parse(form.updatedAt) : 0;
    if (saved?.data) {
      // ถ้าข้อมูลบนเซิร์ฟเวอร์อัปเดตใหม่กว่าฉบับร่างในเครื่อง ห้ามนำฉบับร่างเก่ามาทับ (กันค่าที่แก้บนเซิร์ฟเวอร์หาย)
      if (Number.isFinite(serverUpdatedMs) && serverUpdatedMs > 0 && saved.savedAt < serverUpdatedMs) {
        clearLocalDraft(draftStorageKey);
        return form;
      }
      if (JSON.stringify(saved.data) !== JSON.stringify(toPayload(form))) {
        const cleanData = Object.fromEntries(
          Object.entries(saved.data).filter(([, v]) => v !== undefined)
        ) as Partial<AdminForm>;
        return { ...form, ...cleanData };
      }
    }
    return form;
  });
  const [saving, setSaving] = useState(false);
  // รูปหัวฟอร์มที่เลือกไว้แต่ยังไม่บันทึก — บันทึกพร้อมปุ่ม “บันทึก” (อัปโหลดรูปก่อน แล้วค่อยบันทึกการตั้งค่า)
  const [pendingCover, setPendingCover] = useState<PendingCover>(null);
  const dirty = useMemo(
    () => pendingCover !== null || JSON.stringify(toPayload(draft)) !== JSON.stringify(toPayload(form)),
    [draft, form, pendingCover]
  );

  // แจ้งเตือนเมื่อกู้คืนฉบับร่างที่แก้ไขค้างไว้จาก localStorage
  useEffect(() => {
    const saved = loadLocalDraft<ReturnType<typeof toPayload>>(draftStorageKey);
    const serverUpdatedMs = form.updatedAt ? Date.parse(form.updatedAt) : 0;
    if (
      saved?.data &&
      (!Number.isFinite(serverUpdatedMs) || serverUpdatedMs <= 0 || saved.savedAt >= serverUpdatedMs) &&
      JSON.stringify(saved.data) !== JSON.stringify(toPayload(form))
    ) {
      setDraftRestoredAt(saved.savedAt);
      setDraftSavedAt(saved.savedAt);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftStorageKey]);

  // บันทึกฉบับร่างลงเครื่องอัตโนมัติระหว่างแก้ไข (ป้องกันเน็ตหลุดหรือรีเฟรชหน้าจอ)
  useEffect(() => {
    const payload = toPayload(draft);
    if (JSON.stringify(payload) === JSON.stringify(toPayload(form))) {
      clearLocalDraft(draftStorageKey);
      setDraftSavedAt(null);
      setDraftRestoredAt(null);
      return;
    }
    const timer = window.setTimeout(() => {
      const res = saveLocalDraft(draftStorageKey, payload);
      if (res) setDraftSavedAt(res.savedAt);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [draft, form, draftStorageKey]);

  // เตือนก่อนปิดแท็บหากยังไม่ได้กดบันทึกขึ้นเซิร์ฟเวอร์
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  // ข้อมูลสดเข้ามา (จำนวนผู้สมัคร/สถานะ หรือแอดมินคนอื่นแก้) — ถ้ายังไม่ได้แก้อะไรให้ใช้ค่าล่าสุดทั้งหมด
  // ถ้ากำลังแก้อยู่ อัปเดตเฉพาะตัวเลขสด ไม่ทับสิ่งที่พิมพ์ค้างไว้
  const prevFormRef = useRef(form);
  useEffect(() => {
    const prev = prevFormRef.current;
    prevFormRef.current = form;
    if (prev === form) return;
    setDraft((d) => {
      if (JSON.stringify(toPayload(d)) === JSON.stringify(toPayload(prev))) {
        return form;
      }
      return { ...d, activeCount: form.activeCount, declinedCount: form.declinedCount, status: form.status, exportToken: form.exportToken };
    });
  }, [form]);

  const set = <K extends keyof AdminForm>(k: K, v: AdminForm[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const publicUrl = typeof window !== 'undefined' ? `${window.location.origin}/signup/${form.slug}` : `/signup/${form.slug}`;
  const isPair = form.role === 'junior' || form.role === 'senior';

  const save = async () => {
    setSaving(true);
    try {
      // 1) รูปหัวฟอร์มก่อน — ถ้าอัปโหลดไม่สำเร็จจะหยุด ไม่บันทึกส่วนอื่นค้างครึ่ง ๆ
      if (pendingCover) {
        await api(`/api/admin/signup-forms/${form.id}/cover`, {
          method: pendingCover.kind === 'upload' ? 'POST' : 'DELETE',
          ...(pendingCover.kind === 'upload' ? { body: JSON.stringify({ dataUrl: pendingCover.dataUrl }) } : {}),
        });
        setPendingCover(null);
      }
      // 2) การตั้งค่าและคำถาม (คำตอบมี cover_version ล่าสุดอยู่แล้ว)
      const res = await api<{ form: AdminForm }>(`/api/admin/signup-forms/${form.id}`, { method: 'PUT', body: JSON.stringify(toPayload(draft)) });
      const next = { ...form, ...res.form };
      clearLocalDraft(draftStorageKey);
      setDraftRestoredAt(null);
      setDraftSavedAt(null);
      setDraft(next);
      onSaved(next);
      enqueueSnackbar('บันทึกฟอร์มแล้ว', { variant: 'success' });
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'บันทึกไม่สำเร็จ', { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    const ok = await confirm({
      title: 'ลบฟอร์มนี้?',
      description: `ฟอร์ม "${form.title}" และใบสมัครทั้งหมด ${(form.activeCount ?? 0) + (form.declinedCount ?? 0)} รายการจะถูกลบถาวร (รวมผลจับคู่ของผู้สมัครในฟอร์มนี้) กู้คืนไม่ได้`,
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

  const tabs: { k: Tab; label: string; show: boolean }[] = [
    { k: 'settings', label: 'ตั้งค่า', show: true },
    { k: 'questions', label: `คำถาม (${draft.form.questions.length})`, show: true },
    { k: 'applicants', label: `ผู้สมัคร (${form.activeCount ?? 0})`, show: true },
    { k: 'share', label: 'แชร์ Sheets', show: true },
    { k: 'match', label: 'จับคู่ & คำใบ้', show: Boolean(form.eventKey && isPair) },
    { k: 'card', label: 'บัตรเข้างาน', show: Boolean(form.eventKey) },
  ];
  const editable = tab === 'settings' || tab === 'questions';

  return (
    <Card className="min-w-0 overflow-hidden rounded-3xl">
      <div className="flex flex-wrap items-center gap-1 border-b border-border bg-muted/30 p-2">
        {/* มือถือ: ขอบขวาจางลงบอกว่ายังเลื่อนดูแท็บอื่นได้ (จับคู่ / บัตรเข้างาน) */}
        <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto pr-4 [mask-image:linear-gradient(to_right,black_80%,transparent)] [scrollbar-width:none] sm:pr-0 sm:[mask-image:none] [&::-webkit-scrollbar]:hidden">
          {tabs
            .filter((t) => t.show)
            .map((t) => (
              <button
                key={t.k}
                type="button"
                onClick={() => setTab(t.k)}
                className={cn(
                  'shrink-0 rounded-xl px-3 py-2 text-sm font-semibold transition-colors',
                  tab === t.k ? 'bg-background text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {t.label}
              </button>
            ))}
        </div>
        {editable && (
          <div className="flex flex-wrap items-center gap-2 pr-1">
            {draftSavedAt && dirty && (
              <span className="hidden items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 sm:inline-flex">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                {draftRestoredAt ? `กู้คืนฉบับร่าง ${formatDraftTime(draftRestoredAt)}` : `สำรองอัตโนมัติ ${formatDraftTime(draftSavedAt)}`}
                <button
                  type="button"
                  onClick={() => {
                    clearLocalDraft(draftStorageKey);
                    setDraft(form);
                    setPendingCover(null);
                    setDraftRestoredAt(null);
                    setDraftSavedAt(null);
                  }}
                  title="คืนค่าเดิมที่บันทึกไว้บนเซิร์ฟเวอร์"
                  className="ml-0.5 inline-flex items-center gap-0.5 underline underline-offset-2 hover:opacity-80 cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  คืนค่า
                </button>
              </span>
            )}
            {dirty && !draftSavedAt && <span className="hidden text-xs font-semibold text-amber-600 sm:inline">ยังไม่ได้บันทึก</span>}
            <Button size="sm" onClick={() => void save()} disabled={saving || !dirty} className="motion-trigger">
              <Save className="mi mi-pop h-4 w-4" />
              {saving ? 'กำลังบันทึก…' : 'บันทึก'}
            </Button>
          </div>
        )}
      </div>

      <CardContent className="p-4 sm:p-6">
        {tab === 'settings' && (
          <div className="animate-section space-y-4">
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

            <div
              className={cn(
                'flex items-center justify-between gap-3 rounded-2xl border p-4 transition-colors',
                draft.isOpen ? 'border-emerald-500/40 bg-emerald-500/5' : 'border-border'
              )}
            >
              <div>
                <p className="font-bold">{draft.isOpen ? 'เปิดรับสมัครอยู่' : 'ปิดรับสมัคร'}</p>
                <p className="text-xs text-muted-foreground">ปิดไว้ระหว่างเตรียมฟอร์ม — เปิดเมื่อพร้อม (ยังกำหนดช่วงเวลาด้านล่างได้)</p>
              </div>
              <Switch checked={draft.isOpen} onCheckedChange={(v) => set('isOpen', v)} aria-label="เปิดรับสมัคร" />
            </div>

            <Group icon={<FileText className="h-5 w-5" />} title="ข้อมูลฟอร์ม">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="รูปหัวฟอร์ม" className="sm:col-span-2">
                  <CoverUploader form={form} pending={pendingCover} onPendingChange={setPendingCover} />
                </Field>
                <Field label="ชื่อฟอร์ม" className="sm:col-span-2">
                  <Input value={draft.title} onChange={(e) => set('title', e.target.value)} maxLength={150} />
                </Field>
                <Field label="ลิงก์ (slug)" hint="a-z, 0-9, - เท่านั้น · เปลี่ยนแล้วลิงก์เดิมใช้ไม่ได้">
                  <Input value={draft.slug} onChange={(e) => set('slug', e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))} maxLength={40} />
                </Field>
                <Field label="โทนสีของฟอร์ม">
                  <div className="flex flex-wrap gap-2">
                    {ACCENT_OPTIONS.map((a) => {
                      const p = ACCENT_PALETTE[a];
                      return (
                        <button
                          key={a}
                          type="button"
                          title={p.label}
                          aria-label={p.label}
                          aria-pressed={draft.accent === a}
                          onClick={() => set('accent', a)}
                          className={cn(
                            'h-9 w-9 rounded-xl transition-[scale] duration-200 hover:scale-110',
                            draft.accent === a && 'scale-110 ring-2 ring-primary ring-offset-2 ring-offset-background'
                          )}
                          style={{ background: `linear-gradient(135deg, ${p.a}, ${p.b} 60%, ${p.c})` }}
                        />
                      );
                    })}
                  </div>
                </Field>
              </div>
            </Group>

            <Group icon={<CalendarDays className="h-5 w-5" />} title="รายละเอียดงาน" description="กรอกเป็นช่อง ๆ — ผู้สมัครจะเห็นเป็นรายการชัดเจน พร้อมปุ่มเพิ่มลงปฏิทินและเปิดแผนที่">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="เริ่มงาน">
                  <DateTimeField
                    value={toLocalInput(draft.eventStartsAt)}
                    onChange={(value) => {
                      const start = fromLocalInput(value);
                      setDraft((d) => ({
                        ...d,
                        eventStartsAt: start,
                        // ยังไม่ได้ใส่เวลาสิ้นสุด → เติมให้ 3 ชั่วโมงหลังเริ่ม (แก้ได้)
                        eventEndsAt: d.eventEndsAt || !start ? d.eventEndsAt : new Date(Date.parse(start) + 3 * 3600_000).toISOString(),
                      }));
                    }}
                  />
                </Field>
                <Field label="สิ้นสุด">
                  <DateTimeField value={toLocalInput(draft.eventEndsAt)} onChange={(value) => set('eventEndsAt', fromLocalInput(value))} />
                </Field>
                <Field
                  label="ห้อง / จุดจัดกิจกรรม (ที่ผู้เข้าร่วมเห็น)"
                  hint="แสดงเป็นสถานที่หลักบนหน้าฟอร์ม การ์ด และอีเมล — แยกจากชื่อหมุดแผนที่"
                >
                  <Input
                    value={draft.eventRoom ?? ''}
                    maxLength={160}
                    onChange={(e) => set('eventRoom', e.target.value || null)}
                    placeholder="เช่น ห้อง SC1102 ชั้น 1 / ลานหน้าตึกฟักทอง"
                  />
                </Field>
                <Field label="ตำแหน่งบนแผนที่ (สำหรับปักหมุด / นำทาง)" hint="พิมพ์ค้นหาอาคารหรือสถานที่ — เลือกแล้วเติมลิงก์แผนที่ให้อัตโนมัติ">
                  <PlaceSearchInput
                    showLabel={false}
                    hideHint
                    value={draft.eventLocation ?? ''}
                    maxLength={200}
                    placeholder="เช่น อาคาร BSc 4, มหาวิทยาลัยสงขลานครินทร์..."
                    onChange={(address, lat, lng) => {
                      setDraft((d) => ({
                        ...d,
                        eventLocation: address || null,
                        ...(lat !== undefined && lng !== undefined && !d.eventMapUrl?.trim()
                          ? { eventMapUrl: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}` }
                          : {}),
                      }));
                    }}
                  />
                </Field>
                <Field label="ลิงก์แผนที่" hint="ไม่บังคับ — คัดลอกจาก Google Maps" className="sm:col-span-2">
                  <Input value={draft.eventMapUrl ?? ''} maxLength={500} inputMode="url" onChange={(e) => set('eventMapUrl', e.target.value)} placeholder="https://maps.app.goo.gl/…" />
                </Field>
                <Field label="การแต่งกาย" hint="ไม่บังคับ">
                  <Input value={draft.eventDress ?? ''} maxLength={200} onChange={(e) => set('eventDress', e.target.value)} placeholder="เช่น เสื้อชุมนุม / ชุดนักศึกษา" />
                </Field>
                <Field label="สิ่งที่ต้องเตรียม" hint="ไม่บังคับ — คั่นด้วยจุลภาค (,) จะแสดงเป็นเช็กลิสต์">
                  <Input value={draft.eventBring ?? ''} maxLength={500} onChange={(e) => set('eventBring', e.target.value)} placeholder="เช่น บัตรนักศึกษา, ขวดน้ำ, ปากกา" />
                </Field>
                <Field label="กำหนดการ" hint="ไม่บังคับ — ผู้สมัครจะเห็นเป็นไทม์ไลน์ และไฮไลต์ช่วงที่กำลังเกิดขึ้นในวันงาน" className="sm:col-span-2">
                  <ScheduleEditor value={draft.eventSchedule ?? []} onChange={(v) => set('eventSchedule', v)} />
                </Field>
                <Field label="รายละเอียดเพิ่มเติม" hint="ไม่บังคับ — ข้อควรรู้ ฯลฯ (เว้นบรรทัดเพื่อขึ้นย่อหน้าใหม่)" className="sm:col-span-2">
                  <Textarea rows={3} value={draft.description ?? ''} onChange={(e) => set('description', e.target.value)} />
                </Field>
              </div>
              {hasEventDetails(draft) && (
                <div className="mt-4 rounded-2xl border border-dashed border-border p-4" style={accentVars(draft.accent)}>
                  <p className="mb-3 text-[11px] font-semibold text-muted-foreground">ตัวอย่างที่ผู้สมัครเห็น</p>
                  <EventDetails data={draft} />
                </div>
              )}
            </Group>

            <Group icon={<Network className="h-5 w-5" />} title="งานและบทบาท" description="ฟอร์มน้องและพี่ที่ใช้รหัสงานเดียวกันจะจับคู่และแสดงคำใบ้ร่วมกัน">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="บทบาทของผู้สมัครฟอร์มนี้">
                  <Segmented
                    value={draft.role}
                    onChange={(v) => set('role', v)}
                    options={[
                      { value: 'participant', label: 'ทั่วไป' },
                      { value: 'junior', label: pairLabels(draft.pairKind).junior },
                      { value: 'senior', label: pairLabels(draft.pairKind).senior },
                    ]}
                  />
                </Field>
                <Field label="รหัสงาน" hint={draft.role !== 'participant' && !draft.eventKey ? 'ต้องตั้งรหัสงานจึงจะจับคู่ได้' : 'a-z, 0-9, - (เว้นว่าง = ไม่อยู่ในงานใด)'}>
                  <Input
                    list={`keys-${form.id}`}
                    value={draft.eventKey ?? ''}
                    placeholder="เช่น rubnong-69"
                    onChange={(e) => set('eventKey', e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') || null)}
                  />
                  <datalist id={`keys-${form.id}`}>
                    {eventKeys.map((k) => (
                      <option key={k} value={k} />
                    ))}
                  </datalist>
                </Field>
                {draft.role !== 'participant' && (
                  <Field
                    label="รูปแบบคำเรียกพี่–น้อง"
                    hint="ใช้แสดงบนหน้าฟอร์ม บัตรเข้างาน ผลจับคู่ และส่วนคำใบ้ของงานนี้"
                    className="sm:col-span-2"
                  >
                    <Segmented<PairKind>
                      value={draft.pairKind ?? 'code'}
                      onChange={(v) => set('pairKind', v)}
                      options={[
                        { value: 'code', label: 'พี่รหัส / น้องรหัส' },
                        { value: 'raffle', label: 'พี่ฉลาก / น้องฉลาก' },
                      ]}
                    />
                  </Field>
                )}
                <Field
                  label="เชื่อมกับกิจกรรมในระบบเช็กอิน / แบบประเมิน (ถ้ามี)"
                  hint="เมื่อเชื่อมแล้ว หน้าใบสมัครและประวัติของนักศึกษาจะแสดงสถานะกิจกรรมจริงอัตโนมัติ (รอวันงาน → เปิดลงทะเบียนเข้าร่วมงาน → เปิดทำแบบประเมิน → เสร็จสิ้น / สิ้นสุดกิจกรรม) และเช็กอินบัตรเข้างานจะซิงก์ข้ามระบบให้ทันที"
                  className="sm:col-span-2"
                >
                  <div className="space-y-2">
                    <CustomSelect
                      value={draft.linkedActivityCode ?? ''}
                      onChange={(v) => set('linkedActivityCode', v ? v.toUpperCase() : null)}
                      placeholder="ไม่เชื่อมกิจกรรม"
                      options={[
                        { value: '', label: 'ไม่เชื่อมกิจกรรม' },
                        ...activities.map((a) => ({
                          value: a.activityCode.toUpperCase(),
                          label: a.activityName,
                          badge: a.surveyConfig?.enabled ? 'มีแบบประเมิน' : a.isActive ? 'เปิดอยู่' : 'ปิดอยู่',
                        })),
                        ...(draft.linkedActivityCode &&
                        !activities.some((a) => a.activityCode.toUpperCase() === draft.linkedActivityCode?.toUpperCase())
                          ? [{ value: draft.linkedActivityCode.toUpperCase(), label: `รหัส ${draft.linkedActivityCode.toUpperCase()}` }]
                          : []),
                      ]}
                    />
                    {draft.linkedActivityCode && (() => {
                      const matched = activities.find(
                        (a) => a.activityCode.toUpperCase() === draft.linkedActivityCode?.toUpperCase()
                      );
                      return (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.05] px-3 py-2 text-xs">
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-foreground">
                              {matched?.activityName || draft.linkedActivityCode}
                            </p>
                            <p className="font-mono text-[11px] text-muted-foreground">
                              รหัส: {draft.linkedActivityCode}
                              {matched?.startDateTime
                                ? ` · ${formatThai(new Date(matched.startDateTime), { dateStyle: 'medium', timeStyle: 'short' })}`
                                : ''}
                            </p>
                          </div>
                          <Button size="sm" variant="outline" asChild className="h-7 rounded-lg text-[11px]">
                            <a href={`/register?activity=${encodeURIComponent(draft.linkedActivityCode)}`} target="_blank" rel="noopener noreferrer">
                              <ExternalLink className="h-3 w-3" />
                              หน้ากิจกรรม
                            </a>
                          </Button>
                        </div>
                      );
                    })()}
                  </div>
                </Field>
              </div>
            </Group>

            <Group
              icon={<ShieldCheck className="h-5 w-5" />}
              title="ผู้มีสิทธิ์สมัคร"
              description="กำหนดกลุ่มเป้าหมาย ชั้นปี รหัสคณะ โดเมนอีเมล และข้อยกเว้นรายบุคคลได้ละเอียด"
            >
              <EligibilityConfigurator
                eligibility={draft.eligibility}
                cohort={draft.cohort}
                idPrefixes={draft.idPrefixes}
                rules={draft.eligibilityRules ?? {}}
                onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))}
              />
            </Group>

            <Group icon={<CalendarClock className="h-5 w-5" />} title="ช่วงเวลาและจำนวน">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="เปิดรับตั้งแต่" hint="เว้นว่าง = ทันทีที่เปิด">
                  <DateTimeField value={toLocalInput(draft.opensAt)} onChange={(value) => set('opensAt', fromLocalInput(value))} />
                </Field>
                <Field label="ปิดรับเมื่อ" hint="เว้นว่าง = ไม่มีกำหนด">
                  <DateTimeField value={toLocalInput(draft.closesAt)} onChange={(value) => set('closesAt', fromLocalInput(value))} />
                </Field>
                <Field label="จำนวนรับสูงสุด" hint="นับเฉพาะผู้ที่เข้าร่วม · เว้นว่าง = ไม่จำกัด">
                  <Input type="number" min={1} value={draft.capacity ?? ''} onChange={(e) => set('capacity', e.target.value ? Number(e.target.value) : null)} />
                </Field>
                <div className="self-end">
                  <ToggleRow title="แสดงจำนวนผู้สมัครในหน้าฟอร์ม" checked={draft.showCount} onChange={(v) => set('showCount', v)} />
                </div>
              </div>
            </Group>

            <Group icon={<CalendarCheck className="h-5 w-5" />} title="ตอบรับเข้าร่วม (RSVP)" description="ให้ผู้สมัครเลือกว่าจะเข้าร่วมหรือไม่ — ผู้ที่ไม่เข้าร่วมไม่ต้องตอบคำถามบังคับและไม่นับที่นั่ง">
              <ToggleRow
                title="เปิดตัวเลือก “เข้าร่วม / ไม่เข้าร่วม”"
                checked={draft.rsvpEnabled}
                onChange={(v) => setDraft((d) => ({ ...d, rsvpEnabled: v, rsvpQuestion: d.rsvpQuestion || DEFAULT_RSVP }))}
              />
              {draft.rsvpEnabled && (
                <Field label="คำถามตอบรับ" className="mt-2">
                  <Input value={draft.rsvpQuestion ?? ''} maxLength={200} placeholder={DEFAULT_RSVP} onChange={(e) => set('rsvpQuestion', e.target.value)} />
                </Field>
              )}
            </Group>

            <Group icon={<Pencil className="h-5 w-5" />} title="การแก้ไขและอนุมัติ">
              <ToggleRow title="อนุญาตให้แก้ไขคำตอบหลังส่ง" description="รวมถึงเปลี่ยนใจเรื่องเข้าร่วม" checked={draft.allowEdit} onChange={(v) => set('allowEdit', v)} />
              {draft.allowEdit && (
                <Field label="แก้ไขได้ถึง" hint="เว้นว่าง = แก้ได้จนกว่าจะปิดรับสมัคร" className="mt-1 max-w-sm">
                  <DateTimeField value={toLocalInput(draft.editUntil)} onChange={(value) => set('editUntil', fromLocalInput(value))} />
                </Field>
              )}
              <ToggleRow title="อนุมัติอัตโนมัติ" description="ใบสมัครใหม่เป็น “อนุมัติ” ทันที ไม่ต้องตรวจทีละคน" checked={draft.autoApprove} onChange={(v) => set('autoApprove', v)} />
            </Group>

            <Group icon={<MessageSquareHeart className="h-5 w-5" />} title="หลังส่งใบสมัคร">
              <div className="grid gap-4">
                <Field label="ข้อความยืนยัน" hint="แสดงหลังสมัครสำเร็จ เช่น นัดหมาย/สิ่งที่ต้องเตรียม">
                  <Textarea
                    rows={3}
                    maxLength={1000}
                    value={draft.confirmMessage ?? ''}
                    onChange={(e) => set('confirmMessage', e.target.value)}
                    placeholder="ขอบคุณที่สมัคร! เจอกันวันงาน 08:00 น. ที่ลานหน้าคณะ"
                  />
                </Field>
                <Field label="ช่องทางติดต่อผู้จัด" hint="เช่น LINE OpenChat, IG, เบอร์โทร">
                  <Input maxLength={300} value={draft.contactInfo ?? ''} onChange={(e) => set('contactInfo', e.target.value)} placeholder="LINE OpenChat: SCI Welcome 69" />
                </Field>
              </div>
            </Group>

            {draft.role === 'senior' && (() => {
              const labels = pairLabels(draft.pairKind);
              const cw: ClueWindow = draft.clueWindow ?? DEFAULT_CLUE_WINDOW;
              const setCw = (patch: Partial<ClueWindow>) => set('clueWindow', { ...cw, ...patch });
              const addQuickClueQuestion = () => {
                const nextNum = draft.clueQuestionIds.length + 1;
                const newId = `clue_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
                const sections = draft.form.sections ?? [];
                const clueSec = sections.find((s) => s.id === 'clues');
                const nextSections = clueSec
                  ? sections
                  : [
                      ...(sections.length ? sections : [{ id: 'general', label: `ข้อมูล${labels.senior}`, order: 0 }]),
                      {
                        id: 'clues',
                        label: `คำใบ้ให้${labels.junior}`,
                        description: `${labels.junior}จะเห็นคำใบ้เหล่านี้ (ไม่เห็นชื่อ) จนกว่าจะถึงเวลาเฉลย`,
                        order: sections.length || 1,
                      },
                    ];
                setDraft((d) => ({
                  ...d,
                  form: {
                    sections: nextSections,
                    questions: [
                      ...d.form.questions,
                      {
                        id: newId,
                        type: 'text',
                        question: `คำใบ้ที่ ${nextNum} จาก${labels.senior}`,
                        required: true,
                        sectionId: 'clues',
                      },
                    ],
                  },
                  clueQuestionIds: [...d.clueQuestionIds, newId],
                }));
              };

              return (
                <Group
                  icon={<Lightbulb className="h-5 w-5" />}
                  title={`คำใบ้จาก${labels.senior} (ให้${labels.junior})`}
                  description={`คำตอบของ${labels.senior}ในคำถามที่เลือกจะแสดงให้${labels.junior}เห็นเป็นคำใบ้ก่อนเฉลยชื่อ — และตั้งเวลาเปิดกรอกคำใบ้แยกจากฟอร์มรับสมัครได้`}
                >
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-muted-foreground">
                      เลือกคำถามที่เป็นคำใบ้ ({draft.clueQuestionIds.length} ข้อ)
                    </span>
                    <Button type="button" size="sm" variant="outline" onClick={addQuickClueQuestion} className="h-8 rounded-xl text-xs">
                      <Plus className="h-3.5 w-3.5" />
                      เพิ่มคำถามคำใบ้
                    </Button>
                  </div>

                  {draft.form.questions.length === 0 ? (
                    <p className="text-sm text-muted-foreground">ยังไม่มีคำถาม — กด “เพิ่มคำถามคำใบ้” หรือเพิ่มในแท็บ “คำถาม” ก่อน</p>
                  ) : (
                    <div className="grid gap-1.5 sm:grid-cols-2">
                      {draft.form.questions.map((q) => {
                        const on = draft.clueQuestionIds.includes(q.id);
                        return (
                          <label
                            key={q.id}
                            className={cn(
                              'flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-sm transition-colors',
                              on ? 'border-amber-500/50 bg-amber-500/10' : 'border-border hover:border-amber-500/30'
                            )}
                          >
                            <input
                              type="checkbox"
                              checked={on}
                              onChange={(e) =>
                                set('clueQuestionIds', e.target.checked ? [...draft.clueQuestionIds, q.id] : draft.clueQuestionIds.filter((x) => x !== q.id))
                              }
                              className="h-4 w-4 accent-amber-500"
                            />
                            <span className="min-w-0 truncate">{q.question}</span>
                          </label>
                        );
                      })}
                    </div>
                  )}

                  <div className="mt-4 space-y-3 rounded-2xl border border-amber-500/25 bg-amber-500/[0.04] p-3.5">
                    {(() => {
                      const y1 = firstYearCohort();
                      const year2Prefix = String(y1 - 1);
                      const allowed = cw.allowedPrefixes ?? [];
                      const prefixPool = Array.from(
                        new Set([
                          year2Prefix,
                          String(y1 - 2),
                          String(y1 - 3),
                          ...draft.idPrefixes.filter((p) => /^\d{2}$/.test(p)),
                          ...allowed,
                        ])
                      ).sort((a, b) => Number(b) - Number(a));
                      const isAllYears = allowed.length === 0;
                      const isOnlyYear2 = allowed.length === 1 && allowed[0] === year2Prefix;
                      const togglePrefix = (p: string) => {
                        const current = isAllYears ? prefixPool : allowed;
                        const next = current.includes(p) ? current.filter((x) => x !== p) : [...current, p];
                        // เลือกครบทุกชั้นปี (หรือเอาออกหมด) → กลับเป็นทุกชั้นปี ([])
                        setCw({
                          allowedPrefixes: next.length === 0 || next.length === prefixPool.length ? [] : next,
                        });
                      };
                      const labelOf = (p: string) =>
                        /^\d{2}$/.test(p) ? `${yearLabel(Number(p))} (รหัส ${p})` : `รหัสขึ้นต้น ${p}`;

                      return (
                        <div className="space-y-2 pb-2 border-b border-amber-500/20">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-bold text-foreground">ชั้นปีที่ให้กรอกคำใบ้</span>
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={() => setCw({ allowedPrefixes: [year2Prefix] })}
                                className={cn(
                                  'rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors',
                                  isOnlyYear2
                                    ? 'border-amber-600 bg-amber-500 text-white'
                                    : 'border-border bg-background text-muted-foreground hover:text-foreground'
                                )}
                              >
                                เฉพาะปี 2 (รหัส {year2Prefix})
                              </button>
                              <button
                                type="button"
                                onClick={() => setCw({ allowedPrefixes: [] })}
                                className={cn(
                                  'rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors',
                                  isAllYears
                                    ? 'border-amber-600 bg-amber-500 text-white'
                                    : 'border-border bg-background text-muted-foreground hover:text-foreground'
                                )}
                              >
                                ทุกชั้นปี
                              </button>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {prefixPool.map((p) => {
                              const on = isAllYears || allowed.includes(p);
                              return (
                                <button
                                  key={p}
                                  type="button"
                                  aria-pressed={on}
                                  onClick={() => togglePrefix(p)}
                                  className={cn(
                                    'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors',
                                    on
                                      ? 'border-amber-500/60 bg-amber-500/15 text-amber-900 dark:text-amber-200'
                                      : 'border-border bg-background text-muted-foreground hover:bg-muted'
                                  )}
                                >
                                  <span
                                    className={cn(
                                      'flex h-3.5 w-3.5 items-center justify-center rounded-full border',
                                      on ? 'border-amber-600 bg-amber-500 text-white' : 'border-muted-foreground/40'
                                    )}
                                  >
                                    {on && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                                  </span>
                                  {labelOf(p)}
                                </button>
                              );
                            })}
                          </div>
                          <p className="text-[11px] text-muted-foreground">
                            {isAllYears
                              ? `ทุกชั้นปีที่สมัครในฟอร์มนี้จะเห็นและกรอกคำใบ้ได้`
                              : `ให้กรอกคำใบ้เฉพาะ ${allowed.map(labelOf).join(', ')} — ชั้นปีอื่นสมัครได้ตามปกติโดยไม่ต้องกรอกคำใบ้`}
                          </p>
                        </div>
                      );
                    })()}

                    <ToggleRow
                      title="ตั้งเวลากรอกคำใบ้แยกจากฟอร์มรับสมัคร"
                      description={`เปิด = ${labels.senior}ลงทะเบียนก่อนโดยไม่ต้องกรอกคำใบ้ แล้วค่อยมากรอก/แก้ไขคำใบ้ตามช่วงเวลาด้านล่างได้แม้ปิดรับสมัครแล้ว`}
                      checked={cw.separate}
                      onChange={(v) => setCw({ separate: v, isOpen: v ? cw.isOpen || true : false })}
                    />
                    {cw.separate && (
                      <div className="space-y-3 border-t border-amber-500/20 pt-3">
                        <ToggleRow
                          title={cw.isOpen ? 'เปิดให้กรอกคำใบ้อยู่' : 'ปิดการกรอกคำใบ้'}
                          description="ปิดไว้ก่อนระหว่างเตรียมรอบ — เปิดเมื่อพร้อม (ใช้ร่วมกับเวลาเปิด–ปิดด้านล่าง)"
                          checked={cw.isOpen}
                          onChange={(v) => setCw({ isOpen: v })}
                        />
                        <div className="grid gap-3 sm:grid-cols-2">
                          <Field label="เปิดกรอกคำใบ้ตั้งแต่" hint="เว้นว่าง = ทันทีที่เปิด">
                            <DateTimeField
                              value={toLocalInput(cw.opensAt)}
                              onChange={(value) => setCw({ opensAt: fromLocalInput(value) })}
                            />
                          </Field>
                          <Field label="ปิดกรอกคำใบ้เมื่อ" hint="เว้นว่าง = ไม่มีกำหนด">
                            <DateTimeField
                              value={toLocalInput(cw.closesAt)}
                              onChange={(value) => setCw({ closesAt: fromLocalInput(value) })}
                            />
                          </Field>
                        </div>
                        {draft.clueQuestionIds.length === 0 && (
                          <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
                            อย่าลืมติ๊กเลือกหรือเพิ่มคำถามคำใบ้อย่างน้อย 1 ข้อด้านบน เพื่อให้{labels.senior}มีช่องสำหรับกรอกคำใบ้
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </Group>
              );
            })()}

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
              ชื่อ-นามสกุลและรหัสนักศึกษาดึงจากบัญชีให้อัตโนมัติ — เพิ่มเฉพาะข้อมูลอื่น เช่น ชื่อเล่น เบอร์โทร ไซซ์เสื้อ แพ้อาหาร/ยา
              {form.role === 'senior' && ' และคำใบ้ให้น้องรหัส (เลือกคำถามคำใบ้ได้ในแท็บตั้งค่า)'}
            </p>
            <SurveyBuilder
              mode="signup"
              value={{ title: draft.title, description: draft.description ?? undefined, sections: draft.form.sections, questions: draft.form.questions }}
              onChange={(next) => set('form', { sections: next.sections, questions: next.questions })}
            />
          </div>
        )}

        {tab === 'applicants' && <Applicants form={form} />}
        {tab === 'share' && (
          <SheetsShare
            form={form}
            onFormChange={(f) => {
              onFormChange(f);
              setDraft((d) => ({ ...d, exportToken: f.exportToken }));
            }}
          />
        )}
        {tab === 'match' && form.eventKey && <EventMatchPanel eventKey={form.eventKey} />}
        {tab === 'card' && form.eventKey && <CardTab eventKey={form.eventKey} form={form} />}
      </CardContent>
    </Card>
  );
}

/* ---------------------------------- บัตร ---------------------------------- */

/** แท็บบัตร: บัตรผู้สมัครของฟอร์มนี้ / บัตรพิเศษของทั้งงาน (STAFF, VIP …) */
function CardTab({ eventKey, form }: { eventKey: string; form: AdminForm }) {
  const [view, setView] = useState<'applicant' | 'special'>('applicant');
  return (
    <div className="space-y-4">
      <Segmented
        value={view}
        onChange={setView}
        className="max-w-md"
        options={[
          { value: 'applicant', label: <><IdCard className="h-3.5 w-3.5" /> บัตรผู้สมัคร</> },
          { value: 'special', label: <><BadgeCheck className="h-3.5 w-3.5" /> บัตรพิเศษ (STAFF ฯลฯ)</> },
        ]}
      />
      {view === 'applicant' ? <EventCardDesigner eventKey={eventKey} form={form} /> : <SpecialCardsPanel eventKey={eventKey} />}
    </div>
  );
}

/* ---------------------------------- ผู้สมัคร ---------------------------------- */

type Filter = 'all' | AppStatus | 'not_applied' | 'attending' | 'declined';

function Applicants({ form }: { form: AdminForm }) {
  const confirm = useConfirm();
  const [apps, setApps] = useState<AdminApplication[] | null>(null);
  const [notApplied, setNotApplied] = useState<NotApplied[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [expanded, setExpanded] = useState<number | null>(null);
  const [editingApp, setEditingApp] = useState<AdminApplication | null>(null);
  const [cardApp, setCardApp] = useState<AdminApplication | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [addPrefill, setAddPrefill] = useState<NotApplied | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (silent = false) => {
      try {
        const res = await api<{ applications: AdminApplication[]; notApplied: NotApplied[] }>(`/api/admin/signup-forms/${form.id}/applications`);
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
  }, [load]);
  // อัปเดตสด: มีผู้สมัครใหม่ / แก้ไข / เช็กอิน → ดึงรายการใหม่ทันที (แทน poll ทุก 15 วินาที)
  useRealtimeSignal([`signup-form-${form.id}`], () => void load(true));

  const counts = useMemo(() => {
    const c = { submitted: 0, approved: 0, rejected: 0, cancelled: 0, attending: 0, declined: 0, checkedIn: 0 };
    apps?.forEach((a) => {
      c[a.status]++;
      if (a.status !== 'cancelled') {
        if (a.attending) c.attending++;
        else c.declined++;
        if (a.checkedInAt) c.checkedIn++;
      }
    });
    return c;
  }, [apps]);

  const s = q.trim().toLowerCase();
  const list = useMemo(() => {
    if (!apps) return [];
    const match = (a: AdminApplication) => {
      if (filter === 'all') return a.status !== 'cancelled';
      if (filter === 'attending') return a.status !== 'cancelled' && a.attending;
      if (filter === 'declined') return a.status !== 'cancelled' && !a.attending;
      return a.status === filter;
    };
    return apps.filter((a) => match(a) && (!s || `${a.studentId} ${a.firstName} ${a.lastName} ${a.email}`.toLowerCase().includes(s)));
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

  const deleteApps = async (ids: number[], label?: string) => {
    if (!ids.length) return;
    const ok = await confirm({
      title: ids.length === 1 ? 'ลบข้อมูลผู้สมัครนี้?' : `ลบข้อมูลผู้สมัคร ${ids.length} รายการ?`,
      description:
        ids.length === 1 && label
          ? `ข้อมูลใบสมัครและคำตอบของ "${label}" จะถูกลบถาวร (รวมถึงผลจับคู่สายรหัสที่เกี่ยวข้อง) ผู้สมัครสามารถสมัครใหม่ได้หากฟอร์มยังเปิดรับ`
          : `ใบสมัครที่เลือกทั้ง ${ids.length} รายการจะถูกลบถาวร (รวมถึงผลจับคู่สายรหัสที่เกี่ยวข้อง) ไม่สามารถกู้คืนได้`,
      confirmText: 'ลบถาวร',
      cancelText: 'ยกเลิก',
      variant: 'destructive',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await api<{ deletedCount: number }>(`/api/admin/signup-forms/${form.id}/applications`, {
        method: 'DELETE',
        body: JSON.stringify({ ids }),
      });
      enqueueSnackbar(`ลบข้อมูลผู้สมัครแล้ว ${res.deletedCount} รายการ`, { variant: 'success' });
      setSelected((prev) => {
        const next = new Set(prev);
        ids.forEach((x) => next.delete(x));
        return next;
      });
      if (expanded !== null && ids.includes(expanded)) setExpanded(null);
      await load(true);
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'ลบข้อมูลไม่สำเร็จ', { variant: 'error' });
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
      ['รหัสนักศึกษา', 'คำนำหน้า', 'ชื่อ', 'นามสกุล', 'อีเมล', ...(form.rsvpEnabled ? ['เข้าร่วม'] : []), 'สถานะ', 'สมัครเมื่อ', 'เช็กอิน', ...qs.map((x) => x.question)],
      ...list.map((a) => [
        a.studentId,
        a.title,
        a.firstName,
        a.lastName,
        a.email,
        ...(form.rsvpEnabled ? [a.attending ? 'เข้าร่วม' : 'ไม่เข้าร่วม'] : []),
        APP_STATUS[a.status].label,
        formatThai(new Date(a.createdAt), { dateStyle: 'medium', timeStyle: 'short' }),
        a.checkedInAt ? formatThai(new Date(a.checkedInAt), { dateStyle: 'short', timeStyle: 'short' }) : '',
        ...qs.map((x) => formatAnswerForDisplay(x, a.answers[x.id], a.otherAnswers[x.id])),
      ]),
    ]);
  };

  const nickQuestion = useMemo(() => {
    const qid = guessNicknameQuestionId(form.form.questions);
    return qid ? (form.form.questions.find((x) => x.id === qid) ?? null) : null;
  }, [form.form.questions]);

  const printBarcodeList = (picked?: AdminApplication[]) => {
    if (!picked && filter === 'not_applied') {
      openBarcodeRosterPrint(
        notAppliedList.map((r) => ({
          studentId: r.student_id,
          name: `${r.title ?? ''}${r.first_name} ${r.last_name}`.trim(),
          meta: r.linked ? 'เคยเข้าระบบแล้ว' : 'ยังไม่เคยเข้าระบบ',
          scanCode: extractStudentId(r.student_id) ?? r.student_id,
          barcodeLabel: r.student_id,
        })),
        {
          title: `รายชื่อที่ยังไม่สมัคร (บาร์โค้ด) — ${form.title}`,
          subtitle: `ตัวกรอง: ยังไม่สมัคร (${notAppliedList.length} คน)`,
          showCheckColumn: true,
        }
      );
      return;
    }

    const source = [...(picked ?? list)].sort((a, b) => {
      const sa = a.studentId ?? 'zzzzzzzzzz';
      const sb = b.studentId ?? 'zzzzzzzzzz';
      if (sa !== sb) return sa.localeCompare(sb);
      return `${a.firstName ?? ''} ${a.lastName ?? ''}`.localeCompare(`${b.firstName ?? ''} ${b.lastName ?? ''}`, 'th');
    });
    const roleText = form.role === 'participant' ? null : buddyRoleLabel(form.role, form.pairKind);
    const filterName: Record<Filter, string> = {
      all: 'สมัครแล้วทั้งหมด',
      attending: 'เฉพาะผู้เข้าร่วม',
      declined: 'ไม่เข้าร่วม',
      approved: 'อนุมัติแล้ว',
      submitted: 'รอตรวจ',
      rejected: 'ไม่ผ่าน',
      cancelled: 'ยกเลิกเอง',
      not_applied: 'ยังไม่สมัคร',
    };
    openBarcodeRosterPrint(
      source.map((a) => {
        const nick = nickQuestion ? formatAnswerForDisplay(nickQuestion, a.answers[nickQuestion.id], a.otherAnswers[nickQuestion.id]).trim() || null : null;
        const scanCode = a.checkinCode || (a.studentId ? extractStudentId(a.studentId) ?? a.studentId : null);
        const note = !a.attending
          ? 'ไม่เข้าร่วม'
          : a.status === 'submitted'
            ? 'รอตรวจ'
            : a.status === 'rejected'
              ? 'ไม่ผ่าน'
              : a.status === 'cancelled'
                ? 'ยกเลิก'
                : null;
        return {
          studentId: a.studentId,
          name: `${a.title ?? ''}${a.firstName ?? ''} ${a.lastName ?? ''}`.trim() || a.email || `#${a.id}`,
          nickname: nick,
          meta: roleText || a.email || null,
          scanCode,
          barcodeLabel: a.studentId || 'เช็กอิน',
          checkedInAt: a.checkedInAt,
          note,
        };
      }),
      {
        title: `ใบรายชื่อบาร์โค้ดเช็กอิน — ${form.title}`,
        subtitle: picked ? `เลือกพิมพ์ ${source.length} คน` : `ตัวกรอง: ${filterName[filter]}`,
      }
    );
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

  const tiles: { k: Filter; label: string; value: number }[] = [
    { k: 'all', label: 'สมัครแล้ว', value: apps.length - counts.cancelled },
    ...(form.rsvpEnabled
      ? [
          { k: 'attending' as const, label: 'เข้าร่วม', value: counts.attending },
          { k: 'declined' as const, label: 'ไม่เข้าร่วม', value: counts.declined },
        ]
      : [
          { k: 'approved' as const, label: 'อนุมัติ', value: counts.approved },
          { k: 'submitted' as const, label: 'รอตรวจ', value: counts.submitted },
        ]),
    form.eligibility === 'roster'
      ? { k: 'not_applied', label: 'ยังไม่สมัคร', value: notApplied.length }
      : { k: 'cancelled', label: 'ยกเลิกเอง', value: counts.cancelled },
  ];

  return (
    <div className="animate-section space-y-4">
      <div className="stagger grid grid-cols-2 gap-2 sm:grid-cols-4">
        {tiles.map((c, i) => (
          <button
            key={c.k}
            type="button"
            style={{ '--i': i } as React.CSSProperties}
            onClick={() => setFilter(c.k)}
            className={cn(
              'rounded-2xl border p-3.5 text-left transition-all cursor-pointer',
              filter === c.k
                ? 'border-primary bg-primary/[0.04] ring-2 ring-primary/15'
                : 'border-border bg-card hover:border-primary/40 hover:bg-muted/25'
            )}
          >
            <p className="text-2xl font-extrabold tabular-nums">
              <CountUp value={c.value} />
            </p>
            <p className="text-xs font-semibold text-muted-foreground">{c.label}</p>
          </button>
        ))}
      </div>

      {(form.rsvpEnabled || counts.checkedIn > 0) && (
        <div className="flex flex-wrap gap-2 text-xs">
          {form.rsvpEnabled &&
            (['approved', 'submitted'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                className={cn('rounded-full px-3 py-1 font-semibold', filter === k ? 'bg-primary text-primary-foreground' : APP_STATUS[k].cls)}
              >
                {APP_STATUS[k].label} {counts[k]}
              </button>
            ))}
          {counts.checkedIn > 0 && (
            <span className="flex items-center gap-1 rounded-full bg-emerald-500/12 px-3 py-1 font-semibold text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" /> เช็กอินแล้ว {counts.checkedIn}
            </span>
          )}
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหารหัส ชื่อ หรืออีเมล…" className="pl-9" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            onClick={() => {
              setAddPrefill(null);
              setAddOpen(true);
            }}
            className="motion-trigger"
          >
            <UserPlus className="h-4 w-4" />
            เพิ่มผู้สมัคร
          </Button>
          <Button variant="outline" onClick={() => setImportOpen(true)} className="motion-trigger">
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
            นำเข้า Excel/CSV
          </Button>
          <Button variant="outline" onClick={() => void load()} className="motion-trigger">
            <RefreshCw className="mi mi-spin h-4 w-4" />
            รีเฟรช
          </Button>
          <Button variant="outline" onClick={() => printBarcodeList()} disabled={(filter === 'not_applied' ? notAppliedList.length : list.length) === 0} className="motion-trigger">
            <Printer className="h-4 w-4 text-primary" />
            ใบรายชื่อบาร์โค้ด
          </Button>
          <Button variant="outline" onClick={exportCsv} className="motion-trigger text-emerald-600">
            <Download className="mi mi-bounce h-4 w-4" />
            CSV
          </Button>
        </div>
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
          <Button
            size="sm"
            variant="outline"
            onClick={() => printBarcodeList(list.filter((a) => selected.has(a.id)))}
          >
            <Printer className="h-3.5 w-3.5" /> พิมพ์บาร์โค้ด ({selected.size})
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => void deleteApps([...selected])}
            className="border-rose-500/30 text-rose-600 hover:bg-rose-500/10 hover:text-rose-600 dark:text-rose-400"
          >
            <Trash2 className="h-3.5 w-3.5" /> ลบ ({selected.size})
          </Button>
          <button type="button" className="ml-auto px-2 text-xs text-muted-foreground hover:underline cursor-pointer" onClick={() => setSelected(new Set())}>
            ล้างการเลือก
          </button>
        </div>
      )}

      {filter === 'not_applied' ? (
        notAppliedList.length === 0 ? (
          <EmptyState
            icon={<PartyPopper className="mx-auto mb-2 h-8 w-8 text-emerald-500" />}
            text="ทุกคนในรายชื่อสมัครครบแล้ว"
          />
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
                  <span className="hidden w-28 text-right text-[11px] text-muted-foreground sm:block">{r.linked ? 'เคยเข้าระบบ' : 'ยังไม่เคยเข้าระบบ'}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 shrink-0 rounded-lg px-2.5 text-xs font-semibold"
                    onClick={() => {
                      setAddPrefill(r);
                      setAddOpen(true);
                    }}
                  >
                    + ลงทะเบียนให้
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )
      ) : list.length === 0 ? (
        <EmptyState text="ยังไม่มีผู้สมัครในหมวดนี้" />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border">
          <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-2 text-xs text-muted-foreground">
            <label className="inline-flex items-center gap-2.5 cursor-pointer select-none font-medium">
              <input
                type="checkbox"
                checked={list.length > 0 && list.every((a) => selected.has(a.id))}
                onChange={(e) => {
                  if (e.target.checked) setSelected(new Set(list.map((a) => a.id)));
                  else setSelected(new Set());
                }}
                className="h-4 w-4 accent-[hsl(var(--primary))]"
              />
              <span>เลือกทั้งหมด ({list.length})</span>
            </label>
            <span>คลิกที่รายชื่อเพื่อดู แก้ไข หรือลบข้อมูล</span>
          </div>
          <div className="max-h-[65vh] divide-y divide-border overflow-y-auto">
            {list.map((a) => {
              const open = expanded === a.id;
              const fullName = `${a.title ?? ''}${a.firstName ?? ''} ${a.lastName ?? ''}`.trim() || a.email || `#${a.id}`;
              return (
                <div key={a.id} className={cn('text-sm [contain-intrinsic-size:auto_56px] [content-visibility:auto]', open && 'bg-primary/[0.03]')}>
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
                    <button type="button" onClick={() => setExpanded(open ? null : a.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer">
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 truncate font-semibold">
                          {a.title ?? ''}
                          {a.firstName} {a.lastName}
                          {a.checkedInAt && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" aria-label="เช็กอินแล้ว" />}
                        </span>
                        <span className="block truncate font-mono text-xs text-muted-foreground">{a.studentId || a.email}</span>
                      </span>
                      {form.rsvpEnabled && !a.attending && a.status !== 'cancelled' && (
                        <span className="shrink-0 rounded-full bg-rose-500/12 px-2 py-0.5 text-[11px] font-bold text-rose-700 dark:text-rose-300">ไม่เข้าร่วม</span>
                      )}
                      <span className={cn('shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold', APP_STATUS[a.status].cls)}>{APP_STATUS[a.status].label}</span>
                      <span className="hidden w-32 shrink-0 text-right text-[11px] text-muted-foreground sm:block">
                        {formatThai(new Date(a.createdAt), { dateStyle: 'short', timeStyle: 'short' })}
                      </span>
                    </button>
                  </div>
                  {open && (
                    <div className="animate-fade-down space-y-3 border-t border-border px-4 py-3 pl-11">
                      {form.form.questions.length === 0 ? (
                        <p className="text-xs text-muted-foreground">ฟอร์มนี้ไม่มีคำถามเพิ่มเติม</p>
                      ) : (
                        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
                          {form.form.questions.map((qq) => {
                            const val = formatAnswerForDisplay(qq, a.answers[qq.id], a.otherAnswers[qq.id]);
                            return (
                              <div key={qq.id} className="min-w-0">
                                <dt className="text-[11px] font-semibold text-muted-foreground">{qq.question}</dt>
                                <dd className="break-words">
                                  <span>{val || '—'}</span>
                                  {val && <ContactAnswerLinks question={qq.question} answer={val} size="sm" className="mt-1" />}
                                </dd>
                              </div>
                            );
                          })}
                        </dl>
                      )}
                      {a.adminNote && (
                        <p className="rounded-xl bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                          <span className="font-semibold text-foreground">หมายเหตุแอดมิน: </span>
                          {a.adminNote}
                        </p>
                      )}
                      {(a.checkinCode || a.studentId) && (
                        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border/70 bg-muted/25 px-3 py-2">
                          <BarcodeBadge
                            code={a.checkinCode || (a.studentId ? extractStudentId(a.studentId) ?? a.studentId : null)}
                            label={a.studentId || 'เช็กอิน'}
                            barHeight={32}
                          />
                          <div className="min-w-0 text-xs text-muted-foreground">
                            <p className="font-semibold text-foreground">บาร์โค้ดเช็กอิน (Code 128)</p>
                            <p>สแกนจากหน้าจอนี้หรือกด “ใบรายชื่อบาร์โค้ด” เพื่อพิมพ์เช็กอินทั้งรายชื่อ</p>
                          </div>
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <Button size="sm" disabled={busy || a.status === 'approved'} onClick={() => void setStatus([a.id], 'approved')} className="h-8 bg-emerald-600 text-white hover:bg-emerald-700">
                          <Check className="h-3.5 w-3.5" /> อนุมัติ
                        </Button>
                        <Button size="sm" variant="outline" disabled={busy || a.status === 'rejected'} onClick={() => void setStatus([a.id], 'rejected')} className="h-8">
                          <X className="h-3.5 w-3.5" /> ไม่ผ่าน
                        </Button>
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => setEditingApp(a)} className="h-8">
                          <Pencil className="h-3.5 w-3.5" /> แก้ไขข้อมูล
                        </Button>
                        {form.eventKey && (
                          <Button size="sm" variant="outline" onClick={() => setCardApp(a)} className="h-8">
                            <IdCard className="h-3.5 w-3.5" /> ดูบัตร
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => void deleteApps([a.id], fullName)}
                          className="ml-auto h-8 text-rose-600 hover:bg-rose-500/10 hover:text-rose-600 dark:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> ลบ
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

      {cardApp && form.eventKey && (
        <ApplicantCardDialog
          eventKey={form.eventKey}
          formId={form.id}
          appId={cardApp.id}
          name={`${cardApp.title ?? ''}${cardApp.firstName} ${cardApp.lastName}`.trim()}
          onClose={() => setCardApp(null)}
        />
      )}

      {editingApp && (
        <EditApplicationDialog
          form={form}
          application={editingApp}
          onClose={() => setEditingApp(null)}
          onSaved={async () => {
            setEditingApp(null);
            await load(true);
          }}
        />
      )}

      {addOpen && (
        <AddApplicationDialog
          form={form}
          notApplied={notApplied}
          prefill={addPrefill}
          onClose={() => {
            setAddOpen(false);
            setAddPrefill(null);
          }}
          onSaved={async () => {
            setAddOpen(false);
            setAddPrefill(null);
            await load(true);
          }}
        />
      )}

      {importOpen && (
        <ImportApplicationsDialog
          form={form}
          onClose={() => setImportOpen(false)}
          onImported={async () => {
            setImportOpen(false);
            await load(true);
          }}
        />
      )}
    </div>
  );
}

function EditApplicationDialog({
  form,
  application,
  onClose,
  onSaved,
}: {
  form: AdminForm;
  application: AdminApplication;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [title, setTitle] = useState(application.title ?? '');
  const [firstName, setFirstName] = useState(application.firstName ?? '');
  const [lastName, setLastName] = useState(application.lastName ?? '');
  const [studentId, setStudentId] = useState(application.studentId ?? '');
  const [email, setEmail] = useState(application.email ?? '');
  const [status, setStatus] = useState<AppStatus>(application.status);
  const [attending, setAttending] = useState<boolean>(application.attending);
  const [checkedIn, setCheckedIn] = useState<boolean>(Boolean(application.checkedInAt));
  const [adminNote, setAdminNote] = useState(application.adminNote ?? '');
  const [answers, setAnswers] = useState<Record<string, SurveyAnswerValue>>(() => ({ ...(application.answers || {}) }));
  const [otherAnswers, setOtherAnswers] = useState<Record<string, string>>(() => ({ ...(application.otherAnswers || {}) }));
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (!firstName.trim()) {
      enqueueSnackbar('กรุณากรอกชื่อผู้สมัคร', { variant: 'warning' });
      return;
    }
    setSaving(true);
    try {
      await api(`/api/admin/signup-forms/${form.id}/applications`, {
        method: 'PUT',
        body: JSON.stringify({
          applicationId: application.id,
          title,
          firstName,
          lastName,
          studentId,
          email,
          status,
          attending,
          checkedIn,
          adminNote,
          answers,
          otherAnswers,
        }),
      });
      enqueueSnackbar('บันทึกการแก้ไขข้อมูลผู้สมัครแล้ว', { variant: 'success' });
      await onSaved();
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'บันทึกการแก้ไขไม่สำเร็จ', { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-w-2xl max-h-[88vh] flex flex-col overflow-hidden p-0 gap-0 rounded-3xl">
        <DialogHeader className="border-b border-border px-6 py-4">
          <DialogTitle>แก้ไขข้อมูลผู้สมัคร</DialogTitle>
          <DialogDescription>
            แก้ไขข้อมูลส่วนตัว สถานะใบสมัคร และคำตอบในฟอร์มได้โดยตรง — อัปเดตทันที
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* ข้อมูลส่วนตัว */}
          <div className="space-y-3">
            <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">ข้อมูลผู้สมัคร</p>
            <div className="grid gap-3 sm:grid-cols-12">
              <Field label="คำนำหน้า" className="sm:col-span-3">
                <Input value={title} maxLength={30} onChange={(e) => setTitle(e.target.value)} placeholder="นาย/นางสาว" />
              </Field>
              <Field label="ชื่อ *" className="sm:col-span-4">
                <Input value={firstName} maxLength={100} onChange={(e) => setFirstName(e.target.value)} />
              </Field>
              <Field label="นามสกุล" className="sm:col-span-5">
                <Input value={lastName} maxLength={100} onChange={(e) => setLastName(e.target.value)} />
              </Field>
              <Field label="รหัสนักศึกษา" className="sm:col-span-5">
                <Input value={studentId} maxLength={30} onChange={(e) => setStudentId(e.target.value)} placeholder="6710210000" />
              </Field>
              <Field label="อีเมล" className="sm:col-span-7">
                <Input type="email" value={email} maxLength={160} onChange={(e) => setEmail(e.target.value)} placeholder="name@psu.ac.th" />
              </Field>
            </div>
          </div>

          {/* สถานะ & RSVP & เช็กอิน */}
          <div className="space-y-3 rounded-2xl border border-border bg-muted/25 p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">สถานะและการเข้าร่วม</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="สถานะใบสมัคร">
                <CustomSelect
                  portal={false}
                  size="sm"
                  value={status}
                  onChange={(v) => setStatus(v as AppStatus)}
                  options={(Object.keys(APP_STATUS) as AppStatus[]).map((k) => ({
                    value: k,
                    label: APP_STATUS[k].label,
                  }))}
                />
              </Field>
              {form.rsvpEnabled && (
                <Field label="การตอบรับเข้าร่วม (RSVP)">
                  <Segmented<'yes' | 'no'>
                    value={attending ? 'yes' : 'no'}
                    onChange={(v) => setAttending(v === 'yes')}
                    options={[
                      { value: 'yes', label: 'เข้าร่วม' },
                      { value: 'no', label: 'ไม่เข้าร่วม' },
                    ]}
                  />
                </Field>
              )}
            </div>
            <ToggleRow
              title="เช็กอินหน้างานแล้ว"
              description={application.checkedInAt ? `เช็กอินเมื่อ ${formatThai(new Date(application.checkedInAt), { dateStyle: 'medium', timeStyle: 'short' })}` : 'เปิดเพื่อบันทึกเวลาเช็กอินหน้างาน'}
              checked={checkedIn}
              onChange={setCheckedIn}
            />
            <Field label="หมายเหตุแอดมิน (เห็นเฉพาะแอดมิน)">
              <Input
                value={adminNote}
                maxLength={500}
                onChange={(e) => setAdminNote(e.target.value)}
                placeholder="บันทึกช่วยจำเกี่ยวกับผู้สมัครคนนี้..."
                className="bg-background"
              />
            </Field>
          </div>

          {/* คำตอบในฟอร์ม */}
          {form.form.questions.length > 0 && (
            <div className="space-y-3">
              <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                คำตอบในฟอร์ม ({form.form.questions.length} ข้อ)
              </p>
              <SurveyFields
                questions={form.form.questions}
                answers={answers}
                otherAnswers={otherAnswers}
                onChange={(qId, val) => {
                  setAnswers((prev) => {
                    const next = { ...prev };
                    if (val === undefined) delete next[qId];
                    else next[qId] = val;
                    return next;
                  });
                }}
                onOtherChange={(qId, val) => setOtherAnswers((prev) => ({ ...prev, [qId]: val }))}
                disabled={saving}
              />
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-border px-6 py-4">
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            ยกเลิก
          </Button>
          <Button onClick={() => void handleSave()} disabled={saving || !firstName.trim()} className="motion-trigger">
            <Save className="h-4 w-4" />
            {saving ? 'กำลังบันทึก…' : 'บันทึกการแก้ไข'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EmptyState({ text, icon }: { text: string; icon?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-border py-10 text-center text-sm text-muted-foreground">
      {icon ?? <Inbox className="mx-auto mb-2 h-8 w-8 animate-float opacity-50" />}
      {text}
    </div>
  );
}
