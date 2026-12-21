'use client';

/**
 * แบบประเมินกิจกรรมในหน้าต่างใหม่ (popup)
 * - การ์ดเรียกให้ทำแบบประเมิน + เปิดหน้าต่างอัตโนมัติครั้งแรกที่เปิดให้ทำ (ต่อกิจกรรม ต่อแท็บ)
 * - มือถือ: เต็มจอ / คอม-iPad: หน้าต่างกลางจอ — ปิดแล้วคำตอบยังอยู่ (ฉบับร่างบันทึกอัตโนมัติ)
 */
import React, { useEffect, useState } from 'react';
import { ClipboardList, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import SurveyForm from './SurveyForm';
import type { SurveyConfig } from '@/lib/surveyModel';
import { EXTERNAL_PROVIDER_LABELS } from '@/lib/externalSurveyCore';

type Props = React.ComponentProps<typeof SurveyForm> & {
  activityName?: string;
  /** เปิดหน้าต่างให้เองครั้งแรก */
  autoOpen?: boolean;
};

const seenKey = (code: string) => `survey-popup-seen:${code.toUpperCase()}`;

export default function SurveyPopup({ activityName, autoOpen = true, onCompleted, ...formProps }: Props) {
  const [open, setOpen] = useState(false);
  const cfg: SurveyConfig = formProps.surveyConfig;
  const count = cfg.questions?.length ?? 0;
  const ext = cfg.externalForm?.enabled && cfg.externalForm.formUrl?.trim() ? cfg.externalForm : null;
  const extLabel = ext ? EXTERNAL_PROVIDER_LABELS[ext.provider] : null;

  useEffect(() => {
    if (!autoOpen) return;
    const key = seenKey(formProps.activityCode);
    try {
      if (window.sessionStorage.getItem(key)) return;
    } catch {
      /* โหมดส่วนตัว */
    }
    // จดว่าเปิดแล้วตอนเปิดจริง (กัน effect รันซ้ำแล้วไม่เปิด)
    const id = window.setTimeout(() => {
      try {
        window.sessionStorage.setItem(key, '1');
      } catch {
        /* โหมดส่วนตัว */
      }
      setOpen(true);
    }, 400);
    return () => window.clearTimeout(id);
  }, [autoOpen, formProps.activityCode]);

  return (
    <>
      <div className="flex flex-col gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/[0.07] p-4 sm:flex-row sm:items-center">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-700 dark:text-amber-300">
          <ClipboardList className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-extrabold text-foreground">{cfg.title?.trim() || 'แบบประเมินกิจกรรมเปิดแล้ว'}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {ext?.mode === 'direct_gate'
              ? `เชื่อมกับ ${extLabel} · เปิดทำและยืนยันการส่งได้ทันที`
              : `${count} ข้อ${extLabel ? ` · เชื่อมกับ ${extLabel}` : ''} · ใช้เวลาไม่กี่นาที · ปิดหน้าต่างระหว่างทำได้ คำตอบบันทึกไว้ให้`}
          </p>
        </div>
        <Button onClick={() => setOpen(true)} className="h-11 rounded-xl px-5 font-bold">
          ทำแบบประเมิน
        </Button>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="flex h-[100dvh] max-h-[100dvh] w-full max-w-none flex-col gap-0 overflow-hidden rounded-none border-0 p-0 sm:h-auto sm:max-h-[92dvh] sm:border sm:w-[calc(100%-2rem)] sm:max-w-3xl sm:rounded-3xl [&>button]:hidden"
          onInteractOutside={(e) => e.preventDefault()}
        >
          <div className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-3 sm:px-6">
            <ClipboardList className="size-5 shrink-0 text-primary" />
            <div className="min-w-0 flex-1">
              <DialogTitle className="truncate text-base font-extrabold">แบบประเมินกิจกรรม</DialogTitle>
              <DialogDescription className="truncate text-xs">{activityName || formProps.activityCode}</DialogDescription>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="ปิดหน้าต่าง (คำตอบยังอยู่)"
              className="rounded-full p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <X className="size-5" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto bg-[var(--page-bg,transparent)] px-3 py-4 sm:px-6 sm:py-5">
            <SurveyForm
              {...formProps}
              onCompleted={() => {
                setOpen(false);
                onCompleted();
              }}
            />
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
