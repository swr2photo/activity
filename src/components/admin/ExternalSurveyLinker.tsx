'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  Globe,
  ImagePlus,
  Link2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { CustomSelect } from '@/components/ui/custom-select';
import { cn } from '@/lib/utils';
import { adminFetchJson } from '@/lib/adminApiClient';
import { enqueueSnackbar } from '@/lib/toast';
import {
  EXTERNAL_PROFILE_LABELS,
  EXTERNAL_PROVIDER_LABELS,
  buildDryRunPreview,
  detectExternalFormProvider,
  heuristicMatchExternalFields,
  normalizeExternalFormUrls,
  type ExternalDryRunPreview,
  type ExternalFieldMapping,
  type ExternalFormConfig,
  type ExternalFormField,
  type ExternalProfileSource,
  type SchemaDriftReport,
} from '@/lib/externalSurveyCore';
import {
  SURVEY_INPUT_LABELS,
  type SurveyQuestion,
  type SurveySection,
} from '@/lib/surveyModel';

interface AnalyzeResponse {
  provider: ExternalFormConfig['provider'];
  formUrl: string;
  submitUrl?: string;
  embedUrl?: string;
  detectedTitle?: string;
  detectedDescription?: string;
  requiresSignIn: boolean;
  isClosed?: boolean;
  sheetRowCount?: number;
  fields: ExternalFormField[];
  suggestedSections: SurveySection[];
  suggestedQuestions: SurveyQuestion[];
  importMappings: ExternalFieldMapping[];
  matchMappings: ExternalFieldMapping[];
  aiEngine: 'psu_blue' | 'gemini' | 'openai' | 'builtin';
  aiModel?: string;
  warnings: string[];
  readiness?: AiReadiness;
}

interface AiReadiness {
  hasPsuBlue: boolean;
  hasGemini: boolean;
  hasOpenAI: boolean;
  defaultEngine: 'psu_blue' | 'gemini' | 'openai' | 'builtin';
  psuBlueTextModel: string;
  psuBlueVisionModel: string;
  psuBlueModels?: Array<{ id: string; label: string; supportsVision: boolean; note: string }>;
  geminiModel: string;
  openaiModel: string;
  serviceAccountEmail?: string | null;
}

interface PendingImage {
  name: string;
  mimeType: string;
  base64: string;
  previewUrl: string;
}

interface Props {
  value?: ExternalFormConfig;
  existingQuestions: SurveyQuestion[];
  onChange: (next: ExternalFormConfig | undefined) => void;
  onImportQuestions: (payload: {
    title?: string;
    description?: string;
    sections: SurveySection[];
    questions: SurveyQuestion[];
    externalForm: ExternalFormConfig;
  }) => void;
}

const AI_ENGINE_LABELS: Record<'psu_blue' | 'gemini' | 'openai' | 'builtin', string> = {
  psu_blue: 'PSU dotBlue AI',
  gemini: 'Gemini AI',
  openai: 'OpenAI',
  builtin: 'ตัววิเคราะห์ในตัว (ไม่ต้องใช้ Key)',
};

const PROFILE_OPTIONS = (Object.keys(EXTERNAL_PROFILE_LABELS) as ExternalProfileSource[]).map((k) => ({
  value: k,
  label: EXTERNAL_PROFILE_LABELS[k],
}));

function fileToBase64(file: File): Promise<{ mimeType: string; base64: string; previewUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('อ่านไฟล์ภาพไม่สำเร็จ'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const comma = dataUrl.indexOf(',');
      if (comma === -1) return reject(new Error('รูปแบบภาพไม่ถูกต้อง'));
      resolve({
        mimeType: file.type || 'image/png',
        base64: dataUrl.slice(comma + 1),
        previewUrl: dataUrl,
      });
    };
    reader.readAsDataURL(file);
  });
}

