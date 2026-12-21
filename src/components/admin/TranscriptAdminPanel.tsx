'use client';

import React, { memo, useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  CheckSquare,
  Download,
  ExternalLink,
  FileText,
  Flag,
  GraduationCap,
  Loader2,
  MessageSquare,
  Power,
  Printer,
  RefreshCw,
  Save,
  Search,
  Send,
  SlidersHorizontal,
  Square,
  Upload,
  X,
} from 'lucide-react';
import { adminFetchJson } from '@/lib/adminApiClient';
import { enqueueSnackbar } from '@/lib/toast';
import { setCachedTranscriptSystemEnabled } from '@/lib/useLoginProviders';
import { DEPARTMENT_LABELS, ROLE_PERMISSIONS, type AdminProfile } from '@/types/admin';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { CustomSelect } from '@/components/ui/custom-select';
import { cn } from '@/lib/utils';
import {
  AUDIT_FLAG_LABELS,
  DECISION_LABELS,
  PSU_TRANSCRIPT_NOTIFICATIONS_URL,
  STUDENT_CHECK_LABELS,
  TRANSCRIPT_CATEGORIES,
  UNI_STATUS_LABELS,
  buildFormalTranscriptRosterHtml,
  buildFormalTranscriptRosterWordDoc,
  type ActivityTranscriptConfig,
  type ReconciledTranscriptRow,
  type TranscriptAdminDecision,
  type TranscriptFlagPolicy,
  type TranscriptReconcileSummary,
  type TranscriptUniStatus,
} from '@/lib/transcriptCore';

interface ActivitySummaryItem {
  id: string;
  activityCode: string;
  activityName: string;
  department: string;
  startDateTime: string | null;
  endDateTime: string | null;
  checkinCount: number;
  surveyCount: number;
  recordedCount: number;
  submittedCount: number;
  studentConfirmedCount: number;
  studentMissingCount: number;
  config: ActivityTranscriptConfig;
}

interface ActivityTranscriptPayload {
  activity: {
    id: string;
    activityCode: string;
    activityName: string;
    department: string;
    location: string;
    venueRoom: string;
    startDateTime: string | null;
    endDateTime: string | null;
    hasSurvey: boolean;
  };
  config: ActivityTranscriptConfig;
  summary: TranscriptReconcileSummary;
  rows: ReconciledTranscriptRow[];
  transcriptSystemEnabled?: boolean;
}

type WorkflowStep = 'setup' | 'review' | 'submit';
type ReviewFilter = 'all' | 'flagged' | 'checkin_no_survey' | 'survey_no_checkin' | 'complete' | 'approved' | 'denied';
type SubmitFilter = 'approved_all' | 'unrecorded' | 'recorded' | 'student_confirmed' | 'student_missing';

interface Props {
  currentAdmin: AdminProfile;
}

const PAGE_SIZE = 40;

const csvCell = (v: unknown) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

function formatShortDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('th-TH', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/* ───────────── Memoized Row for Step 2 (Review & Approval) ───────────── */

const ReviewRowCard = memo(function ReviewRowCard({
  row,
  canMutate,
  busy,
  selected,
  editingNote,
  reasonDraft,
  onToggleSelect,
  onSetDecision,
  onStartEditNote,
  onReasonChange,
  onSaveNote,
  onCancelNote,
}: {
  row: ReconciledTranscriptRow;
  canMutate: boolean;
  busy: boolean;
  selected: boolean;
  editingNote: boolean;
  reasonDraft: string;
  onToggleSelect: (key: string) => void;
  onSetDecision: (key: string, decision: TranscriptAdminDecision) => void;
  onStartEditNote: (row: ReconciledTranscriptRow) => void;
  onReasonChange: (v: string) => void;
  onSaveNote: (row: ReconciledTranscriptRow) => void;
  onCancelNote: () => void;
}) {
  return (
    <div
      className={cn(
        'rounded-2xl border bg-card p-3.5 transition-colors',
        row.auditFlag === 'survey_no_checkin'
          ? 'border-rose-500/35'
          : row.auditFlag === 'checkin_no_survey'
            ? 'border-amber-500/35'
            : 'border-border/80',
        selected && 'ring-2 ring-primary/30 border-primary'
      )}
    >
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          {canMutate && (
            <button
              type="button"
              onClick={() => onToggleSelect(row.personKey)}
              className="mt-0.5 shrink-0 text-muted-foreground hover:text-foreground cursor-pointer"
              aria-label={`เลือก ${row.fullName}`}
            >
              {selected ? <CheckSquare className="size-5 text-primary" /> : <Square className="size-5 opacity-45" />}
            </button>
          )}
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-bold text-sm text-foreground break-words">{row.fullName}</span>
              {row.studentId && (
                <span className="rounded-md border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] font-semibold">
                  {row.studentId}
                </span>
              )}
              {row.auditFlag === 'checkin_no_survey' && (
                <Badge className="bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/40 text-[10px] gap-1">
                  <Flag className="size-3" />
                  เช็กอิน · ไม่ทำประเมิน
                </Badge>
              )}
              {row.auditFlag === 'survey_no_checkin' && (
                <Badge className="bg-rose-500/15 text-rose-800 dark:text-rose-300 border border-rose-500/40 text-[10px] gap-1">
                  <Flag className="size-3" />
                  ประเมิน · ไม่พบเช็กอิน
                </Badge>
              )}
              {row.auditFlag === 'complete' && (
                <Badge className="bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-500/35 text-[10px] gap-1">
                  <CheckCircle2 className="size-3" />
                  ครบเงื่อนไข
                </Badge>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
              <span>{row.department || 'ไม่ระบุสาขา'}</span>
              <span className={row.hasCheckin ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                {row.hasCheckin ? `✓ เช็กอิน ${formatShortDateTime(row.checkinAt)}` : '✗ ไม่พบเช็กอิน'}
              </span>
              <span className={row.hasSurvey ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>
                {row.hasSurvey
                  ? `✓ ประเมิน${row.surveyImportedFromSheet ? ' (ชีต)' : ''} ${formatShortDateTime(row.surveyAt)}`
                  : '✗ ยังไม่ทำแบบประเมิน'}
              </span>
            </div>

            {row.adminReason && !editingNote && (
              <p className="text-[11px] text-muted-foreground">
                หมายเหตุ: <strong className="text-foreground">{row.adminReason}</strong>
              </p>
            )}
          </div>
        </div>

        {/* Clean 3-State Segmented Decision Control */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {canMutate ? (
            <>
              <div className="inline-flex rounded-xl border border-border bg-muted/40 p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onSetDecision(row.personKey, 'approved')}
                  className={cn(
                    'rounded-lg px-2.5 py-1 transition-colors cursor-pointer',
                    row.effectiveDecision === 'approved'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  อนุญาต
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onSetDecision(row.personKey, 'auto')}
                  title="ใช้ตามกฎอัตโนมัติของกิจกรรม"
                  className={cn(
                    'rounded-lg px-2 py-1 transition-colors cursor-pointer',
                    row.adminDecision === 'auto' && row.effectiveDecision === 'pending'
                      ? 'bg-amber-500 text-white shadow-xs'
                      : row.adminDecision === 'auto'
                        ? 'bg-background text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  ตามเกณฑ์
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onSetDecision(row.personKey, 'denied')}
                  className={cn(
                    'rounded-lg px-2.5 py-1 transition-colors cursor-pointer',
                    row.effectiveDecision === 'denied'
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  ไม่อนุญาต
                </button>
              </div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => onStartEditNote(row)}
                className="h-8 px-2 text-muted-foreground hover:text-foreground"
                title="เพิ่ม/แก้ไขหมายเหตุ"
              >
                <MessageSquare className="size-3.5" />
              </Button>
            </>
          ) : (
            <Badge variant="outline" className="text-[11px]">
              {DECISION_LABELS[row.effectiveDecision]}
            </Badge>
          )}
        </div>
      </div>

      {editingNote && canMutate && (
        <div className="mt-2.5 pt-2.5 border-t border-border/60 flex flex-col sm:flex-row gap-2">
          <Input
            value={reasonDraft}
            onChange={(e) => onReasonChange(e.target.value)}
            placeholder="ระบุเหตุผล เช่น อนุโลมเช็กอินกระดาษหน้างาน / ไม่พบตัวตนในงาน..."
            className="h-8 flex-1 rounded-lg text-xs"
          />
          <div className="flex gap-1.5 shrink-0">
            <Button type="button" size="sm" disabled={busy} onClick={() => onSaveNote(row)} className="h-8 rounded-lg text-xs">
              บันทึก
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={onCancelNote} className="h-8 rounded-lg text-xs">
              ยกเลิก
            </Button>
          </div>
        </div>
      )}
    </div>
  );
});

/* ───────────── Memoized Row for Step 3 (University Submission & Check) ───────────── */

const SubmitRowCard = memo(function SubmitRowCard({
  row,
  canMutate,
  busy,
  selected,
  onToggleSelect,
  onSetUniStatus,
}: {
  row: ReconciledTranscriptRow;
  canMutate: boolean;
  busy: boolean;
  selected: boolean;
  onToggleSelect: (key: string) => void;
  onSetUniStatus: (key: string, status: TranscriptUniStatus) => void;
}) {
  return (
    <div
      className={cn(
        'rounded-2xl border bg-card p-3.5 transition-colors',
        row.studentCheckStatus === 'missing'
          ? 'border-rose-500/45 bg-rose-500/[0.02]'
          : row.uniStatus === 'recorded'
            ? 'border-emerald-500/35'
            : 'border-border/80',
        selected && 'ring-2 ring-primary/30 border-primary'
      )}
    >
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          {canMutate && (
            <button
              type="button"
              onClick={() => onToggleSelect(row.personKey)}
              className="mt-0.5 shrink-0 text-muted-foreground hover:text-foreground cursor-pointer"
              aria-label={`เลือก ${row.fullName}`}
            >
              {selected ? <CheckSquare className="size-5 text-primary" /> : <Square className="size-5 opacity-45" />}
            </button>
          )}
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-bold text-sm text-foreground break-words">{row.fullName}</span>
              {row.studentId && (
                <span className="rounded-md border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] font-semibold">
                  {row.studentId}
                </span>
              )}
              {row.studentCheckStatus === 'confirmed' && (
                <Badge className="bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-500/35 text-[10px] gap-1">
                  <CheckCircle2 className="size-3" />
                  นศ. เช็กแล้วขึ้นใน ม.อ.
                </Badge>
              )}
              {row.studentCheckStatus === 'missing' && (
                <Badge className="bg-rose-500/15 text-rose-800 dark:text-rose-300 border border-rose-500/40 text-[10px] gap-1">
                  <AlertTriangle className="size-3" />
                  นศ. แจ้งยังไม่ขึ้นใน ม.อ.
                </Badge>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
              <span>{row.department || 'ไม่ระบุสาขา'}</span>
              {row.uniRecordedAt && <span>บันทึกเมื่อ {formatShortDateTime(row.uniRecordedAt)}</span>}
              {row.studentCheckNote && (
                <span className="text-foreground">คำแจ้ง นศ.: “{row.studentCheckNote}”</span>
              )}
            </div>
          </div>
        </div>

        <div className="shrink-0">
          {canMutate ? (
            <div className="inline-flex rounded-xl border border-border bg-muted/40 p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                disabled={busy}
                onClick={() => onSetUniStatus(row.personKey, 'not_submitted')}
                className={cn(
                  'rounded-lg px-2.5 py-1 transition-colors cursor-pointer',
                  row.uniStatus === 'not_submitted'
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                ยังไม่ส่ง
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onSetUniStatus(row.personKey, 'submitted')}
                className={cn(
                  'rounded-lg px-2.5 py-1 transition-colors cursor-pointer',
                  row.uniStatus === 'submitted'
                    ? 'bg-sky-600 text-white shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                ส่ง ม.อ. แล้ว
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onSetUniStatus(row.personKey, 'recorded')}
                className={cn(
                  'rounded-lg px-2.5 py-1 transition-colors cursor-pointer',
                  row.uniStatus === 'recorded'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                บันทึกแล้ว ✓
              </button>
            </div>
          ) : (
            <Badge variant="secondary" className="text-[11px]">
              {UNI_STATUS_LABELS[row.uniStatus]}
            </Badge>
          )}
        </div>
      </div>
    </div>
  );
});

/* ───────────── Main Component ───────────── */

export default function TranscriptAdminPanel({ currentAdmin }: Props) {
  const effectivePerms = Array.isArray(currentAdmin.permissions)
    ? currentAdmin.permissions
    : (ROLE_PERMISSIONS[currentAdmin.role] ?? []);
  const canMutate =
    currentAdmin.role === 'super_admin' || effectivePerms.includes('manage_activities');

  const [systemEnabled, setSystemEnabled] = useState(true);
  const [togglingSystem, setTogglingSystem] = useState(false);

  const [activityList, setActivityList] = useState<ActivitySummaryItem[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [selectedCode, setSelectedCode] = useState('');

  const [detail, setDetail] = useState<ActivityTranscriptPayload | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [error, setError] = useState('');

  const [step, setStep] = useState<WorkflowStep>('review');
  const [draftConfig, setDraftConfig] = useState<ActivityTranscriptConfig | null>(null);

  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all');
  const [submitFilter, setSubmitFilter] = useState<SubmitFilter>('approved_all');
  const [searchText, setSearchText] = useState('');
  const deferredSearch = useDeferredValue(searchText);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [page, setPage] = useState(1);

  const [editingReasonKey, setEditingReasonKey] = useState<string | null>(null);
  const [reasonDraft, setReasonDraft] = useState('');

  const [bulkIdsOpen, setBulkIdsOpen] = useState(false);
  const [bulkIdsText, setBulkIdsText] = useState('');
  const [bulkIdsStatus, setBulkIdsStatus] = useState<TranscriptUniStatus>('recorded');

  const reloadAll = useCallback(async (targetCode?: string) => {
    setListLoading(true);
    setError('');
    try {
      const res = await adminFetchJson<{
        activities: ActivitySummaryItem[];
        transcriptSystemEnabled?: boolean;
      }>('/api/admin/transcript');
      if (typeof res.transcriptSystemEnabled === 'boolean') {
        setSystemEnabled(res.transcriptSystemEnabled);
        setCachedTranscriptSystemEnabled(res.transcriptSystemEnabled);
      }
      const list = res.activities || [];
      setActivityList(list);
      const nextCode =
        targetCode && list.some((a) => a.activityCode === targetCode)
          ? targetCode
          : list[0]?.activityCode || '';
      setSelectedCode(nextCode);
      if (nextCode) {
        setDetailLoading(true);
        const det = await adminFetchJson<ActivityTranscriptPayload>(
          `/api/admin/transcript?activityCode=${encodeURIComponent(nextCode)}`
        );
        setDetail(det);
        setDraftConfig(det.config);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'โหลดข้อมูลทรานสคริปต์ไม่สำเร็จ');
    } finally {
      setListLoading(false);
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    adminFetchJson<{
      activities: ActivitySummaryItem[];
      transcriptSystemEnabled?: boolean;
    }>('/api/admin/transcript')
      .then((res) => {
        if (cancelled) return;
        if (typeof res.transcriptSystemEnabled === 'boolean') {
          setSystemEnabled(res.transcriptSystemEnabled);
          setCachedTranscriptSystemEnabled(res.transcriptSystemEnabled);
        }
        const list = res.activities || [];
        setActivityList(list);
        setSelectedCode((prev) => {
          if (prev && list.some((a) => a.activityCode === prev)) return prev;
          return list[0]?.activityCode || '';
        });
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'โหลดรายการกิจกรรมไม่สำเร็จ');
      })
      .finally(() => {
        if (!cancelled) setListLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!selectedCode) return;
    let cancelled = false;
    adminFetchJson<ActivityTranscriptPayload>(
      `/api/admin/transcript?activityCode=${encodeURIComponent(selectedCode)}`
    )
      .then((data) => {
        if (cancelled) return;
        setDetail(data);
        setDraftConfig(data.config);
        setSelectedKeys([]);
        setPage(1);
        setError('');
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'โหลดข้อมูลตรวจสอบทรานสคริปต์ไม่สำเร็จ');
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedCode]);

  const applyDetailRefresh = useCallback((nextData?: ActivityTranscriptPayload | null) => {
    if (!nextData) return;
    setDetail(nextData);
    setDraftConfig(nextData.config);
    setActivityList((prev) =>
      prev.map((item) =>
        item.activityCode === nextData.activity.activityCode
          ? {
              ...item,
              recordedCount: nextData.summary.recordedUniCount,
              submittedCount: nextData.summary.submittedUniCount,
              studentConfirmedCount: nextData.summary.studentConfirmedCount,
              studentMissingCount: nextData.summary.studentMissingCount,
              config: nextData.config,
            }
          : item
      )
    );
  }, []);

  const handleToggleGlobalSystem = async (nextEnabled: boolean) => {
    if (!canMutate || togglingSystem) return;
    setTogglingSystem(true);
    try {
      const res = await adminFetchJson<{ ok: boolean; transcriptSystemEnabled: boolean }>(
        '/api/admin/transcript',
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'toggle_system', enabled: nextEnabled }),
        }
      );
      setSystemEnabled(res.transcriptSystemEnabled);
      setCachedTranscriptSystemEnabled(res.transcriptSystemEnabled);
      enqueueSnackbar(
        res.transcriptSystemEnabled
          ? 'เปิดใช้งานระบบทรานสคริปต์ฝั่งนักศึกษาแล้ว'
          : 'ปิดระบบทรานสคริปต์ฝั่งนักศึกษาชั่วคราวแล้ว',
        { variant: 'success' }
      );
    } catch (e) {
      enqueueSnackbar(e instanceof Error ? e.message : 'สลับสถานะระบบไม่สำเร็จ', { variant: 'error' });
    } finally {
      setTogglingSystem(false);
    }
  };

  const handleSaveConfig = async (goNextStep = false) => {
    if (!draftConfig || !selectedCode || !canMutate) return;
    setBusyAction('save_config');
    setError('');
    try {
      const res = await adminFetchJson<{ ok: boolean; data: ActivityTranscriptPayload }>(
        '/api/admin/transcript',
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'save_config',
            activityCode: selectedCode,
            enabled: draftConfig.enabled,
            requireCheckin: draftConfig.requireCheckin,
            requireSurvey: draftConfig.requireSurvey,
            checkinNoSurveyPolicy: draftConfig.checkinNoSurveyPolicy,
            surveyNoCheckinPolicy: draftConfig.surveyNoCheckinPolicy,
            transcriptTitle: draftConfig.transcriptTitle,
            transcriptCode: draftConfig.transcriptCode,
            transcriptCategory: draftConfig.transcriptCategory,
            academicTerm: draftConfig.academicTerm,
            hours: draftConfig.hours,
            batchStatus: draftConfig.batchStatus,
            note: draftConfig.note,
          }),
        }
      );
      applyDetailRefresh(res.data);
      enqueueSnackbar('บันทึกเกณฑ์และข้อมูลทรานสคริปต์เรียบร้อย', { variant: 'success' });
      if (goNextStep) setStep('review');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'บันทึกการตั้งค่าไม่สำเร็จ';
      setError(msg);
      enqueueSnackbar(msg, { variant: 'error' });
    } finally {
      setBusyAction('');
    }
  };

  const handleSetDecisions = useCallback(
    async (payload: {
      decision: TranscriptAdminDecision;
      reason?: string;
      personKeys?: string[];
      scope?: 'all_complete' | 'all_checkin_no_survey' | 'all_survey_no_checkin' | 'reset_all';
      label?: string;
    }) => {
      if (!selectedCode || !canMutate) return;
      setBusyAction('set_decisions');
      setError('');
      try {
        const res = await adminFetchJson<{
          ok: boolean;
          updatedCount: number;
          data: ActivityTranscriptPayload;
        }>('/api/admin/transcript', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'set_decisions',
            activityCode: selectedCode,
            decision: payload.decision,
            ...(payload.reason !== undefined ? { reason: payload.reason } : {}),
            ...(payload.personKeys ? { personKeys: payload.personKeys } : {}),
            ...(payload.scope ? { scope: payload.scope } : {}),
          }),
        });
        applyDetailRefresh(res.data);
        setSelectedKeys([]);
        setEditingReasonKey(null);
        enqueueSnackbar(
          payload.label || `อัปเดตสิทธิ์แล้ว ${res.updatedCount} คน`,
          { variant: 'success' }
        );
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'อัปเดตสิทธิ์ไม่สำเร็จ';
        setError(msg);
        enqueueSnackbar(msg, { variant: 'error' });
      } finally {
        setBusyAction('');
      }
    },
    [selectedCode, canMutate, applyDetailRefresh]
  );

  const handleSetUniStatus = useCallback(
    async (payload: {
      uniStatus: TranscriptUniStatus;
      personKeys?: string[];
      scope?: 'all_approved';
      label?: string;
    }) => {
      if (!selectedCode || !canMutate) return;
      setBusyAction('set_uni_status');
      setError('');
      try {
        const res = await adminFetchJson<{
          ok: boolean;
          updatedCount: number;
          data: ActivityTranscriptPayload;
        }>('/api/admin/transcript', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'set_uni_status',
            activityCode: selectedCode,
            uniStatus: payload.uniStatus,
            ...(payload.personKeys ? { personKeys: payload.personKeys } : {}),
            ...(payload.scope ? { scope: payload.scope } : {}),
          }),
        });
        applyDetailRefresh(res.data);
        setSelectedKeys([]);
        enqueueSnackbar(
          payload.label || `อัปเดตสถานะ ม.อ. (${UNI_STATUS_LABELS[payload.uniStatus]}) ${res.updatedCount} คน`,
          { variant: 'success' }
        );
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'อัปเดตสถานะมหาวิทยาลัยไม่สำเร็จ';
        setError(msg);
        enqueueSnackbar(msg, { variant: 'error' });
      } finally {
        setBusyAction('');
      }
    },
    [selectedCode, canMutate, applyDetailRefresh]
  );

  const handleBulkMarkIds = async () => {
    if (!selectedCode || !canMutate || !bulkIdsText.trim()) return;
    setBusyAction('bulk_ids');
    setError('');
    try {
      const res = await adminFetchJson<{
        ok: boolean;
        matchedCount: number;
        unmatchedIds: string[];
        data: ActivityTranscriptPayload;
      }>('/api/admin/transcript', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'bulk_mark_recorded_ids',
          activityCode: selectedCode,
          rawText: bulkIdsText,
          uniStatus: bulkIdsStatus,
        }),
      });
      applyDetailRefresh(res.data);
      setBulkIdsText('');
      const unm = res.unmatchedIds.length > 0 ? ` (ไม่พบในกิจกรรม ${res.unmatchedIds.length} รหัส)` : '';
      enqueueSnackbar(
        `อัปเดตสถานะ "${UNI_STATUS_LABELS[bulkIdsStatus]}" สำเร็จ ${res.matchedCount} คน${unm}`,
        { variant: res.matchedCount > 0 ? 'success' : 'warning' }
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'อัปเดตจากรหัสนักศึกษาไม่สำเร็จ';
      setError(msg);
      enqueueSnackbar(msg, { variant: 'error' });
    } finally {
      setBusyAction('');
    }
  };

  const rows = useMemo(() => detail?.rows ?? [], [detail?.rows]);
  const summary = detail?.summary;

  const activeRows = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    const matchesSearch = (r: ReconciledTranscriptRow) =>
      !q ||
      r.studentId.toLowerCase().includes(q) ||
      r.fullName.toLowerCase().includes(q) ||
      r.email.toLowerCase().includes(q) ||
      r.department.toLowerCase().includes(q) ||
      r.adminReason.toLowerCase().includes(q);

    if (step === 'review') {
      return rows.filter((r) => {
        if (reviewFilter === 'flagged' && !r.flagged) return false;
        if (reviewFilter === 'checkin_no_survey' && r.auditFlag !== 'checkin_no_survey') return false;
        if (reviewFilter === 'survey_no_checkin' && r.auditFlag !== 'survey_no_checkin') return false;
        if (reviewFilter === 'complete' && r.auditFlag !== 'complete') return false;
        if (reviewFilter === 'approved' && r.effectiveDecision !== 'approved') return false;
        if (reviewFilter === 'denied' && r.effectiveDecision !== 'denied') return false;
        return matchesSearch(r);
      });
    }

    if (step === 'submit') {
      return rows.filter((r) => {
        if (submitFilter === 'approved_all' && r.effectiveDecision !== 'approved') return false;
        if (submitFilter === 'unrecorded' && (r.effectiveDecision !== 'approved' || r.uniStatus === 'recorded')) {
          return false;
        }
        if (submitFilter === 'recorded' && r.uniStatus !== 'recorded') return false;
        if (submitFilter === 'student_confirmed' && r.studentCheckStatus !== 'confirmed') return false;
        if (submitFilter === 'student_missing' && r.studentCheckStatus !== 'missing') return false;
        return matchesSearch(r);
      });
    }

    return [];
  }, [rows, step, reviewFilter, submitFilter, deferredSearch]);

  const totalPages = Math.max(1, Math.ceil(activeRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRows = useMemo(
    () => activeRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [activeRows, safePage]
  );

  const selectedSet = useMemo(() => new Set(selectedKeys), [selectedKeys]);

  const toggleSelect = useCallback((key: string) => {
    setSelectedKeys((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  }, []);

  const toggleSelectAllActive = () => {
    if (selectedKeys.length === activeRows.length && activeRows.length > 0) {
      setSelectedKeys([]);
    } else {
      setSelectedKeys(activeRows.map((r) => r.personKey));
    }
  };

  const handleRowDecision = useCallback(
    (key: string, decision: TranscriptAdminDecision) => {
      void handleSetDecisions({ decision, personKeys: [key] });
    },
    [handleSetDecisions]
  );

  const handleRowUniStatus = useCallback(
    (key: string, uniStatus: TranscriptUniStatus) => {
      void handleSetUniStatus({ uniStatus, personKeys: [key] });
    },
    [handleSetUniStatus]
  );

  const handleStartEditNote = useCallback((row: ReconciledTranscriptRow) => {
    setEditingReasonKey((prev) => {
      if (prev === row.personKey) return null;
      setReasonDraft(row.adminReason);
      return row.personKey;
    });
  }, []);

  const handleSaveNote = useCallback(
    (row: ReconciledTranscriptRow) => {
      void handleSetDecisions({
        decision: row.adminDecision,
        reason: reasonDraft,
        personKeys: [row.personKey],
        label: 'บันทึกหมายเหตุเรียบร้อย',
      });
    },
    [handleSetDecisions, reasonDraft]
  );

  const handleCancelNote = useCallback(() => setEditingReasonKey(null), []);

  const exportCsv = (onlyApproved: boolean) => {
    if (!detail) return;
    const target = onlyApproved ? rows.filter((r) => r.effectiveDecision === 'approved') : rows;
    if (target.length === 0) {
      enqueueSnackbar('ไม่มีรายชื่อสำหรับส่งออก', { variant: 'warning' });
      return;
    }
    const headers = [
      'ลำดับ',
      'รหัสนักศึกษา',
      'ชื่อ-นามสกุล',
      'อีเมล',
      'สาขา/สังกัด',
      'รหัสกิจกรรม',
      'ชื่อกิจกรรมในทรานสคริปต์',
      'ชั่วโมง',
      'เช็กอินเข้างาน',
      'ทำแบบประเมิน',
      'ผลตรวจสอบความถูกต้อง',
      'สิทธิ์บันทึกทรานสคริปต์',
      'เหตุผลแอดมิน',
      'สถานะระบบ ม.อ.',
      'ผลเช็กของนักศึกษา (transcript.psu.ac.th)',
    ];
    const body = target.map((r, i) => [
      i + 1,
      r.studentId,
      r.fullName,
      r.email,
      r.department,
      detail.config.transcriptCode || detail.activity.activityCode,
      detail.config.transcriptTitle || detail.activity.activityName,
      detail.config.hours || '',
      r.hasCheckin ? 'เช็กอินแล้ว' : 'ไม่พบเช็กอิน',
      r.hasSurvey ? 'ทำแล้ว' : 'ยังไม่ทำ',
      AUDIT_FLAG_LABELS[r.auditFlag],
      DECISION_LABELS[r.effectiveDecision],
      r.adminReason,
      UNI_STATUS_LABELS[r.uniStatus],
      STUDENT_CHECK_LABELS[r.studentCheckStatus],
    ]);
    const csv = [headers, ...body].map((row) => row.map(csvCell).join(',')).join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `transcript_${onlyApproved ? 'approved' : 'audit'}_${detail.activity.activityCode}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const deptLabel = detail?.activity.department
    ? DEPARTMENT_LABELS[detail.activity.department as keyof typeof DEPARTMENT_LABELS] ||
      detail.activity.department
    : undefined;

  const handlePrintFormalRoster = () => {
    if (!detail) return;
    const html = buildFormalTranscriptRosterHtml({
      activityName: detail.activity.activityName,
      activityCode: detail.activity.activityCode,
      department: deptLabel,
      config: detail.config,
      rows: detail.rows,
    });
    const win = window.open('', '_blank', 'width=960,height=780');
    if (!win) {
      setError('เบราว์เซอร์บล็อกป๊อปอัป กรุณาอนุญาตเพื่อพิมพ์บัญชีรายชื่อ PDF');
      return;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
  };

  const handleDownloadWordRoster = () => {
    if (!detail) return;
    const docHtml = buildFormalTranscriptRosterWordDoc({
      activityName: detail.activity.activityName,
      activityCode: detail.activity.activityCode,
      department: deptLabel,
      config: detail.config,
      rows: detail.rows,
    });
    const blob = new Blob([docHtml], { type: 'application/msword;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `transcript-roster-${detail.activity.activityCode}.doc`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4 w-full min-w-0 max-w-full overflow-x-clip">
      {/* Header + Global On/Off Switch */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <GraduationCap className="h-6 w-6 text-primary shrink-0" />
            ระบบทรานสคริปต์กิจกรรม
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            ทำงานเป็นลำดับ 3 ขั้นตอน: ตั้งค่าเกณฑ์ → ตรวจคัดกรองสิทธิ์ → ส่งรายชื่อและยืนยันการบันทึก ม.อ.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canMutate && (
            <label
              className={cn(
                'inline-flex items-center gap-2.5 rounded-xl border px-3 py-2 text-xs font-semibold cursor-pointer transition-colors',
                systemEnabled
                  ? 'border-emerald-500/35 bg-emerald-500/[0.06] text-emerald-800 dark:text-emerald-300'
                  : 'border-border bg-muted/50 text-muted-foreground'
              )}
            >
              <Power className="size-3.5 shrink-0" />
              <span>{systemEnabled ? 'ระบบทรานสคริปต์: เปิด' : 'ระบบทรานสคริปต์: ปิด'}</span>
              <Switch
                checked={systemEnabled}
                disabled={togglingSystem}
                onCheckedChange={(c) => void handleToggleGlobalSystem(c)}
              />
            </label>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-9 rounded-xl gap-1.5 text-xs"
            onClick={() => window.open(PSU_TRANSCRIPT_NOTIFICATIONS_URL, '_blank', 'noopener,noreferrer')}
          >
            <ExternalLink className="h-3.5 w-3.5" />
            transcript.psu.ac.th
          </Button>
        </div>
      </div>

      {!systemEnabled && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200">
          <span className="font-medium">
            ขณะนี้ระบบทรานสคริปต์ฝั่งนักศึกษาถูกปิดอยู่ (เมนู “ทรานสคริปต์” ถูกซ่อนจากหน้าเว็บ แต่แอดมินยังจัดการและส่งออกรายชื่อได้ปกติ)
          </span>
          {canMutate && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={togglingSystem}
              onClick={() => void handleToggleGlobalSystem(true)}
              className="h-7 rounded-lg bg-background text-xs font-semibold"
            >
              เปิดใช้งานอีกครั้ง
            </Button>
          )}
        </div>
      )}

      {/* Clean Single-Row Activity Selector Card */}
      <div className="rounded-2xl border border-border/80 bg-card p-4 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row gap-2 sm:items-center min-w-0">
          <div className="min-w-0 flex-1">
            <CustomSelect
              value={selectedCode}
              disabled={listLoading || activityList.length === 0}
              placeholder="— เลือกกิจกรรม —"
              searchable={activityList.length > 5}
              searchPlaceholder="ค้นหาชื่อหรือรหัสกิจกรรม..."
              onChange={(val) => {
                setSelectedCode(val);
                setSelectedKeys([]);
                setPage(1);
              }}
              options={activityList.map((a) => {
                const statusTag = !a.config.enabled
                  ? 'ปิดทรานสคริปต์'
                  : a.config.batchStatus === 'recorded' || a.recordedCount > 0
                    ? `บันทึก ม.อ. ${a.recordedCount}`
                    : a.config.batchStatus === 'submitted' || a.submittedCount > 0
                      ? 'ส่ง ม.อ. แล้ว'
                      : `เช็กอิน ${a.checkinCount} · ประเมิน ${a.surveyCount}`;
                return {
                  value: a.activityCode,
                  label: a.activityName,
                  description: `${a.activityCode}${a.config.hours > 0 ? ` · ${a.config.hours} ชม.` : ''}${a.studentMissingCount > 0 ? ` · ⚠ แจ้งยังไม่ขึ้น ${a.studentMissingCount}` : ''}`,
                  badge: statusTag,
                };
              })}
            />
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={listLoading || detailLoading}
            onClick={() => void reloadAll(selectedCode)}
            className="h-10 rounded-xl gap-1.5 shrink-0"
          >
            <RefreshCw className={cn('h-4 w-4', (listLoading || detailLoading) && 'animate-spin')} />
            รีเฟรช
          </Button>
        </div>

        {/* 3-Step Guided Navigation */}
        {detail && summary && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
            {(
              [
                {
                  id: 'setup' as WorkflowStep,
                  num: '1',
                  title: 'ตั้งค่าเกณฑ์ & ชั่วโมง',
                  sub: detail.config.enabled
                    ? `${detail.config.hours > 0 ? `${detail.config.hours} ชม.` : 'ยังไม่ระบุ ชม.'} · ${detail.config.requireSurvey ? 'เช็กอิน+ประเมิน' : 'เช็กอินอย่างเดียว'}`
                    : 'ปิดทรานสคริปต์กิจกรรมนี้',
                },
                {
                  id: 'review' as WorkflowStep,
                  num: '2',
                  title: 'ตรวจสิทธิ์ & คัดกรอง',
                  sub:
                    summary.flaggedCount > 0
                      ? `อนุญาต ${summary.approvedCount} · ติดเครื่องหมาย ${summary.flaggedCount}`
                      : `ครบเงื่อนไขทั้งหมด ${summary.approvedCount} คน`,
                },
                {
                  id: 'submit' as WorkflowStep,
                  num: '3',
                  title: 'ส่งรายชื่อ & ยืนยัน ม.อ.',
                  sub:
                    summary.studentMissingCount > 0
                      ? `บันทึกแล้ว ${summary.recordedUniCount}/${summary.approvedCount} · ⚠ แจ้งไม่ขึ้น ${summary.studentMissingCount}`
                      : `บันทึกใน ม.อ. แล้ว ${summary.recordedUniCount} / ${summary.approvedCount} คน`,
                },
              ] as const
            ).map((s) => {
              const active = step === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setStep(s.id);
                    setSelectedKeys([]);
                    setPage(1);
                  }}
                  className={cn(
                    'flex items-center gap-3 rounded-xl border p-3 text-left transition-all cursor-pointer',
                    active
                      ? 'border-primary bg-primary/[0.07] ring-1 ring-primary/25'
                      : 'border-border/80 bg-background hover:bg-muted/40'
                  )}
                >
                  <span
                    className={cn(
                      'flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-extrabold',
                      active ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'
                    )}
                  >
                    {s.num}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className={cn('text-xs font-bold truncate', active ? 'text-primary' : 'text-foreground')}>
                      {s.title}
                    </p>
                    <p className="text-[11px] text-muted-foreground truncate mt-0.5">{s.sub}</p>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {error && <p className="text-sm font-medium text-destructive">{error}</p>}
      </div>

      {/* Main Step Workspace */}
      {detailLoading && !detail ? (
        <div className="flex items-center justify-center py-16">
          <RefreshCw className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : !detail || !summary ? (
        <div className="rounded-2xl border border-border bg-card p-12 text-center text-muted-foreground">
          <GraduationCap className="mx-auto size-12 opacity-30 mb-3" />
          <p className="font-semibold text-foreground">เลือกกิจกรรมเพื่อเริ่มต้นจัดการทรานสคริปต์</p>
        </div>
      ) : step === 'setup' && draftConfig ? (
        /* ══════════ STEP 1: SETUP RULES & HOURS ══════════ */
        <div className="rounded-2xl border border-border/80 bg-card p-4 sm:p-6 space-y-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
            <div>
              <h2 className="text-base font-bold text-foreground flex items-center gap-2">
                <SlidersHorizontal className="size-4 text-primary" />
                ขั้นที่ 1: ตั้งค่าเกณฑ์ความถูกต้องและชั่วโมงกิจกรรม
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                กำหนดว่ากิจกรรมนี้ให้ชั่วโมงทรานสคริปต์หรือไม่ และจัดการกับกลุ่มที่เช็กอิน/ประเมินไม่ครบอย่างไร
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <Switch
                disabled={!canMutate}
                checked={draftConfig.enabled}
                onCheckedChange={(c) => setDraftConfig({ ...draftConfig, enabled: c })}
              />
              <span>{draftConfig.enabled ? 'เปิดทรานสคริปต์กิจกรรมนี้' : 'ปิดทรานสคริปต์กิจกรรมนี้'}</span>
            </label>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <label className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/20 px-4 py-3 cursor-pointer">
              <div>
                <p className="text-xs font-bold">บังคับเช็กอินเข้าร่วมงาน</p>
                <p className="text-[11px] text-muted-foreground">ผู้เข้าร่วมต้องมีประวัติเช็กอินในระบบ</p>
              </div>
              <Switch
                disabled={!canMutate}
                checked={draftConfig.requireCheckin}
                onCheckedChange={(c) => setDraftConfig({ ...draftConfig, requireCheckin: c })}
              />
            </label>

            <label className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/20 px-4 py-3 cursor-pointer">
              <div>
                <p className="text-xs font-bold">บังคับทำแบบประเมินหลังจบกิจกรรม</p>
                <p className="text-[11px] text-muted-foreground">ต้องส่งแบบประเมินในเว็บหรือมีชื่อในชีตคำตอบที่นำเข้า</p>
              </div>
              <Switch
                disabled={!canMutate}
                checked={draftConfig.requireSurvey}
                onCheckedChange={(c) => setDraftConfig({ ...draftConfig, requireSurvey: c })}
              />
            </label>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1.5 rounded-xl border border-amber-500/30 bg-amber-500/[0.04] p-3.5">
              <Label className="text-xs font-bold flex items-center gap-1.5 text-amber-800 dark:text-amber-300">
                <Flag className="size-3.5" />
                เมื่อ “เช็กอินแล้ว แต่ไม่ทำแบบประเมิน”
              </Label>
              <select
                disabled={!canMutate}
                value={draftConfig.checkinNoSurveyPolicy}
                onChange={(e) =>
                  setDraftConfig({
                    ...draftConfig,
                    checkinNoSurveyPolicy: e.target.value as TranscriptFlagPolicy,
                  })
                }
                className="h-9 w-full rounded-xl border border-input bg-background px-3 text-xs font-medium"
              >
                <option value="review">ทำเครื่องหมาย + รอแอดมินพิจารณาอนุญาต</option>
                <option value="deny">ทำเครื่องหมาย + ไม่อนุญาตอัตโนมัติ</option>
                <option value="approve">ทำเครื่องหมาย + อนุญาตอัตโนมัติ</option>
              </select>
            </div>

            <div className="space-y-1.5 rounded-xl border border-rose-500/30 bg-rose-500/[0.04] p-3.5">
              <Label className="text-xs font-bold flex items-center gap-1.5 text-rose-800 dark:text-rose-300">
                <Flag className="size-3.5" />
                เมื่อ “ทำแบบประเมินแล้ว แต่ไม่มีประวัติเช็กอิน”
              </Label>
              <select
                disabled={!canMutate}
                value={draftConfig.surveyNoCheckinPolicy}
                onChange={(e) =>
                  setDraftConfig({
                    ...draftConfig,
                    surveyNoCheckinPolicy: e.target.value as TranscriptFlagPolicy,
                  })
                }
                className="h-9 w-full rounded-xl border border-input bg-background px-3 text-xs font-medium"
              >
                <option value="deny">ทำเครื่องหมาย + ไม่อนุญาตอัตโนมัติ (แนะนำ)</option>
                <option value="review">ทำเครื่องหมาย + รอแอดมินพิจารณาอนุญาต</option>
                <option value="approve">ทำเครื่องหมาย + อนุญาตอัตโนมัติ</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 pt-1">
            <div className="space-y-1 sm:col-span-2">
              <Label className="text-xs font-semibold">ชื่อกิจกรรมในทรานสคริปต์ ม.อ.</Label>
              <Input
                disabled={!canMutate}
                value={draftConfig.transcriptTitle}
                onChange={(e) => setDraftConfig({ ...draftConfig, transcriptTitle: e.target.value })}
                placeholder="ชื่อโครงการตามเอกสารอนุมัติ"
                className="h-9 rounded-xl text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">รหัสโครงการ ม.อ.</Label>
              <Input
                disabled={!canMutate}
                value={draftConfig.transcriptCode}
                onChange={(e) => setDraftConfig({ ...draftConfig, transcriptCode: e.target.value })}
                placeholder="เช่น SC69-012"
                className="h-9 rounded-xl text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">จำนวนชั่วโมงกิจกรรม</Label>
              <Input
                disabled={!canMutate}
                type="number"
                min={0}
                max={200}
                step={0.5}
                value={draftConfig.hours}
                onChange={(e) =>
                  setDraftConfig({ ...draftConfig, hours: Math.max(0, Number(e.target.value) || 0) })
                }
                className="h-9 rounded-xl text-xs font-mono"
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label className="text-xs font-semibold">หมวดกิจกรรมทรานสคริปต์</Label>
              <select
                disabled={!canMutate}
                value={draftConfig.transcriptCategory}
                onChange={(e) => setDraftConfig({ ...draftConfig, transcriptCategory: e.target.value })}
                className="h-9 w-full rounded-xl border border-input bg-background px-3 text-xs"
              >
                <option value="">— เลือกหมวดกิจกรรม (ไม่บังคับ) —</option>
                {TRANSCRIPT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">ภาคเรียน / ปีการศึกษา</Label>
              <Input
                disabled={!canMutate}
                value={draftConfig.academicTerm}
                onChange={(e) => setDraftConfig({ ...draftConfig, academicTerm: e.target.value })}
                placeholder="เช่น 2/2569"
                className="h-9 rounded-xl text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">ประกาศ/หมายเหตุถึง นศ.</Label>
              <Input
                disabled={!canMutate}
                value={draftConfig.note}
                onChange={(e) => setDraftConfig({ ...draftConfig, note: e.target.value })}
                placeholder="เช่น คาดว่าจะขึ้นใน ม.อ. ภายใน 14 วัน"
                className="h-9 rounded-xl text-xs"
              />
            </div>
          </div>

          {canMutate && (
            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-border/60">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busyAction === 'save_config'}
                onClick={() => void handleSaveConfig(false)}
                className="h-9 rounded-xl text-xs gap-1.5"
              >
                {busyAction === 'save_config' ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
                บันทึกการตั้งค่า
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={busyAction === 'save_config'}
                onClick={() => void handleSaveConfig(true)}
                className="h-9 rounded-xl text-xs font-bold gap-1.5"
              >
                บันทึกและไปขั้นที่ 2: ตรวจคัดกรอง
                <ArrowRight className="size-3.5" />
              </Button>
            </div>
          )}
        </div>
      ) : step === 'review' ? (
        /* ══════════ STEP 2: AUDIT & APPROVE/DENY ══════════ */
        <div className="space-y-4">
          {/* Focused 4-Card Summary */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl border border-emerald-500/30 bg-card p-3.5">
              <p className="text-[11px] font-medium text-muted-foreground">ครบเงื่อนไข (เช็กอิน+ประเมิน)</p>
              <p className="mt-1 text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                {summary.completeCount}
              </p>
            </div>
            <div className="rounded-2xl border border-amber-500/35 bg-amber-500/[0.04] p-3.5">
              <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1">
                <Flag className="size-3 shrink-0" />
                เช็กอิน · ไม่ทำประเมิน
              </p>
              <p className="mt-1 text-2xl font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                {summary.checkinNoSurveyCount}
              </p>
            </div>
            <div className="rounded-2xl border border-rose-500/35 bg-rose-500/[0.04] p-3.5">
              <p className="text-[11px] font-semibold text-rose-800 dark:text-rose-300 flex items-center gap-1">
                <Flag className="size-3 shrink-0" />
                ประเมิน · ไม่พบเช็กอิน
              </p>
              <p className="mt-1 text-2xl font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                {summary.surveyNoCheckinCount}
              </p>
            </div>
            <div className="rounded-2xl border border-primary/30 bg-card p-3.5">
              <p className="text-[11px] font-medium text-muted-foreground">อนุมัติบันทึกทรานสคริปต์แล้ว</p>
              <p className="mt-1 text-2xl font-bold text-primary tabular-nums">{summary.approvedCount}</p>
            </div>
          </div>

          {/* Filter + Primary Action Bar */}
          <div className="rounded-2xl border border-border/80 bg-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['all', `ทั้งหมด (${summary.total})`],
                    ['flagged', `🚩 ติดเครื่องหมาย (${summary.flaggedCount})`],
                    ['checkin_no_survey', `เช็กอินไม่ประเมิน (${summary.checkinNoSurveyCount})`],
                    ['survey_no_checkin', `ประเมินไม่เช็กอิน (${summary.surveyNoCheckinCount})`],
                    ['complete', `ครบเงื่อนไข (${summary.completeCount})`],
                    ['approved', `อนุญาต (${summary.approvedCount})`],
                    ['denied', `ไม่อนุญาต (${summary.deniedCount})`],
                  ] as Array<[ReviewFilter, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setReviewFilter(key);
                      setPage(1);
                      setSelectedKeys([]);
                    }}
                    className={cn(
                      'rounded-xl px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer border',
                      reviewFilter === key
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border/80 bg-background text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {canMutate && summary.completeCount > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={Boolean(busyAction)}
                    onClick={() =>
                      void handleSetDecisions({
                        decision: 'approved',
                        scope: 'all_complete',
                        label: `อนุมัติผู้ครบเงื่อนไขทั้งหมด (${summary.completeCount} คน) เรียบร้อย`,
                      })
                    }
                    className="h-8 rounded-xl text-xs gap-1.5"
                  >
                    <CheckCircle2 className="size-3.5 text-emerald-600" />
                    อนุมัติกลุ่มครบเงื่อนไข ({summary.completeCount})
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setStep('submit');
                    setSelectedKeys([]);
                    setPage(1);
                  }}
                  className="h-8 rounded-xl text-xs font-bold gap-1.5"
                >
                  ไปขั้นที่ 3: ส่งรายชื่อ ({summary.approvedCount})
                  <ArrowRight className="size-3.5" />
                </Button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2 sm:items-center justify-between">
              <div className="relative flex-1 min-w-0 max-w-md">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                <Input
                  value={searchText}
                  onChange={(e) => {
                    setSearchText(e.target.value);
                    setPage(1);
                  }}
                  placeholder="ค้นหารหัสนักศึกษา, ชื่อ-สกุล, สาขา..."
                  className="h-9 pl-9 pr-8 rounded-xl text-xs"
                />
                {searchText && (
                  <button
                    type="button"
                    onClick={() => setSearchText('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>

              {canMutate && activeRows.length > 0 && (
                <button
                  type="button"
                  onClick={toggleSelectAllActive}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
                >
                  {selectedKeys.length === activeRows.length && activeRows.length > 0 ? (
                    <CheckSquare className="size-4 text-primary" />
                  ) : (
                    <Square className="size-4" />
                  )}
                  {selectedKeys.length === activeRows.length
                    ? 'ยกเลิกเลือกทั้งหมด'
                    : `เลือกทั้งหมดที่แสดง (${activeRows.length})`}
                </button>
              )}
            </div>

            {canMutate && selectedKeys.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/35 bg-primary/[0.06] px-3 py-2 text-xs">
                <span className="font-bold text-primary">เลือกไว้ {selectedKeys.length} คน:</span>
                <Button
                  type="button"
                  size="sm"
                  disabled={Boolean(busyAction)}
                  onClick={() => void handleSetDecisions({ decision: 'approved', personKeys: selectedKeys })}
                  className="h-7 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px]"
                >
                  อนุญาตทรานสคริปต์
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={Boolean(busyAction)}
                  onClick={() => void handleSetDecisions({ decision: 'denied', personKeys: selectedKeys })}
                  className="h-7 rounded-lg text-[11px] border-rose-500/40 text-rose-700 dark:text-rose-300"
                >
                  ไม่อนุญาต
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={Boolean(busyAction)}
                  onClick={() => void handleSetDecisions({ decision: 'auto', personKeys: selectedKeys })}
                  className="h-7 rounded-lg text-[11px]"
                >
                  คืนค่าตามเกณฑ์
                </Button>
              </div>
            )}
          </div>

          {/* Participant Review List */}
          {pagedRows.length === 0 ? (
            <div className="rounded-2xl border border-border bg-card p-10 text-center text-sm text-muted-foreground">
              ไม่พบรายชื่อที่ตรงกับตัวกรองนี้
            </div>
          ) : (
            <div className="space-y-2">
              {pagedRows.map((r) => (
                <ReviewRowCard
                  key={r.personKey}
                  row={r}
                  canMutate={canMutate}
                  busy={Boolean(busyAction)}
                  selected={selectedSet.has(r.personKey)}
                  editingNote={editingReasonKey === r.personKey}
                  reasonDraft={reasonDraft}
                  onToggleSelect={toggleSelect}
                  onSetDecision={handleRowDecision}
                  onStartEditNote={handleStartEditNote}
                  onReasonChange={setReasonDraft}
                  onSaveNote={handleSaveNote}
                  onCancelNote={handleCancelNote}
                />
              ))}
            </div>
          )}

          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-2 text-xs">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-8 rounded-lg"
              >
                ก่อนหน้า
              </Button>
              <span className="text-muted-foreground">
                หน้า {safePage} / {totalPages} (แสดง {pagedRows.length} จาก {activeRows.length} คน)
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="h-8 rounded-lg"
              >
                ถัดไป
              </Button>
            </div>
          )}
        </div>
      ) : (
        /* ══════════ STEP 3: EXPORT, SUBMIT & UNIVERSITY RECORD TRACKING ══════════ */
        <div className="space-y-4">
          {/* Export & Batch Confirmation Card */}
          <div className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5 space-y-4 shadow-xs">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-foreground">
                  ขั้นที่ 3: ส่งออกรายชื่อส่งมหาวิทยาลัย & ยืนยันการบันทึกทรานสคริปต์
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  ผู้ที่ได้รับอนุญาตทั้งหมด <strong>{summary.approvedCount} คน</strong>
                  {detail.config.hours > 0 ? ` (${detail.config.hours} ชั่วโมง/คน)` : ''} · ส่ง ม.อ. แล้ว{' '}
                  <strong>{summary.submittedUniCount}</strong> · บันทึกแล้ว <strong>{summary.recordedUniCount}</strong>
                </p>
              </div>
              <Badge
                className={cn(
                  'text-xs',
                  detail.config.batchStatus === 'recorded'
                    ? 'bg-emerald-600 text-white'
                    : detail.config.batchStatus === 'submitted'
                      ? 'bg-sky-600 text-white'
                      : 'bg-muted text-muted-foreground'
                )}
              >
                {detail.config.batchStatus === 'recorded'
                  ? 'ชุดนี้: บันทึกใน ม.อ. แล้ว'
                  : detail.config.batchStatus === 'submitted'
                    ? 'ชุดนี้: ส่งรายชื่อให้ ม.อ. แล้ว'
                    : 'ชุดนี้: กำลังเตรียมส่ง'}
              </Badge>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-2.5">
                <p className="text-xs font-bold text-foreground">1) ดาวน์โหลดเอกสารส่งรายชื่อ (เฉพาะผู้ที่อนุมัติ)</p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={summary.approvedCount === 0}
                    onClick={() => exportCsv(true)}
                    className="h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs gap-1.5"
                  >
                    <Download className="size-3.5" />
                    CSV ส่ง ม.อ. ({summary.approvedCount})
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={summary.approvedCount === 0}
                    onClick={handlePrintFormalRoster}
                    className="h-9 rounded-xl text-xs gap-1.5"
                  >
                    <Printer className="size-3.5" />
                    บัญชีรายชื่อ PDF
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={summary.approvedCount === 0}
                    onClick={handleDownloadWordRoster}
                    className="h-9 rounded-xl text-xs gap-1.5"
                  >
                    <FileText className="size-3.5" />
                    Word (.doc)
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={rows.length === 0}
                    onClick={() => exportCsv(false)}
                    className="h-9 rounded-xl text-xs gap-1.5"
                  >
                    <Download className="size-3.5" />
                    CSV ผลตรวจทั้งหมด
                  </Button>
                </div>
              </div>

              {canMutate && (
                <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-2.5">
                  <p className="text-xs font-bold text-foreground">2) อัปเดตสถานะการบันทึกจากมหาวิทยาลัยทั้งชุด</p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={Boolean(busyAction) || summary.approvedCount === 0}
                      onClick={() =>
                        void handleSetUniStatus({
                          uniStatus: 'submitted',
                          scope: 'all_approved',
                          label: `อัปเดตสถานะ "ส่งรายชื่อให้ ม.อ. แล้ว" (${summary.approvedCount} คน)`,
                        })
                      }
                      className="h-9 rounded-xl text-xs gap-1.5 border-sky-500/40 text-sky-700 hover:bg-sky-500/10 dark:text-sky-300"
                    >
                      <Send className="size-3.5" />
                      ส่งรายชื่อให้ ม.อ. แล้ว
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={Boolean(busyAction) || summary.approvedCount === 0}
                      onClick={() =>
                        void handleSetUniStatus({
                          uniStatus: 'recorded',
                          scope: 'all_approved',
                          label: `ยืนยัน "ม.อ. บันทึกทรานสคริปต์แล้ว" (${summary.approvedCount} คน)`,
                        })
                      }
                      className="h-9 rounded-xl text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                    >
                      <GraduationCap className="size-3.5" />
                      ม.อ. บันทึกแล้วทั้งหมด
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setBulkIdsOpen((v) => !v)}
                      className="h-9 rounded-xl text-xs gap-1.5"
                    >
                      <Upload className="size-3.5" />
                      วางรหัส นศ. ที่บันทึกแล้ว
                    </Button>
                  </div>
                </div>
              )}
            </div>

            {canMutate && bulkIdsOpen && (
              <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/[0.045] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                    วางรหัสนักศึกษาจากระบบ ม.อ. เพื่ออัปเดตสถานะยกชุด
                  </p>
                  <button
                    type="button"
                    onClick={() => setBulkIdsOpen(false)}
                    className="rounded-lg p-1 text-muted-foreground hover:bg-muted"
                  >
                    <X className="size-4" />
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={bulkIdsText}
                  onChange={(e) => setBulkIdsText(e.target.value)}
                  placeholder="วางรหัสนักศึกษา (คั่นด้วยบรรทัดใหม่ จุลภาค หรือเว้นวรรค)..."
                  className="w-full rounded-xl border border-input bg-background p-2.5 text-xs font-mono"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <select
                    value={bulkIdsStatus}
                    onChange={(e) => setBulkIdsStatus(e.target.value as TranscriptUniStatus)}
                    className="h-8 rounded-lg border border-input bg-background px-2.5 text-xs font-semibold"
                  >
                    <option value="recorded">บันทึกในทรานสคริปต์ ม.อ. แล้ว</option>
                    <option value="submitted">ส่งรายชื่อให้ ม.อ. แล้ว</option>
                    <option value="not_submitted">ยังไม่ส่งมหาวิทยาลัย</option>
                  </select>
                  <Button
                    type="button"
                    size="sm"
                    disabled={busyAction === 'bulk_ids' || !bulkIdsText.trim()}
                    onClick={handleBulkMarkIds}
                    className="h-8 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold gap-1.5"
                  >
                    {busyAction === 'bulk_ids' ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
                    อัปเดตสถานะทันที
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* Per-Student University Status Filter & List */}
          <div className="rounded-2xl border border-border/80 bg-card p-4 space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['approved_all', `ผู้ได้รับอนุญาตทั้งหมด (${summary.approvedCount})`],
                  ['unrecorded', 'ยังไม่บันทึก ม.อ.'],
                  ['recorded', `บันทึก ม.อ. แล้ว (${summary.recordedUniCount})`],
                  ['student_confirmed', `นศ. ยืนยันขึ้นแล้ว (${summary.studentConfirmedCount})`],
                  ['student_missing', `⚠ นศ. แจ้งยังไม่ขึ้น (${summary.studentMissingCount})`],
                ] as Array<[SubmitFilter, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setSubmitFilter(key);
                    setPage(1);
                    setSelectedKeys([]);
                  }}
                  className={cn(
                    'rounded-xl px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer border',
                    submitFilter === key
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border/80 bg-background text-muted-foreground hover:text-foreground'
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row gap-2 sm:items-center justify-between">
              <div className="relative flex-1 min-w-0 max-w-md">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                <Input
                  value={searchText}
                  onChange={(e) => {
                    setSearchText(e.target.value);
                    setPage(1);
                  }}
                  placeholder="ค้นหารหัสนักศึกษา, ชื่อ-สกุล..."
                  className="h-9 pl-9 pr-8 rounded-xl text-xs"
                />
                {searchText && (
                  <button
                    type="button"
                    onClick={() => setSearchText('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>

              {canMutate && activeRows.length > 0 && (
                <button
                  type="button"
                  onClick={toggleSelectAllActive}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
                >
                  {selectedKeys.length === activeRows.length && activeRows.length > 0 ? (
                    <CheckSquare className="size-4 text-primary" />
                  ) : (
                    <Square className="size-4" />
                  )}
                  {selectedKeys.length === activeRows.length
                    ? 'ยกเลิกเลือกทั้งหมด'
                    : `เลือกทั้งหมด (${activeRows.length})`}
                </button>
              )}
            </div>

            {canMutate && selectedKeys.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/35 bg-primary/[0.06] px-3 py-2 text-xs">
                <span className="font-bold text-primary">เลือกไว้ {selectedKeys.length} คน:</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={Boolean(busyAction)}
                  onClick={() => void handleSetUniStatus({ uniStatus: 'submitted', personKeys: selectedKeys })}
                  className="h-7 rounded-lg text-[11px] border-sky-500/40 text-sky-700 dark:text-sky-300"
                >
                  ส่ง ม.อ. แล้ว
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={Boolean(busyAction)}
                  onClick={() => void handleSetUniStatus({ uniStatus: 'recorded', personKeys: selectedKeys })}
                  className="h-7 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px]"
                >
                  ม.อ. บันทึกแล้ว ✓
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={Boolean(busyAction)}
                  onClick={() => void handleSetUniStatus({ uniStatus: 'not_submitted', personKeys: selectedKeys })}
                  className="h-7 rounded-lg text-[11px]"
                >
                  ยังไม่ส่ง
                </Button>
              </div>
            )}
          </div>

          {pagedRows.length === 0 ? (
            <div className="rounded-2xl border border-border bg-card p-10 text-center text-sm text-muted-foreground">
              ไม่พบรายชื่อในหมวดนี้
            </div>
          ) : (
            <div className="space-y-2">
              {pagedRows.map((r) => (
                <SubmitRowCard
                  key={r.personKey}
                  row={r}
                  canMutate={canMutate}
                  busy={Boolean(busyAction)}
                  selected={selectedSet.has(r.personKey)}
                  onToggleSelect={toggleSelect}
                  onSetUniStatus={handleRowUniStatus}
                />
              ))}
            </div>
          )}

          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-2 text-xs">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-8 rounded-lg"
              >
                ก่อนหน้า
              </Button>
              <span className="text-muted-foreground">
                หน้า {safePage} / {totalPages} (แสดง {pagedRows.length} จาก {activeRows.length} คน)
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="h-8 rounded-lg"
              >
                ถัดไป
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
