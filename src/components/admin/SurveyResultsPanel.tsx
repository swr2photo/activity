// src/components/admin/SurveyResultsPanel.tsx
'use client';

import React, { useEffect, useMemo, useState, useCallback, useDeferredValue } from 'react';
import {
  ClipboardCheck,
  RefreshCw,
  Download,
  Search,
  X,
  ChevronDown,
  Users,
  Star,
  BarChart3,
  FileText,
  Trash2,
  RotateCcw,
  Clock,
  CheckSquare,
  Square,
  User,
  SlidersHorizontal,
  Sparkles,
  Copy,
  Check,
  Loader2,
  Send,
  Printer,
  FileSpreadsheet,
  BellRing,
  ShieldCheck,
  AlertTriangle,
  ExternalLink,
  CheckCircle2,
  MoreHorizontal,
  Zap,
  Code2,
  KeyRound,
} from 'lucide-react';
import {
  collection,
  documentId,
  getDocs,
  query,
  where,
} from 'firebase/firestore';
import { adminDb as db } from '@/lib/firebaseAdminClient';
import { adminFetchJson } from '@/lib/adminApiClient';
import SurveyFileLinks from './SurveyFileLinks';
import { DEPARTMENT_LABELS, ROLE_PERMISSIONS, type AdminProfile } from '@/types/admin';
import {
  Activity,
  SurveyQuestion,
  getActivitiesByDepartment,
  logAdminEvent,
  updateActivity,
} from '@/lib/adminFirebase';
import {
  SURVEY_INPUT_LABELS,
  formatAnswerForDisplay,
  getChoiceOptions,
  getLikertConfig,
  getLikertOptions,
  normalizeQuestionType,
  type SurveyAnswerValue,
} from '@/lib/surveyModel';

import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { CustomSelect } from '@/components/ui/custom-select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { useConfirm } from '@/components/providers/ConfirmDialogProvider';
import {
  forceOpenUntilFromHours,
  getSurveyWindowStatus,
  surveyStatusLabelTh,
} from '@/lib/surveyWindow';
import {
  EXTERNAL_PROVIDER_LABELS,
  buildSurveySheetAppsScript,
  hasExternalSurveyEnabled,
  type ExternalFormProvider,
} from '@/lib/externalSurveyCore';
import { buildSurveyReportHtml, buildSurveyReportWordDoc } from '@/lib/surveyReportBuilder';

/* ============================= Types ============================= */

type SurveyResponseMeta = {
  externalProvider?: ExternalFormProvider | string;
  externalSync?: {
    status?: string;
    provider?: string;
    syncedAt?: string;
  };
  completionCodeVerified?: boolean;
  sheetVerified?: boolean;
  importedFromSheet?: boolean;
  externalProofPath?: string;
  externalProofVerification?: {
    verdict?: string;
    reason?: string;
    detectedText?: string;
  };
  [key: string]: unknown;
};

type SurveyResponse = {
  id: string;
  activityCode: string;
  userId: string;
  answers: Record<string, SurveyAnswerValue>;
  otherAnswers?: Record<string, string>;
  meta?: SurveyResponseMeta;
  timestamp: Date;
};

type SurveyConfigExtended = NonNullable<Activity['surveyConfig']> & {
  openAt?: unknown;
  closeAt?: unknown;
  surveyOpenMinutes?: number;
  forceOpenUntil?: string;
  userForceOpenUntil?: Record<string, string>;
};

type RawSurveyResponseDto = {
  id?: string;
  activityCode?: string;
  userId?: string;
  userName?: string;
  firstName?: string;
  lastName?: string;
  studentId?: string;
  department?: string;
  email?: string;
  answers?: Record<string, SurveyAnswerValue>;
  otherAnswers?: Record<string, string>;
  meta?: SurveyResponseMeta | null;
  submittedAt?: unknown;
  timestamp?: unknown;
};

type RawRecordDto = {
  userId?: string;
  studentId?: string;
  firstName?: string;
  lastName?: string;
  department?: string;
  email?: string;
};

type RespondentProfile = {
  studentId?: string;
  firstName?: string;
  lastName?: string;
  department?: string;
  email?: string;
};

type PendingUser = {
  userId: string;
  studentId?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  department?: string;
};

interface Props {
  currentAdmin: AdminProfile;
}

const PAGE_SIZE = 25;

/* ============================= Helpers ============================= */

const toDateSafe = (v: unknown): Date => {
  if (v && typeof v === 'object' && 'toDate' in v && typeof (v as { toDate?: unknown }).toDate === 'function') {
    return (v as { toDate: () => Date }).toDate();
  }
  if (v instanceof Date) return v;
  const d = new Date((typeof v === 'string' || typeof v === 'number' ? v : null) || Date.now());
  return isNaN(+d) ? new Date() : d;
};

const displayName = (p?: RespondentProfile) => {
  if (!p) return '';
  return `${p.firstName || ''} ${p.lastName || ''}`.trim();
};

const csvCell = (v: unknown) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

/* ============================= Component ============================= */

