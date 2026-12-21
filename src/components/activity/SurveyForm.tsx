'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  ExternalLink,
  RotateCcw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import Link from 'next/link';
import { auth } from '../../lib/firebase';
import {
  EXTERNAL_PROVIDER_LABELS,
  type ExternalFormProvider,
} from '@/lib/externalSurveyCore';
import ExternalSurveyView from './ExternalSurveyView';
import {
  getOrderedSections,
  getQuestionSectionId,
  isSurveyAnswered,
  surveyDataCollected,
  validateSurveyQuestion,
  type SurveyAnswerValue,
  type SurveyConfig,
  type SurveyQuestion,
} from '@/lib/surveyModel';
import { SurveyFields } from './SurveyFields';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';

interface SurveyFormProps {
  activityCode: string;
  activityDocId: string;
  surveyConfig: SurveyConfig;
  userId: string;
  userProfile?: {
    studentId?: string;
    firstName?: string;
    lastName?: string;
    department?: string;
    email?: string;
  };
  onCompleted: () => void;
  /** โหมดทดลองตอบในหน้าแอดมิน (ไม่บันทึกเข้า Firestore หรือ localStorage) */
  previewMode?: boolean;
  /** บริบทของฟอร์ม ('survey' = แบบประเมิน, 'signup' = ฟอร์มสมัคร/ลงทะเบียน) */
  mode?: 'survey' | 'signup';
}

const DRAFT_PREFIX = 'activity-survey-draft-v1:';

