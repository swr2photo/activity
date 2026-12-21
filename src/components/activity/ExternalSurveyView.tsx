'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  ImagePlus,
  KeyRound,
  Loader2,
  Send,
  Trash2,
} from 'lucide-react';
import { auth } from '@/lib/firebase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  EXTERNAL_PROVIDER_LABELS,
  buildExternalPrefillUrl,
  normalizeExternalFormUrls,
  resolveExternalSubmissionValues,
  type ExternalFormConfig,
} from '@/lib/externalSurveyCore';
import type { SurveyConfig } from '@/lib/surveyModel';

interface ExternalSurveyViewProps {
  activityCode: string;
  activityDocId: string;
  surveyConfig: SurveyConfig;
  externalForm: ExternalFormConfig;
  userProfile?: {
    studentId?: string;
    firstName?: string;
    lastName?: string;
    department?: string;
    email?: string;
  };
  onCompleted: () => void;
  previewMode?: boolean;
}

export default function ExternalSurveyView({
  activityCode,
  activityDocId,
  surveyConfig,
  externalForm,
  userProfile,
  onCompleted,
  previewMode = false,
}: ExternalSurveyViewProps) {
  const providerLabel = EXTERNAL_PROVIDER_LABELS[externalForm.provider] || 'แบบประเมินภายนอก';
  const [openedForm, setOpenedForm] = useState(externalForm.allowEmbed !== false);
  const [showEmbed, setShowEmbed] = useState(externalForm.allowEmbed !== false);
  const [confirmed, setConfirmed] = useState(false);
  const [completionCode, setCompletionCode] = useState('');
  const [proofPath, setProofPath] = useState('');
  const [proofName, setProofName] = useState('');
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [previewDone, setPreviewDone] = useState(false);
  const [error, setError] = useState('');

  // เติมข้อมูลโปรไฟล์นักศึกษาอัตโนมัติลงในลิงก์ (ถ้าแอดมินแมปฟิลด์โปรไฟล์ไว้และแพลตฟอร์มรองรับ)
  const { targetUrl, embedUrl } = useMemo(() => {
    const profileEntries = resolveExternalSubmissionValues({
      externalForm: {
        ...externalForm,
        mappings: (externalForm.mappings || []).filter((m) => m.source === 'profile' || m.source === 'static'),
      },
      questions: [],
      answers: {},
      profile: {
        studentId: userProfile?.studentId,
        firstName: userProfile?.firstName,
        lastName: userProfile?.lastName,
        fullName: [userProfile?.firstName, userProfile?.lastName].filter(Boolean).join(' ').trim(),
        email: userProfile?.email,
        department: userProfile?.department,
        activityCode,
      },
    });
    const prefill = buildExternalPrefillUrl(externalForm, profileEntries);
    const norm = normalizeExternalFormUrls(externalForm.formUrl);
    const baseOpen = prefill.url || externalForm.formUrl;
    let baseEmbed = externalForm.embedUrl || norm.embedUrl;
    if (prefill.supportsPrefill && externalForm.provider === 'google_forms' && baseOpen) {
      try {
        const u = new URL(baseOpen);
        u.searchParams.set('embedded', 'true');
        baseEmbed = u.toString();
      } catch {
        /* keep default */
      }
    }
    return { targetUrl: baseOpen, embedUrl: baseEmbed };
  }, [externalForm, userProfile, activityCode]);

  const hasResponseSheet = Boolean(externalForm.hasResponseSheet || externalForm.responseSheetUrl?.trim());
  const needsCode = Boolean(externalForm.hasCompletionCode || externalForm.completionCode?.trim());
  const needsProof = Boolean(externalForm.requireProofScreenshot);

  const handleUploadProof = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    if (!/^image\/(jpeg|png|webp|gif)$/i.test(file.type)) {
      setError('กรุณาอัปโหลดไฟล์รูปภาพ (JPG / PNG / WebP)');
      return;
    }
    if (previewMode) {
      setProofPath('preview/mock-proof.png');
      setProofName(file.name);
      return;
    }
    setUploading(true);
    try {
      const u = auth?.currentUser;
      if (!u) throw new Error('กรุณาเข้าสู่ระบบก่อนอัปโหลดหลักฐาน');
      const fd = new FormData();
      fd.append('file', file);
      fd.append('activityCode', activityCode);
      fd.append('questionId', '__external_proof__');
      const res = await fetch('/api/surveys/upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${await u.getIdToken()}` },
        body: fd,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'อัปโหลดภาพหลักฐานไม่สำเร็จ');
      setProofPath(String(json.path));
      setProofName(file.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'อัปโหลดภาพหลักฐานไม่สำเร็จ');
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveProof = async () => {
    const prev = proofPath;
    setProofPath('');
    setProofName('');
    if (previewMode || !prev) return;
    try {
      const u = auth?.currentUser;
      if (!u) return;
      await fetch(`/api/surveys/upload?code=${encodeURIComponent(activityCode)}&path=${encodeURIComponent(prev)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${await u.getIdToken()}` },
      });
    } catch {
      /* ignore */
    }
  };

  const handleConfirmSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!openedForm) {
      setError(`กรุณากดเปิดแบบประเมิน ${providerLabel} เพื่อทำแบบประเมินก่อนกดยืนยัน`);
      return;
    }
    if (needsProof && !proofPath) {
      setError('กรุณาอัปโหลดภาพหน้าจอยืนยันการส่งแบบประเมิน');
      return;
    }
    if (needsCode && !completionCode.trim()) {
      setError('กรุณากรอกรหัสยืนยันที่แสดงท้ายแบบประเมิน');
      return;
    }
    if (!confirmed) {
      setError('กรุณาติ๊กยืนยันว่าคุณได้ส่งแบบประเมินเรียบร้อยแล้ว');
      return;
    }
    if (previewMode) {
      setPreviewDone(true);
      return;
    }

    setSubmitting(true);
    try {
      const currentUser = auth?.currentUser;
      if (!currentUser) throw new Error('กรุณาเข้าสู่ระบบก่อนส่งแบบประเมิน');
      const idToken = await currentUser.getIdToken();
      const userName = [userProfile?.firstName, userProfile?.lastName].filter(Boolean).join(' ').trim();
      const res = await fetch('/api/surveys', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          activityId: activityDocId,
          activityCode,
          studentId: userProfile?.studentId || '',
          userName,
          answers: {},
          otherAnswers: {},
          meta: {
            firstName: userProfile?.firstName || '',
            lastName: userProfile?.lastName || '',
            department: userProfile?.department || '',
            email: userProfile?.email || '',
            activityDocId,
            externalConfirmed: true,
            ...(proofPath ? { externalProofPath: proofPath } : {}),
            ...(needsCode ? { completionCode: completionCode.trim() } : {}),
          },
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'บันทึกการยืนยันไม่สำเร็จ');
      onCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการบันทึก');
      setSubmitting(false);
    }
  };

  if (previewMode && previewDone) {
    return (
      <div className="rounded-2xl border border-emerald-500/30 bg-card p-6 text-center space-y-3">
        <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="size-7" />
        </div>
        <h3 className="text-lg font-bold">ยืนยันการทำแบบประเมินภายนอกสำเร็จ (โหมดทดลอง)</h3>
        <Button type="button" variant="outline" onClick={() => setPreviewDone(false)} className="rounded-xl">
          ทดลองใหม่อีกครั้ง
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={handleConfirmSubmit} className="space-y-4">
      {/* Header Card */}
      <div className="rounded-2xl border border-indigo-500/30 bg-card p-5 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge className="bg-indigo-600 text-white gap-1">
            <Globe className="size-3" />
            {providerLabel}
          </Badge>
          {externalForm.requiresSignIn && (
            <Badge variant="outline" className="text-amber-700 border-amber-500/40 dark:text-amber-300">
              อาจต้องล็อกอินบัญชีองค์กร / @psu.ac.th
            </Badge>
          )}
        </div>
        <div>
          <h3 className="text-lg font-extrabold text-foreground">
            {surveyConfig.title?.trim() || externalForm.detectedTitle || 'แบบประเมินกิจกรรม'}
          </h3>
          {(surveyConfig.description?.trim() || externalForm.instructions?.trim()) && (
            <p className="mt-1 whitespace-pre-line text-sm text-muted-foreground">
              {externalForm.instructions?.trim() || surveyConfig.description?.trim()}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button
            type="button"
            onClick={() => {
              setOpenedForm(true);
              if (targetUrl) window.open(targetUrl, '_blank', 'noopener,noreferrer');
            }}
            className="h-11 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold gap-2"
          >
            <ExternalLink className="size-4" />
            เปิดแบบประเมินบน {providerLabel}
          </Button>
          {externalForm.allowEmbed !== false && embedUrl && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setOpenedForm(true);
                setShowEmbed((v) => !v);
              }}
              className="h-11 rounded-xl gap-1.5"
            >
              {showEmbed ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              {showEmbed ? 'ซ่อนฟอร์มในหน้านี้' : 'แสดงฟอร์มในหน้านี้'}
            </Button>
          )}
        </div>
      </div>

      {/* Embedded iframe (optional) */}
      {externalForm.allowEmbed !== false && showEmbed && embedUrl && (
        <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
          <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/40 px-4 py-2 text-xs text-muted-foreground">
            <span>กำลังแสดงแบบประเมินจาก {providerLabel}</span>
            <button
              type="button"
              onClick={() => {
                setOpenedForm(true);
                if (targetUrl) window.open(targetUrl, '_blank', 'noopener,noreferrer');
              }}
              className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
            >
              เปิดเต็มจอ / ล็อกอินไม่ขึ้น?
            </button>
          </div>
          <iframe
            src={embedUrl}
            title={externalForm.detectedTitle || 'แบบประเมินภายนอก'}
            className="h-[520px] w-full border-0 bg-white"
            loading="lazy"
            sandbox="allow-forms allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
            referrerPolicy="no-referrer-when-downgrade"
          />
        </div>
      )}

      {/* Confirmation Section */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-4 shadow-xs">
        <p className="text-sm font-bold text-foreground">ขั้นตอนยืนยันเพื่อปิดสถานะแบบประเมินในระบบกิจกรรม</p>

        {hasResponseSheet && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/[0.06] px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
            <strong>ตรวจยืนยันอัตโนมัติจาก Google Sheet ปลายทาง:</strong> เมื่อกดส่งแบบประเมินบน {providerLabel} แล้ว กลับมากดปุ่มยืนยันด้านล่าง ระบบจะตรวจจับจากรหัสนักศึกษา/อีเมลของคุณให้ทันที
          </div>
        )}

        {needsProof && (
          <div className="space-y-2">
            <Label className="text-xs font-bold">
              อัปโหลดภาพหน้าจอยืนยันการส่งแบบประเมิน <span className="text-rose-500">*</span>
              {externalForm.aiVerifyProof !== false && (
                <span className="ml-1.5 font-normal text-indigo-600 dark:text-indigo-400">
                  (ระบบ AI Vision ตรวจอัตโนมัติ)
                </span>
              )}
            </Label>
            {proofPath ? (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/[0.06] px-3 py-2.5 text-xs">
                <div className="flex min-w-0 items-center gap-2 text-emerald-700 dark:text-emerald-300 font-semibold">
                  <CheckCircle2 className="size-4 shrink-0" />
                  <span className="truncate">{proofName || 'อัปโหลดภาพหลักฐานแล้ว'}</span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={handleRemoveProof}
                  className="h-7 px-2 text-rose-600"
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            ) : (
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border bg-muted/20 p-4 text-xs font-semibold text-muted-foreground hover:border-indigo-500/50 hover:text-foreground">
                {uploading ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}
                {uploading ? 'กำลังอัปโหลดภาพ...' : 'เลือกรูปภาพหน้าจอที่ส่งแบบประเมินแล้ว (JPG / PNG / WebP)'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  disabled={uploading}
                  onChange={(e) => {
                    void handleUploadProof(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </label>
            )}
          </div>
        )}

        {needsCode && (
          <div className="space-y-1.5">
            <Label className="flex items-center gap-1.5 text-xs font-bold">
              <KeyRound className="size-3.5 text-indigo-500" />
              รหัสยืนยันท้ายแบบประเมิน <span className="text-rose-500">*</span>
            </Label>
            <Input
              value={completionCode}
              onChange={(e) => setCompletionCode(e.target.value)}
              placeholder="กรอกรหัสที่แสดงในหน้าขอบคุณหลังกดส่งแบบประเมิน"
              className="h-10 rounded-xl font-mono text-sm"
            />
          </div>
        )}

        <label className="flex items-start gap-2.5 rounded-xl border border-border/80 bg-muted/30 p-3 cursor-pointer">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
            className="mt-0.5 size-4 rounded border-input accent-indigo-600"
          />
          <span className="text-xs leading-relaxed text-foreground">
            ข้าพเจ้าได้กรอกและกดส่งแบบประเมินบน <strong>{providerLabel}</strong> เรียบร้อยแล้ว และยินยอมให้ระบบบันทึกสถานะการทำแบบประเมินสำหรับกิจกรรมนี้
          </span>
        </label>

        {error && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-300">
            <AlertCircle className="size-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <Button
          type="submit"
          disabled={submitting || uploading}
          className="h-11 w-full rounded-xl font-bold gap-2"
        >
          {submitting ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
          {submitting ? 'กำลังบันทึก...' : 'ยืนยันการทำแบบประเมินเสร็จสิ้น'}
        </Button>
      </div>
    </form>
  );
}