const SurveyResultsPanel: React.FC<Props> = ({ currentAdmin }) => {
  const confirm = useConfirm();
  const effectivePerms = Array.isArray(currentAdmin.permissions)
    ? currentAdmin.permissions
    : (ROLE_PERMISSIONS[currentAdmin.role] ?? []);
  const canMutateSurvey =
    currentAdmin.role === 'super_admin' || effectivePerms.includes('manage_activities');

  const [allActivities, setAllActivities] = useState<Activity[]>([]);
  const [showAllActivities, setShowAllActivities] = useState(false);
  const [activitiesLoading, setActivitiesLoading] = useState(true);
  const [selectedId, setSelectedId] = useState('');

  const [responses, setResponses] = useState<SurveyResponse[]>([]);
  const [profiles, setProfiles] = useState<Record<string, RespondentProfile>>({});
  const [checkinCount, setCheckinCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [error, setError] = useState('');
  const [actionMsg, setActionMsg] = useState('');

  const [viewTab, setViewTab] = useState<'analytics' | 'responses' | 'access'>('analytics');
  const [searchText, setSearchText] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [detailTabs, setDetailTabs] = useState<Record<string, 'answers' | 'profile'>>({});
  const [page, setPage] = useState(1);

  const [extendHours, setExtendHours] = useState(24);
  const [pendingUsers, setPendingUsers] = useState<PendingUser[]>([]);
  const [grantBusyId, setGrantBusyId] = useState<string | null>(null);
  const [manualStudentId, setManualStudentId] = useState('');
  const [aiSummaryBusy, setAiSummaryBusy] = useState(false);
  const [aiSummary, setAiSummary] = useState<{
    activityCode: string;
    model: string;
    totalResponses: number;
    headline: string;
    executiveSummary: string;
    strengths: string[];
    improvements: string[];
    actionItems: string[];
    sentiment: { positive: number; neutral: number; negative: number };
  } | null>(null);
  const [aiSummaryCopied, setAiSummaryCopied] = useState(false);
  const [retryExternalBusy, setRetryExternalBusy] = useState(false);
  const [sheetVerifyBusy, setSheetVerifyBusy] = useState(false);
  const [nudgeBusy, setNudgeBusy] = useState(false);
  const [proofBusyId, setProofBusyId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState('');

  // แผงแนบ/นำเข้าคำตอบทุกคนจาก Google Sheet (รองรับกรณีฟอร์มปิดรับคำตอบไปแล้ว)
  const [sheetPanelOpen, setSheetPanelOpen] = useState(false);
  const [sheetUrlInput, setSheetUrlInput] = useState('');
  const [sheetServiceEmail, setSheetServiceEmail] = useState<string | null>(null);
  const [copiedSaEmail, setCopiedSaEmail] = useState(false);
  const [sheetCreateQuestionsOpt, setSheetCreateQuestionsOpt] = useState(true);
  const [sheetImportAllOpt, setSheetImportAllOpt] = useState(true);
  const [sheetSaveLinkOpt, setSheetSaveLinkOpt] = useState(true);
  const [sheetAutoSyncOpt, setSheetAutoSyncOpt] = useState(true);
  const [sheetToggleBusy, setSheetToggleBusy] = useState(false);
  const [webhookHelperOpen, setWebhookHelperOpen] = useState(false);
  const [webhookRotateBusy, setWebhookRotateBusy] = useState(false);
  const [copiedAppsScript, setCopiedAppsScript] = useState(false);
  const [sheetForceSyncBusy, setSheetForceSyncBusy] = useState(false);
  const [lastAutoSyncInfo, setLastAutoSyncInfo] = useState<{
    syncedAt?: string;
    rowCount?: number;
    error?: string;
  } | null>(null);
  const [sheetPreview, setSheetPreview] = useState<{
    sheetTitle: string;
    firstTabTitle?: string;
    serviceAccountEmail?: string;
    rowCount: number;
    uniqueRespondentCount: number;
    questionColumnsCount: number;
    mappedQuestionsCount: number;
    existingQuestionsCount: number;
    willCreateQuestions: boolean;
    matchedRegisteredCount: number;
    additionalSheetOnlyCount: number;
    existingNativeProtected: number;
    matchedCount: number;
    detectedQuestions?: Array<{ fieldId: string; label: string; type: string; optionsCount: number }>;
  } | null>(null);

  const hasSurveyOrSheet = useCallback(
    (a: Activity) =>
      (a.surveyConfig?.questions?.length ?? 0) > 0 ||
      hasExternalSurveyEnabled(a.surveyConfig) ||
      Boolean(a.surveyConfig?.externalForm?.responseSheetUrl?.trim()),
    []
  );

  const applySelectedActivityState = useCallback((act: Activity | null) => {
    setSelectedId(act?.id || '');
    const ext = act?.surveyConfig?.externalForm;
    setSheetUrlInput(ext?.responseSheetUrl || '');
    setSheetPreview(null);
    setWebhookHelperOpen(false);
    setLastAutoSyncInfo(null);
    setSheetCreateQuestionsOpt((act?.surveyConfig?.questions?.length ?? 0) === 0);
    setSheetAutoSyncOpt(ext?.autoSyncSheet !== false);
    setSheetImportAllOpt(ext?.sheetAutoSyncImportAll !== false);
    setActionMsg('');
    setError('');
    setPage(1);
  }, []);

  /* ---------- โหลดกิจกรรม ---------- */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const all = await getActivitiesByDepartment(currentAdmin.department);
        const withSurvey = all.filter(hasSurveyOrSheet);
        if (!cancelled) {
          setAllActivities(all);
          if (withSurvey.length > 0) {
            applySelectedActivityState(withSurvey[0]);
          } else if (all.length > 0) {
            setShowAllActivities(true);
            applySelectedActivityState(all[0]);
          }
        }
      } catch (e) {
        console.error(e);
        if (!cancelled) setError('โหลดรายการกิจกรรมไม่สำเร็จ');
      } finally {
        if (!cancelled) setActivitiesLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [currentAdmin.department, hasSurveyOrSheet, applySelectedActivityState]);

  const activities = useMemo(() => {
    if (showAllActivities) return allActivities;
    const withSurvey = allActivities.filter(hasSurveyOrSheet);
    return withSurvey.length > 0 ? withSurvey : allActivities;
  }, [allActivities, showAllActivities, hasSurveyOrSheet]);

  const selectedActivity = useMemo(
    () => allActivities.find((a) => a.id === selectedId) || null,
    [allActivities, selectedId]
  );
  const questions: SurveyQuestion[] = useMemo(
    () => selectedActivity?.surveyConfig?.questions ?? [],
    [selectedActivity?.surveyConfig?.questions]
  );
  const deferredSearchText = useDeferredValue(searchText);

  // โหลดอีเมล Service Account เมื่อเปิดแผงแนบชีตคำตอบ
  useEffect(() => {
    if (!sheetPanelOpen || sheetServiceEmail) return;
    let cancelled = false;
    adminFetchJson<{ serviceAccountEmail?: string | null }>('/api/admin/surveys/verify-sheet')
      .then((res) => {
        if (!cancelled && res.serviceAccountEmail) setSheetServiceEmail(res.serviceAccountEmail);
      })
      .catch(() => {
        /* ignore service account fetch error */
      });
    return () => {
      cancelled = true;
    };
  }, [sheetPanelOpen, sheetServiceEmail]);

  const surveyWindowStatus = useMemo(() => {
    const cfg = selectedActivity?.surveyConfig as SurveyConfigExtended | undefined;
    return getSurveyWindowStatus({
      enabled: cfg?.enabled,
      questionsLength: cfg?.questions?.length ?? 0,
      hasExternalForm: hasExternalSurveyEnabled(cfg),
      openAt: cfg?.openAt,
      closeAt: cfg?.closeAt,
      surveyOpenMinutes: cfg?.surveyOpenMinutes,
      forceOpenUntil: cfg?.forceOpenUntil,
      endDateTime: selectedActivity?.endDateTime,
      sessions: selectedActivity?.sessions,
    });
  }, [selectedActivity]);

  /* ---------- โหลดคำตอบ + โปรไฟล์ผู้ตอบ + ยอดเช็คอิน (0 N+1 reads!) ---------- */
  const selectedActivityCode = selectedActivity?.activityCode || '';
  const unsyncedExternalCount = useMemo(() => {
    const ext = selectedActivity?.surveyConfig?.externalForm;
    if (!ext?.enabled || ext.mode !== 'mirror' || ext.provider !== 'google_forms') return 0;
    return responses.filter((r) => r.meta?.externalSync?.status !== 'synced').length;
  }, [selectedActivity, responses]);

  const generateAiSummary = async () => {
    if (!selectedActivityCode || responses.length === 0) return;
    setAiSummaryBusy(true);
    setError('');
    try {
      const data = await adminFetchJson<NonNullable<typeof aiSummary>>('/api/admin/surveys/ai-summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activityCode: selectedActivityCode }),
      });
      setAiSummary(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ไม่สามารถสรุปผลด้วย AI ได้');
    } finally {
      setAiSummaryBusy(false);
    }
  };

  const retryExternalSync = async () => {
    if (!selectedActivityCode) return;
    setRetryExternalBusy(true);
    setError('');
    try {
      const data = await adminFetchJson<{ attempted: number; synced: number; failed: number; lastReason?: string }>(
        '/api/admin/surveys/retry-external',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ activityCode: selectedActivityCode }),
        }
      );
      await fetchResponses();
      if (data.failed > 0 && data.lastReason) {
        setError(`ส่งต่อสำเร็จ ${data.synced}/${data.attempted} รายการ (${data.lastReason})`);
      } else {
        setActionNotice(`ส่งต่อเข้า Google Form สำเร็จ ${data.synced}/${data.attempted} รายการ`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ส่งต่อซ้ำเข้าฟอร์มภายนอกไม่สำเร็จ');
    } finally {
      setRetryExternalBusy(false);
    }
  };

  const extFormCfg = selectedActivity?.surveyConfig?.externalForm;
  const hasResponseSheet = Boolean(extFormCfg?.responseSheetUrl?.trim());
  const isSheetAutoSyncOn = hasResponseSheet && extFormCfg?.autoSyncSheet !== false;
  const lastSheetSyncedAt = lastAutoSyncInfo?.syncedAt || extFormCfg?.lastSheetSyncedAt || '';
  const lastSheetRowCount = lastAutoSyncInfo?.rowCount ?? extFormCfg?.lastSheetRowCount;
  const sheetWebhookSecret = extFormCfg?.sheetWebhookSecret || '';

  const appsScriptCode = useMemo(() => {
    if (!selectedActivityCode || !sheetWebhookSecret) return '';
    const origin =
      typeof window !== 'undefined' && window.location.origin
        ? window.location.origin
        : 'https://event.psuscc.club';
    return buildSurveySheetAppsScript({
      webhookUrl: `${origin}/api/webhooks/survey-sheet`,
      activityCode: selectedActivityCode,
      secret: sheetWebhookSecret,
    });
  }, [selectedActivityCode, sheetWebhookSecret]);

  const handleToggleSheetAutoSync = async (nextVal: boolean) => {
    setSheetAutoSyncOpt(nextVal);
    if (!selectedActivity || !hasResponseSheet) return;
    setSheetToggleBusy(true);
    setError('');
    try {
      const res = await adminFetchJson<{
        autoSyncSheet: boolean;
        updatedSurveyConfig?: Activity['surveyConfig'];
      }>('/api/admin/surveys/verify-sheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          activityCode: selectedActivity.activityCode,
          toggleAutoSync: true,
          autoSyncSheet: nextVal,
        }),
      });
      if (res.updatedSurveyConfig) {
        setAllActivities((list) =>
          list.map((a) => (a.id === selectedActivity.id ? { ...a, surveyConfig: res.updatedSurveyConfig } : a))
        );
      }
      setActionNotice(
        nextVal
          ? 'เปิดการดึงข้อมูลอัตโนมัติจาก Google Sheet แล้ว'
          : 'ปิดการดึงข้อมูลอัตโนมัติจาก Google Sheet ชั่วคราวแล้ว'
      );
    } catch (e) {
      setSheetAutoSyncOpt(!nextVal);
      setError(e instanceof Error ? e.message : 'เปลี่ยนสถานะการซิงก์อัตโนมัติไม่สำเร็จ');
    } finally {
      setSheetToggleBusy(false);
    }
  };

  const handleEnsureOrRotateWebhookSecret = async (regenerate: boolean) => {
    if (!selectedActivity || !hasResponseSheet) return;
    setWebhookRotateBusy(true);
    setError('');
    try {
      const res = await adminFetchJson<{
        sheetWebhookSecret?: string;
        updatedSurveyConfig?: Activity['surveyConfig'];
      }>('/api/admin/surveys/verify-sheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          activityCode: selectedActivity.activityCode,
          ...(regenerate ? { regenerateWebhookSecret: true } : { ensureWebhookSecret: true }),
        }),
      });
      if (res.updatedSurveyConfig) {
        setAllActivities((list) =>
          list.map((a) => (a.id === selectedActivity.id ? { ...a, surveyConfig: res.updatedSurveyConfig } : a))
        );
      }
      if (regenerate) {
        setActionNotice('สร้างรหัส Webhook ใหม่เรียบร้อยแล้ว (อย่าลืมคัดลอกสคริปต์ไปอัปเดตใน Apps Script)');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'สร้างรหัส Webhook ไม่สำเร็จ');
    } finally {
      setWebhookRotateBusy(false);
    }
  };

  const handlePreviewResponseSheet = async () => {
    if (!selectedActivityCode) return;
    const url = sheetUrlInput.trim();
    if (!url) {
      setError('กรุณาวางลิงก์ Google Sheet ที่เก็บคำตอบก่อนตรวจสอบ');
      return;
    }
    setSheetVerifyBusy(true);
    setError('');
    setActionNotice('');
    try {
      const preview = await adminFetchJson<NonNullable<typeof sheetPreview>>('/api/admin/surveys/verify-sheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          activityCode: selectedActivityCode,
          sheetUrl: url,
          importResponses: false,
          saveSheetLink: false,
          createQuestionsFromSheet: sheetCreateQuestionsOpt,
          importAllRespondents: sheetImportAllOpt,
        }),
      });
      setSheetPreview(preview);
      if (preview.serviceAccountEmail) setSheetServiceEmail(preview.serviceAccountEmail);
    } catch (e) {
      setSheetPreview(null);
      setError(e instanceof Error ? e.message : 'ตรวจสอบชีตคำตอบไม่สำเร็จ');
    } finally {
      setSheetVerifyBusy(false);
    }
  };

  const handleSaveSheetLinkOnly = async () => {
    if (!selectedActivityCode) return;
    const url = sheetUrlInput.trim();
    if (!url) {
      setError('กรุณาวางลิงก์ Google Sheet ก่อนบันทึก');
      return;
    }
    setSheetVerifyBusy(true);
    setError('');
    setActionNotice('');
    try {
      const res = await adminFetchJson<{
        sheetTitle: string;
        rowCount: number;
        updatedSurveyConfig?: Activity['surveyConfig'];
      }>('/api/admin/surveys/verify-sheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          activityCode: selectedActivityCode,
          sheetUrl: url,
          importResponses: false,
          saveSheetLink: true,
          createQuestionsFromSheet: false,
          importAllRespondents: sheetImportAllOpt,
          autoSyncSheet: sheetAutoSyncOpt,
        }),
      });
      if (res.updatedSurveyConfig && selectedActivity) {
        setAllActivities((list) =>
          list.map((a) => (a.id === selectedActivity.id ? { ...a, surveyConfig: res.updatedSurveyConfig } : a))
        );
      }
      setActionNotice(`บันทึกลิงก์ชีต "${res.sheetTitle}" (${res.rowCount} แถว) ไว้กับกิจกรรมนี้เรียบร้อยแล้ว`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'บันทึกลิงก์ชีตไม่สำเร็จ');
    } finally {
      setSheetVerifyBusy(false);
    }
  };

  const handleImportResponseSheet = async () => {
    if (!selectedActivityCode || !selectedActivity) return;
    const url = sheetUrlInput.trim();
    if (!url) {
      setError('กรุณาวางลิงก์ Google Sheet ที่เก็บคำตอบก่อนนำเข้า');
      return;
    }
    setSheetVerifyBusy(true);
    setError('');
    setActionNotice('');
    try {
      const res = await adminFetchJson<{
        sheetTitle: string;
        rowCount: number;
        uniqueRespondentCount: number;
        questionsCreated: number;
        imported: number;
        updated: number;
        skippedExistingNative: number;
        updatedSurveyConfig?: Activity['surveyConfig'];
      }>('/api/admin/surveys/verify-sheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          activityCode: selectedActivityCode,
          sheetUrl: url,
          importResponses: true,
          saveSheetLink: sheetSaveLinkOpt,
          createQuestionsFromSheet: sheetCreateQuestionsOpt,
          importAllRespondents: sheetImportAllOpt,
          autoSyncSheet: sheetAutoSyncOpt,
        }),
      });

      if (res.updatedSurveyConfig) {
        setAllActivities((list) =>
          list.map((a) => (a.id === selectedActivity.id ? { ...a, surveyConfig: res.updatedSurveyConfig } : a))
        );
      }
      await fetchResponses({ skipAutoSync: true });
      setSheetPreview(null);
      const parts = [
        `นำเข้าคำตอบจากชีต "${res.sheetTitle}" สำเร็จ`,
        `เพิ่มใหม่ ${res.imported} รายการ`,
        ...(res.updated > 0 ? [`อัปเดต ${res.updated} รายการ`] : []),
        ...(res.questionsCreated > 0 ? [`สร้างคำถามจากหัวคอลัมน์ ${res.questionsCreated} ข้อ`] : []),
        ...(res.skippedExistingNative > 0 ? [`คงคำตอบเดิมจากเว็บไว้ ${res.skippedExistingNative} รายการ`] : []),
      ];
      setActionNotice(parts.join(' · '));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'นำเข้าคำตอบจากชีตไม่สำเร็จ');
    } finally {
      setSheetVerifyBusy(false);
    }
  };

  const handleSendNudge = async () => {
    if (!selectedActivityCode || pendingUsers.length === 0) return;
    const ok = await confirm({
      title: `ส่งแจ้งเตือนทวงแบบประเมิน (${pendingUsers.length} คน)`,
      description: 'ระบบจะส่งการแจ้งเตือนบนเว็บและอีเมลไปยังผู้เข้าร่วมที่ยังไม่ได้ทำแบบประเมิน (กันส่งซ้ำภายในวันเดียวกันอัตโนมัติ)',
      confirmText: 'ส่งแจ้งเตือนเลย',
    });
    if (!ok) return;
    setNudgeBusy(true);
    setError('');
    setActionNotice('');
    try {
      const res = await adminFetchJson<{ sent: number; skippedAlreadyNudged: number; totalTargets: number }>(
        '/api/admin/surveys/nudge',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ activityCode: selectedActivityCode, closingSoon: true }),
        }
      );
      setActionNotice(
        `ส่งแจ้งเตือนสำเร็จ ${res.sent} คน${res.skippedAlreadyNudged > 0 ? ` (ข้ามที่ส่งไปแล้ววันนี้ ${res.skippedAlreadyNudged} คน)` : ''}`
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ส่งแจ้งเตือนไม่สำเร็จ');
    } finally {
      setNudgeBusy(false);
    }
  };

  const handleVerifyProof = async (responseId: string, action: 'ai' | 'approve' | 'flag') => {
    setProofBusyId(responseId);
    setError('');
    try {
      const res = await adminFetchJson<{ verification: NonNullable<SurveyResponseMeta['externalProofVerification']> }>('/api/admin/surveys/verify-proof', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ responseId, action }),
      });
      setResponses((prev) =>
        prev.map((item) =>
          item.id === responseId
            ? { ...item, meta: { ...(item.meta || {}), externalProofVerification: res.verification } }
            : item
        )
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ตรวจสอบหลักฐานไม่สำเร็จ');
    } finally {
      setProofBusyId(null);
    }
  };

  const buildCurrentReportPayload = () => {
    const rawDept = selectedActivity?.department || '';
    const deptLabel =
      (rawDept && DEPARTMENT_LABELS[rawDept as keyof typeof DEPARTMENT_LABELS]) || rawDept || undefined;
    return {
      activityName: selectedActivity?.activityName || selectedActivityCode,
      activityCode: selectedActivityCode,
      location: selectedActivity?.venueRoom || selectedActivity?.location || undefined,
      department: deptLabel,
      totalAttendees: checkinCount ?? undefined,
      questions,
      responses: responses.map((r) => ({
        answers: r.answers,
        otherAnswers: r.otherAnswers,
        submittedAt: r.timestamp,
      })),
      aiSummary: aiSummary && aiSummary.activityCode === selectedActivityCode ? aiSummary : null,
    };
  };

  const handlePrintPdfReport = () => {
    if (!selectedActivity) return;
    const html = buildSurveyReportHtml(buildCurrentReportPayload());
    const win = window.open('', '_blank', 'width=960,height=780');
    if (!win) {
      setError('เบราว์เซอร์บล็อกหน้าต่างป๊อปอัป กรุณาอนุญาตป๊อปอัปเพื่อพิมพ์รายงาน PDF');
      return;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
  };

  const handleDownloadWordReport = () => {
    if (!selectedActivity) return;
    const docHtml = buildSurveyReportWordDoc(buildCurrentReportPayload());
    const blob = new Blob([docHtml], { type: 'application/msword;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `survey-report-${selectedActivityCode}.doc`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const fetchResponses = useCallback(
    async (opts?: { forceSync?: boolean; silent?: boolean; skipAutoSync?: boolean }) => {
      if (!selectedActivityCode) return;
      const silent = Boolean(opts?.silent);
      const forceSync = Boolean(opts?.forceSync);
      const skipAutoSync = Boolean(opts?.skipAutoSync);
      if (!silent) {
        setLoading(true);
        setError('');
        setExpandedIds(new Set());
        setSelectedIds([]);
        setPage(1);
      }
      if (forceSync) setSheetForceSyncBusy(true);
      try {
        const code = selectedActivityCode;
        const qs = new URLSearchParams({ activityCode: code });
        if (forceSync) qs.set('forceSync', '1');
        if (skipAutoSync) qs.set('skipAutoSync', '1');
        const res = await adminFetchJson<{
          activity?: Activity | null;
          responses: RawSurveyResponseDto[];
          records: RawRecordDto[];
          autoSync?: {
            attempted: boolean;
            skippedCooldown?: boolean;
            skippedUnchanged?: boolean;
            changed: boolean;
            imported: number;
            updated: number;
            rowCount?: number;
            syncedAt?: string;
            error?: string;
          };
        }>(`/api/admin/surveys?${qs.toString()}`);

        if (res.activity?.surveyConfig) {
          const freshSurveyConfig = res.activity.surveyConfig;
          setAllActivities((list) =>
            list.map((a) =>
              a.activityCode.toUpperCase() === code.toUpperCase()
                ? { ...a, surveyConfig: freshSurveyConfig }
                : a
            )
          );
        }

        if (res.autoSync?.attempted) {
          setLastAutoSyncInfo({
            syncedAt: res.autoSync.syncedAt,
            rowCount: res.autoSync.rowCount,
            error: res.autoSync.error,
          });
          if (res.autoSync.changed) {
            const parts = ['ดึงข้อมูลอัปเดตจาก Google Sheet อัตโนมัติแล้ว'];
            if (res.autoSync.imported > 0) parts.push(`เพิ่มใหม่ ${res.autoSync.imported} รายการ`);
            if (res.autoSync.updated > 0) parts.push(`อัปเดต ${res.autoSync.updated} รายการ`);
            setActionNotice(parts.join(' · '));
          } else if (forceSync) {
            if (res.autoSync.error) {
              setError(res.autoSync.error);
            } else {
              setActionNotice(
                `ตรวจสอบ Google Sheet แล้ว ข้อมูลเป็นปัจจุบันล่าสุด${
                  typeof res.autoSync.rowCount === 'number' ? ` (${res.autoSync.rowCount} แถว)` : ''
                }`
              );
            }
          }
        }

        const profileMap: Record<string, RespondentProfile> = {};

        const rows: SurveyResponse[] = (res.responses || [])
          .map((data) => {
            const uid = String(data.userId || '');
            const nameParts = String(data.userName || '').trim().split(/\s+/);
            const fName = data.firstName || nameParts[0] || '';
            const lName = data.lastName || nameParts.slice(1).join(' ') || '';
            if (uid && (data.studentId || fName || data.email || uid.startsWith('sheet_'))) {
              profileMap[uid] = {
                studentId: data.studentId,
                firstName: fName || (uid.startsWith('sheet_') ? 'ผู้ตอบจากชีต' : ''),
                lastName: lName,
                department: data.department,
                email: data.email,
              };
            }
            return {
              id: String(data.id),
              activityCode: String(data.activityCode || ''),
              userId: uid,
              answers: data.answers || {},
              otherAnswers: data.otherAnswers || undefined,
              meta: data.meta && typeof data.meta === 'object' ? data.meta : undefined,
              timestamp: toDateSafe(data.submittedAt || data.timestamp),
            };
          })
          .sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
        setResponses(rows);

        const recList = Array.isArray(res.records) ? res.records : null;
        if (recList) {
          const responded = new Set(rows.map((r) => r.userId).filter(Boolean));
          const uniqueStudents = new Set<string>();
          const pending: PendingUser[] = [];
          const seenUid = new Set<string>();

          for (const data of recList) {
            if (data.studentId) uniqueStudents.add(data.studentId);
            const uid = String(data.userId || '');
            if (uid && !profileMap[uid] && (data.studentId || data.firstName)) {
              profileMap[uid] = {
                studentId: data.studentId,
                firstName: data.firstName,
                lastName: data.lastName,
                department: data.department,
                email: data.email,
              };
            }
            if (!uid || seenUid.has(uid) || responded.has(uid)) continue;
            seenUid.add(uid);
            pending.push({
              userId: uid,
              studentId: data.studentId,
              firstName: data.firstName,
              lastName: data.lastName,
              email: data.email,
              department: data.department,
            });
          }
          setCheckinCount(uniqueStudents.size);
          setPendingUsers(pending);
        } else {
          setCheckinCount(null);
          setPendingUsers([]);
        }

        const missingUids = Array.from(
          new Set(rows.map((r) => r.userId).filter((uid) => uid && !uid.startsWith('sheet_') && !profileMap[uid]))
        );
        if (missingUids.length > 0) {
          const chunks: string[][] = [];
          for (let i = 0; i < missingUids.length; i += 30) {
            chunks.push(missingUids.slice(i, i + 30));
          }
          const batchSnaps = await Promise.all(
            chunks.map((chunk) =>
              getDocs(
                query(collection(db, 'universityUsers'), where(documentId(), 'in', chunk))
              ).catch(() => null)
            )
          );
          batchSnaps.forEach((bSnap) => {
            bSnap?.forEach((uDoc) => {
              const d = uDoc.data() as RespondentProfile;
              profileMap[uDoc.id] = {
                studentId: d.studentId,
                firstName: d.firstName,
                lastName: d.lastName,
                department: d.department,
                email: d.email,
              };
            });
          });
        }

        setProfiles(profileMap);
      } catch (e: unknown) {
        console.error(e);
        if (!silent) {
          setError(e instanceof Error ? e.message : 'โหลดคำตอบแบบประเมินไม่สำเร็จ');
        }
      } finally {
        if (!silent) setLoading(false);
        if (forceSync) setSheetForceSyncBusy(false);
      }
    },
    [selectedActivityCode]
  );

  useEffect(() => {
    void fetchResponses();
  }, [fetchResponses]);

  // ตรวจและดึงอัปเดตจาก Google Sheet อัตโนมัติเมื่อแอดมินสลับกลับมาดูแท็บนี้ หรือทุก 60 วินาที (ฝั่งเซิร์ฟเวอร์มี cooldown + SHA-256 fingerprint)
  useEffect(() => {
    if (!selectedActivityCode || !isSheetAutoSyncOn) return;
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void fetchResponses({ silent: true });
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchResponses({ silent: true });
      }
    }, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(timer);
    };
  }, [selectedActivityCode, isSheetAutoSyncOn, fetchResponses]);

  /* ---------- สรุปรายคำถาม (รองรับครบ 13 ประเภท) ---------- */
  const questionStats = useMemo(() => {
    return questions.map((q) => {
      const canonical = normalizeQuestionType(q.type);
      const answeredRows = responses
        .map((r) => ({ raw: r.answers[q.id], other: r.otherAnswers?.[q.id] }))
        .filter((x) => {
          if (x.raw === undefined || x.raw === null) return false;
          if (Array.isArray(x.raw)) return x.raw.length > 0;
          return String(x.raw).trim() !== '';
        });

      if (canonical === 'likert') {
        const cfg = getLikertConfig(q);
        const opts = getLikertOptions(q);
        const nums = answeredRows
          .map((x) => Number(Array.isArray(x.raw) ? x.raw[0] : x.raw))
          .filter((n) => !Number.isNaN(n));
        const avg = nums.length ? nums.reduce((s, n) => s + n, 0) / nums.length : 0;
        const maxScale = cfg.startFrom + cfg.levels - 1;
        const dist = opts.map((o) => ({
          key: o.value,
          label: `${o.value} · ${o.label}`,
          count: nums.filter((n) => String(n) === o.value).length,
        }));
        return {
          q,
          canonical,
          answered: answeredRows.length,
          avg,
          maxScale,
          dist,
          numberSummary: null as { min: number; avg: number; max: number } | null,
          texts: [] as string[],
          otherTexts: [] as string[],
        };
      }

      if (
        canonical === 'single_select' ||
        canonical === 'dropdown' ||
        canonical === 'multiple_select'
      ) {
        const opts = getChoiceOptions(q);
        const counts = new Map<string, { label: string; count: number }>();
        opts.forEach((o) => counts.set(o.value, { label: o.label, count: 0 }));
        const otherTexts: string[] = [];

        for (const row of answeredRows) {
          const vals = Array.isArray(row.raw) ? row.raw : [String(row.raw)];
          for (const v of vals) {
            const key = String(v).trim();
            if (!key) continue;
            const cur = counts.get(key) ?? {
              label: key === 'other' ? 'อื่น ๆ (โปรดระบุ)' : key === 'none' ? 'ไม่มี' : key,
              count: 0,
            };
            cur.count++;
            counts.set(key, cur);
          }
          if (row.other?.trim()) otherTexts.push(row.other.trim());
        }

        const dist = Array.from(counts.entries()).map(([key, info]) => ({
          key,
          label: info.label,
          count: info.count,
        }));
        return {
          q,
          canonical,
          answered: answeredRows.length,
          avg: null,
          maxScale: null,
          dist,
          numberSummary: null,
          texts: [] as string[],
          otherTexts,
        };
      }

      if (canonical === 'number') {
        const nums = answeredRows
          .map((x) => Number(Array.isArray(x.raw) ? x.raw[0] : x.raw))
          .filter((n) => !Number.isNaN(n));
        const numberSummary =
          nums.length > 0
            ? {
                min: Math.min(...nums),
                avg: nums.reduce((s, n) => s + n, 0) / nums.length,
                max: Math.max(...nums),
              }
            : null;
        return {
          q,
          canonical,
          answered: answeredRows.length,
          avg: null,
          maxScale: null,
          dist: null,
          numberSummary,
          texts: nums.map(String),
          otherTexts: [] as string[],
        };
      }

      const texts = answeredRows
        .map((x) => formatAnswerForDisplay(q, x.raw, x.other))
        .filter(Boolean);
      return {
        q,
        canonical,
        answered: answeredRows.length,
        avg: null,
        maxScale: null,
        dist: null,
        numberSummary: null,
        texts,
        otherTexts: [] as string[],
      };
    });
  }, [questions, responses]);

  const overallLikertAvg = useMemo(() => {
    const likerts = questionStats.filter((s) => s.canonical === 'likert' && s.answered > 0 && s.avg != null);
    if (likerts.length === 0) return null;
    const sum = likerts.reduce((acc, item) => acc + (item.avg || 0), 0);
    const maxScale = likerts[0].maxScale ?? 5;
    return { avg: sum / likerts.length, maxScale };
  }, [questionStats]);

  /* ---------- ค้นหารายคน ---------- */
  const filteredResponses = useMemo(() => {
    if (!deferredSearchText.trim()) return responses;
    const s = deferredSearchText.toLowerCase();
    return responses.filter((r) => {
      const p = profiles[r.userId];
      return (
        (p?.studentId || '').toLowerCase().includes(s) ||
        (p?.firstName || '').toLowerCase().includes(s) ||
        (p?.lastName || '').toLowerCase().includes(s) ||
        (p?.department || '').toLowerCase().includes(s) ||
        (p?.email || '').toLowerCase().includes(s) ||
        Object.values(r.answers).some((v) =>
          (Array.isArray(v) ? v.join(' ') : String(v)).toLowerCase().includes(s)
        )
      );
    });
  }, [responses, profiles, deferredSearchText]);

  const totalPages = Math.max(1, Math.ceil(filteredResponses.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedResponses = useMemo(
    () => filteredResponses.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredResponses, safePage]
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === filteredResponses.length && filteredResponses.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredResponses.map((r) => r.id));
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  /* ---------- Export CSV ---------- */
  const exportCSV = () => {
    if (!selectedActivity) return;
    const targetRows =
      selectedIds.length > 0
        ? filteredResponses.filter((r) => selectedIds.includes(r.id))
        : filteredResponses;
    const headers = [
      'วันที่/เวลา',
      'รหัสผู้เข้าร่วม',
      'ชื่อ',
      'นามสกุล',
      'สังกัด',
      ...questions.map((q, i) => `${i + 1}. ${q.question}`),
    ];
    const body = targetRows.map((r) => {
      const p = profiles[r.userId] || {};
      return [
        r.timestamp.toLocaleString('th-TH'),
        p.studentId || '',
        p.firstName || '',
        p.lastName || '',
        p.department || '',
        ...questions.map((q) => formatAnswerForDisplay(q, r.answers[q.id], r.otherAnswers?.[q.id])),
      ];
    });
    const csv = [headers, ...body].map((row) => row.map(csvCell).join(',')).join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `survey_${selectedActivity.activityCode}_${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  /* ---------- Actions: ขยายเวลา / เปิดสิทธิ์รายบุคคล / ลบคำตอบ ---------- */
  const applyForceOpen = async (hours: number) => {
    if (!selectedActivity) return null;
    const until = forceOpenUntilFromHours(hours);
    const prev: SurveyConfigExtended = (selectedActivity.surveyConfig as SurveyConfigExtended | undefined) || {
      enabled: true,
      questions: [],
    };
    const nextConfig: SurveyConfigExtended = { ...prev, forceOpenUntil: until.toISOString() };
    await updateActivity(selectedActivity.id, { surveyConfig: nextConfig });
    setAllActivities((list) =>
      list.map((a) => (a.id === selectedActivity.id ? { ...a, surveyConfig: nextConfig } : a))
    );
    return until;
  };

  const applyUserForceOpen = async (userId: string, hours: number) => {
    if (!selectedActivity || !userId) return null;
    const until = forceOpenUntilFromHours(hours);
    const prev: SurveyConfigExtended = (selectedActivity.surveyConfig as SurveyConfigExtended | undefined) || {
      enabled: true,
      questions: [],
    };
    const map: Record<string, string> = { ...(prev.userForceOpenUntil || {}) };
    map[userId] = until.toISOString();
    const nextConfig: SurveyConfigExtended = { ...prev, userForceOpenUntil: map };
    await updateActivity(selectedActivity.id, { surveyConfig: nextConfig });
    setAllActivities((list) =>
      list.map((a) => (a.id === selectedActivity.id ? { ...a, surveyConfig: nextConfig } : a))
    );
    return until;
  };

  const extendSurveyWindow = async () => {
    if (!selectedActivity) return;
    const hours = extendHours;
    const ok = await confirm({
      title: 'ขยายเวลาทำแบบประเมิน?',
      description: `จะเปิดแบบประเมินของ «${selectedActivity.activityName}» เพิ่มอีก ${hours} ชั่วโมง จากตอนนี้`,
      confirmText: `ขยาย ${hours} ชม.`,
      cancelText: 'ยกเลิก',
      variant: 'warning',
    });
    if (!ok) return;
    setBulkBusy(true);
    setActionMsg('');
    setError('');
    try {
      const until = await applyForceOpen(hours);
      await logAdminEvent(
        'SURVEY_EXTEND_WINDOW',
        {
          activityId: selectedActivity.id,
          activityCode: selectedActivity.activityCode,
          hours,
          forceOpenUntil: until?.toISOString(),
        },
        { uid: currentAdmin.uid, email: currentAdmin.email }
      );
      setActionMsg(`ขยายเวลาแล้ว — เปิดถึง ${until?.toLocaleString('th-TH') || '-'}`);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'ขยายเวลาไม่สำเร็จ');
    } finally {
      setBulkBusy(false);
    }
  };

  const resetOneResponse = async (r: SurveyResponse) => {
    const p = profiles[r.userId];
    const who = displayName(p) || p?.studentId || p?.email || r.userId;
    const needExtend = !surveyWindowStatus.open;
    const ok = await confirm({
      title: 'ให้ผู้ใช้ทำแบบประเมินใหม่?',
      description: needExtend
        ? `จะลบคำตอบของ «${who}» และเปิดสิทธิ์ให้เฉพาะคนนี้ทำได้อีก ${extendHours} ชั่วโมง`
        : `จะลบคำตอบของ «${who}» ออกจากระบบ ผู้ใช้จะสามารถส่งแบบประเมินกิจกรรมนี้อีกครั้งได้`,
      confirmText: needExtend ? 'ลบและเปิดสิทธิ์รายบุคคล' : 'ลบแล้วให้ทำใหม่',
      cancelText: 'ยกเลิก',
      variant: 'destructive',
    });
    if (!ok) return;

    setDeletingId(r.id);
    setActionMsg('');
    setError('');
    try {
      await adminFetchJson('/api/admin/surveys', {
        method: 'DELETE',
        body: JSON.stringify({ id: r.id }),
      });
      setResponses((prev) => prev.filter((x) => x.id !== r.id));
      setSelectedIds((prev) => prev.filter((x) => x !== r.id));

      let until: Date | null = null;
      if (needExtend) until = await applyUserForceOpen(r.userId, extendHours);

      await logAdminEvent(
        'SURVEY_RESPONSE_RESET',
        {
          activityId: selectedActivity?.id,
          activityCode: r.activityCode,
          responseId: r.id,
          targetUserId: r.userId,
          extendedHours: needExtend ? extendHours : 0,
          userForceOpenUntil: until?.toISOString() || null,
          scope: 'user',
        },
        { uid: currentAdmin.uid, email: currentAdmin.email }
      );

      setActionMsg(
        needExtend
          ? `ลบคำตอบของ ${who} แล้ว และเปิดสิทธิ์รายบุคคลถึง ${until?.toLocaleString('th-TH')}`
          : `ลบคำตอบของ ${who} แล้ว — ผู้ใช้สามารถทำแบบประเมินใหม่ได้`
      );
      await fetchResponses({ skipAutoSync: true });
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'ลบคำตอบไม่สำเร็จ');
    } finally {
      setDeletingId(null);
    }
  };

  const grantUserSurveyAccess = async (userId: string, whoLabel: string) => {
    if (!selectedActivity || !userId) return;
    const ok = await confirm({
      title: 'เปิดแบบประเมินให้รายบุคคล?',
      description: `อนุญาตให้ «${whoLabel}» ทำแบบประเมินได้อีก ${extendHours} ชั่วโมง โดยไม่เปิดให้ผู้ใช้อื่น`,
      confirmText: `เปิด ${extendHours} ชม.`,
      cancelText: 'ยกเลิก',
      variant: 'warning',
    });
    if (!ok) return;

    setGrantBusyId(userId);
    setActionMsg('');
    setError('');
    try {
      const until = await applyUserForceOpen(userId, extendHours);
      await logAdminEvent(
        'SURVEY_USER_FORCE_OPEN',
        {
          activityId: selectedActivity.id,
          activityCode: selectedActivity.activityCode,
          targetUserId: userId,
          hours: extendHours,
          userForceOpenUntil: until?.toISOString(),
        },
        { uid: currentAdmin.uid, email: currentAdmin.email }
      );
      setActionMsg(`เปิดสิทธิ์ให้ ${whoLabel} แล้ว — ถึง ${until?.toLocaleString('th-TH') || '-'}`);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'เปิดสิทธิ์รายบุคคลไม่สำเร็จ');
    } finally {
      setGrantBusyId(null);
    }
  };

  const grantByStudentId = async () => {
    const sid = manualStudentId.trim();
    if (!sid || !selectedActivity) return;
    setGrantBusyId('manual');
    setActionMsg('');
    setError('');
    try {
      const snap = await getDocs(
        query(collection(db, 'universityUsers'), where('studentId', '==', sid))
      );
      if (snap.empty) {
        setError(`ไม่พบผู้ใช้รหัสผู้เข้าร่วม ${sid}`);
        return;
      }
      const docSnap = snap.docs[0];
      const d = docSnap.data() as RespondentProfile;
      const who = `${d.firstName || ''} ${d.lastName || ''}`.trim() || d.email || sid;
      await grantUserSurveyAccess(docSnap.id, who);
      setManualStudentId('');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'ค้นหาผู้ใช้ไม่สำเร็จ');
    } finally {
      setGrantBusyId(null);
    }
  };

  const resetAllResponses = async () => {
    if (!selectedActivity || responses.length === 0) return;
    const needExtend = !surveyWindowStatus.open;
    const ok = await confirm({
      title: 'ลบคำตอบแบบประเมินทั้งหมด?',
      description: needExtend
        ? `จะลบคำตอบ ${responses.length} รายการ และขยายเวลาทำแบบประเมินอีก ${extendHours} ชั่วโมง การลบย้อนกลับไม่ได้`
        : `จะลบคำตอบ ${responses.length} รายการของกิจกรรม «${selectedActivity.activityName}» การกระทำนี้ย้อนกลับไม่ได้`,
      confirmText: needExtend ? 'ลบทั้งหมดและขยายเวลา' : 'ลบทั้งหมด',
      cancelText: 'ยกเลิก',
      variant: 'destructive',
    });
    if (!ok) return;

    setBulkBusy(true);
    setActionMsg('');
    setError('');
    try {
      const ids = responses.map((r) => r.id);
      await adminFetchJson('/api/admin/surveys', {
        method: 'DELETE',
        body: JSON.stringify({ ids }),
      });
      setResponses([]);
      setExpandedIds(new Set());
      setSelectedIds([]);

      let until: Date | null = null;
      if (needExtend) until = await applyForceOpen(extendHours);

      await logAdminEvent(
        'SURVEY_RESPONSES_RESET_ALL',
        {
          activityId: selectedActivity.id,
          activityCode: selectedActivity.activityCode,
          deletedCount: ids.length,
          extendedHours: needExtend ? extendHours : 0,
          forceOpenUntil: until?.toISOString() || null,
        },
        { uid: currentAdmin.uid, email: currentAdmin.email }
      );

      setActionMsg(
        needExtend
          ? `ลบคำตอบทั้งหมด ${ids.length} รายการแล้ว และขยายเวลาถึง ${until?.toLocaleString('th-TH')}`
          : `ลบคำตอบทั้งหมด ${ids.length} รายการแล้ว — ผู้ใช้สามารถทำแบบประเมินใหม่ได้`
      );
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'ลบคำตอบทั้งหมดไม่สำเร็จ');
      await fetchResponses({ skipAutoSync: true });
    } finally {
      setBulkBusy(false);
    }
  };

  const responseRate =
    checkinCount != null && checkinCount > 0
      ? Math.round((responses.length / checkinCount) * 100)
      : null;

  /* ============================= Render ============================= */

  return (
    <div className="space-y-5 w-full min-w-0 max-w-full overflow-x-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <ClipboardCheck className="h-6 w-6 text-primary" />
            ผลแบบประเมินกิจกรรม
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            วิเคราะห์สรุปผลรายข้อ ดูคำตอบรายบุคคล ส่งออก CSV และจัดการสิทธิ์การทำแบบประเมิน
          </p>
        </div>
      </div>

      {/* Top Filter & Activity Selector Card */}
      <div className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5 shadow-xs space-y-3.5 overflow-hidden">
        {/* Row 1: Full-width Activity Selector + Refresh */}
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-semibold text-muted-foreground">
              {showAllActivities ? 'เลือกกิจกรรม (แสดงทั้งหมด)' : 'เลือกกิจกรรม (ที่มีแบบประเมิน/ชีตคำตอบ)'}
            </label>
            {allActivities.length > 0 && (
              <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground cursor-pointer select-none hover:text-foreground">
                <input
                  type="checkbox"
                  checked={showAllActivities}
                  onChange={(e) => setShowAllActivities(e.target.checked)}
                  className="rounded border-input accent-primary shrink-0"
                />
                <span>แสดงทุกกิจกรรม (สำหรับแนบชีตคำตอบย้อนหลัง)</span>
              </label>
            )}
          </div>
          <div className="flex flex-col sm:flex-row gap-2 sm:items-center min-w-0">
            <div className="min-w-0 flex-1">
              <CustomSelect
                value={selectedId}
                disabled={activitiesLoading || activities.length === 0}
                placeholder="— ไม่มีกิจกรรม —"
                searchable={activities.length > 5}
                searchPlaceholder="ค้นหาชื่อหรือรหัสกิจกรรม..."
                onChange={(val) =>
                  applySelectedActivityState(allActivities.find((a) => a.id === val) ?? null)
                }
                options={activities.map((a) => {
                  const qLen = a.surveyConfig?.questions?.length ?? 0;
                  const hasExt = hasExternalSurveyEnabled(a.surveyConfig);
                  const hasSheet = Boolean(a.surveyConfig?.externalForm?.responseSheetUrl?.trim());
                  const badge = hasExt
                    ? `${qLen ? `${qLen} ข้อ · ` : ''}${EXTERNAL_PROVIDER_LABELS[(a.surveyConfig?.externalForm?.provider as ExternalFormProvider) || 'custom']}`
                    : qLen > 0
                      ? `${qLen} ข้อ${hasSheet ? ' · ชีตคำตอบ' : ''}`
                      : hasSheet
                        ? 'แนบชีตคำตอบแล้ว'
                        : 'ยังไม่มีแบบประเมิน';
                  return {
                    value: a.id,
                    label: a.activityName,
                    description: a.activityCode,
                    badge,
                  };
                })}
              />
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void fetchResponses({ forceSync: hasResponseSheet })}
              disabled={loading || bulkBusy || sheetForceSyncBusy || !selectedActivity}
              className="h-10 rounded-xl gap-1.5 shrink-0"
            >
              <RefreshCw className={cn('h-4 w-4', (loading || sheetForceSyncBusy) && 'animate-spin')} />
              รีเฟรช
            </Button>
          </div>
        </div>

        {/* Row 2: Clean Grouped Action Toolbar (4 focused controls instead of 9 scattered buttons) */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <Button
              size="sm"
              variant="outline"
              onClick={generateAiSummary}
              disabled={responses.length === 0 || aiSummaryBusy || loading || !selectedActivity}
              className="h-9 rounded-xl gap-1.5 text-xs border-indigo-500/40 text-indigo-700 hover:bg-indigo-500/10 dark:text-indigo-300"
            >
              {aiSummaryBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              {aiSummaryBusy ? 'AI กำลังสรุป...' : 'สรุปผลด้วย AI'}
            </Button>
            {canMutateSurvey && selectedActivity && (
              <Button
                size="sm"
                variant={sheetPanelOpen ? 'default' : 'outline'}
                onClick={() => setSheetPanelOpen((v) => !v)}
                disabled={sheetVerifyBusy || loading}
                className={cn(
                  'h-9 rounded-xl gap-1.5 text-xs',
                  sheetPanelOpen
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    : 'border-emerald-500/45 text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300'
                )}
              >
                {sheetVerifyBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileSpreadsheet className="h-3.5 w-3.5" />}
                {hasResponseSheet ? 'ซิงก์/แก้ชีตคำตอบ' : 'แนบชีตคำตอบ (ฟอร์มปิด)'}
              </Button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  size="sm"
                  disabled={responses.length === 0 || bulkBusy || !selectedActivity}
                  className="h-9 rounded-xl gap-1.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>ส่งออก & รายงาน</span>
                  {selectedIds.length > 0 && (
                    <span className="rounded-full bg-white/25 px-1.5 py-0.5 text-[10px]">
                      {selectedIds.length}
                    </span>
                  )}
                  <ChevronDown className="h-3.5 w-3.5 opacity-80" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56 rounded-xl">
                <DropdownMenuItem
                  onClick={handlePrintPdfReport}
                  disabled={responses.length === 0}
                  className="cursor-pointer gap-2 py-2.5 text-xs"
                >
                  <Printer className="h-4 w-4 text-muted-foreground" />
                  <span>รายงานทางการ PDF (ขาว-ดำ)</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={handleDownloadWordReport}
                  disabled={responses.length === 0}
                  className="cursor-pointer gap-2 py-2.5 text-xs"
                >
                  <FileText className="h-4 w-4 text-muted-foreground" />
                  <span>รายงานทางการ Word (.doc)</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={exportCSV}
                  disabled={filteredResponses.length === 0}
                  className="cursor-pointer gap-2 py-2.5 text-xs"
                >
                  <Download className="h-4 w-4 text-emerald-600" />
                  <span>
                    ส่งออกตาราง CSV{selectedIds.length > 0 ? ` (${selectedIds.length} รายการ)` : ''}
                  </span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {canMutateSurvey && selectedActivity && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={loading || bulkBusy || retryExternalBusy || nudgeBusy}
                    className="h-9 rounded-xl gap-1.5 text-xs"
                  >
                    {retryExternalBusy || nudgeBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <MoreHorizontal className="h-4 w-4" />
                    )}
                    <span>จัดการเพิ่มเติม</span>
                    {(unsyncedExternalCount > 0 || pendingUsers.length > 0) && (
                      <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                        {unsyncedExternalCount + pendingUsers.length}
                      </span>
                    )}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64 rounded-xl">
                  {unsyncedExternalCount > 0 && (
                    <DropdownMenuItem
                      onClick={() => void retryExternalSync()}
                      className="cursor-pointer gap-2 py-2.5 text-xs"
                    >
                      <Send className="h-4 w-4 text-amber-600" />
                      <span>ส่งต่อ Google Form ซ้ำ ({unsyncedExternalCount})</span>
                    </DropdownMenuItem>
                  )}
                  {pendingUsers.length > 0 && (
                    <DropdownMenuItem
                      onClick={() => void handleSendNudge()}
                      className="cursor-pointer gap-2 py-2.5 text-xs"
                    >
                      <BellRing className="h-4 w-4 text-sky-600" />
                      <span>ทวงแบบประเมินผู้ยังไม่ทำ ({pendingUsers.length} คน)</span>
                    </DropdownMenuItem>
                  )}
                  {(unsyncedExternalCount > 0 || pendingUsers.length > 0) && <DropdownMenuSeparator />}
                  <DropdownMenuItem
                    onClick={() => void resetAllResponses()}
                    disabled={responses.length === 0}
                    className="cursor-pointer gap-2 py-2.5 text-xs text-rose-600 focus:text-rose-600"
                  >
                    <RotateCcw className="h-4 w-4" />
                    <span>ลบคำตอบทั้งหมด ({responses.length})</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>

        {/* Status Pill Strip */}
        {selectedActivity && (
          <div className="rounded-xl border border-border/70 bg-muted/30 px-3.5 py-2.5 text-xs space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                <Clock className="size-4 text-primary shrink-0" />
                <span className="font-semibold text-foreground">
                  สถานะ:{' '}
                  <span className={surveyWindowStatus.open ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                    {surveyStatusLabelTh(surveyWindowStatus)}
                  </span>
                </span>
                <span className="text-muted-foreground hidden sm:inline">·</span>
                <span className="text-muted-foreground truncate">
                  {surveyWindowStatus.openTime && surveyWindowStatus.closeTime
                    ? `${surveyWindowStatus.openTime.toLocaleString('th-TH')} – ${surveyWindowStatus.closeTime.toLocaleString('th-TH')}`
                    : surveyWindowStatus.closeTime
                      ? `ปิด ${surveyWindowStatus.closeTime.toLocaleString('th-TH')}`
                      : 'ยังไม่ได้ตั้งช่วงเวลา'}
                </span>
              </div>
              {pendingUsers.length > 0 && (
                <button
                  type="button"
                  onClick={() => setViewTab('access')}
                  className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-500/25 transition-colors cursor-pointer"
                >
                  ยังไม่ทำแบบประเมิน {pendingUsers.length} คน
                </button>
              )}
            </div>

            {hasResponseSheet && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-2">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold',
                      isSheetAutoSyncOn
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'bg-muted text-muted-foreground'
                    )}
                  >
                    <span
                      className={cn(
                        'size-1.5 rounded-full',
                        isSheetAutoSyncOn ? 'bg-emerald-500' : 'bg-muted-foreground/60'
                      )}
                    />
                    {isSheetAutoSyncOn ? 'ซิงก์ชีตอัตโนมัติ: เปิด' : 'ซิงก์ชีตอัตโนมัติ: ปิด'}
                  </span>
                  {lastSheetSyncedAt && (
                    <span className="text-[11px] text-muted-foreground">
                      ล่าสุด {new Date(lastSheetSyncedAt).toLocaleString('th-TH', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })}
                      {typeof lastSheetRowCount === 'number' ? ` · ${lastSheetRowCount} แถว` : ''}
                    </span>
                  )}
                  {lastAutoSyncInfo?.error && (
                    <span className="text-[11px] text-amber-700 dark:text-amber-300 truncate max-w-[320px]">
                      ({lastAutoSyncInfo.error})
                    </span>
                  )}
                </div>
                {canMutateSurvey && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={sheetForceSyncBusy || loading}
                      onClick={() => void fetchResponses({ forceSync: true })}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-background px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      <RefreshCw className={cn('size-3', sheetForceSyncBusy && 'animate-spin')} />
                      เช็กอัปเดตชีตตอนนี้
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Inline Response Google Sheet Importer (กรณีฟอร์มปิดไปแล้ว หรือนำเข้าคำตอบทุกคนจากชีต) */}
        {canMutateSurvey && selectedActivity && sheetPanelOpen && (
          <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/[0.045] p-4 space-y-3.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1">
                <p className="text-sm font-extrabold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                  <FileSpreadsheet className="size-4 shrink-0" />
                  แนบลิงก์ Google Sheet เก็บคำตอบทุกคน (ใช้ได้แม้แบบฟอร์มปิดรับคำตอบไปแล้ว)
                </p>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  นำลิงก์ Google Sheet คำตอบจาก Google Forms / Microsoft Forms (Export) มาวางที่นี่ ระบบจะอ่านหัวคอลัมน์คำถามและนำเข้าคำตอบของทุกคนมาแสดงกราฟ ค่าเฉลี่ย สรุป AI และรายงาน PDF/Word ให้ครบทันที
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSheetPanelOpen(false)}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted"
                aria-label="ปิดแผงแนบชีตคำตอบ"
              >
                <X className="size-4" />
              </button>
            </div>

            {sheetServiceEmail && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-500/25 bg-background/80 px-3 py-2 text-xs">
                <span className="text-muted-foreground">
                  ขั้นที่ 1: แชร์ชีตเป็น <strong>ผู้มีสิทธิ์อ่าน (Viewer)</strong> ให้บัญชีบริการ:
                </span>
                <code className="rounded bg-muted px-2 py-0.5 font-mono text-[11px] font-semibold text-foreground break-all">
                  {sheetServiceEmail}
                </code>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 rounded-lg text-[11px] gap-1 ml-auto"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(sheetServiceEmail);
                      setCopiedSaEmail(true);
                      setTimeout(() => setCopiedSaEmail(false), 1800);
                    } catch {
                      /* ignore clipboard permission error */
                    }
                  }}
                >
                  {copiedSaEmail ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
                  {copiedSaEmail ? 'คัดลอกแล้ว' : 'คัดลอกอีเมล'}
                </Button>
              </div>
            )}

            <div className="flex flex-col gap-2 sm:flex-row min-w-0">
              <Input
                type="url"
                value={sheetUrlInput}
                onChange={(e) => {
                  setSheetUrlInput(e.target.value);
                  setSheetPreview(null);
                }}
                placeholder="วางลิงก์ https://docs.google.com/spreadsheets/d/..."
                className="h-10 min-w-0 flex-1 rounded-xl bg-background text-xs"
              />
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {sheetUrlInput.trim() && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-10 rounded-xl gap-1.5"
                    onClick={() => window.open(sheetUrlInput.trim(), '_blank', 'noopener,noreferrer')}
                  >
                    <ExternalLink className="size-3.5" />
                    เปิดชีต
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={sheetVerifyBusy || !sheetUrlInput.trim()}
                  onClick={handlePreviewResponseSheet}
                  className="h-10 rounded-xl gap-1.5 border-emerald-500/40 font-semibold"
                >
                  {sheetVerifyBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Search className="size-3.5" />}
                  ตรวจสอบชีต
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-foreground">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sheetImportAllOpt}
                  onChange={(e) => setSheetImportAllOpt(e.target.checked)}
                  className="rounded border-input accent-emerald-600"
                />
                <span>นำเข้าคำตอบของทุกคนในชีต (รวมคนที่ไม่ได้เช็กอินผ่านเว็บ / ไม่ระบุรหัส)</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sheetCreateQuestionsOpt}
                  onChange={(e) => setSheetCreateQuestionsOpt(e.target.checked)}
                  className="rounded border-input accent-emerald-600"
                />
                <span>
                  สร้างชุดคำถามอัตโนมัติจากหัวคอลัมน์ชีต
                  {questions.length > 0 ? ' (แทนที่คำถามเดิมให้ตรงชีต)' : ' (แนะนำเมื่อยังไม่มีคำถาม)'}
                </span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sheetSaveLinkOpt}
                  onChange={(e) => setSheetSaveLinkOpt(e.target.checked)}
                  className="rounded border-input accent-emerald-600"
                />
                <span>บันทึกลิงก์ชีตไว้กับกิจกรรมนี้</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sheetAutoSyncOpt}
                  disabled={sheetToggleBusy}
                  onChange={(e) => void handleToggleSheetAutoSync(e.target.checked)}
                  className="rounded border-input accent-emerald-600"
                />
                <span className="font-semibold text-emerald-800 dark:text-emerald-300">
                  ดึงข้อมูลอัตโนมัติเมื่อชีตอัปเดต (เมื่อเปิดดูผล / ทรานสคริปต์ / ประจำวัน)
                </span>
              </label>
            </div>

            {sheetPreview && (
              <div className="rounded-xl border border-emerald-500/35 bg-background p-3.5 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                    <CheckCircle2 className="size-4 shrink-0" />
                    อ่านชีต &ldquo;{sheetPreview.sheetTitle}&rdquo; สำเร็จ
                    {sheetPreview.firstTabTitle ? ` (แท็บ: ${sheetPreview.firstTabTitle})` : ''}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant="secondary" className="text-[10px]">
                      คำตอบทั้งหมด {sheetPreview.rowCount} แถว ({sheetPreview.uniqueRespondentCount} คนไม่ซ้ำ)
                    </Badge>
                    <Badge variant="outline" className="text-[10px]">
                      คอลัมน์คำถาม {sheetPreview.questionColumnsCount} ข้อ
                    </Badge>
                  </div>
                </div>

                <div className="grid gap-2 sm:grid-cols-3 text-[11px]">
                  <div className="rounded-lg bg-muted/50 px-2.5 py-1.5">
                    <span className="text-muted-foreground">ตรงกับรายชื่อเช็กอิน: </span>
                    <strong className="text-foreground">{sheetPreview.matchedRegisteredCount} คน</strong>
                  </div>
                  <div className="rounded-lg bg-muted/50 px-2.5 py-1.5">
                    <span className="text-muted-foreground">ผู้ตอบเพิ่มเติมในชีต: </span>
                    <strong className="text-foreground">{sheetPreview.additionalSheetOnlyCount} คน</strong>
                  </div>
                  <div className="rounded-lg bg-muted/50 px-2.5 py-1.5">
                    <span className="text-muted-foreground">คำตอบจากเว็บที่จะไม่ทับ: </span>
                    <strong className="text-foreground">{sheetPreview.existingNativeProtected} คน</strong>
                  </div>
                </div>

                {sheetPreview.existingQuestionsCount > 0 &&
                  sheetPreview.mappedQuestionsCount === 0 &&
                  !sheetCreateQuestionsOpt && (
                    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200 flex items-start gap-2">
                      <AlertTriangle className="size-4 shrink-0 mt-0.5" />
                      <span>
                        หัวคอลัมน์ในชีตไม่ตรงกับคำถามเดิมในระบบ — แนะนำให้ติ๊ก{' '}
                        <strong>“สร้างชุดคำถามอัตโนมัติจากหัวคอลัมน์ชีต”</strong> เพื่อให้กราฟและสรุปผลแสดงครบทุกข้อ
                      </span>
                    </div>
                  )}

                {sheetPreview.detectedQuestions && sheetPreview.detectedQuestions.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-[11px] font-semibold text-muted-foreground">
                      ตัวอย่างหัวข้อคำถามที่ตรวจพบจากชีต ({sheetPreview.detectedQuestions.length} ข้อ):
                    </p>
                    <div className="max-h-36 overflow-y-auto rounded-lg border border-border/70 divide-y divide-border/50 text-[11px]">
                      {sheetPreview.detectedQuestions.map((q, idx) => (
                        <div key={q.fieldId} className="flex items-center justify-between gap-2 px-2.5 py-1.5 min-w-0">
                          <span className="min-w-0 flex-1 truncate text-foreground">
                            {idx + 1}. {q.label}
                          </span>
                          <Badge variant="outline" className="text-[9px] shrink-0">
                            {SURVEY_INPUT_LABELS[q.type as keyof typeof SURVEY_INPUT_LABELS] || q.type}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={sheetVerifyBusy || !sheetUrlInput.trim()}
                onClick={handleSaveSheetLinkOnly}
                className="h-9 rounded-xl text-xs"
              >
                บันทึกลิงก์ชีตอย่างเดียว
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={sheetVerifyBusy || !sheetUrlInput.trim()}
                onClick={handleImportResponseSheet}
                className="h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold gap-1.5"
              >
                {sheetVerifyBusy ? <Loader2 className="size-3.5 animate-spin" /> : <FileSpreadsheet className="size-3.5" />}
                นำเข้าคำตอบทุกคนจากชีตเลย
              </Button>
            </div>

            {hasResponseSheet && (
              <div className="rounded-xl border border-border/70 bg-background/85 p-3 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const nextOpen = !webhookHelperOpen;
                      setWebhookHelperOpen(nextOpen);
                      if (nextOpen && !sheetWebhookSecret) {
                        void handleEnsureOrRotateWebhookSecret(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 font-bold text-foreground hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors cursor-pointer text-left"
                  >
                    <Zap className="size-3.5 text-amber-500 shrink-0" />
                    <span>ซิงก์ทันทีแบบ Real-time เมื่อมีคนส่งฟอร์มหรือแก้ชีต (Google Apps Script)</span>
                    <ChevronDown
                      className={cn(
                        'size-3.5 text-muted-foreground transition-transform',
                        webhookHelperOpen && 'rotate-180'
                      )}
                    />
                  </button>
                  <Badge variant="outline" className="text-[10px]">
                    เสริม (ไม่บังคับ)
                  </Badge>
                </div>

                {webhookHelperOpen && (
                  <div className="space-y-2.5 pt-1 border-t border-border/50">
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      ปกติระบบจะดึงอัปเดตให้อัตโนมัติทุกครั้งที่เปิดหน้านี้ / หน้าทรานสคริปต์ / และทุก 60 วินาทีอยู่แล้ว แต่หากต้องการให้เด้งเข้าฐานข้อมูล<strong>ทันทีภายใน 1–2 วินาที</strong>เมื่อมีคนส่งฟอร์มหรือแก้เซลล์ในชีต ให้ติดตั้งสคริปต์นี้ครั้งเดียวใน Google Sheet (ส่วนขยาย &gt; Apps Script → วางโค้ด → กด Run ฟังก์ชัน <code className="rounded bg-muted px-1">installAutoSyncTrigger</code>)
                    </p>

                    {webhookRotateBusy && !appsScriptCode ? (
                      <div className="flex items-center gap-2 text-[11px] text-muted-foreground py-2">
                        <Loader2 className="size-3.5 animate-spin" />
                        กำลังสร้างรหัสลับ Webhook...
                      </div>
                    ) : appsScriptCode ? (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted-foreground">
                            <Code2 className="size-3.5" />
                            โค้ด Apps Script พร้อมใช้งาน (รหัสลับเฉพาะกิจกรรมนี้)
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={webhookRotateBusy}
                              onClick={() => void handleEnsureOrRotateWebhookSecret(true)}
                              className="h-7 rounded-lg text-[11px] gap-1"
                            >
                              {webhookRotateBusy ? (
                                <Loader2 className="size-3 animate-spin" />
                              ) : (
                                <KeyRound className="size-3" />
                              )}
                              รีเซ็ตโทเคน
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              onClick={async () => {
                                try {
                                  await navigator.clipboard.writeText(appsScriptCode);
                                  setCopiedAppsScript(true);
                                  setTimeout(() => setCopiedAppsScript(false), 2000);
                                } catch {
                                  /* ignore clipboard error */
                                }
                              }}
                              className="h-7 rounded-lg text-[11px] gap-1 bg-emerald-600 hover:bg-emerald-700 text-white"
                            >
                              {copiedAppsScript ? <Check className="size-3" /> : <Copy className="size-3" />}
                              {copiedAppsScript ? 'คัดลอกสคริปต์แล้ว' : 'คัดลอกสคริปต์ Apps Script'}
                            </Button>
                          </div>
                        </div>
                        <pre className="max-h-44 overflow-auto rounded-lg border border-border/70 bg-muted/50 p-2.5 text-[10.5px] font-mono leading-relaxed text-foreground whitespace-pre">
                          {appsScriptCode}
                        </pre>
                      </>
                    ) : null}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {actionNotice && (
          <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            {actionNotice}
          </div>
        )}
        {error && <p className="text-sm text-destructive font-medium">{error}</p>}

        {aiSummary && aiSummary.activityCode === selectedActivityCode && (
          <div className="rounded-2xl border border-indigo-500/35 bg-indigo-500/[0.04] p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-extrabold text-indigo-700 dark:text-indigo-300">
                    <Sparkles className="size-4" />
                    บทสรุปผลแบบประเมินโดย PSU dotBlue AI
                  </span>
                  <Badge variant="outline" className="text-[10px] font-mono">
                    {aiSummary.model}
                  </Badge>
                  <Badge variant="secondary" className="text-[10px]">
                    จาก {aiSummary.totalResponses} คำตอบ (นิรนาม · PDPA)
                  </Badge>
                </div>
                {aiSummary.headline && (
                  <p className="text-xs font-semibold text-foreground">{aiSummary.headline}</p>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 rounded-lg text-xs gap-1.5"
                  onClick={async () => {
                    const txt = [
                      `สรุปผลแบบประเมิน: ${selectedActivity?.activityName || selectedActivityCode} (${aiSummary.totalResponses} คน)`,
                      aiSummary.headline,
                      '',
                      aiSummary.executiveSummary,
                      '',
                      'จุดเด่น:',
                      ...aiSummary.strengths.map((s) => `- ${s}`),
                      '',
                      'ประเด็นที่ควรปรับปรุง:',
                      ...aiSummary.improvements.map((s) => `- ${s}`),
                      '',
                      'ข้อเสนอแนะเชิงปฏิบัติ:',
                      ...aiSummary.actionItems.map((s) => `- ${s}`),
                    ].join('\n');
                    try {
                      await navigator.clipboard.writeText(txt);
                      setAiSummaryCopied(true);
                      setTimeout(() => setAiSummaryCopied(false), 1800);
                    } catch {
                      /* ignore clipboard permission error */
                    }
                  }}
                >
                  {aiSummaryCopied ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
                  {aiSummaryCopied ? 'คัดลอกแล้ว' : 'คัดลอกรายงาน'}
                </Button>
                <button
                  type="button"
                  onClick={() => setAiSummary(null)}
                  className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted"
                  aria-label="ปิดบทสรุป AI"
                >
                  <X className="size-4" />
                </button>
              </div>
            </div>

            {aiSummary.executiveSummary && (
              <p className="rounded-xl border border-border/70 bg-background/90 p-3 text-xs leading-relaxed text-foreground whitespace-pre-line">
                {aiSummary.executiveSummary}
              </p>
            )}

            <div className="grid gap-3 md:grid-cols-3 text-xs">
              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.05] p-3 space-y-1.5">
                <p className="font-bold text-emerald-700 dark:text-emerald-300">จุดเด่นที่ได้รับคำชม</p>
                <ul className="list-disc pl-4 space-y-1 text-foreground">
                  {aiSummary.strengths.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.05] p-3 space-y-1.5">
                <p className="font-bold text-amber-700 dark:text-amber-300">ประเด็นที่ควรปรับปรุง</p>
                <ul className="list-disc pl-4 space-y-1 text-foreground">
                  {aiSummary.improvements.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/[0.05] p-3 space-y-1.5">
                <p className="font-bold text-indigo-700 dark:text-indigo-300">ข้อเสนอแนะสำหรับครั้งต่อไป</p>
                <ul className="list-disc pl-4 space-y-1 text-foreground">
                  {aiSummary.actionItems.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
              <span>แนวโน้มความเห็นโดยรวม:</span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                เชิงบวก {aiSummary.sentiment.positive}%
              </span>
              <span className="font-semibold text-slate-600 dark:text-slate-400">
                เป็นกลาง {aiSummary.sentiment.neutral}%
              </span>
              <span className="font-semibold text-rose-600 dark:text-rose-400">
                เชิงลบ {aiSummary.sentiment.negative}%
              </span>
            </div>
          </div>
        )}
        {actionMsg && <p className="text-sm text-emerald-600 dark:text-emerald-400 font-medium">{actionMsg}</p>}
      </div>

      {activitiesLoading ? (
        <div className="flex items-center justify-center py-16">
          <RefreshCw className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : !selectedActivity ? (
        <Card className="rounded-2xl">
          <CardContent className="text-center py-16 text-muted-foreground">
            <ClipboardCheck className="h-12 w-12 mx-auto mb-3 opacity-30" />
            <p className="font-semibold text-foreground">ยังไม่มีกิจกรรมที่ตั้งแบบประเมินไว้</p>
            <p className="text-sm mt-1">เปิดใช้และออกแบบแบบประเมินได้ในหน้าต่างสร้าง/แก้ไขกิจกรรม</p>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Tactile Stat Cards (D:\01-web style) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <StatCard
              label="ทำแบบประเมินแล้ว"
              value={loading ? '…' : responses.length.toLocaleString('th-TH')}
              icon={<ClipboardCheck className="h-5 w-5 text-primary" />}
              iconBg="bg-primary/10"
            />
            <StatCard
              label="ผู้เช็คอิน (ไม่ซ้ำคน)"
              value={loading ? '…' : checkinCount != null ? checkinCount.toLocaleString('th-TH') : '-'}
              icon={<Users className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />}
              iconBg="bg-emerald-500/10"
            />
            <StatCard
              label="อัตราการตอบ"
              value={loading ? '…' : responseRate != null ? `${responseRate}%` : '-'}
              icon={<BarChart3 className="h-5 w-5 text-primary " />}
              iconBg="bg-primary/10"
              extra={responseRate != null ? <Progress value={Math.min(100, responseRate)} className="mt-2 h-1.5" /> : null}
            />
            <StatCard
              label={overallLikertAvg ? 'คะแนนเฉลี่ยรวม' : 'จำนวนคำถาม'}
              value={
                overallLikertAvg
                  ? `${overallLikertAvg.avg.toFixed(2)} / ${overallLikertAvg.maxScale}`
                  : questions.length.toLocaleString('th-TH')
              }
              icon={<Star className="h-5 w-5 text-amber-500" />}
              iconBg="bg-amber-500/10"
              sublabel={overallLikertAvg ? `${questions.length} คำถามทั้งหมด` : undefined}
            />
          </div>

          {/* Segmented View Switcher (D:\01-web style) */}
          <div className="flex items-center gap-1 overflow-x-auto rounded-2xl border border-border/70 bg-muted/40 p-1.5 no-scrollbar">
            {(
              [
                ['analytics', `สรุปผลรายข้อ (${questions.length})`, BarChart3],
                ['responses', `คำตอบรายคน (${responses.length})`, FileText],
                ['access', `เวลา & เปิดสิทธิ์รายบุคคล (${pendingUsers.length})`, SlidersHorizontal],
              ] as const
            ).map(([key, label, IconComp]) => (
              <button
                key={key}
                type="button"
                onClick={() => setViewTab(key)}
                className={cn(
                  'flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs sm:text-sm font-medium transition-all shrink-0 cursor-pointer',
                  viewTab === key
                    ? 'bg-card text-primary shadow-xs font-semibold ring-1 ring-border'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <IconComp className="size-4" />
                {label}
              </button>
            ))}
          </div>

          {/* VIEW 1: Analytics Summary */}
          {viewTab === 'analytics' && (
            <div className="space-y-4">
              {loading ? (
                <div className="rounded-2xl border border-border bg-card flex items-center justify-center py-14">
                  <RefreshCw className="h-6 w-6 animate-spin text-muted-foreground" />
                </div>
              ) : responses.length === 0 ? (
                <div className="rounded-2xl border border-border bg-card p-12 text-center text-muted-foreground space-y-3">
                  <BarChart3 className="mx-auto size-10 opacity-30" />
                  <p className="font-semibold text-foreground">ยังไม่มีผู้ทำแบบประเมินกิจกรรมนี้</p>
                  {canMutateSurvey && (
                    <div className="pt-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setSheetPanelOpen(true)}
                        className="rounded-xl gap-1.5 border-emerald-500/45 text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300"
                      >
                        <FileSpreadsheet className="size-4" />
                        แบบฟอร์มปิดไปแล้ว? แนบลิงก์ Google Sheet คำตอบทุกคนที่นี่
                      </Button>
                    </div>
                  )}
                </div>
              ) : questions.length === 0 ? (
                <div className="rounded-2xl border border-amber-500/35 bg-amber-500/[0.05] p-8 text-center space-y-3">
                  <FileSpreadsheet className="mx-auto size-10 text-amber-600/70 dark:text-amber-400/70" />
                  <p className="font-semibold text-foreground">
                    มีข้อมูลผู้ทำแบบประเมินแล้ว {responses.length} คน แต่ยังไม่มีรายการคำถามสำหรับแสดงกราฟรายข้อ
                  </p>
                  <p className="text-xs text-muted-foreground">
                    หากมี Google Sheet เก็บคำตอบของฟอร์มนี้ แอดมินสามารถแนบลิงก์ชีตเพื่อสร้างคำถามและนำเข้าคำตอบครบทุกข้อได้ทันที
                  </p>
                  {canMutateSurvey && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        setSheetCreateQuestionsOpt(true);
                        setSheetPanelOpen(true);
                      }}
                      className="rounded-xl gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                    >
                      <FileSpreadsheet className="size-4" />
                      แนบ/นำเข้าคำถามและคำตอบจาก Google Sheet
                    </Button>
                  )}
                </div>
              ) : (
                questionStats.map(
                  ({ q, canonical, answered, avg, maxScale, dist, numberSummary, texts, otherTexts }, qi) => (
                    <div
                      key={q.id}
                      className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5 shadow-[0_4px_0_rgba(15,23,42,0.05)] dark:shadow-[0_4px_0_rgba(0,0,0,0.3)] space-y-3.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 font-mono text-xs font-bold text-primary">
                            {String(qi + 1).padStart(2, '0')}
                          </span>
                          <div className="min-w-0">
                            <p className="font-semibold text-foreground leading-snug">{q.question}</p>
                            <span className="text-[11px] text-muted-foreground">
                              {SURVEY_INPUT_LABELS[canonical]}
                              {q.required ? ' · บังคับตอบ' : ''}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {avg != null && maxScale != null && (
                            <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border-0 gap-1">
                              <Star className="h-3.5 w-3.5 fill-amber-500 text-amber-500" />
                              เฉลี่ย {avg.toFixed(2)} / {maxScale}
                            </Badge>
                          )}
                          <Badge variant="secondary" className="text-xs">
                            ตอบ {answered}/{responses.length} คน
                          </Badge>
                        </div>
                      </div>

                      {/* Distribution Bars (Likert / Choice / Dropdown / Multi-select) */}
                      {dist && (
                        <div className="space-y-2">
                          {dist.map(({ key, label, count }) => {
                            const pct = answered > 0 ? Math.round((count / answered) * 100) : 0;
                            return (
                              <div key={key} className="space-y-1">
                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <span className="text-foreground font-medium truncate">{label}</span>
                                  <span className="text-muted-foreground font-mono shrink-0">
                                    {count} คน ({pct}%)
                                  </span>
                                </div>
                                <div className="h-2.5 w-full rounded-full bg-muted overflow-hidden">
                                  <div
                                    className={cn(
                                      'h-full rounded-full transition-all duration-300',
                                      canonical === 'likert' ? 'bg-amber-400' : 'bg-primary'
                                    )}
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                          {otherTexts.length > 0 && (
                            <div className="mt-3 rounded-xl border border-border/70 bg-muted/30 p-3 space-y-1.5">
                              <p className="text-xs font-semibold text-muted-foreground">
                                คำตอบที่ระบุเพิ่มเติม (&ldquo;อื่น ๆ&rdquo;) ({otherTexts.length})
                              </p>
                              <div className="flex flex-wrap gap-1.5">
                                {otherTexts.map((t, idx) => (
                                  <span
                                    key={idx}
                                    className="rounded-lg border border-border bg-background px-2.5 py-1 text-xs text-foreground"
                                  >
                                    {t}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Number Summary */}
                      {numberSummary && (
                        <div className="grid grid-cols-3 gap-2.5">
                          <div className="rounded-xl border border-border bg-muted/30 p-3 text-center">
                            <p className="text-[11px] text-muted-foreground">ต่ำสุด</p>
                            <p className="text-lg font-bold font-mono">{numberSummary.min}</p>
                          </div>
                          <div className="rounded-xl border border-primary/25 bg-primary/5 p-3 text-center">
                            <p className="text-[11px] text-primary">ค่าเฉลี่ย</p>
                            <p className="text-lg font-bold font-mono text-primary">
                              {numberSummary.avg.toFixed(2)}
                            </p>
                          </div>
                          <div className="rounded-xl border border-border bg-muted/30 p-3 text-center">
                            <p className="text-[11px] text-muted-foreground">สูงสุด</p>
                            <p className="text-lg font-bold font-mono">{numberSummary.max}</p>
                          </div>
                        </div>
                      )}

                      {/* Open Text / Date / Time / etc. */}
                      {!dist && !numberSummary && (
                        texts.length > 0 ? (
                          <div className="space-y-1.5 max-h-60 overflow-y-auto overscroll-contain pr-1">
                            {texts.map((t, i) => (
                              <div
                                key={i}
                                className="text-sm text-foreground bg-muted/30 border border-border/70 rounded-xl px-3.5 py-2 whitespace-pre-wrap"
                              >
                                {t}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-sm text-muted-foreground">ยังไม่มีผู้ตอบข้อนี้</p>
                        )
                      )}
                    </div>
                  )
                )
              )}
            </div>
          )}

          {/* VIEW 2: Individual Responses (D:\01-web ResponsesView Card Layout) */}
          {viewTab === 'responses' && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-border/80 bg-card p-4 shadow-xs space-y-3">
                <div className="flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
                  <div className="relative flex-1 max-w-md">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                    <Input
                      type="text"
                      placeholder="ค้นหา ชื่อ, รหัสผู้เข้าร่วม, สังกัด, คำตอบ..."
                      value={searchText}
                      onChange={(e) => {
                        setSearchText(e.target.value);
                        setPage(1);
                      }}
                      className="pl-9 pr-8 h-9 rounded-xl text-sm"
                    />
                    {searchText && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchText('');
                          setPage(1);
                        }}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                        title="ล้างคำค้นหา"
                      >
                        <X className="size-4" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-3 text-xs">
                    <button
                      type="button"
                      onClick={toggleSelectAll}
                      className="inline-flex items-center gap-1.5 font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      {selectedIds.length === filteredResponses.length &&
                      filteredResponses.length > 0 ? (
                        <CheckSquare className="size-4 text-primary" />
                      ) : (
                        <Square className="size-4 text-muted-foreground/60" />
                      )}
                      <span>
                        {selectedIds.length === filteredResponses.length &&
                        filteredResponses.length > 0
                          ? 'ยกเลิกเลือกทั้งหมด'
                          : `เลือกทั้งหมด (${filteredResponses.length})`}
                      </span>
                    </button>
                    {selectedIds.length > 0 && (
                      <span className="rounded-full bg-primary/10 px-2.5 py-0.5 font-semibold text-primary">
                        เลือกแล้ว {selectedIds.length} รายการ
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between px-1 text-xs text-muted-foreground">
                <span>
                  พบ <strong className="text-foreground">{filteredResponses.length}</strong> จากทั้งหมด{' '}
                  {responses.length} รายการ (หน้า {safePage}/{totalPages})
                </span>
                <span>กด &ldquo;ให้ทำใหม่&rdquo; เพื่อลบคำตอบรายบุคคลให้ผู้เข้าร่วมส่งอีกครั้ง</span>
              </div>

              {loading ? (
                <div className="rounded-2xl border border-border bg-card flex items-center justify-center py-14">
                  <RefreshCw className="h-6 w-6 animate-spin text-muted-foreground" />
                </div>
              ) : pagedResponses.length === 0 ? (
                <div className="rounded-2xl border border-border bg-card p-12 text-center">
                  <Users className="mx-auto size-10 text-muted-foreground/40 mb-3" />
                  <h4 className="font-semibold text-foreground">ไม่พบรายการคำตอบ</h4>
                  <p className="mt-1 text-xs text-muted-foreground">
                    ลองปรับคำค้นหาหรือตรวจสอบกิจกรรมอื่น
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {pagedResponses.map((r) => {
                    const p = profiles[r.userId];
                    const isSelected = selectedIds.includes(r.id);
                    const isExpanded = expandedIds.has(r.id);
                    const activeSubTab = detailTabs[r.id] || 'answers';
                    const busy = deletingId === r.id;

                    // คำนวณคะแนนเฉลี่ย Likert ของคำตอบรายนี้ (ถ้ามี)
                    const likertVals = questions
                      .filter((q) => normalizeQuestionType(q.type) === 'likert')
                      .map((q) => Number(r.answers[q.id]))
                      .filter((n) => !Number.isNaN(n) && n > 0);
                    const avgPerson =
                      likertVals.length > 0
                        ? likertVals.reduce((s, n) => s + n, 0) / likertVals.length
                        : null;

                    return (
                      <div
                        key={r.id}
                        className={cn(
                          'rounded-2xl border bg-card transition-all shadow-xs',
                          isSelected
                            ? 'border-primary/50 ring-1 ring-primary/20'
                            : 'border-border/80 hover:border-border'
                        )}
                      >
                        <div className="p-4 sm:p-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div className="flex items-start gap-3 min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() => toggleSelect(r.id)}
                              className="mt-0.5 shrink-0 text-muted-foreground hover:text-foreground cursor-pointer"
                              aria-label={`เลือกรายการ ${displayName(p) || r.id}`}
                            >
                              {isSelected ? (
                                <CheckSquare className="size-5 text-primary" />
                              ) : (
                                <Square className="size-5 opacity-50 hover:opacity-100" />
                              )}
                            </button>

                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <h4 className="font-bold text-foreground text-sm sm:text-base truncate">
                                  {displayName(p) || 'ไม่พบข้อมูลชื่อผู้ใช้'}
                                </h4>
                                {p?.studentId && (
                                  <span className="rounded-md border border-border bg-muted/50 px-2 py-0.5 text-xs font-mono font-medium">
                                    {p.studentId}
                                  </span>
                                )}
                                {avgPerson !== null && (
                                  <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                                    <Star className="size-3 fill-amber-500 text-amber-500" />
                                    เฉลี่ย {avgPerson.toFixed(1)}
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-muted-foreground flex flex-wrap items-center gap-1.5">
                                <span>{p?.department || 'ไม่ระบุสังกัด'}</span>
                                <span>·</span>
                                <span>{r.timestamp.toLocaleString('th-TH')}</span>
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 text-xs gap-1 rounded-xl"
                              onClick={() => toggleExpand(r.id)}
                            >
                              <span>{isExpanded ? 'ย่อ' : 'ดูรายละเอียด'}</span>
                              <ChevronDown
                                className={cn(
                                  'size-3.5 transition-transform duration-200',
                                  isExpanded && 'rotate-180'
                                )}
                              />
                            </Button>
                            {canMutateSurvey && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={busy || bulkBusy}
                                onClick={() => resetOneResponse(r)}
                                className="h-8 text-xs gap-1 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 rounded-xl"
                                title="ลบคำตอบนี้แล้วให้ผู้ใช้ทำใหม่"
                              >
                                <RotateCcw className={cn('size-3.5', busy && 'animate-spin')} />
                                <span className="hidden sm:inline">ให้ทำใหม่</span>
                              </Button>
                            )}
                          </div>
                        </div>

                        {/* Expanded Panel (D:\01-web Sub-Tabs + Styled Table) */}
                        {isExpanded && (
                          <div className="border-t border-border/70 bg-muted/20 p-4 sm:p-5 rounded-b-2xl space-y-4 animate-in fade-in-0 duration-150">
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2">
                              <div className="flex gap-4 text-xs font-semibold">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDetailTabs((prev) => ({ ...prev, [r.id]: 'answers' }))
                                  }
                                  className={cn(
                                    'flex items-center gap-1.5 pb-1 border-b-2 transition-colors cursor-pointer',
                                    activeSubTab === 'answers'
                                      ? 'border-primary text-primary'
                                      : 'border-transparent text-muted-foreground hover:text-foreground'
                                  )}
                                >
                                  <FileText className="size-3.5" />
                                  คำตอบแบบประเมิน ({questions.length} ข้อ)
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDetailTabs((prev) => ({ ...prev, [r.id]: 'profile' }))
                                  }
                                  className={cn(
                                    'flex items-center gap-1.5 pb-1 border-b-2 transition-colors cursor-pointer',
                                    activeSubTab === 'profile'
                                      ? 'border-primary text-primary'
                                      : 'border-transparent text-muted-foreground hover:text-foreground'
                                  )}
                                >
                                  <User className="size-3.5" />
                                  ข้อมูลผู้ตอบ
                                </button>
                              </div>
                              {canMutateSurvey && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={busy || bulkBusy}
                                  onClick={() => resetOneResponse(r)}
                                  className="h-7 text-xs gap-1.5 border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                >
                                  <Trash2 className="size-3" />
                                  ลบคำตอบนี้ / ให้ทำใหม่
                                </Button>
                              )}
                            </div>

                            {activeSubTab === 'answers' && (
                              <div className="space-y-2.5">
                                {r.meta?.externalSync && (
                                  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-indigo-500/25 bg-indigo-500/[0.05] px-3 py-2 text-xs">
                                    <Badge variant="outline" className="border-indigo-500/40 text-indigo-700 dark:text-indigo-300">
                                      {EXTERNAL_PROVIDER_LABELS[(r.meta.externalProvider as ExternalFormProvider) || 'custom']}
                                    </Badge>
                                    <span className="font-semibold text-foreground">
                                      {r.meta.externalSync.status === 'synced'
                                        ? 'ส่งคำตอบเข้าฟอร์มภายนอกอัตโนมัติแล้ว'
                                        : r.meta.externalSync.status === 'confirmed'
                                          ? 'ยืนยันการทำแบบประเมินภายนอกแล้ว'
                                          : r.meta.externalSync.status === 'prefill_ready'
                                            ? 'เปิดลิงก์เติมคำตอบล่วงหน้า (Pre-fill)'
                                            : 'รอยืนยันส่งต่อด้วยตนเอง'}
                                    </span>
                                    {r.meta.completionCodeVerified && (
                                      <Badge className="bg-emerald-600 text-[10px] text-white">ยืนยันรหัสผ่านแล้ว</Badge>
                                    )}
                                    {r.meta.sheetVerified && (
                                      <Badge className="bg-emerald-600 text-[10px] text-white">ยืนยันจากชีต 2-Way ✓</Badge>
                                    )}
                                    {r.meta.externalProofVerification && (
                                      <Badge
                                        className={cn(
                                          'text-[10px] gap-1',
                                          r.meta.externalProofVerification.verdict === 'verified'
                                            ? 'bg-emerald-600 text-white'
                                            : r.meta.externalProofVerification.verdict === 'suspicious'
                                              ? 'bg-rose-600 text-white'
                                              : 'bg-amber-500 text-white'
                                        )}
                                      >
                                        {r.meta.externalProofVerification.verdict === 'verified' ? (
                                          <ShieldCheck className="size-3" />
                                        ) : (
                                          <AlertTriangle className="size-3" />
                                        )}
                                        {r.meta.externalProofVerification.verdict === 'verified'
                                          ? 'AI ตรวจหลักฐานผ่าน'
                                          : r.meta.externalProofVerification.verdict === 'suspicious'
                                            ? 'AI เตือนต้องตรวจหลักฐาน'
                                            : 'รอตรวจหลักฐาน'}
                                      </Badge>
                                    )}
                                    {r.meta.externalProofVerification?.reason && (
                                      <p className="w-full text-[11px] text-muted-foreground">
                                        ผลตรวจหลักฐาน: {r.meta.externalProofVerification.reason}
                                        {r.meta.externalProofVerification.detectedText
                                          ? ` (“${r.meta.externalProofVerification.detectedText}”)`
                                          : ''}
                                      </p>
                                    )}
                                    {typeof r.meta.externalProofPath === 'string' && r.meta.externalProofPath && (
                                      <div className="w-full pt-1 space-y-1.5">
                                        <p className="text-[11px] font-semibold text-muted-foreground">ภาพหลักฐานการส่งฟอร์มภายนอก:</p>
                                        <SurveyFileLinks files={[r.meta.externalProofPath]} />
                                        {canMutateSurvey && (
                                          <div className="flex flex-wrap gap-1.5 pt-1">
                                            <Button
                                              type="button"
                                              size="sm"
                                              variant="outline"
                                              disabled={proofBusyId === r.id}
                                              onClick={() => void handleVerifyProof(r.id, 'ai')}
                                              className="h-7 rounded-lg text-[11px] gap-1"
                                            >
                                              {proofBusyId === r.id ? <Loader2 className="size-3 animate-spin" /> : <Sparkles className="size-3 text-indigo-500" />}
                                              ให้ AI ตรวจภาพใหม่
                                            </Button>
                                            <Button
                                              type="button"
                                              size="sm"
                                              variant="outline"
                                              disabled={proofBusyId === r.id}
                                              onClick={() => void handleVerifyProof(r.id, 'approve')}
                                              className="h-7 rounded-lg text-[11px] text-emerald-700 border-emerald-500/40"
                                            >
                                              อนุมัติผ่าน
                                            </Button>
                                            <Button
                                              type="button"
                                              size="sm"
                                              variant="outline"
                                              disabled={proofBusyId === r.id}
                                              onClick={() => void handleVerifyProof(r.id, 'flag')}
                                              className="h-7 rounded-lg text-[11px] text-rose-700 border-rose-500/40"
                                            >
                                              ติดธงตรวจสอบ
                                            </Button>
                                          </div>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                )}
                                {questions.length > 0 && (
                                  <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-xs">
                                    <table className="w-full text-left text-xs">
                                      <thead className="bg-muted/50 border-b border-border text-[11px] font-semibold text-muted-foreground">
                                        <tr>
                                          <th className="p-3 w-1/2">ข้อคำถาม</th>
                                          <th className="p-3">คำตอบ</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-border/60">
                                        {questions.map((q, qi) => {
                                          const formatted = formatAnswerForDisplay(
                                            q,
                                            r.answers[q.id],
                                            r.otherAnswers?.[q.id]
                                          );
                                          return (
                                            <tr key={q.id} className="hover:bg-muted/20">
                                              <td className="p-3 font-medium text-foreground align-top">
                                                {qi + 1}. {q.question}
                                              </td>
                                              <td className="p-3 text-foreground align-top whitespace-pre-wrap">
                                                {normalizeQuestionType(q.type) === 'file_upload' && r.answers[q.id] ? (
                                                  <SurveyFileLinks
                                                    files={(Array.isArray(r.answers[q.id]) ? (r.answers[q.id] as string[]) : [String(r.answers[q.id])]).map(String)}
                                                  />
                                                ) : formatted ? (
                                                  <span className="font-semibold">{formatted}</span>
                                                ) : (
                                                  <span className="text-muted-foreground italic">
                                                    — ไม่ได้ตอบ —
                                                  </span>
                                                )}
                                              </td>
                                            </tr>
                                          );
                                        })}
                                      </tbody>
                                    </table>
                                  </div>
                                )}
                              </div>
                            )}

                            {activeSubTab === 'profile' && (
                              <div className="rounded-xl border border-border bg-card p-4 grid gap-3 sm:grid-cols-2 text-xs">
                                <div>
                                  <p className="text-muted-foreground">ชื่อ-นามสกุล</p>
                                  <p className="font-semibold text-foreground">
                                    {displayName(p) || '—'}
                                  </p>
                                </div>
                                <div>
                                  <p className="text-muted-foreground">รหัสผู้เข้าร่วม</p>
                                  <p className="font-mono font-semibold text-foreground">
                                    {p?.studentId || '—'}
                                  </p>
                                </div>
                                <div>
                                  <p className="text-muted-foreground">อีเมล</p>
                                  <p className="font-medium text-foreground break-all">
                                    {p?.email || '—'}
                                  </p>
                                </div>
                                <div>
                                  <p className="text-muted-foreground">สังกัด</p>
                                  <p className="font-medium text-foreground">
                                    {p?.department || '—'}
                                  </p>
                                </div>
                                <div>
                                  <p className="text-muted-foreground">Response ID</p>
                                  <p className="font-mono text-muted-foreground break-all">{r.id}</p>
                                </div>
                                <div>
                                  <p className="text-muted-foreground">เวลาที่ส่ง</p>
                                  <p className="font-medium text-foreground">
                                    {r.timestamp.toLocaleString('th-TH')}
                                  </p>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Pagination Footer */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between pt-3 border-t border-border">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="h-8 text-xs rounded-lg"
                  >
                    ก่อนหน้า
                  </Button>
                  <span className="text-xs text-muted-foreground">
                    หน้า {safePage} จากทั้งหมด {totalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="h-8 text-xs rounded-lg"
                  >
                    ถัดไป
                  </Button>
                </div>
              )}
            </div>
          )}

          {/* VIEW 3: Window Extension & Individual Access */}
          {viewTab === 'access' && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5 shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="font-bold text-foreground flex items-center gap-2">
                      <Clock className="size-4 text-primary" />
                      ขยายเวลาทำแบบประเมินทั้งกิจกรรม
                    </h3>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {surveyWindowStatus.forceOpenUntil
                        ? `เปิดพิเศษถึง ${surveyWindowStatus.forceOpenUntil.toLocaleString('th-TH')}`
                        : 'ใช้เมื่อต้องการเปิดรับคำตอบเพิ่มหลังหมดเวลา'}
                    </p>
                  </div>
                  {canMutateSurvey && (
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="text-xs text-muted-foreground flex items-center gap-1.5">
                        จำนวน
                        <input
                          type="number"
                          min={1}
                          max={336}
                          value={extendHours}
                          onChange={(e) =>
                            setExtendHours(Math.max(1, Math.min(336, Number(e.target.value) || 24)))
                          }
                          className="w-16 px-2 py-1.5 rounded-lg border border-input bg-background text-sm text-center font-mono"
                          title="จำนวนชั่วโมง"
                        />
                        ชม.
                      </label>
                      <Button
                        type="button"
                        size="sm"
                        disabled={!selectedActivity || bulkBusy}
                        onClick={extendSurveyWindow}
                        className="gap-1.5 rounded-xl"
                      >
                        <Clock className="h-4 w-4" />
                        ขยายทั้งกิจกรรม
                      </Button>
                    </div>
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 sm:p-5 space-y-4">
                <div>
                  <h3 className="font-bold text-foreground">เปิดแบบประเมินให้รายบุคคล</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    อนุญาตเฉพาะรายบุคคลตามจำนวนชั่วโมงที่ตั้งไว้ด้านบน ({extendHours} ชม.) โดยไม่กระทบผู้อื่น
                  </p>
                </div>

                {canMutateSurvey && (
                  <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
                    <Input
                      type="text"
                      placeholder="รหัสผู้เข้าร่วม เช่น 6710210317"
                      value={manualStudentId}
                      onChange={(e) => setManualStudentId(e.target.value)}
                      className="flex-1 rounded-xl font-mono bg-background"
                    />
                    <Button
                      type="button"
                      size="sm"
                      disabled={!manualStudentId.trim() || bulkBusy || grantBusyId === 'manual'}
                      onClick={grantByStudentId}
                      className="h-10 gap-1.5 rounded-xl"
                    >
                      <Users className="h-4 w-4" />
                      เปิดสิทธิ์ตามรหัส
                    </Button>
                  </div>
                )}

                {!loading && pendingUsers.length > 0 ? (
                  <div className="space-y-2 max-h-80 overflow-y-auto overscroll-contain pr-1">
                    <p className="text-xs font-semibold text-muted-foreground">
                      ลงทะเบียนแล้วแต่ยังไม่ทำแบบประเมิน ({pendingUsers.length} คน)
                    </p>
                    {pendingUsers.slice(0, 60).map((u) => {
                      const who =
                        `${u.firstName || ''} ${u.lastName || ''}`.trim() ||
                        u.studentId ||
                        u.email ||
                        u.userId;
                      const busy = grantBusyId === u.userId;
                      const alreadyGranted = Boolean(
                        (selectedActivity.surveyConfig as SurveyConfigExtended | undefined)
                          ?.userForceOpenUntil?.[u.userId]
                      );
                      return (
                        <div
                          key={u.userId}
                          className="flex items-center justify-between gap-2 rounded-xl bg-card border border-border/80 px-3.5 py-2.5"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-foreground truncate">{who}</p>
                            <p className="text-xs text-muted-foreground font-mono">
                              {u.studentId || '-'}
                              {alreadyGranted ? ' · มีสิทธิ์พิเศษแล้ว' : ''}
                            </p>
                          </div>
                          {canMutateSurvey && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busy || bulkBusy}
                              onClick={() => grantUserSurveyAccess(u.userId, who)}
                              className="h-8 shrink-0 gap-1 rounded-lg"
                            >
                              <Clock className={cn('h-3.5 w-3.5', busy && 'animate-spin')} />
                              เปิดสิทธิ์
                            </Button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    ผู้ลงทะเบียนทุกคนทำแบบประเมินครบแล้ว หรือยังไม่มีข้อมูลการเช็คอิน
                  </p>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};

/* ---------- Tactile Stat Card (D:\01-web style) ---------- */
const StatCard: React.FC<{
  label: string;
  value: string;
  icon: React.ReactNode;
  iconBg: string;
  sublabel?: string;
  extra?: React.ReactNode;
}> = ({ label, value, icon, iconBg, sublabel, extra }) => (
  <div className="min-w-0 rounded-2xl border border-border/80 bg-card p-4 sm:p-5 shadow-[0_4px_0_rgba(15,23,42,0.05)] dark:shadow-[0_4px_0_rgba(0,0,0,0.3)]">
    <div className="flex items-start justify-between gap-2 min-w-0">
      <div className="min-w-0 flex-1">
        <p className="text-xs text-muted-foreground font-medium truncate">{label}</p>
        <p className="mt-1 text-xl sm:text-2xl lg:text-3xl font-bold text-foreground tabular-nums truncate">
          {value}
        </p>
        {sublabel && <p className="mt-0.5 text-[11px] text-muted-foreground truncate">{sublabel}</p>}
      </div>
      <div className={cn('h-10 w-10 shrink-0 rounded-xl flex items-center justify-center', iconBg)}>
        {icon}
      </div>
    </div>
    {extra}
  </div>
);

export default SurveyResultsPanel;
