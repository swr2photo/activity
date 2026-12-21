'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CheckSquare,
  Download,
  ExternalLink,
  FileText,
  Flag,
  GraduationCap,
  ListChecks,
  Loader2,
  Printer,
  RefreshCw,
  Save,
  Search,
  Send,
  SlidersHorizontal,
  Square,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { adminFetchJson } from '@/lib/adminApiClient';
import { enqueueSnackbar } from '@/lib/toast';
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
}

type FilterKey =
  | 'all'
  | 'complete'
  | 'checkin_no_survey'
  | 'survey_no_checkin'
  | 'approved'
  | 'pending'
  | 'denied'
  | 'unrecorded'
  | 'recorded'
  | 'student_missing';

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

export default function TranscriptAdminPanel({ currentAdmin }: Props) {
  const effectivePerms = Array.isArray(currentAdmin.permissions)
    ? currentAdmin.permissions
    : (ROLE_PERMISSIONS[currentAdmin.role] ?? []);
  const canMutate =
    currentAdmin.role === 'super_admin' || effectivePerms.includes('manage_activities');

  const [activityList, setActivityList] = useState<ActivitySummaryItem[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [selectedCode, setSelectedCode] = useState('');

  const [detail, setDetail] = useState<ActivityTranscriptPayload | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [error, setError] = useState('');

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draftConfig, setDraftConfig] = useState<ActivityTranscriptConfig | null>(null);
  const [bulkIdsOpen, setBulkIdsOpen] = useState(false);
  const [bulkIdsText, setBulkIdsText] = useState('');
  const [bulkIdsStatus, setBulkIdsStatus] = useState<TranscriptUniStatus>('recorded');

  const [filterKey, setFilterKey] = useState<FilterKey>('all');
  const [searchText, setSearchText] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [page, setPage] = useState(1);

  const [editingReasonKey, setEditingReasonKey] = useState<string | null>(null);
  const [reasonDraft, setReasonDraft] = useState('');

  const loadActivities = useCallback(async () => {
    setListLoading(true);
    setError('');
    try {
      const res = await adminFetchJson<{ activities: ActivitySummaryItem[] }>('/api/admin/transcript');
      const list = res.activities || [];
      setActivityList(list);
      setSelectedCode((prev) => {
        if (prev && list.some((a) => a.activityCode === prev)) return prev;
        return list[0]?.activityCode || '';
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'โหลดรายการกิจกรรมไม่สำเร็จ');
    } finally {
      setListLoading(false);
    }
  }, []);

  const loadDetail = useCallback(async (code: string) => {
    if (!code) {
      setDetail(null);
      setDraftConfig(null);
      return;
    }
    setDetailLoading(true);
    setError('');
    setSelectedKeys([]);
    setPage(1);
    try {
      const data = await adminFetchJson<ActivityTranscriptPayload>(
        `/api/admin/transcript?activityCode=${encodeURIComponent(code)}`
      );
      setDetail(data);
      setDraftConfig(data.config);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'โหลดข้อมูลตรวจสอบทรานสคริปต์ไม่สำเร็จ');
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    adminFetchJson<{ activities: ActivitySummaryItem[] }>('/api/admin/transcript')
      .then((res) => {
        if (cancelled) return;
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
        if (!cancelled) {
          setError(e instanceof Error ? e.message : 'โหลดข้อมูลตรวจสอบทรานสคริปต์ไม่สำเร็จ');
        }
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

  const handleSaveConfig = async () => {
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
      enqueueSnackbar('บันทึกเกณฑ์และข้อมูลทรานสคริปต์เรียบร้อยแล้ว', { variant: 'success' });
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'บันทึกการตั้งค่าไม่สำเร็จ';
      setError(msg);
      enqueueSnackbar(msg, { variant: 'error' });
    } finally {
      setBusyAction('');
    }
  };

  const handleSetDecisions = async (payload: {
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
        payload.label || `อัปเดตสิทธิ์บันทึกทรานสคริปต์แล้ว ${res.updatedCount} คน`,
        { variant: 'success' }
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'อัปเดตสิทธิ์ไม่สำเร็จ';
      setError(msg);
      enqueueSnackbar(msg, { variant: 'error' });
    } finally {
      setBusyAction('');
    }
  };

  const handleSetUniStatus = async (payload: {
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
        payload.label || `อัปเดตสถานะมหาวิทยาลัย (${UNI_STATUS_LABELS[payload.uniStatus]}) ${res.updatedCount} คน`,
        { variant: 'success' }
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'อัปเดตสถานะมหาวิทยาลัยไม่สำเร็จ';
      setError(msg);
      enqueueSnackbar(msg, { variant: 'error' });
    } finally {
      setBusyAction('');
    }
  };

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

  const filteredRows = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return rows.filter((r) => {
      if (filterKey === 'complete' && r.auditFlag !== 'complete') return false;
      if (filterKey === 'checkin_no_survey' && r.auditFlag !== 'checkin_no_survey') return false;
      if (filterKey === 'survey_no_checkin' && r.auditFlag !== 'survey_no_checkin') return false;
      if (filterKey === 'approved' && r.effectiveDecision !== 'approved') return false;
      if (filterKey === 'pending' && r.effectiveDecision !== 'pending') return false;
      if (filterKey === 'denied' && r.effectiveDecision !== 'denied') return false;
      if (filterKey === 'unrecorded' && (r.effectiveDecision !== 'approved' || r.uniStatus === 'recorded')) {
        return false;
      }
      if (filterKey === 'recorded' && r.uniStatus !== 'recorded') return false;
      if (filterKey === 'student_missing' && r.studentCheckStatus !== 'missing') return false;

      if (!q) return true;
      return (
        r.studentId.toLowerCase().includes(q) ||
        r.fullName.toLowerCase().includes(q) ||
        r.email.toLowerCase().includes(q) ||
        r.department.toLowerCase().includes(q) ||
        r.adminReason.toLowerCase().includes(q)
      );
    });
  }, [rows, filterKey, searchText]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRows = useMemo(
    () => filteredRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredRows, safePage]
  );

  const toggleSelect = (key: string) => {
    setSelectedKeys((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const toggleSelectAllFiltered = () => {
    if (selectedKeys.length === filteredRows.length && filteredRows.length > 0) {
      setSelectedKeys([]);
    } else {
      setSelectedKeys(filteredRows.map((r) => r.personKey));
    }
  };

  const exportApprovedCsv = (onlyApproved: boolean) => {
    if (!detail) return;
    const target = onlyApproved
      ? rows.filter((r) => r.effectiveDecision === 'approved')
      : filteredRows;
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

  const summary = detail?.summary;

  return (
    <div className="space-y-5 w-full min-w-0 max-w-full overflow-x-clip">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <GraduationCap className="h-6 w-6 text-primary shrink-0" />
            ระบบทรานสคริปต์กิจกรรม
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            ตรวจสอบความถูกต้องระหว่างการเช็กอินและแบบประเมิน ทำเครื่องหมายกลุ่มไม่ครบเงื่อนไข เลือกอนุญาตส่งรายชื่อ และติดตามสถานะการบันทึกจากมหาวิทยาลัย
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-9 rounded-xl gap-1.5 text-xs shrink-0"
          onClick={() => window.open(PSU_TRANSCRIPT_NOTIFICATIONS_URL, '_blank', 'noopener,noreferrer')}
        >
          <ExternalLink className="h-3.5 w-3.5" />
          เปิด transcript.psu.ac.th
        </Button>
      </div>

      {/* Activity Selector & Toolbar Card (2 clean stacked rows, zero overflow) */}
      <div className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5 shadow-xs space-y-3.5 overflow-hidden">
        <div className="space-y-1.5 min-w-0">
          <label className="text-xs font-semibold text-muted-foreground block">
            เลือกกิจกรรมเพื่อตรวจสิทธิ์และจัดการส่งรายชื่อทรานสคริปต์
          </label>
          <div className="flex flex-col sm:flex-row gap-2 sm:items-center min-w-0">
            <div className="min-w-0 flex-1">
              <CustomSelect
                value={selectedCode}
                disabled={listLoading || activityList.length === 0}
                placeholder="— ไม่พบกิจกรรม —"
                searchable={activityList.length > 5}
                searchPlaceholder="ค้นหาชื่อหรือรหัสกิจกรรม..."
                onChange={(val) => setSelectedCode(val)}
                options={activityList.map((a) => {
                  const statusTag =
                    a.config.batchStatus === 'recorded' || a.recordedCount > 0
                      ? `บันทึก ม.อ. แล้ว ${a.recordedCount}`
                      : a.config.batchStatus === 'submitted' || a.submittedCount > 0
                        ? `ส่ง ม.อ. แล้ว`
                        : `เช็กอิน ${a.checkinCount} · ประเมิน ${a.surveyCount}`;
                  return {
                    value: a.activityCode,
                    label: a.activityName,
                    description: `${a.activityCode}${a.config.hours > 0 ? ` · ${a.config.hours} ชม.` : ''}${a.studentMissingCount > 0 ? ` · ⚠ นศ.แจ้งยังไม่ขึ้น ${a.studentMissingCount}` : ''}`,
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
              onClick={() => {
                void loadActivities();
                if (selectedCode) void loadDetail(selectedCode);
              }}
              className="h-10 rounded-xl gap-1.5 shrink-0"
            >
              <RefreshCw className={cn('h-4 w-4', (listLoading || detailLoading) && 'animate-spin')} />
              รีเฟรช
            </Button>
          </div>
        </div>

        {/* Row 2: Action Toolbar */}
        {detail && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              {canMutate && (
                <Button
                  type="button"
                  size="sm"
                  variant={settingsOpen ? 'default' : 'outline'}
                  onClick={() => setSettingsOpen((v) => !v)}
                  className="h-9 rounded-xl gap-1.5 text-xs"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  ตั้งค่าเกณฑ์ & ข้อมูลส่ง ม.อ.
                </Button>
              )}
              {canMutate && (
                <Button
                  type="button"
                  size="sm"
                  variant={bulkIdsOpen ? 'default' : 'outline'}
                  onClick={() => setBulkIdsOpen((v) => !v)}
                  className="h-9 rounded-xl gap-1.5 text-xs border-emerald-500/45 text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300"
                >
                  <Upload className="h-3.5 w-3.5" />
                  อัปเดตบันทึกแล้วจากรหัส นศ.
                </Button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={(summary?.approvedCount ?? 0) === 0}
                onClick={handlePrintFormalRoster}
                className="h-9 rounded-xl gap-1.5 text-xs"
              >
                <Printer className="h-3.5 w-3.5" />
                บัญชีรายชื่อ PDF
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={(summary?.approvedCount ?? 0) === 0}
                onClick={handleDownloadWordRoster}
                className="h-9 rounded-xl gap-1.5 text-xs"
              >
                <FileText className="h-3.5 w-3.5" />
                Word (.doc)
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={(summary?.approvedCount ?? 0) === 0}
                onClick={() => exportApprovedCsv(true)}
                className="h-9 rounded-xl gap-1.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                <Download className="h-3.5 w-3.5" />
                ส่งออกรายชื่อส่ง ม.อ. (CSV · {summary?.approvedCount ?? 0})
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={filteredRows.length === 0}
                onClick={() => exportApprovedCsv(false)}
                className="h-9 rounded-xl gap-1.5 text-xs"
              >
                <Download className="h-3.5 w-3.5" />
                CSV ผลตรวจสอบทั้งหมด
              </Button>
            </div>
          </div>
        )}

        {/* Active Rule Summary Banner */}
        {detail && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/30 px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
              <span className="font-semibold text-foreground">
                เกณฑ์ปัจจุบัน:
              </span>
              <Badge variant={detail.config.requireCheckin ? 'default' : 'secondary'} className="text-[10px]">
                {detail.config.requireCheckin ? 'บังคับเช็กอิน' : 'ไม่บังคับเช็กอิน'}
              </Badge>
              <Badge variant={detail.config.requireSurvey ? 'default' : 'secondary'} className="text-[10px]">
                {detail.config.requireSurvey ? 'บังคับแบบประเมิน' : 'ไม่บังคับแบบประเมิน'}
              </Badge>
              <span className="text-muted-foreground">
                · เช็กอินไม่ประเมิน:{' '}
                <strong className="text-foreground">
                  {detail.config.checkinNoSurveyPolicy === 'approve'
                    ? 'อนุญาตอัตโนมัติ'
                    : detail.config.checkinNoSurveyPolicy === 'deny'
                      ? 'ไม่อนุญาต'
                      : 'ทำเครื่องหมายรอพิจารณา'}
                </strong>
              </span>
              <span className="text-muted-foreground">
                · ประเมินไม่เช็กอิน:{' '}
                <strong className="text-foreground">
                  {detail.config.surveyNoCheckinPolicy === 'approve'
                    ? 'อนุญาตอัตโนมัติ'
                    : detail.config.surveyNoCheckinPolicy === 'deny'
                      ? 'ไม่อนุญาต'
                      : 'ทำเครื่องหมายรอพิจารณา'}
                </strong>
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {detail.config.hours > 0 && (
                <Badge variant="outline" className="text-[11px] font-bold">
                  {detail.config.hours} ชั่วโมง
                </Badge>
              )}
              <Badge
                className={cn(
                  'text-[11px]',
                  detail.config.batchStatus === 'recorded'
                    ? 'bg-emerald-600 text-white'
                    : detail.config.batchStatus === 'submitted'
                      ? 'bg-sky-600 text-white'
                      : 'bg-muted text-muted-foreground'
                )}
              >
                {detail.config.batchStatus === 'recorded'
                  ? 'สถานะชุด: บันทึกใน ม.อ. แล้ว'
                  : detail.config.batchStatus === 'submitted'
                    ? 'สถานะชุด: ส่งรายชื่อให้ ม.อ. แล้ว'
                    : 'สถานะชุด: กำลังคัดกรอง'}
              </Badge>
            </div>
          </div>
        )}

        {/* Settings Panel */}
        {canMutate && settingsOpen && draftConfig && (
          <div className="rounded-2xl border border-primary/30 bg-primary/[0.03] p-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-bold text-foreground flex items-center gap-1.5">
                <SlidersHorizontal className="size-4 text-primary" />
                ตั้งค่าเกณฑ์ตรวจสอบความถูกต้อง & ข้อมูลสำหรับบันทึกทรานสคริปต์ ม.อ.
              </p>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted"
                aria-label="ปิดการตั้งค่า"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="grid gap-3 md:grid-cols-3">
              <label className="flex items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2.5 cursor-pointer">
                <div>
                  <p className="text-xs font-semibold">เปิดให้ชั่วโมงทรานสคริปต์</p>
                  <p className="text-[10px] text-muted-foreground">แสดงในหน้าทรานสคริปต์นักศึกษา</p>
                </div>
                <Switch
                  checked={draftConfig.enabled}
                  onCheckedChange={(c) => setDraftConfig({ ...draftConfig, enabled: c })}
                />
              </label>

              <label className="flex items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2.5 cursor-pointer">
                <div>
                  <p className="text-xs font-semibold">บังคับเช็กอินเข้างาน</p>
                  <p className="text-[10px] text-muted-foreground">ต้องมีประวัติเช็กอินในระบบ</p>
                </div>
                <Switch
                  checked={draftConfig.requireCheckin}
                  onCheckedChange={(c) => setDraftConfig({ ...draftConfig, requireCheckin: c })}
                />
              </label>

              <label className="flex items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2.5 cursor-pointer">
                <div>
                  <p className="text-xs font-semibold">บังคับทำแบบประเมิน</p>
                  <p className="text-[10px] text-muted-foreground">ต้องส่งแบบประเมินหรือมีชื่อในชีตคำตอบ</p>
                </div>
                <Switch
                  checked={draftConfig.requireSurvey}
                  onCheckedChange={(c) => setDraftConfig({ ...draftConfig, requireSurvey: c })}
                />
              </label>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-xs font-semibold flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
                  <Flag className="size-3.5" />
                  นโยบายเมื่อ “เช็กอินเข้างานแล้ว แต่ไม่ทำแบบประเมิน”
                </Label>
                <select
                  value={draftConfig.checkinNoSurveyPolicy}
                  onChange={(e) =>
                    setDraftConfig({
                      ...draftConfig,
                      checkinNoSurveyPolicy: e.target.value as TranscriptFlagPolicy,
                    })
                  }
                  className="h-9 w-full rounded-xl border border-input bg-background px-3 text-xs font-medium"
                >
                  <option value="review">ทำเครื่องหมาย + รอแอดมินพิจารณาอนุมัติรายคน</option>
                  <option value="deny">ทำเครื่องหมาย + ไม่อนุญาตอัตโนมัติ (แอดมินแก้รายคนได้)</option>
                  <option value="approve">ทำเครื่องหมาย + อนุญาตบันทึกทรานสคริปต์อัตโนมัติ</option>
                </select>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-semibold flex items-center gap-1.5 text-rose-700 dark:text-rose-300">
                  <Flag className="size-3.5" />
                  นโยบายเมื่อ “ทำแบบประเมินแล้ว แต่ไม่มีประวัติเช็กอิน”
                </Label>
                <select
                  value={draftConfig.surveyNoCheckinPolicy}
                  onChange={(e) =>
                    setDraftConfig({
                      ...draftConfig,
                      surveyNoCheckinPolicy: e.target.value as TranscriptFlagPolicy,
                    })
                  }
                  className="h-9 w-full rounded-xl border border-input bg-background px-3 text-xs font-medium"
                >
                  <option value="deny">ทำเครื่องหมาย + ไม่อนุญาตอัตโนมัติ (แอดมินอนุโลมรายคนได้)</option>
                  <option value="review">ทำเครื่องหมาย + รอแอดมินพิจารณาอนุมัติรายคน</option>
                  <option value="approve">ทำเครื่องหมาย + อนุญาตบันทึกทรานสคริปต์อัตโนมัติ</option>
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1 sm:col-span-2">
                <Label className="text-xs font-semibold">ชื่อกิจกรรมที่แสดงในทรานสคริปต์ ม.อ.</Label>
                <Input
                  value={draftConfig.transcriptTitle}
                  onChange={(e) => setDraftConfig({ ...draftConfig, transcriptTitle: e.target.value })}
                  placeholder="ชื่อโครงการ/กิจกรรมตามเอกสารอนุมัติ"
                  className="h-9 rounded-xl bg-background text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">รหัสโครงการ ม.อ. (ถ้ามี)</Label>
                <Input
                  value={draftConfig.transcriptCode}
                  onChange={(e) => setDraftConfig({ ...draftConfig, transcriptCode: e.target.value })}
                  placeholder="เช่น SC69-012"
                  className="h-9 rounded-xl bg-background text-xs font-mono"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">จำนวนชั่วโมงกิจกรรม</Label>
                <Input
                  type="number"
                  min={0}
                  max={200}
                  step={0.5}
                  value={draftConfig.hours}
                  onChange={(e) =>
                    setDraftConfig({ ...draftConfig, hours: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="h-9 rounded-xl bg-background text-xs font-mono"
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label className="text-xs font-semibold">หมวดกิจกรรมทรานสคริปต์</Label>
                <select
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
                <Label className="text-xs font-semibold">ภาคการศึกษา / ปีการศึกษา</Label>
                <Input
                  value={draftConfig.academicTerm}
                  onChange={(e) => setDraftConfig({ ...draftConfig, academicTerm: e.target.value })}
                  placeholder="เช่น 2/2569"
                  className="h-9 rounded-xl bg-background text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">หมายเหตุถึงนักศึกษา (ไม่บังคับ)</Label>
                <Input
                  value={draftConfig.note}
                  onChange={(e) => setDraftConfig({ ...draftConfig, note: e.target.value })}
                  placeholder="เช่น ส่งรายชื่อให้กองพัฒนานักศึกษาแล้ว"
                  className="h-9 rounded-xl bg-background text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setSettingsOpen(false)}
                className="h-9 rounded-xl text-xs"
              >
                ปิด
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={busyAction === 'save_config'}
                onClick={handleSaveConfig}
                className="h-9 rounded-xl text-xs font-bold gap-1.5"
              >
                {busyAction === 'save_config' ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Save className="size-3.5" />
                )}
                บันทึกเกณฑ์และข้อมูลทรานสคริปต์
              </Button>
            </div>
          </div>
        )}

        {/* Bulk Mark Recorded by Student IDs Drawer */}
        {canMutate && bulkIdsOpen && detail && (
          <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/[0.045] p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                  <Upload className="size-4" />
                  อัปเดตสถานะบันทึกทรานสคริปต์ ม.อ. จากรายการรหัสนักศึกษา
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  คัดลอกรหัสนักศึกษาจากระบบทรานสคริปต์มหาวิทยาลัยหรือไฟล์ Excel มาวาง (คั่นด้วยบรรทัดใหม่ จุลภาค หรือเว้นวรรคได้ทั้งหมด)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBulkIdsOpen(false)}
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted"
              >
                <X className="size-4" />
              </button>
            </div>
            <textarea
              rows={4}
              value={bulkIdsText}
              onChange={(e) => setBulkIdsText(e.target.value)}
              placeholder={'วางรหัสนักศึกษา เช่น\n6910210001\n6910210002\n6910210003'}
              className="w-full rounded-xl border border-input bg-background p-2.5 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500/25"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs">
                <span className="text-muted-foreground">ตั้งสถานะเป็น:</span>
                <select
                  value={bulkIdsStatus}
                  onChange={(e) => setBulkIdsStatus(e.target.value as TranscriptUniStatus)}
                  className="h-8 rounded-lg border border-input bg-background px-2.5 text-xs font-semibold"
                >
                  <option value="recorded">บันทึกในทรานสคริปต์ ม.อ. แล้ว</option>
                  <option value="submitted">ส่งรายชื่อให้ ม.อ. แล้ว</option>
                  <option value="not_submitted">ยังไม่ส่งมหาวิทยาลัย</option>
                </select>
              </div>
              <Button
                type="button"
                size="sm"
                disabled={busyAction === 'bulk_ids' || !bulkIdsText.trim()}
                onClick={handleBulkMarkIds}
                className="h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold gap-1.5"
              >
                {busyAction === 'bulk_ids' ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
                อัปเดตสถานะตามรหัสที่วาง
              </Button>
            </div>
          </div>
        )}

        {error && <p className="text-sm font-medium text-destructive">{error}</p>}
      </div>

      {/* Main Content */}
      {detailLoading && !detail ? (
        <div className="flex items-center justify-center py-16">
          <RefreshCw className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : !detail || !summary ? (
        <div className="rounded-2xl border border-border bg-card p-12 text-center text-muted-foreground">
          <GraduationCap className="mx-auto size-12 opacity-30 mb-3" />
          <p className="font-semibold text-foreground">เลือกกิจกรรมเพื่อตรวจสอบสิทธิ์ทรานสคริปต์</p>
        </div>
      ) : (
        <>
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            <div className="min-w-0 rounded-2xl border border-emerald-500/30 bg-card p-3.5">
              <p className="text-[11px] font-medium text-muted-foreground truncate">ครบเงื่อนไข (เช็กอิน+ประเมิน)</p>
              <p className="mt-1 text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                {summary.completeCount}
              </p>
              <p className="text-[10px] text-muted-foreground">จากทั้งหมด {summary.total} คน</p>
            </div>
            <div className="min-w-0 rounded-2xl border border-amber-500/35 bg-amber-500/[0.04] p-3.5">
              <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 truncate flex items-center gap-1">
                <Flag className="size-3 shrink-0" />
                เช็กอิน · ไม่ประเมิน
              </p>
              <p className="mt-1 text-2xl font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                {summary.checkinNoSurveyCount}
              </p>
              <p className="text-[10px] text-muted-foreground">ติดเครื่องหมายเตือน</p>
            </div>
            <div className="min-w-0 rounded-2xl border border-rose-500/35 bg-rose-500/[0.04] p-3.5">
              <p className="text-[11px] font-semibold text-rose-800 dark:text-rose-300 truncate flex items-center gap-1">
                <Flag className="size-3 shrink-0" />
                ประเมิน · ไม่เช็กอิน
              </p>
              <p className="mt-1 text-2xl font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                {summary.surveyNoCheckinCount}
              </p>
              <p className="text-[10px] text-muted-foreground">ติดเครื่องหมายเตือน</p>
            </div>
            <div className="min-w-0 rounded-2xl border border-primary/30 bg-card p-3.5">
              <p className="text-[11px] font-medium text-muted-foreground truncate">อนุญาตบันทึกทรานสคริปต์</p>
              <p className="mt-1 text-2xl font-bold text-primary tabular-nums">{summary.approvedCount}</p>
              <p className="text-[10px] text-muted-foreground">
                รอตรวจ {summary.pendingCount} · ไม่อนุญาต {summary.deniedCount}
              </p>
            </div>
            <div className="min-w-0 rounded-2xl border border-border bg-card p-3.5">
              <p className="text-[11px] font-medium text-muted-foreground truncate">บันทึกใน ม.อ. แล้ว</p>
              <p className="mt-1 text-2xl font-bold text-foreground tabular-nums">{summary.recordedUniCount}</p>
              <p className="text-[10px] text-muted-foreground">ส่ง ม.อ. แล้ว {summary.submittedUniCount} คน</p>
            </div>
            <div className="min-w-0 rounded-2xl border border-border bg-card p-3.5">
              <p className="text-[11px] font-medium text-muted-foreground truncate">นศ. เช็กจากระบบ ม.อ.</p>
              <p className="mt-1 text-2xl font-bold text-foreground tabular-nums">
                {summary.studentConfirmedCount}
              </p>
              <p
                className={cn(
                  'text-[10px]',
                  summary.studentMissingCount > 0
                    ? 'font-bold text-rose-600 dark:text-rose-400'
                    : 'text-muted-foreground'
                )}
              >
                แจ้งยังไม่ขึ้น {summary.studentMissingCount} คน
              </p>
            </div>
          </div>

          {/* 1-Click Batch University Actions */}
          {canMutate && summary.total > 0 && (
            <div className="rounded-2xl border border-border/80 bg-card p-3.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <ListChecks className="size-4 text-primary" />
                  สั่งงานทั้งชุด:
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={Boolean(busyAction) || summary.completeCount === 0}
                  onClick={() =>
                    void handleSetDecisions({
                      decision: 'approved',
                      scope: 'all_complete',
                      label: `อนุมัติผู้ครบเงื่อนไขทั้งหมด (${summary.completeCount} คน) แล้ว`,
                    })
                  }
                  className="h-8 rounded-lg text-xs gap-1.5"
                >
                  <CheckCircle2 className="size-3.5 text-emerald-600" />
                  อนุมัติครบเงื่อนไขทุกคน ({summary.completeCount})
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={Boolean(busyAction) || summary.approvedCount === 0}
                  onClick={() =>
                    void handleSetUniStatus({
                      uniStatus: 'submitted',
                      scope: 'all_approved',
                      label: `บันทึกสถานะ "ส่งรายชื่อให้ ม.อ. แล้ว" ให้ผู้ที่ได้รับอนุญาตทั้งหมด (${summary.approvedCount} คน)`,
                    })
                  }
                  className="h-8 rounded-lg text-xs gap-1.5 border-sky-500/40 text-sky-700 hover:bg-sky-500/10 dark:text-sky-300"
                >
                  <Send className="size-3.5" />
                  ติ๊กส่งรายชื่อให้ ม.อ. แล้ว ({summary.approvedCount})
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={Boolean(busyAction) || summary.approvedCount === 0}
                  onClick={() =>
                    void handleSetUniStatus({
                      uniStatus: 'recorded',
                      scope: 'all_approved',
                      label: `ยืนยัน "มหาวิทยาลัยบันทึกทรานสคริปต์แล้ว" ให้ผู้ที่ได้รับอนุญาตทั้งหมด (${summary.approvedCount} คน)`,
                    })
                  }
                  className="h-8 rounded-lg text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                >
                  <GraduationCap className="size-3.5" />
                  ติ๊ก ม.อ. บันทึกทรานสคริปต์แล้ว ({summary.approvedCount})
                </Button>
              </div>
            </div>
          )}

          {/* Filter Pills + Search + Bulk Selection */}
          <div className="rounded-2xl border border-border/80 bg-card p-4 space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['all', `ทั้งหมด (${summary.total})`],
                  ['complete', `ครบเงื่อนไข (${summary.completeCount})`],
                  ['checkin_no_survey', `🚩 เช็กอินไม่ประเมิน (${summary.checkinNoSurveyCount})`],
                  ['survey_no_checkin', `🚩 ประเมินไม่เช็กอิน (${summary.surveyNoCheckinCount})`],
                  ['approved', `อนุญาตส่ง (${summary.approvedCount})`],
                  ['pending', `รอพิจารณา (${summary.pendingCount})`],
                  ['denied', `ไม่อนุญาต (${summary.deniedCount})`],
                  ['unrecorded', `อนุมัติแล้ว · ยังไม่บันทึก ม.อ.`],
                  ['recorded', `บันทึก ม.อ. แล้ว (${summary.recordedUniCount})`],
                  ...(summary.studentMissingCount > 0
                    ? [['student_missing', `⚠ นศ. แจ้งยังไม่ขึ้น (${summary.studentMissingCount})`]]
                    : []),
                ] as Array<[FilterKey, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setFilterKey(key);
                    setPage(1);
                    setSelectedKeys([]);
                  }}
                  className={cn(
                    'rounded-xl px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer border',
                    filterKey === key
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border/80 bg-background text-muted-foreground hover:text-foreground hover:bg-muted/50'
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
                  placeholder="ค้นหารหัสนักศึกษา, ชื่อ-สกุล, สาขา, เหตุผล..."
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

              {canMutate && filteredRows.length > 0 && (
                <button
                  type="button"
                  onClick={toggleSelectAllFiltered}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
                >
                  {selectedKeys.length === filteredRows.length && filteredRows.length > 0 ? (
                    <CheckSquare className="size-4 text-primary" />
                  ) : (
                    <Square className="size-4" />
                  )}
                  {selectedKeys.length === filteredRows.length
                    ? 'ยกเลิกเลือกทั้งหมด'
                    : `เลือกทั้งหมดที่กรอง (${filteredRows.length})`}
                </button>
              )}
            </div>

            {/* Bulk Selection Action Bar */}
            {canMutate && selectedKeys.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/35 bg-primary/[0.06] px-3 py-2 text-xs">
                <span className="font-bold text-primary">เลือกไว้ {selectedKeys.length} คน:</span>
                <Button
                  type="button"
                  size="sm"
                  disabled={Boolean(busyAction)}
                  onClick={() =>
                    void handleSetDecisions({ decision: 'approved', personKeys: selectedKeys })
                  }
                  className="h-7 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px]"
                >
                  อนุญาตทรานสคริปต์
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={Boolean(busyAction)}
                  onClick={() =>
                    void handleSetDecisions({ decision: 'denied', personKeys: selectedKeys })
                  }
                  className="h-7 rounded-lg text-[11px] border-rose-500/40 text-rose-700 dark:text-rose-300"
                >
                  ไม่อนุญาต
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={Boolean(busyAction)}
                  onClick={() =>
                    void handleSetDecisions({ decision: 'auto', personKeys: selectedKeys })
                  }
                  className="h-7 rounded-lg text-[11px]"
                >
                  คืนค่าตามเกณฑ์
                </Button>
                <span className="text-muted-foreground">|</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={Boolean(busyAction)}
                  onClick={() =>
                    void handleSetUniStatus({ uniStatus: 'submitted', personKeys: selectedKeys })
                  }
                  className="h-7 rounded-lg text-[11px] border-sky-500/40 text-sky-700 dark:text-sky-300"
                >
                  ส่งให้ ม.อ. แล้ว
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={Boolean(busyAction)}
                  onClick={() =>
                    void handleSetUniStatus({ uniStatus: 'recorded', personKeys: selectedKeys })
                  }
                  className="h-7 rounded-lg text-[11px] border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
                >
                  ม.อ. บันทึกแล้ว ✓
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={Boolean(busyAction)}
                  onClick={() =>
                    void handleSetUniStatus({ uniStatus: 'not_submitted', personKeys: selectedKeys })
                  }
                  className="h-7 rounded-lg text-[11px]"
                >
                  ยังไม่ส่ง
                </Button>
              </div>
            )}
          </div>

          {/* Participant List */}
          {pagedRows.length === 0 ? (
            <div className="rounded-2xl border border-border bg-card p-10 text-center text-sm text-muted-foreground">
              ไม่พบรายชื่อที่ตรงกับเงื่อนไขที่เลือก
            </div>
          ) : (
            <div className="space-y-2.5">
              {pagedRows.map((r) => {
                const isSelected = selectedKeys.includes(r.personKey);
                const isEditingNote = editingReasonKey === r.personKey;
                return (
                  <div
                    key={r.personKey}
                    className={cn(
                      'rounded-2xl border bg-card p-3.5 sm:p-4 transition-colors',
                      r.auditFlag === 'survey_no_checkin'
                        ? 'border-rose-500/35'
                        : r.auditFlag === 'checkin_no_survey'
                          ? 'border-amber-500/35'
                          : 'border-border/80',
                      isSelected && 'ring-2 ring-primary/30 border-primary'
                    )}
                  >
                    <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                      {/* Left: Identity + Audit Flags */}
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        {canMutate && (
                          <button
                            type="button"
                            onClick={() => toggleSelect(r.personKey)}
                            className="mt-0.5 shrink-0 text-muted-foreground hover:text-foreground cursor-pointer"
                            aria-label={`เลือก ${r.fullName}`}
                          >
                            {isSelected ? (
                              <CheckSquare className="size-5 text-primary" />
                            ) : (
                              <Square className="size-5 opacity-50" />
                            )}
                          </button>
                        )}
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-sm text-foreground break-words">
                              {r.fullName}
                            </span>
                            {r.studentId && (
                              <span className="rounded-md border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] font-semibold">
                                {r.studentId}
                              </span>
                            )}
                            {r.auditFlag === 'checkin_no_survey' && (
                              <Badge className="bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/40 text-[10px] gap-1">
                                <Flag className="size-3" />
                                เช็กอินแล้ว · ไม่ทำแบบประเมิน
                              </Badge>
                            )}
                            {r.auditFlag === 'survey_no_checkin' && (
                              <Badge className="bg-rose-500/15 text-rose-800 dark:text-rose-300 border border-rose-500/40 text-[10px] gap-1">
                                <Flag className="size-3" />
                                ทำแบบประเมินแล้ว · ไม่พบเช็กอิน
                              </Badge>
                            )}
                            {r.auditFlag === 'complete' && (
                              <Badge className="bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-500/35 text-[10px] gap-1">
                                <CheckCircle2 className="size-3" />
                                ครบเงื่อนไข
                              </Badge>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                            <span>{r.department || 'ไม่ระบุสาขา'}</span>
                            <span className={r.hasCheckin ? 'text-emerald-700 dark:text-emerald-400 font-medium' : 'text-rose-600 dark:text-rose-400 font-medium'}>
                              {r.hasCheckin ? `✓ เช็กอิน ${formatShortDateTime(r.checkinAt)}` : '✗ ไม่พบเช็กอิน'}
                            </span>
                            <span className={r.hasSurvey ? 'text-emerald-700 dark:text-emerald-400 font-medium' : 'text-amber-700 dark:text-amber-400 font-medium'}>
                              {r.hasSurvey
                                ? `✓ ประเมิน${r.surveyImportedFromSheet ? ' (ชีต)' : ''} ${formatShortDateTime(r.surveyAt)}`
                                : '✗ ยังไม่ทำแบบประเมิน'}
                            </span>
                          </div>

                          {/* Student Self-Check Badge & Admin Reason */}
                          <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px]">
                            {r.studentCheckStatus === 'confirmed' && (
                              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-2 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                                <CheckCircle2 className="size-3" />
                                นศ. ยืนยันว่าขึ้นใน transcript.psu.ac.th แล้ว
                              </span>
                            )}
                            {r.studentCheckStatus === 'missing' && (
                              <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-2 py-0.5 font-semibold text-rose-700 dark:text-rose-300">
                                <AlertTriangle className="size-3" />
                                นศ. แจ้งยังไม่ขึ้นใน transcript.psu.ac.th
                                {r.studentCheckNote ? ` (“${r.studentCheckNote}”)` : ''}
                              </span>
                            )}
                            {r.adminReason && !isEditingNote && (
                              <span className="text-muted-foreground">
                                หมายเหตุแอดมิน: <strong className="text-foreground">{r.adminReason}</strong>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Right: Decision Control + University Status Control */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-semibold text-muted-foreground">สิทธิ์:</span>
                          {canMutate ? (
                            <select
                              disabled={Boolean(busyAction)}
                              value={r.adminDecision}
                              onChange={(e) =>
                                void handleSetDecisions({
                                  decision: e.target.value as TranscriptAdminDecision,
                                  personKeys: [r.personKey],
                                })
                              }
                              className={cn(
                                'h-8 rounded-lg border px-2 text-xs font-semibold bg-background',
                                r.effectiveDecision === 'approved'
                                  ? 'border-emerald-500/50 text-emerald-700 dark:text-emerald-300'
                                  : r.effectiveDecision === 'denied'
                                    ? 'border-rose-500/50 text-rose-700 dark:text-rose-300'
                                    : 'border-amber-500/50 text-amber-700 dark:text-amber-300'
                              )}
                            >
                              <option value="auto">
                                ตามเกณฑ์ ({r.autoRecommendation === 'approved' ? 'อนุญาต' : r.autoRecommendation === 'denied' ? 'ไม่อนุญาต' : 'รอพิจารณา'})
                              </option>
                              <option value="approved">อนุญาต (แอดมินสั่ง)</option>
                              <option value="denied">ไม่อนุญาต (แอดมินสั่ง)</option>
                            </select>
                          ) : (
                            <Badge variant="outline" className="text-[11px]">
                              {DECISION_LABELS[r.effectiveDecision]}
                            </Badge>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-semibold text-muted-foreground">ม.อ.:</span>
                          {canMutate ? (
                            <select
                              disabled={Boolean(busyAction)}
                              value={r.uniStatus}
                              onChange={(e) =>
                                void handleSetUniStatus({
                                  uniStatus: e.target.value as TranscriptUniStatus,
                                  personKeys: [r.personKey],
                                })
                              }
                              className={cn(
                                'h-8 rounded-lg border px-2 text-xs font-semibold bg-background',
                                r.uniStatus === 'recorded'
                                  ? 'border-emerald-600 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                                  : r.uniStatus === 'submitted'
                                    ? 'border-sky-500/50 text-sky-700 dark:text-sky-300'
                                    : 'border-input text-muted-foreground'
                              )}
                            >
                              <option value="not_submitted">ยังไม่ส่ง ม.อ.</option>
                              <option value="submitted">ส่งรายชื่อแล้ว</option>
                              <option value="recorded">บันทึกใน ม.อ. แล้ว ✓</option>
                            </select>
                          ) : (
                            <Badge variant="secondary" className="text-[11px]">
                              {UNI_STATUS_LABELS[r.uniStatus]}
                            </Badge>
                          )}
                        </div>

                        {canMutate && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-8 px-2 text-[11px] text-muted-foreground"
                            onClick={() => {
                              if (isEditingNote) {
                                setEditingReasonKey(null);
                              } else {
                                setEditingReasonKey(r.personKey);
                                setReasonDraft(r.adminReason);
                              }
                            }}
                          >
                            {isEditingNote ? <XCircle className="size-3.5" /> : 'หมายเหตุ'}
                          </Button>
                        )}
                      </div>
                    </div>

                    {isEditingNote && canMutate && (
                      <div className="mt-2.5 pt-2.5 border-t border-border/60 flex flex-col sm:flex-row gap-2">
                        <Input
                          value={reasonDraft}
                          onChange={(e) => setReasonDraft(e.target.value)}
                          placeholder="ระบุเหตุผล เช่น อนุโลมเช็กอินกระดาษหน้างาน / ไม่พบตัวตนในงาน..."
                          className="h-8 flex-1 rounded-lg text-xs"
                        />
                        <div className="flex gap-1.5 shrink-0">
                          <Button
                            type="button"
                            size="sm"
                            disabled={Boolean(busyAction)}
                            onClick={() =>
                              void handleSetDecisions({
                                decision: r.adminDecision,
                                reason: reasonDraft,
                                personKeys: [r.personKey],
                                label: 'บันทึกหมายเหตุเรียบร้อย',
                              })
                            }
                            className="h-8 rounded-lg text-xs"
                          >
                            บันทึกหมายเหตุ
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setEditingReasonKey(null)}
                            className="h-8 rounded-lg text-xs"
                          >
                            ยกเลิก
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Pagination */}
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
                หน้า {safePage} / {totalPages} (แสดง {pagedRows.length} จาก {filteredRows.length} คน)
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
        </>
      )}
    </div>
  );
}