export default function SurveyForm({
  activityCode,
  activityDocId,
  surveyConfig,
  userId,
  userProfile,
  onCompleted,
  previewMode = false,
  mode = 'survey',
}: SurveyFormProps) {
  const isSignupMode = mode === 'signup';
  const draftKey = `${DRAFT_PREFIX}${activityCode}:${userId}`;
  const questions = useMemo(() => surveyConfig.questions || [], [surveyConfig.questions]);
  const sections = useMemo(() => getOrderedSections(surveyConfig), [surveyConfig]);
  const isMultiSection = sections.length > 1;

  const [answers, setAnswers] = useState<Record<string, SurveyAnswerValue>>({});
  const [otherAnswers, setOtherAnswers] = useState<Record<string, string>>({});
  const [sectionIndex, setSectionIndex] = useState(0);
  const [maxVisitedIndex, setMaxVisitedIndex] = useState(0);
  const [missingIds, setMissingIds] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [draftSaved, setDraftSaved] = useState(false);
  const [previewDone, setPreviewDone] = useState(false);
  const [externalHandoff, setExternalHandoff] = useState<{
    status: string;
    provider: ExternalFormProvider;
    reason?: string;
    prefillUrl?: string;
    supportsPrefill?: boolean;
    copyPairs: Array<{ label: string; value: string }>;
  } | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | 'all' | null>(null);
  // รับทราบการเก็บข้อมูลส่วนบุคคล (PDPA) ก่อนส่ง
  const [consent, setConsent] = useState(false);
  const [consentMissing, setConsentMissing] = useState(false);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const collected = useMemo(() => surveyDataCollected(questions, isSignupMode ? 'signup' : 'survey'), [questions, isSignupMode]);

  // อัปโหลดไฟล์ของคำถาม "อัปโหลดไฟล์" (โหมดทดลองไม่อัปโหลดจริง)
  const uploadFile = useCallback(
    async (q: SurveyQuestion, file: File) => {
      const u = auth?.currentUser;
      if (!u) throw new Error('กรุณาเข้าสู่ระบบก่อนอัปโหลดไฟล์');
      const fd = new FormData();
      fd.append('file', file);
      fd.append('activityCode', activityCode);
      fd.append('questionId', q.id);
      const res = await fetch('/api/surveys/upload', { method: 'POST', headers: { Authorization: `Bearer ${await u.getIdToken()}` }, body: fd });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'อัปโหลดไม่สำเร็จ');
      return { path: String(json.path) };
    },
    [activityCode]
  );
  const removeFile = useCallback(
    async (_q: SurveyQuestion, path: string) => {
      const u = auth?.currentUser;
      if (!u) return;
      await fetch(`/api/surveys/upload?code=${encodeURIComponent(activityCode)}&path=${encodeURIComponent(path)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${await u.getIdToken()}` },
      });
    },
    [activityCode]
  );

  // กู้คืนฉบับร่างอัตโนมัติ (เฉพาะโหมดใช้งานจริง)
  useEffect(() => {
    if (previewMode || typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(draftKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as {
        answers?: Record<string, SurveyAnswerValue>;
        otherAnswers?: Record<string, string>;
        sectionIndex?: number;
      };
      const allowedIds = new Set(questions.map((q) => q.id));
      if (parsed.answers) {
        const clean: Record<string, SurveyAnswerValue> = {};
        for (const [k, v] of Object.entries(parsed.answers)) {
          if (allowedIds.has(k)) clean[k] = v;
        }
        setAnswers(clean);
      }
      if (parsed.otherAnswers) {
        const cleanOther: Record<string, string> = {};
        for (const [k, v] of Object.entries(parsed.otherAnswers)) {
          if (allowedIds.has(k) && typeof v === 'string') cleanOther[k] = v;
        }
        setOtherAnswers(cleanOther);
      }
      if (typeof parsed.sectionIndex === 'number' && parsed.sectionIndex >= 0) {
        const target = Math.min(parsed.sectionIndex, Math.max(0, sections.length - 1));
        setSectionIndex(target);
        setMaxVisitedIndex(target);
      }
      setDraftSaved(true);
    } catch {
      /* ignore corrupt draft */
    }
  }, [draftKey, previewMode, questions, sections.length]);

  // บันทึกฉบับร่างอัตโนมัติเมื่อตอบคำถาม
  useEffect(() => {
    if (previewMode || typeof window === 'undefined') return;
    if (Object.keys(answers).length === 0 && Object.keys(otherAnswers).length === 0) return;
    try {
      window.localStorage.setItem(
        draftKey,
        JSON.stringify({ answers, otherAnswers, sectionIndex })
      );
      setDraftSaved(true);
    } catch {
      /* quota exceeded */
    }
  }, [answers, otherAnswers, sectionIndex, draftKey, previewMode]);

  const safeSectionIndex = Math.min(sectionIndex, Math.max(0, sections.length - 1));
  const currentSection = sections[safeSectionIndex] ?? sections[0];

  const questionsBySection = useMemo(() => {
    const map = new Map<string, typeof questions>();
    sections.forEach((s) => map.set(s.id, []));
    for (const q of questions) {
      const sid = getQuestionSectionId(q, sections);
      const list = map.get(sid);
      if (list) list.push(q);
    }
    return map;
  }, [questions, sections]);

  const sectionQuestions = questionsBySection.get(currentSection?.id) ?? [];

  const sectionStartIndex = useMemo(() => {
    let offset = 0;
    for (let i = 0; i < safeSectionIndex; i++) {
      offset += (questionsBySection.get(sections[i].id) ?? []).length;
    }
    return offset;
  }, [questionsBySection, safeSectionIndex, sections]);

  const requiredQuestions = useMemo(() => questions.filter((q) => q.required), [questions]);
  const completedRequired = useMemo(
    () => requiredQuestions.filter((q) => isSurveyAnswered(q, answers[q.id], otherAnswers[q.id])).length,
    [requiredQuestions, answers, otherAnswers]
  );
  const totalAnswered = useMemo(
    () => questions.filter((q) => isSurveyAnswered(q, answers[q.id], otherAnswers[q.id])).length,
    [questions, answers, otherAnswers]
  );
  const optionalCompleted = totalAnswered - completedRequired;
  const optionalTotal = questions.length - requiredQuestions.length;

  const progressPct =
    requiredQuestions.length > 0
      ? Math.round((completedRequired / requiredQuestions.length) * 100)
      : questions.length > 0
        ? Math.round((totalAnswered / questions.length) * 100)
        : 0;

  const sectionCompleted = sectionQuestions.filter((q) =>
    isSurveyAnswered(q, answers[q.id], otherAnswers[q.id])
  ).length;

  const isSectionComplete = useCallback(
    (sectionId: string) => {
      const list = questionsBySection.get(sectionId) ?? [];
      const req = list.filter((q) => q.required);
      if (req.length === 0) return list.some((q) => isSurveyAnswered(q, answers[q.id], otherAnswers[q.id]));
      return req.every((q) => isSurveyAnswered(q, answers[q.id], otherAnswers[q.id]));
    },
    [questionsBySection, answers, otherAnswers]
  );

  const canNavigateTo = useCallback(
    (idx: number) => {
      if (idx === safeSectionIndex) return true;
      if (idx <= maxVisitedIndex) return true;
      for (let i = 0; i < idx; i++) {
        const list = questionsBySection.get(sections[i].id) ?? [];
        const req = list.filter((q) => q.required);
        if (!req.every((q) => isSurveyAnswered(q, answers[q.id], otherAnswers[q.id]))) {
          return false;
        }
      }
      return true;
    },
    [safeSectionIndex, maxVisitedIndex, questionsBySection, sections, answers, otherAnswers]
  );

  const focusAndShake = (questionId: string) => {
    requestAnimationFrame(() => {
      const card = document.getElementById(`survey-question-${questionId}`);
      if (!card) return;
      card.scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        block: 'center',
      });
      card.classList.remove('animate-shake');
      void card.offsetWidth;
      card.classList.add('animate-shake');
      setTimeout(() => card.classList.remove('animate-shake'), 600);
      const focusable = card.querySelector<HTMLElement>(
        'input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), button:not([disabled]), [tabindex="0"]'
      );
      if (focusable) focusable.focus({ preventScroll: true });
      else card.focus({ preventScroll: true });
    });
  };

  const validateList = (list: typeof questions): { ok: boolean; firstId?: string; message?: string; missing: string[] } => {
    const missing: string[] = [];
    let firstMsg = '';
    let firstId: string | undefined;

    for (const q of list) {
      const errMsg = validateSurveyQuestion(q, answers[q.id], otherAnswers[q.id]);
      if (errMsg) {
        missing.push(q.id);
        if (!firstMsg) {
          firstMsg = errMsg;
          firstId = q.id;
        }
      }
    }
    return { ok: missing.length === 0, firstId, message: firstMsg, missing };
  };

  const validateCurrentSection = (): boolean => {
    const res = validateList(sectionQuestions);
    if (!res.ok) {
      setMissingIds(res.missing);
      setError(res.message || 'กรุณาตอบคำถามที่จำเป็นในส่วนนี้ให้ครบ');
      if (res.firstId) focusAndShake(res.firstId);
      return false;
    }
    setMissingIds([]);
    setError('');
    return true;
  };

  const moveSection = (next: number) => {
    setSectionIndex(next);
    setMaxVisitedIndex((prev) => Math.max(prev, next));
    setMissingIds([]);
    setError('');
  };

  const handleChange = (id: string, value: SurveyAnswerValue | undefined) => {
    setAnswers((prev) => {
      const next = { ...prev };
      if (value === undefined) delete next[id];
      else next[id] = value;
      return next;
    });
    if (value !== undefined) {
      setMissingIds((prev) => {
        const next = prev.filter((mid) => mid !== id);
        if (next.length === 0) setError('');
        return next;
      });
    }
  };

  const handleOtherChange = (id: string, other: string) => {
    setOtherAnswers((prev) => ({ ...prev, [id]: other }));
    if (other.trim()) {
      setMissingIds((prev) => {
        const next = prev.filter((mid) => mid !== id);
        if (next.length === 0) setError('');
        return next;
      });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const allCheck = validateList(questions);
    if (!allCheck.ok && allCheck.firstId) {
      const targetQ = questions.find((q) => q.id === allCheck.firstId);
      if (targetQ && isMultiSection) {
        const targetSid = getQuestionSectionId(targetQ, sections);
        const targetIdx = sections.findIndex((s) => s.id === targetSid);
        if (targetIdx !== -1 && targetIdx !== safeSectionIndex) {
          setSectionIndex(targetIdx);
          setMaxVisitedIndex((prev) => Math.max(prev, targetIdx));
        }
      }
      setMissingIds(allCheck.missing);
      setError(allCheck.message || 'กรุณาตอบคำถามที่จำเป็นให้ครบ');
      focusAndShake(allCheck.firstId);
      return;
    }

    if (!isSignupMode && !consent) {
      setConsentMissing(true);
      setError('กรุณาติ๊กรับทราบการเก็บข้อมูลส่วนบุคคลก่อนส่ง');
      document.getElementById('survey-consent')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    if (previewMode) {
      setPreviewDone(true);
      return;
    }

    setSubmitting(true);
    try {
      // เตรียมคำตอบให้เข้ากันได้ทั้งแบบเดิม (string) และหลายตัวเลือก (string[])
      const cleanOther: Record<string, string> = {};
      for (const [k, v] of Object.entries(otherAnswers)) {
        if (v.trim()) cleanOther[k] = v.trim();
      }

      const currentUser = auth?.currentUser;
      if (!currentUser) {
        throw new Error('กรุณาเข้าสู่ระบบก่อนส่งแบบประเมิน');
      }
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
          answers,
          otherAnswers: cleanOther,
          meta: userProfile
            ? {
                firstName: userProfile.firstName || '',
                lastName: userProfile.lastName || '',
                department: userProfile.department || '',
                email: userProfile.email || '',
                activityDocId,
              }
            : { activityDocId },
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || 'เกิดข้อผิดพลาดในการส่งแบบประเมิน');
      }
      try {
        window.localStorage.removeItem(draftKey);
      } catch {}
      const extSync = json?.externalSync;
      if (
        extSync &&
        (extSync.status === 'prefill_ready' || extSync.status === 'needs_manual') &&
        (extSync.prefillUrl || (Array.isArray(extSync.copyPairs) && extSync.copyPairs.length > 0))
      ) {
        setSubmitting(false);
        setExternalHandoff({
          status: String(extSync.status),
          provider: (extSync.provider as ExternalFormProvider) || 'custom',
          reason: typeof extSync.reason === 'string' ? extSync.reason : undefined,
          prefillUrl: typeof extSync.prefillUrl === 'string' ? extSync.prefillUrl : undefined,
          supportsPrefill: Boolean(extSync.supportsPrefill),
          copyPairs: Array.isArray(extSync.copyPairs) ? extSync.copyPairs : [],
        });
        return;
      }
      onCompleted();
    } catch (err: any) {
      setError(err?.message || 'เกิดข้อผิดพลาดในการส่งแบบประเมิน');
      setSubmitting(false);
    }
  };

  // โหมดเปิดฟอร์มภายนอกโดยตรง (Direct Gate) — แสดงหน้าเปิด/ฝังฟอร์ม + ยืนยันทันที
  const directExternal =
    !isSignupMode &&
    surveyConfig.externalForm?.enabled &&
    surveyConfig.externalForm.mode === 'direct_gate' &&
    surveyConfig.externalForm.formUrl?.trim()
      ? surveyConfig.externalForm
      : null;

  if (directExternal) {
    return (
      <ExternalSurveyView
        activityCode={activityCode}
        activityDocId={activityDocId}
        surveyConfig={surveyConfig}
        externalForm={directExternal}
        userProfile={userProfile}
        onCompleted={onCompleted}
        previewMode={previewMode}
      />
    );
  }

  // โหมด Mirror: หลังส่งลงระบบเราแล้ว แสดงหน้าส่งต่อไปยังฟอร์มภายนอก (Pre-fill หรือผู้ช่วยคัดลอกคำตอบสำหรับ MS Forms / ฟอร์มล็อกอิน)
  if (externalHandoff) {
    const providerLabel = EXTERNAL_PROVIDER_LABELS[externalHandoff.provider] || 'ฟอร์มภายนอก';
    const copyText = async (text: string, key: number | 'all') => {
      try {
        await navigator.clipboard.writeText(text);
        setCopiedIdx(key);
        setTimeout(() => setCopiedIdx((cur) => (cur === key ? null : cur)), 1800);
      } catch {
        /* clipboard blocked */
      }
    };
    return (
      <div className="rounded-2xl border border-emerald-500/35 bg-card p-5 sm:p-6 space-y-4 shadow-xs">
        <div className="flex items-start gap-3">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="size-6" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-extrabold text-foreground">
              บันทึกในระบบเรียบร้อยแล้ว · ขั้นตอนสุดท้ายส่งเข้า {providerLabel}
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {externalHandoff.reason ||
                (externalHandoff.supportsPrefill
                  ? `กดปุ่มด้านล่างเพื่อเปิด ${providerLabel} (ระบบเติมคำตอบให้ล่วงหน้าแล้ว) แล้วกด "ส่ง" ด้วยบัญชีของคุณ`
                  : `กดเปิด ${providerLabel} แล้วคัดลอกคำตอบด้านล่างไปวางได้ทันที`)}
            </p>
            {surveyConfig.externalForm?.instructions?.trim() && (
              <p className="mt-1 text-xs font-medium text-indigo-700 dark:text-indigo-300">
                {surveyConfig.externalForm.instructions.trim()}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {externalHandoff.prefillUrl && (
            <Button
              type="button"
              onClick={() => window.open(externalHandoff.prefillUrl, '_blank', 'noopener,noreferrer')}
              className="h-11 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold gap-2"
            >
              <ExternalLink className="size-4" />
              {externalHandoff.supportsPrefill
                ? `เปิด ${providerLabel} (เติมคำตอบให้แล้ว)`
                : `เปิด ${providerLabel}`}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            onClick={() => onCompleted()}
            className="h-11 rounded-xl font-semibold"
          >
            เสร็จสิ้น / ปิดหน้าต่าง
          </Button>
        </div>

        {externalHandoff.copyPairs.length > 0 && (
          <div className="space-y-2 rounded-xl border border-border bg-muted/25 p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-foreground">
                ผู้ช่วยคัดลอกคำตอบ ({externalHandoff.copyPairs.length} ข้อ)
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 rounded-lg text-[11px] gap-1"
                onClick={() =>
                  void copyText(
                    externalHandoff.copyPairs.map((p) => `${p.label}: ${p.value}`).join('\n'),
                    'all'
                  )
                }
              >
                {copiedIdx === 'all' ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
                {copiedIdx === 'all' ? 'คัดลอกทั้งหมดแล้ว' : 'คัดลอกทั้งหมด'}
              </Button>
            </div>
            <div className="max-h-64 overflow-y-auto divide-y divide-border/60 rounded-lg border border-border bg-background">
              {externalHandoff.copyPairs.map((pair, idx) => (
                <div key={idx} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] text-muted-foreground truncate">{pair.label}</p>
                    <p className="font-semibold text-foreground break-words">{pair.value}</p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 shrink-0 px-2 text-[11px] gap-1"
                    onClick={() => void copyText(pair.value, idx)}
                  >
                    {copiedIdx === idx ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
                    {copiedIdx === idx ? 'คัดลอกแล้ว' : 'คัดลอก'}
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (previewMode && previewDone) {
    return (
      <div className="rounded-2xl border border-emerald-500/30 bg-card p-6 sm:p-8 text-center space-y-4 shadow-xs">
        <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="size-8" />
        </div>
        <h3 className="text-xl font-bold text-foreground">
          {isSignupMode ? 'ส่งข้อมูลสำเร็จ (โหมดทดลอง)' : 'ส่งแบบประเมินสำเร็จ (โหมดทดลอง)'}
        </h3>
        <p className="text-sm text-muted-foreground">
          ตอบครบ {totalAnswered} / {questions.length} ข้อ · โหมดทดลองจะไม่บันทึกข้อมูลลงฐานข้อมูลจริง
        </p>
        <Button
          type="button"
          variant="outline"
          className="gap-2 rounded-xl"
          onClick={() => {
            setPreviewDone(false);
            setAnswers({});
            setOtherAnswers({});
            setSectionIndex(0);
            setMaxVisitedIndex(0);
            setMissingIds([]);
            setError('');
          }}
        >
          <RotateCcw className="size-4" />
          ทดลองกรอกอีกครั้ง
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5 w-full min-w-0">
      {/* แบนเนอร์หัวฟอร์ม */}
      {surveyConfig.bannerUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={surveyConfig.bannerUrl}
          alt=""
          className="aspect-[3/1] w-full rounded-2xl border border-border/60 object-cover shadow-sm"
        />
      )}

      {/* Header */}
      <div className="text-center max-w-2xl mx-auto space-y-1.5 pt-1">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
          <ClipboardList className="size-3.5" />
          {previewMode
            ? isSignupMode
              ? 'โหมดทดลองกรอกฟอร์ม'
              : 'โหมดทดลองตอบแบบประเมิน'
            : isSignupMode
              ? 'ฟอร์มลงทะเบียน'
              : 'แบบประเมินกิจกรรม'}
        </span>
        <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
          {surveyConfig.title?.trim() || (isSignupMode ? 'ฟอร์มลงทะเบียนเข้าร่วมกิจกรรม' : 'แบบประเมินความพึงพอใจกิจกรรม')}
        </h2>
        <p className="text-xs sm:text-sm text-muted-foreground">
          {surveyConfig.description?.trim() ||
            (isSignupMode
              ? 'กรุณากรอกข้อมูลในช่องที่มีเครื่องหมาย * ให้ครบถ้วน'
              : 'กรุณาทำแบบประเมินให้ครบถ้วนเพื่อเสร็จสิ้นการลงทะเบียน')}
        </p>
      </div>

      {/* ประกาศการเก็บข้อมูลส่วนบุคคล (PDPA) */}
      {!isSignupMode && (
        <section className="rounded-2xl border border-sky-500/25 bg-sky-500/[0.06] p-4 text-sm">
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-700 dark:text-sky-300">
              <ShieldCheck className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-bold text-foreground">ข้อมูลส่วนบุคคลที่เก็บในแบบประเมินนี้ (PDPA)</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                ใช้เพื่อประเมินผลและปรับปรุงกิจกรรม เข้าถึงได้เฉพาะผู้ดูแลกิจกรรม ไม่เปิดเผยต่อสาธารณะ
              </p>
              <button
                type="button"
                onClick={() => setNoticeOpen((v) => !v)}
                className="mt-1.5 text-xs font-semibold text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                aria-expanded={noticeOpen}
              >
                {noticeOpen ? 'ซ่อนรายละเอียด' : `ดูข้อมูลที่เก็บ (${collected.length} รายการ)`}
              </button>
              {noticeOpen && (
                <div className="mt-2 space-y-2 text-xs leading-relaxed text-foreground/85">
                  <ul className="list-disc space-y-1 pl-4">
                    {collected.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                  {surveyConfig.privacyNote?.trim() && <p className="whitespace-pre-line">{surveyConfig.privacyNote.trim()}</p>}
                  <p className="text-muted-foreground">
                    อ่านนโยบายความเป็นส่วนตัวฉบับเต็มได้ที่{' '}
                    <Link href="/privacy" target="_blank" className="font-semibold text-sky-700 underline dark:text-sky-300">
                      นโยบายความเป็นส่วนตัว
                    </Link>
                  </p>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Progress & Section Navigation Bar (Sticky, compact, works in narrow cards and wide screens) */}
      <div className="sticky top-2 z-20 rounded-2xl border border-border/80 bg-card/95 backdrop-blur-md p-3.5 sm:p-4 shadow-sm space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-foreground">
              ตอบแล้ว{' '}
              <span className="font-bold text-primary">
                {requiredQuestions.length > 0 ? completedRequired : totalAnswered}
              </span>{' '}
              / {requiredQuestions.length > 0 ? requiredQuestions.length : questions.length} ข้อ
            </span>
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
              {progressPct}%
            </span>
            {draftSaved && !previewMode && (
              <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
                บันทึกฉบับร่างแล้ว
              </span>
            )}
          </div>
          <span className="text-xs text-muted-foreground">
            {isMultiSection ? (
              <>
                ส่วนที่ {safeSectionIndex + 1} / {sections.length} ·{' '}
                <strong className="text-foreground">{currentSection?.label}</strong>
              </>
            ) : (
              <>
                ข้อบังคับ {requiredQuestions.length} ข้อ
                {optionalTotal > 0 ? ` · เลือกตอบ ${optionalCompleted}/${optionalTotal}` : ''}
              </>
            )}
          </span>
        </div>

        <Progress value={progressPct} className="h-2 rounded-full" />

        {isMultiSection && (
          <nav
            aria-label="ส่วนของแบบประเมิน"
            className="flex gap-1.5 overflow-x-auto pb-0.5 no-scrollbar"
          >
            {sections.map((sec, idx) => {
              const isCurrent = idx === safeSectionIndex;
              const isCompleted = isSectionComplete(sec.id);
              const isAccessible = canNavigateTo(idx);
              return (
                <button
                  key={sec.id}
                  type="button"
                  disabled={submitting || !isAccessible}
                  onClick={() => {
                    if (isCurrent) return;
                    if (isAccessible) moveSection(idx);
                    else validateCurrentSection();
                  }}
                  aria-current={isCurrent ? 'step' : undefined}
                  className={`flex shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-left text-xs transition-all select-none ${
                    isCurrent
                      ? 'border-primary bg-primary/10 font-semibold text-primary shadow-xs ring-1 ring-primary/20'
                      : isCompleted
                        ? 'border-primary/25 bg-primary/5 text-primary hover:bg-primary/10 cursor-pointer'
                        : isAccessible
                          ? 'border-border/80 bg-background text-foreground hover:bg-muted cursor-pointer'
                          : 'border-border/60 bg-muted/30 text-muted-foreground opacity-50 cursor-not-allowed'
                  }`}
                >
                  <span
                    className={`flex size-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                      isCurrent
                        ? 'bg-primary text-primary-foreground'
                        : isCompleted
                          ? 'bg-primary/20 text-primary'
                          : 'bg-muted text-muted-foreground'
                    }`}
                  >
                    {isCompleted ? <Check className="size-2.5" aria-hidden /> : idx + 1}
                  </span>
                  <span className="truncate max-w-[160px]">{sec.label}</span>
                </button>
              );
            })}
          </nav>
        )}
      </div>

      {/* Section Title */}
      {isMultiSection && currentSection && (
        <div className="px-1">
          <p className="text-xs font-semibold text-primary">ส่วนที่ {safeSectionIndex + 1}</p>
          <h3 className="mt-0.5 text-lg sm:text-xl font-bold text-foreground">
            {currentSection.label}
          </h3>
          {currentSection.description && (
            <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
              {currentSection.description}
            </p>
          )}
          <p className="mt-1 text-xs text-muted-foreground">
            ตอบแล้ว {sectionCompleted} / {sectionQuestions.length} ข้อในส่วนนี้
          </p>
        </div>
      )}

      {/* Question Cards */}
      <SurveyFields
        questions={sectionQuestions}
        sectionLabel={isMultiSection ? currentSection?.label : undefined}
        answers={answers}
        otherAnswers={otherAnswers}
        onChange={handleChange}
        onOtherChange={handleOtherChange}
        disabled={submitting}
        missingIds={missingIds}
        startIndex={sectionStartIndex}
        uploadFile={previewMode ? undefined : uploadFile}
        removeFile={previewMode ? undefined : removeFile}
      />

      {/* ยินยอมการเก็บข้อมูล (แสดงที่ส่วนสุดท้าย) */}
      {!isSignupMode && (!isMultiSection || safeSectionIndex === sections.length - 1) && (
        <label
          id="survey-consent"
          className={cn(
            'flex cursor-pointer items-start gap-3 rounded-2xl border px-4 py-3 text-sm transition-colors',
            consentMissing && !consent ? 'border-destructive/70 bg-destructive/[0.04]' : 'border-border/80 bg-card'
          )}
        >
          <input
            type="checkbox"
            checked={consent}
            disabled={submitting}
            onChange={(e) => {
              setConsent(e.target.checked);
              if (e.target.checked) {
                setConsentMissing(false);
                setError('');
              }
            }}
            className="mt-0.5 size-4 shrink-0 accent-[var(--primary)]"
          />
          <span className="leading-relaxed">
            ฉันรับทราบและยินยอมให้เก็บข้อมูลตามรายการด้านบน เพื่อใช้ประเมินผลกิจกรรม
            <span className="ml-1 text-destructive">*</span>
          </span>
        </label>
      )}

      {/* Validation / Submit Error */}
      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs sm:text-sm font-medium text-destructive"
        >
          <AlertCircle className="size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Navigation & Submit Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        {isMultiSection ? (
          <Button
            type="button"
            variant="outline"
            size="lg"
            disabled={safeSectionIndex === 0 || submitting}
            onClick={() => moveSection(safeSectionIndex - 1)}
            className="rounded-xl gap-1.5"
          >
            <ArrowLeft className="size-4" />
            ย้อนกลับ
          </Button>
        ) : (
          <div />
        )}

        {isMultiSection && safeSectionIndex < sections.length - 1 ? (
          <Button
            type="button"
            size="lg"
            disabled={submitting}
            onClick={() => {
              if (validateCurrentSection()) moveSection(safeSectionIndex + 1);
            }}
            className="rounded-xl gap-1.5 px-6"
          >
            ถัดไป
            <ArrowRight className="size-4" />
          </Button>
        ) : (
          <Button
            type="submit"
            size="lg"
            disabled={submitting}
            className={`rounded-xl gap-2 px-7 ${!isMultiSection ? 'w-full sm:w-auto' : ''}`}
          >
            {submitting ? (
              <>
                <Spinner size="sm" className="text-primary-foreground" />
                {isSignupMode ? 'กำลังส่งข้อมูล...' : 'กำลังส่งแบบประเมิน...'}
              </>
            ) : (
              <>
                <Send className="size-4" />
                {previewMode
                  ? isSignupMode
                    ? 'ทดลองส่งฟอร์ม'
                    : 'ทดลองส่งแบบประเมิน'
                  : isSignupMode
                    ? 'ส่งข้อมูล'
                    : 'ส่งแบบประเมิน'}
              </>
            )}
          </Button>
        )}
      </div>
    </form>
  );
}