export default function ExternalSurveyLinker({
  value,
  existingQuestions,
  onChange,
  onImportQuestions,
}: Props) {
  const enabled = Boolean(value?.enabled);
  const [expanded, setExpanded] = useState(enabled);
  const [rawTextOpen, setRawTextOpen] = useState(false);
  const [rawText, setRawText] = useState('');
  const [images, setImages] = useState<PendingImage[]>([]);
  const [preferredAi, setPreferredAi] = useState<'auto' | 'psu_blue' | 'gemini' | 'openai' | 'builtin'>('auto');
  const [preferredModel, setPreferredModel] = useState<string>('');
  const [readiness, setReadiness] = useState<AiReadiness | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [lastAnalysis, setLastAnalysis] = useState<AnalyzeResponse | null>(null);
  const [showMappingTable, setShowMappingTable] = useState(false);
  const [checkingDrift, setCheckingDrift] = useState(false);
  const [driftState, setDriftState] = useState<{
    checkedAt: string;
    reachable: boolean;
    drift: SchemaDriftReport | null;
    liveFields: ExternalFormField[];
    warnings: string[];
  } | null>(null);
  const [dryRun, setDryRun] = useState<ExternalDryRunPreview | null>(null);
  const [testingSheet, setTestingSheet] = useState(false);
  const [sheetTestMsg, setSheetTestMsg] = useState('');
  const [copiedSa, setCopiedSa] = useState(false);
  const [advancedToolsOpen, setAdvancedToolsOpen] = useState(false);

  useEffect(() => {
    if (!expanded || readiness) return;
    let cancelled = false;
    adminFetchJson<AiReadiness>('/api/admin/surveys/analyze-external')
      .then((r) => {
        if (!cancelled) setReadiness(r);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [expanded, readiness]);

  const current: ExternalFormConfig = value ?? {
    enabled: false,
    provider: 'google_forms',
    mode: 'mirror',
    formUrl: '',
    delivery: 'auto_relay',
    allowEmbed: true,
    requireProofScreenshot: false,
    fields: [],
    mappings: [],
  };

  const patch = (nextPatch: Partial<ExternalFormConfig>) => {
    onChange({ ...current, ...nextPatch });
  };

  const handleToggleEnabled = (checked: boolean) => {
    setExpanded(checked);
    onChange({ ...current, enabled: checked });
  };

  const handleUrlChange = (raw: string) => {
    const trimmed = raw.trim();
    const norm = trimmed ? normalizeExternalFormUrls(trimmed) : null;
    patch({
      formUrl: raw,
      provider: norm ? norm.provider : detectExternalFormProvider(trimmed),
      submitUrl: norm?.submitUrl,
      embedUrl: norm?.embedUrl,
    });
  };

  const handleAddImages = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const room = Math.max(0, 4 - images.length);
    if (room === 0) {
      enqueueSnackbar('แนบภาพหน้าจอได้สูงสุด 4 ภาพต่อครั้ง', { variant: 'warning' });
      return;
    }
    const added: PendingImage[] = [];
    for (const f of Array.from(fileList).slice(0, room)) {
      if (!/^image\/(jpeg|png|webp|gif)$/i.test(f.type)) {
        enqueueSnackbar(`ข้ามไฟล์ ${f.name} (รองรับเฉพาะ JPG/PNG/WebP)`, { variant: 'warning' });
        continue;
      }
      if (f.size > 3 * 1024 * 1024) {
        enqueueSnackbar(`ไฟล์ ${f.name} ใหญ่เกิน 3 MB`, { variant: 'warning' });
        continue;
      }
      try {
        const res = await fileToBase64(f);
        added.push({ name: f.name, ...res });
      } catch {
        enqueueSnackbar(`อ่านไฟล์ ${f.name} ไม่สำเร็จ`, { variant: 'error' });
      }
    }
    if (added.length > 0) setImages((prev) => [...prev, ...added]);
  };

  const runAnalyze = async (opts?: { fromSheetOnly?: boolean }) => {
    const formUrlClean = current.formUrl.trim();
    const sheetUrlClean = current.responseSheetUrl?.trim() || '';
    if (opts?.fromSheetOnly && !sheetUrlClean) {
      enqueueSnackbar('กรุณาวางลิงก์ Google Sheet เก็บคำตอบก่อนดึงคำถาม', { variant: 'warning' });
      return;
    }
    if (!opts?.fromSheetOnly && !formUrlClean && !sheetUrlClean && !rawText.trim() && images.length === 0) {
      enqueueSnackbar('กรุณาวางลิงก์แบบประเมิน ลิงก์ชีตคำตอบ วางข้อความคำถาม หรือแนบภาพหน้าจอก่อนวิเคราะห์', {
        variant: 'warning',
      });
      return;
    }
    setAnalyzing(true);
    try {
      const res = await adminFetchJson<AnalyzeResponse>('/api/admin/surveys/analyze-external', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: opts?.fromSheetOnly ? undefined : formUrlClean || undefined,
          responseSheetUrl: sheetUrlClean || undefined,
          rawText: opts?.fromSheetOnly ? undefined : rawText.trim() || undefined,
          images: opts?.fromSheetOnly
            ? []
            : images.map((img) => ({ mimeType: img.mimeType, base64: img.base64 })),
          existingQuestions,
          preferredAi,
          preferredModel: preferredModel || undefined,
        }),
      });
      setLastAnalysis(res);
      if (res.readiness) setReadiness(res.readiness);

      const recommendedDelivery =
        res.provider === 'google_forms' && !res.requiresSignIn ? 'auto_relay' : 'prefill_redirect';

      const updatedExt: ExternalFormConfig = {
        ...current,
        enabled: true,
        provider: res.provider,
        formUrl: res.formUrl || formUrlClean,
        submitUrl: res.submitUrl ?? current.submitUrl,
        embedUrl: res.embedUrl ?? current.embedUrl,
        detectedTitle: res.detectedTitle || current.detectedTitle,
        requiresSignIn: res.requiresSignIn,
        delivery: current.delivery || recommendedDelivery,
        fields: res.fields,
        mappings: existingQuestions.length > 0 ? res.matchMappings : res.importMappings,
        analyzedAt: new Date().toISOString(),
        analyzedBy: res.aiEngine,
        analyzedModel: res.aiModel,
      };
      onChange(updatedExt);
      setShowMappingTable(res.fields.length > 0);

      if (res.fields.length > 0) {
        const srcText =
          res.sheetRowCount != null
            ? `จากชีตคำตอบ (${res.sheetRowCount} แถว)`
            : `จาก ${EXTERNAL_PROVIDER_LABELS[res.provider]}`;
        enqueueSnackbar(
          `วิเคราะห์พบ ${res.fields.length} คำถาม${srcText} (${AI_ENGINE_LABELS[res.aiEngine]}${res.aiModel ? ` · ${res.aiModel}` : ''})`,
          { variant: 'success' }
        );
      } else if (res.isClosed) {
        enqueueSnackbar(
          'แบบฟอร์มนี้ปิดรับคำตอบแล้ว — สามารถวางลิงก์ Google Sheet เก็บคำตอบด้านล่างเพื่อดึงคำถามและนำเข้าคำตอบย้อนหลังได้เลย',
          { variant: 'warning' }
        );
      } else {
        enqueueSnackbar(
          'ดึงคำถามจากลิงก์ไม่พบโดยตรง (อาจติดสิทธิ์ล็อกอินหรือฟอร์มปิดแล้ว) — ลองวางลิงก์ชีตคำตอบ วางข้อความคำถาม หรือแนบภาพหน้าจอแล้วกดวิเคราะห์อีกครั้ง',
          { variant: 'warning' }
        );
        setRawTextOpen(true);
      }
    } catch (err) {
      enqueueSnackbar(err instanceof Error ? err.message : 'วิเคราะห์ฟอร์มภายนอกไม่สำเร็จ', {
        variant: 'error',
      });
    } finally {
      setAnalyzing(false);
    }
  };

  const handleAnalyze = () => runAnalyze();
  const handleAnalyzeFromSheet = () => runAnalyze({ fromSheetOnly: true });

  const handleImportAllToBuilder = () => {
    if (!lastAnalysis || lastAnalysis.suggestedQuestions.length === 0) return;
    const nextExt: ExternalFormConfig = {
      ...current,
      enabled: true,
      mode: 'mirror',
      provider: lastAnalysis.provider,
      formUrl: lastAnalysis.formUrl || current.formUrl,
      submitUrl: lastAnalysis.submitUrl,
      embedUrl: lastAnalysis.embedUrl,
      detectedTitle: lastAnalysis.detectedTitle,
      requiresSignIn: lastAnalysis.requiresSignIn,
      delivery:
        lastAnalysis.provider === 'google_forms' && !lastAnalysis.requiresSignIn
          ? 'auto_relay'
          : 'prefill_redirect',
      fields: lastAnalysis.fields,
      mappings: lastAnalysis.importMappings,
      analyzedAt: new Date().toISOString(),
      analyzedBy: lastAnalysis.aiEngine,
      analyzedModel: lastAnalysis.aiModel,
    };
    onImportQuestions({
      title: lastAnalysis.detectedTitle,
      description: lastAnalysis.detectedDescription,
      sections: lastAnalysis.suggestedSections,
      questions: lastAnalysis.suggestedQuestions,
      externalForm: nextExt,
    });
    setShowMappingTable(true);
    enqueueSnackbar(
      `นำเข้า ${lastAnalysis.suggestedQuestions.length} คำถามและผูกฟิลด์กับฟอร์มภายนอกครบแล้ว`,
      { variant: 'success' }
    );
  };

  const handleApplyAiMatch = () => {
    if (!lastAnalysis || lastAnalysis.matchMappings.length === 0) return;
    patch({
      enabled: true,
      mappings: lastAnalysis.matchMappings,
      fields: lastAnalysis.fields,
    });
    setShowMappingTable(true);
    const matchedCount = lastAnalysis.matchMappings.filter((m) => m.source !== 'skip').length;
    enqueueSnackbar(`จับคู่สำเร็จ ${matchedCount} / ${lastAnalysis.matchMappings.length} ฟิลด์`, {
      variant: 'success',
    });
  };

  const updateMapping = (externalFieldId: string, nextPatch: Partial<ExternalFieldMapping>) => {
    const list = (current.mappings || []).map((m) =>
      m.externalFieldId === externalFieldId ? { ...m, ...nextPatch } : m
    );
    patch({ mappings: list });
  };

  const handleCheckDrift = async () => {
    if (!current.formUrl.trim()) {
      enqueueSnackbar('กรุณาระบุลิงก์แบบประเมินก่อนตรวจเทียบ', { variant: 'warning' });
      return;
    }
    setCheckingDrift(true);
    try {
      const res = await adminFetchJson<{
        checkedAt: string;
        reachable: boolean;
        drift: SchemaDriftReport | null;
        liveFields: ExternalFormField[];
        warnings: string[];
      }>('/api/admin/surveys/check-drift', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: current.formUrl.trim(),
          savedFields: current.fields || [],
          savedMappings: current.mappings || [],
        }),
      });
      setDriftState(res);
      if (!res.reachable) {
        enqueueSnackbar('ดึงคำถามจากลิงก์นี้โดยตรงไม่ได้ (อาจติดสิทธิ์ล็อกอิน)', { variant: 'warning' });
      } else if (res.drift?.hasDrift) {
        enqueueSnackbar('พบการเปลี่ยนแปลงในฟอร์มปลายทาง กรุณาตรวจสอบรายการด้านล่าง', { variant: 'warning' });
      } else {
        enqueueSnackbar('โครงสร้างฟอร์มปลายทางตรงกับที่ตั้งค่าไว้ 100%', { variant: 'success' });
      }
    } catch (err) {
      enqueueSnackbar(err instanceof Error ? err.message : 'ตรวจเทียบฟอร์มไม่สำเร็จ', { variant: 'error' });
    } finally {
      setCheckingDrift(false);
    }
  };

  const handleApplyLiveFields = () => {
    if (!driftState?.liveFields?.length) return;
    const rematched = heuristicMatchExternalFields(driftState.liveFields, existingQuestions);
    patch({ fields: driftState.liveFields, mappings: rematched, analyzedAt: new Date().toISOString() });
    setDriftState(null);
    setShowMappingTable(true);
    enqueueSnackbar(`อัปเดตฟิลด์ตามฟอร์มล่าสุด (${driftState.liveFields.length} ฟิลด์) เรียบร้อย`, { variant: 'success' });
  };

  const handleRunDryRun = () => {
    const preview = buildDryRunPreview(current, existingQuestions);
    setDryRun(preview);
  };

  const handleTestResponseSheet = async () => {
    const url = current.responseSheetUrl?.trim() || '';
    if (!url) {
      enqueueSnackbar('กรุณาวางลิงก์ Google Sheet เก็บคำตอบก่อนทดสอบ', { variant: 'warning' });
      return;
    }
    setTestingSheet(true);
    setSheetTestMsg('');
    try {
      const res = await adminFetchJson<{
        sheetTitle: string;
        rowCount: number;
        questionColumnsCount?: number;
        uniqueStudentIds: number;
        uniqueEmails: number;
        serviceAccountEmail?: string;
      }>('/api/admin/surveys/verify-sheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sheetUrl: url }),
      });
      if (res.serviceAccountEmail && readiness && !readiness.serviceAccountEmail) {
        setReadiness({ ...readiness, serviceAccountEmail: res.serviceAccountEmail });
      }
      const qPart = res.questionColumnsCount != null ? ` · คอลัมน์คำถาม ${res.questionColumnsCount} ข้อ` : '';
      const msg = `เชื่อมต่อชีต "${res.sheetTitle}" สำเร็จ (พบคำตอบ ${res.rowCount} แถว${qPart} · รหัส นศ. ${res.uniqueStudentIds} คน)`;
      setSheetTestMsg(msg);
      enqueueSnackbar(msg, { variant: 'success' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'อ่าน Google Sheet ไม่สำเร็จ';
      setSheetTestMsg(msg);
      enqueueSnackbar(msg, { variant: 'error' });
    } finally {
      setTestingSheet(false);
    }
  };

  const mappings = current.mappings || [];
  const fields = current.fields || [];
  const matchedSummaryCount = mappings.filter((m) => m.source !== 'skip').length;

  return (
    <div
      className={cn(
        'w-full min-w-0 max-w-full overflow-hidden rounded-2xl border transition-colors',
        enabled
          ? 'border-indigo-500/40 bg-indigo-500/[0.035]'
          : 'border-border/80 bg-card/60'
      )}
    >
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
        >
          <span
            className={cn(
              'flex size-8 shrink-0 items-center justify-center rounded-xl',
              enabled
                ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                : 'bg-muted text-muted-foreground'
            )}
          >
            <Globe className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-extrabold text-foreground">
                เชื่อมแบบประเมินภายนอก + AI วิเคราะห์คำถาม
              </span>
              <Badge variant="outline" className="text-[10px] font-semibold">
                Google / Microsoft / อื่น ๆ
              </Badge>
              {enabled && current.formUrl && (
                <Badge className="bg-indigo-600 text-[10px] text-white">
                  {EXTERNAL_PROVIDER_LABELS[current.provider]} ·{' '}
                  {current.mode === 'direct_gate' ? 'เปิดฟอร์มโดยตรง' : 'ตอบในระบบ+ส่งต่อ'}
                </Badge>
              )}
            </div>
            <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
              ดึงคำถามจากฟอร์มของหน่วยงานอื่นมาวิเคราะห์ด้วย AI เพื่อสร้างให้ตรงกัน หรือเปิดให้นักศึกษาเข้าทำพร้อมตรวจสิทธิ์เช็กอิน
            </p>
          </div>
          {expanded ? (
            <ChevronUp className="size-4 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
          )}
        </button>

        <label className="flex items-center gap-2 cursor-pointer shrink-0">
          <Switch checked={enabled} onCheckedChange={handleToggleEnabled} />
          <span className="text-xs font-semibold">{enabled ? 'เปิดเชื่อม' : 'ปิด'}</span>
        </label>
      </div>

      {expanded && (
        <div className="space-y-4 border-t border-border/60 px-4 py-4">
          {/* Step 1: URL + Fallback text/screenshots + AI Analyze */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label className="flex items-center gap-1.5 text-xs font-bold">
                <Link2 className="size-3.5 text-indigo-600 dark:text-indigo-400" />
                ลิงก์แบบประเมินภายนอก (Google Forms / Microsoft Forms / Tally / Typeform / อื่น ๆ)
              </Label>
              {readiness && (
                <span className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                  <Sparkles className="size-3 text-indigo-500" />
                  AI พร้อมใช้: {AI_ENGINE_LABELS[readiness.defaultEngine]}
                  {readiness.defaultEngine === 'psu_blue' ? ` (${readiness.psuBlueTextModel})` : ''}
                </span>
              )}
            </div>

            <div className="flex flex-col gap-2 md:flex-row min-w-0">
              <Input
                type="url"
                value={current.formUrl}
                onChange={(e) => handleUrlChange(e.target.value)}
                placeholder="https://docs.google.com/forms/d/e/... หรือ https://forms.office.com/r/..."
                className="h-10 min-w-0 flex-1 rounded-xl text-xs"
              />
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {current.formUrl.trim() && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-10 rounded-xl gap-1.5"
                    onClick={() => window.open(current.formUrl.trim(), '_blank', 'noopener,noreferrer')}
                  >
                    <ExternalLink className="size-3.5" />
                    เปิดดู
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  disabled={analyzing}
                  onClick={handleAnalyze}
                  className="h-10 rounded-xl gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold"
                >
                  {analyzing ? <Loader2 className="size-3.5 animate-spin" /> : <Wand2 className="size-3.5" />}
                  {analyzing ? 'กำลังวิเคราะห์...' : 'วิเคราะห์คำถามด้วย AI'}
                </Button>
              </div>
            </div>

            {/* Extra fallback inputs for org-locked forms (MS Forms / PSU Google Forms) */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setRawTextOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border/80 bg-background px-2.5 py-1 text-[11px] font-semibold text-muted-foreground hover:border-indigo-500/50 hover:text-foreground"
              >
                <FileText className="size-3.5" />
                {rawTextOpen ? 'ซ่อนช่องวางข้อความ/แนบภาพ' : 'ฟอร์มติดล็อกอิน? วางข้อความคำถามหรือแนบภาพหน้าจอให้ AI อ่าน'}
              </button>

              {readiness && (readiness.hasPsuBlue || readiness.hasGemini || readiness.hasOpenAI) && (
                <div className="ml-auto flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-muted-foreground">AI:</span>
                  <select
                    value={preferredAi}
                    onChange={(e) =>
                      setPreferredAi(e.target.value as 'auto' | 'psu_blue' | 'gemini' | 'openai' | 'builtin')
                    }
                    className="rounded-lg border border-input bg-background px-2 py-1 text-[11px] font-medium"
                  >
                    <option value="auto">อัตโนมัติ ({AI_ENGINE_LABELS[readiness.defaultEngine]})</option>
                    {readiness.hasPsuBlue && <option value="psu_blue">PSU dotBlue AI</option>}
                    {readiness.hasGemini && <option value="gemini">Gemini ({readiness.geminiModel})</option>}
                    {readiness.hasOpenAI && <option value="openai">OpenAI ({readiness.openaiModel})</option>}
                    <option value="builtin">ตัววิเคราะห์ในตัว (เร็ว/ไม่ใช้โควตา AI)</option>
                  </select>
                  {readiness.hasPsuBlue && (preferredAi === 'auto' || preferredAi === 'psu_blue') && (
                    <select
                      value={preferredModel}
                      onChange={(e) => setPreferredModel(e.target.value)}
                      className="rounded-lg border border-input bg-background px-2 py-1 text-[11px] font-medium"
                    >
                      <option value="">โมเดลอัตโนมัติ (ดีที่สุดตามชนิดงาน)</option>
                      {(readiness.psuBlueModels || []).map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}
            </div>

            {rawTextOpen && (
              <div className="space-y-3 rounded-xl border border-dashed border-border bg-background/80 p-3">
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold">
                    วางข้อความคำถามจากฟอร์มต้นทาง (Copy จากหน้า Google/Microsoft Form มาวางได้เลย)
                  </Label>
                  <textarea
                    rows={4}
                    value={rawText}
                    onChange={(e) => setRawText(e.target.value)}
                    placeholder={'ตัวอย่าง:\n1. รหัสนักศึกษา *\n2. ความพึงพอใจต่อเนื้อหากิจกรรม (1-5) *\n3. ข้อเสนอแนะเพิ่มเติม'}
                    className="w-full rounded-xl border border-input bg-background p-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label className="text-[11px] font-semibold">
                      หรืออัปโหลดภาพหน้าจอฟอร์ม (สูงสุด 4 ภาพ · ใช้กับ Gemini / OpenAI Vision)
                    </Label>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-muted/50 px-2.5 py-1 text-[11px] font-semibold hover:bg-muted">
                      <ImagePlus className="size-3.5" />
                      เลือกรูปภาพ ({images.length}/4)
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        multiple
                        className="sr-only"
                        onChange={(e) => {
                          void handleAddImages(e.target.files);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                  {images.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {images.map((img, i) => (
                        <div key={`${img.name}-${i}`} className="relative overflow-hidden rounded-lg border border-border">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={img.previewUrl} alt={img.name} className="h-16 w-24 object-cover" />
                          <button
                            type="button"
                            onClick={() => setImages((prev) => prev.filter((_, idx) => idx !== i))}
                            className="absolute right-1 top-1 rounded-full bg-black/70 p-0.5 text-white"
                            aria-label="ลบรูป"
                          >
                            <Trash2 className="size-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {readiness && !readiness.hasPsuBlue && !readiness.hasGemini && !readiness.hasOpenAI && (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400">
                      หมายเหตุ: ตอนนี้เซิร์ฟเวอร์ใช้ตัววิเคราะห์ในตัว หากต้องการอ่านภาพหน้าจอหรือจับคู่ด้วย LLM เพิ่ม{' '}
                      <code className="font-mono">PSU_BLUE_API_KEY</code> ใน Vercel ได้ครับ
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Closed Form Banner */}
          {lastAnalysis?.isClosed && (
            <div className="rounded-xl border border-amber-500/45 bg-amber-500/[0.08] p-3 text-xs text-amber-900 dark:text-amber-200 space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                <AlertTriangle className="size-4 shrink-0" />
                ตรวจพบว่าแบบฟอร์มนี้ปิดรับคำตอบไปแล้ว
              </p>
              <p className="text-[11px] leading-relaxed">
                แอดมินสามารถวางลิงก์ <strong>Google Sheet เก็บคำตอบของทุกคน</strong> ในช่องด้านล่าง แล้วกด{' '}
                <strong>“ดึงคำถามจากชีต”</strong> เพื่อสร้างชุดคำถาม หรือไปที่แท็บ{' '}
                <strong>“ผลแบบประเมิน”</strong> เพื่อนำเข้าคำตอบของทุกคนมาดูกราฟ สรุป AI และออกรายงานได้ทันที
              </p>
            </div>
          )}

          {/* Warnings from analysis */}
          {lastAnalysis?.warnings && lastAnalysis.warnings.length > 0 && (
            <Alert variant="warning" className="rounded-xl">
              <AlertTriangle className="size-4" />
              <AlertDescription className="space-y-1 text-xs">
                {lastAnalysis.warnings.map((w, idx) => (
                  <p key={idx}>{w}</p>
                ))}
              </AlertDescription>
            </Alert>
          )}

          {/* Analysis Quick Actions */}
          {lastAnalysis && lastAnalysis.fields.length > 0 && (
            <div className="flex flex-col gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.06] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="size-4 shrink-0" />
                  <span>
                    พบ {lastAnalysis.fields.length} ฟิลด์
                    {lastAnalysis.detectedTitle ? ` · "${lastAnalysis.detectedTitle}"` : ''}
                  </span>
                </div>
                <Badge variant="outline" className="text-[10px]">
                  วิเคราะห์โดย {AI_ENGINE_LABELS[lastAnalysis.aiEngine]}
                  {lastAnalysis.aiModel ? ` · ${lastAnalysis.aiModel}` : ''}
                </Badge>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={handleImportAllToBuilder}
                  className="h-8 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold gap-1.5"
                >
                  <Sparkles className="size-3.5" />
                  นำเข้าคำถามทั้งหมดสร้างในระบบเรา ({lastAnalysis.suggestedQuestions.length} ข้อ) + ผูกฟิลด์อัตโนมัติ
                </Button>
                {existingQuestions.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleApplyAiMatch}
                    className="h-8 rounded-lg text-xs font-bold gap-1.5"
                  >
                    <Wand2 className="size-3.5" />
                    จับคู่กับคำถามที่มีอยู่แล้ว ({existingQuestions.length} ข้อ)
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* Mode Selection */}
          <div className="space-y-2">
            <Label className="text-xs font-bold">รูปแบบการเข้าถึงแบบประเมินสำหรับนักศึกษา</Label>
            <div className="grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => patch({ enabled: true, mode: 'mirror' })}
                className={cn(
                  'rounded-xl border p-3 text-left transition-all',
                  current.mode === 'mirror'
                    ? 'border-indigo-500 bg-indigo-500/10 ring-1 ring-indigo-500/30'
                    : 'border-border bg-background hover:border-indigo-500/40'
                )}
              >
                <p className="text-xs font-extrabold text-foreground">
                  1. ตอบในระบบเรา + ส่งต่อ / Pre-fill (Mirror)
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                  นักศึกษาตอบคำถามที่ AI วิเคราะห์ในเว็บเราครั้งเดียว → เก็บผลในระบบเรา + ส่งเข้า Google Form อัตโนมัติ (หรือเปิดลิงก์เติมคำตอบล่วงหน้า/คัดลอกคำตอบสำหรับ Microsoft Form)
                </p>
              </button>

              <button
                type="button"
                onClick={() => patch({ enabled: true, mode: 'direct_gate' })}
                className={cn(
                  'rounded-xl border p-3 text-left transition-all',
                  current.mode === 'direct_gate'
                    ? 'border-indigo-500 bg-indigo-500/10 ring-1 ring-indigo-500/30'
                    : 'border-border bg-background hover:border-indigo-500/40'
                )}
              >
                <p className="text-xs font-extrabold text-foreground">
                  2. เปิด/ฝังฟอร์มภายนอกโดยตรง (Direct Gate)
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                  ระบบเราตรวจสิทธิ์เช็กอินและช่วงเวลาเปิด-ปิดให้ก่อน → ปลดล็อกให้เปิด/ทำบน Google/Microsoft Form โดยตรง พร้อมยืนยันการส่ง (ตั้งบังคับแนบหลักฐานหรือรหัสท้ายฟอร์มได้)
                </p>
              </button>
            </div>
          </div>

          {/* Mode-specific settings */}
          {current.mode === 'mirror' ? (
            <div className="grid gap-3 rounded-xl border border-border/70 bg-background/70 p-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">วิธีส่งคำตอบไปยังฟอร์มปลายทาง</Label>
                <CustomSelect
                  value={current.delivery || 'auto_relay'}
                  onChange={(v) => patch({ delivery: v as ExternalFormConfig['delivery'] })}
                  options={[
                    {
                      value: 'auto_relay',
                      label: 'ส่งต่ออัตโนมัติ (Google Form สาธารณะ)',
                      description: 'หากติดล็อกอินหรือไม่ใช่ Google Form จะสลับเป็นลิงก์ Pre-fill/คัดลอกคำตอบให้เอง',
                    },
                    {
                      value: 'prefill_redirect',
                      label: 'เปิดลิงก์เติมคำตอบล่วงหน้า (Pre-fill) / ผู้ช่วยคัดลอก',
                      description: 'เหมาะกับฟอร์มที่บังคับล็อกอิน @psu.ac.th หรือ Microsoft Forms',
                    },
                  ]}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">คำแนะนำเพิ่มเติมถึงนักศึกษา (ไม่บังคับ)</Label>
                <Input
                  value={current.instructions || ''}
                  onChange={(e) => patch({ instructions: e.target.value || undefined })}
                  placeholder="เช่น กรุณากดยืนยันส่งในหน้า Google/Microsoft Form ด้วยบัญชี @psu.ac.th"
                  className="h-10 rounded-xl text-xs"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3 rounded-xl border border-border/70 bg-background/70 p-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-card px-3 py-2 cursor-pointer">
                  <div>
                    <p className="text-xs font-semibold">ฝังหน้าต่างฟอร์มในระบบ (iframe)</p>
                    <p className="text-[10px] text-muted-foreground">มีปุ่มเปิดแท็บใหม่ให้เสมอหากฟอร์มติดล็อกอิน</p>
                  </div>
                  <Switch
                    checked={current.allowEmbed !== false}
                    onCheckedChange={(c) => patch({ allowEmbed: c })}
                  />
                </label>

                <label className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-card px-3 py-2 cursor-pointer">
                  <div>
                    <p className="text-xs font-semibold">บังคับแนบภาพหน้าจอหลักฐาน</p>
                    <p className="text-[10px] text-muted-foreground">ให้นักศึกษาอัปโหลดภาพหน้ายืนยันหลังส่งฟอร์ม</p>
                  </div>
                  <Switch
                    checked={Boolean(current.requireProofScreenshot)}
                    onCheckedChange={(c) => patch({ requireProofScreenshot: c, aiVerifyProof: c ? (current.aiVerifyProof ?? true) : current.aiVerifyProof })}
                  />
                </label>
              </div>

              {current.requireProofScreenshot && (
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <label className="flex items-center justify-between gap-2 rounded-lg border border-indigo-500/30 bg-indigo-500/[0.04] px-3 py-2 cursor-pointer">
                    <div>
                      <p className="text-xs font-semibold flex items-center gap-1">
                        <ShieldCheck className="size-3.5 text-indigo-600 dark:text-indigo-400" />
                        AI Vision ตรวจภาพหลักฐานอัตโนมัติ
                      </p>
                      <p className="text-[10px] text-muted-foreground">ตรวจข้อความยืนยันส่งฟอร์ม + กันภาพซ้ำด้วย SHA-256</p>
                    </div>
                    <Switch
                      checked={current.aiVerifyProof !== false}
                      onCheckedChange={(c) => patch({ aiVerifyProof: c })}
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-card px-3 py-2 cursor-pointer">
                    <div>
                      <p className="text-xs font-semibold">โหมดเข้มงวด (Strict AI Proof)</p>
                      <p className="text-[10px] text-muted-foreground">บล็อกทันทีหาก AI ตรวจพบว่าภาพไม่ใช่หน้ายืนยันส่ง</p>
                    </div>
                    <Switch
                      checked={Boolean(current.strictAiProof)}
                      disabled={current.aiVerifyProof === false}
                      onCheckedChange={(c) => patch({ strictAiProof: c })}
                    />
                  </label>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold">รหัสยืนยันท้ายฟอร์ม (ไม่บังคับ)</Label>
                  <Input
                    value={current.completionCode || ''}
                    onChange={(e) => patch({ completionCode: e.target.value || undefined })}
                    placeholder="เช่น PSU69-OK (รหัสที่เจ้าของฟอร์มใส่ไว้หน้าขอบคุณ)"
                    className="h-9 rounded-xl text-xs font-mono"
                  />
                  <p className="text-[10px] text-muted-foreground">
                    ตรวจรหัสฝั่งเซิร์ฟเวอร์เท่านั้น ไม่ส่งรหัสลับไปที่เบราว์เซอร์นักศึกษา
                  </p>
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-semibold">คำแนะนำเพิ่มเติมถึงนักศึกษา (ไม่บังคับ)</Label>
                  <Input
                    value={current.instructions || ''}
                    onChange={(e) => patch({ instructions: e.target.value || undefined })}
                    placeholder="เช่น ล็อกอินด้วยบัญชี @psu.ac.th แล้วนำรหัสหน้าสุดท้ายมากรอกยืนยัน"
                    className="h-9 rounded-xl text-xs"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Google Sheet Response Link — ใช้ได้ทั้งโหมด Mirror, Direct Gate และกรณีฟอร์มปิดรับคำตอบไปแล้ว */}
          <div className="space-y-2 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.045] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                <FileSpreadsheet className="size-3.5 shrink-0" />
                ลิงก์ Google Sheet เก็บคำตอบของทุกคน (กรณีฟอร์มปิดแล้ว / ตรวจสถานะ 2 ทาง)
              </Label>
              {readiness?.serviceAccountEmail && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(readiness.serviceAccountEmail || '');
                      setCopiedSa(true);
                      setTimeout(() => setCopiedSa(false), 1800);
                    } catch {
                      /* ignore clipboard permission error */
                    }
                  }}
                  className="inline-flex max-w-full items-center gap-1 rounded-md border border-emerald-500/30 bg-background px-2 py-0.5 text-[10px] font-mono text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10 break-all text-left"
                  title="คลิกเพื่อคัดลอกอีเมลบัญชีบริการสำหรับแชร์สิทธิ์ Viewer ใน Google Sheet"
                >
                  {copiedSa ? <Check className="size-3 shrink-0" /> : <Copy className="size-3 shrink-0" />}
                  <span className="break-all">
                    {copiedSa ? 'คัดลอกอีเมลแล้ว' : `แชร์ Viewer ให้: ${readiness.serviceAccountEmail}`}
                  </span>
                </button>
              )}
            </div>
            <div className="flex flex-col gap-2 md:flex-row min-w-0">
              <Input
                type="url"
                value={current.responseSheetUrl || ''}
                onChange={(e) => patch({ responseSheetUrl: e.target.value || undefined })}
                placeholder="https://docs.google.com/spreadsheets/d/... (แชร์ Viewer ให้บัญชีบริการด้านบน)"
                className="h-9 min-w-0 flex-1 rounded-lg text-xs bg-background"
              />
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={testingSheet || !current.responseSheetUrl?.trim()}
                  onClick={handleTestResponseSheet}
                  className="h-9 rounded-lg text-xs gap-1.5"
                >
                  {testingSheet ? <Loader2 className="size-3.5 animate-spin" /> : <FileSpreadsheet className="size-3.5" />}
                  ทดสอบอ่านชีต
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={analyzing || !current.responseSheetUrl?.trim()}
                  onClick={handleAnalyzeFromSheet}
                  className="h-9 rounded-lg text-xs gap-1.5 border-indigo-500/40 text-indigo-700 hover:bg-indigo-500/10 dark:text-indigo-300"
                >
                  {analyzing ? <Loader2 className="size-3.5 animate-spin" /> : <Wand2 className="size-3.5" />}
                  ดึงคำถามจากชีต
                </Button>
              </div>
            </div>
            {sheetTestMsg ? (
              <p className="text-[11px] font-medium text-foreground">{sheetTestMsg}</p>
            ) : (
              <p className="text-[10px] leading-relaxed text-muted-foreground">
                หากแบบฟอร์มปิดรับคำตอบไปแล้ว หรืออยากรวมผลประเมินของทุกคนเข้าเว็บนี้ ให้วางลิงก์ชีตคำตอบที่นี่ — กด{' '}
                <strong>“ดึงคำถามจากชีต”</strong> เพื่อสร้างคำถามจากหัวคอลัมน์ หรือไปนำเข้าคำตอบของทุกคนได้ในหน้า{' '}
                <strong>ผลแบบประเมินกิจกรรม</strong>
              </p>
            )}
          </div>

          {/* Drift Check & Dry-Run Tools (tucked cleanly under collapsible drawer to keep builder uncluttered) */}
          {fields.length > 0 && (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setAdvancedToolsOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
              >
                {advancedToolsOpen ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                เครื่องมือขั้นสูง (ตรวจเทียบฟอร์มล่าสุด / ทดสอบ Pre-fill)
              </button>
              {advancedToolsOpen && (
                <div className="flex flex-wrap items-center gap-2">
                  {current.formUrl.trim() && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={checkingDrift}
                      onClick={handleCheckDrift}
                      className="h-8 rounded-lg text-xs gap-1.5"
                    >
                      {checkingDrift ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
                      ตรวจเทียบฟอร์มล่าสุด (Drift Check)
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleRunDryRun}
                    className="h-8 rounded-lg text-xs gap-1.5"
                  >
                    <FlaskConical className="size-3.5 text-indigo-500" />
                    ทดสอบ Pre-fill / Dry-run
                  </Button>
                </div>
              )}
            </div>
          )}

          {/* Drift Report Panel */}
          {driftState && (
            <div
              className={cn(
                'rounded-xl border p-3 text-xs space-y-2',
                driftState.drift?.hasDrift
                  ? 'border-amber-500/40 bg-amber-500/[0.06]'
                  : 'border-emerald-500/35 bg-emerald-500/[0.06]'
              )}
            >
              {!driftState.reachable ? (
                <p className="text-amber-700 dark:text-amber-300">{driftState.warnings[0]}</p>
              ) : !driftState.drift?.hasDrift ? (
                <p className="font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="size-4" />
                  โครงสร้างฟอร์มปลายทางยังตรงกับที่ตั้งค่าไว้ทั้งหมด (ตรวจพบ {driftState.liveFields.length} ฟิลด์)
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                      <AlertTriangle className="size-4" />
                      พบการเปลี่ยนแปลงในฟอร์มปลายทาง
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleApplyLiveFields}
                      className="h-7 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold"
                    >
                      อัปเดตฟิลด์ตามฟอร์มล่าสุด
                    </Button>
                  </div>
                  <ul className="list-disc pl-5 space-y-0.5 text-[11px] text-foreground">
                    {driftState.drift.addedFields.length > 0 && (
                      <li>เพิ่มคำถามใหม่ {driftState.drift.addedFields.length} ข้อ: {driftState.drift.addedFields.map((f) => f.label).slice(0, 3).join(', ')}</li>
                    )}
                    {driftState.drift.removedFields.length > 0 && (
                      <li>ลบคำถามเดิม {driftState.drift.removedFields.length} ข้อ: {driftState.drift.removedFields.map((f) => f.label).slice(0, 3).join(', ')}</li>
                    )}
                    {driftState.drift.changedLabels.length > 0 && (
                      <li>แก้ข้อความคำถาม {driftState.drift.changedLabels.length} ข้อ</li>
                    )}
                    {driftState.drift.changedOptions.length > 0 && (
                      <li>แก้ตัวเลือก {driftState.drift.changedOptions.length} ข้อ</li>
                    )}
                    {driftState.drift.brokenMappings.map((b) => (
                      <li key={b.externalFieldId} className="font-semibold text-rose-700 dark:text-rose-400">
                        Mapping กระทบ ({b.externalLabel}): {b.reason}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}

          {/* Dry-run Preview Panel */}
          {dryRun && (
            <div className="rounded-xl border border-indigo-500/35 bg-background p-3 text-xs space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5">
                  <FlaskConical className="size-4" />
                  ผลทดสอบ Dry-run ({dryRun.entries.length} ฟิลด์ที่จะส่ง)
                </p>
                <div className="flex items-center gap-1.5">
                  {dryRun.prefillUrl && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => window.open(dryRun.prefillUrl, '_blank', 'noopener,noreferrer')}
                      className="h-7 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold gap-1"
                    >
                      <ExternalLink className="size-3" />
                      {dryRun.supportsPrefill ? 'เปิดลิงก์ทดสอบ Pre-fill' : 'เปิดฟอร์มปลายทาง'}
                    </Button>
                  )}
                  <Button type="button" size="sm" variant="ghost" className="h-7 text-[11px]" onClick={() => setDryRun(null)}>
                    ปิด
                  </Button>
                </div>
              </div>
              {dryRun.unmappedRequiredFields.length > 0 && (
                <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-700 dark:text-rose-300">
                  <strong>เตือน:</strong> มีฟิลด์บังคับ (*) ในฟอร์มปลายทางที่ยังไม่ได้จับคู่ {dryRun.unmappedRequiredFields.length} ข้อ:{' '}
                  {dryRun.unmappedRequiredFields.map((f) => f.label).join(', ')}
                </div>
              )}
              <div className="max-h-44 overflow-y-auto rounded-lg border border-border divide-y divide-border/50 text-[11px]">
                {dryRun.entries.map((e, i) => (
                  <div key={`${e.fieldId}-${i}`} className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                    <span className="truncate text-muted-foreground">
                      <code className="font-mono text-[10px] mr-1.5">{e.fieldId}</code>
                      {e.label}
                    </span>
                    <span className="font-semibold text-foreground shrink-0">
                      {[...e.values, ...(e.otherValue ? [e.otherValue] : [])].join(', ')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Mapping Table */}
          {mappings.length > 0 && (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setShowMappingTable((v) => !v)}
                className="flex w-full items-center justify-between rounded-xl border border-border/70 bg-background px-3 py-2 text-xs font-bold"
              >
                <span>
                  ตารางจับคู่คำถามภายนอก ↔ ระบบเรา ({matchedSummaryCount}/{mappings.length} ฟิลด์ที่จับคู่แล้ว)
                </span>
                {showMappingTable ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
              </button>

              {showMappingTable && (
                <div className="max-h-80 overflow-y-auto rounded-xl border border-border bg-background divide-y divide-border/60">
                  {mappings.map((m) => {
                    const extField = fields.find((f) => f.fieldId === m.externalFieldId);
                    const confPct = m.confidence != null ? Math.round(m.confidence * 100) : null;
                    return (
                      <div key={m.externalFieldId} className="grid gap-2 p-2.5 sm:grid-cols-12 items-start text-xs">
                        <div className="sm:col-span-5 min-w-0">
                          <p className="font-semibold text-foreground break-words">
                            {m.externalLabel}
                            {extField?.required && <span className="ml-1 text-rose-500">*</span>}
                          </p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
                            <span className="font-mono">{m.externalFieldId}</span>
                            {extField && (
                              <Badge variant="secondary" className="text-[9px] px-1.5 py-0">
                                {SURVEY_INPUT_LABELS[extField.inferredType] || extField.inferredType}
                              </Badge>
                            )}
                            {confPct != null && confPct > 0 && (
                              <span
                                className={cn(
                                  'rounded px-1.5 py-0 font-semibold',
                                  confPct >= 75
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                )}
                              >
                                AI {confPct}%
                              </span>
                            )}
                          </div>
                          {m.reason && <p className="mt-0.5 text-[10px] text-muted-foreground">{m.reason}</p>}
                        </div>

                        <div className="sm:col-span-3 min-w-0">
                          <select
                            value={m.source}
                            onChange={(e) => {
                              const nextSource = e.target.value as ExternalFieldMapping['source'];
                              updateMapping(m.externalFieldId, {
                                source: nextSource,
                                questionId: nextSource === 'question' ? m.questionId || existingQuestions[0]?.id : undefined,
                                profileField: nextSource === 'profile' ? m.profileField || 'studentId' : undefined,
                                staticValue: nextSource === 'static' ? m.staticValue || '' : undefined,
                              });
                            }}
                            className="h-8 w-full min-w-0 rounded-lg border border-input bg-background px-2 text-xs"
                          >
                            <option value="question">คำถามในแบบประเมิน</option>
                            <option value="profile">ข้อมูลนักศึกษาอัตโนมัติ</option>
                            <option value="static">ค่าคงที่</option>
                            <option value="skip">ข้ามฟิลด์นี้</option>
                          </select>
                        </div>

                        <div className="sm:col-span-4 min-w-0">
                          {m.source === 'question' && (
                            <select
                              value={m.questionId || ''}
                              onChange={(e) => updateMapping(m.externalFieldId, { questionId: e.target.value || undefined })}
                              className="h-8 w-full rounded-lg border border-input bg-background px-2 text-xs"
                            >
                              <option value="">— เลือกคำถาม —</option>
                              {existingQuestions.map((q, qi) => (
                                <option key={q.id} value={q.id}>
                                  {qi + 1}. {q.question.slice(0, 60)}
                                </option>
                              ))}
                            </select>
                          )}
                          {m.source === 'profile' && (
                            <select
                              value={m.profileField || 'studentId'}
                              onChange={(e) =>
                                updateMapping(m.externalFieldId, { profileField: e.target.value as ExternalProfileSource })
                              }
                              className="h-8 w-full rounded-lg border border-input bg-background px-2 text-xs"
                            >
                              {PROFILE_OPTIONS.map((p) => (
                                <option key={p.value} value={p.value}>
                                  {p.label}
                                </option>
                              ))}
                            </select>
                          )}
                          {m.source === 'static' && (
                            <Input
                              value={m.staticValue || ''}
                              onChange={(e) => updateMapping(m.externalFieldId, { staticValue: e.target.value })}
                              placeholder="ระบุค่าคงที่..."
                              className="h-8 rounded-lg text-xs"
                            />
                          )}
                          {m.source === 'skip' && (
                            <span className="inline-block py-1.5 text-[11px] italic text-muted-foreground">
                              ไม่ส่งข้อมูลเข้าฟิลด์นี้
                            </span>
                          )}
                          {m.optionValueMap && Object.keys(m.optionValueMap).length > 0 && (
                            <p className="mt-1 text-[10px] text-indigo-600 dark:text-indigo-400">
                              แปลงค่าอัตโนมัติ:{' '}
                              {Object.entries(m.optionValueMap)
                                .slice(0, 3)
                                .map(([k, v]) => `${k}→${v}`)
                                .join(', ')}
                              {Object.keys(m.optionValueMap).length > 3 ? '…' : ''}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
