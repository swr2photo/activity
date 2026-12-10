'use client';

import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { notify, type NoticeVariant } from '@/lib/notify';
import SccMascot, { type MascotMood } from '@/components/graphics/SccMascot';

export type ConfirmVariant = 'default' | 'destructive' | 'warning' | 'info';

export type ConfirmOptions = {
  title: string;
  description?: React.ReactNode;
  confirmText?: string;
  cancelText?: string;
  /** ซ่อนปุ่มยกเลิก — ใช้เป็นกล่องแจ้งเตือนกดตกลงอย่างเดียว */
  alertOnly?: boolean;
  variant?: ConfirmVariant;
};

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn | null>(null);

const VARIANT_UI: Record<
  ConfirmVariant,
  { mood: MascotMood; stageClass: string; confirmClass: string }
> = {
  default: {
    mood: 'info',
    stageClass: 'from-sky-500/12 via-blue-500/5 to-transparent',
    confirmClass: 'bg-primary hover:bg-primary/90 text-primary-foreground',
  },
  destructive: {
    mood: 'error',
    stageClass: 'from-rose-500/14 via-rose-500/5 to-transparent',
    confirmClass: 'bg-rose-600 hover:bg-rose-700 text-[#ffffff]',
  },
  warning: {
    mood: 'warning',
    stageClass: 'from-amber-500/15 via-amber-500/5 to-transparent',
    confirmClass: 'bg-amber-600 hover:bg-amber-700 text-[#ffffff]',
  },
  info: {
    mood: 'info',
    stageClass: 'from-sky-500/14 via-cyan-500/5 to-transparent',
    confirmClass: 'bg-sky-600 hover:bg-sky-700 text-[#ffffff]',
  },
};

export function ConfirmDialogProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolverRef = useRef<((value: boolean) => void) | null>(null);

  const settle = useCallback((value: boolean) => {
    resolverRef.current?.(value);
    resolverRef.current = null;
    setOpen(false);
  }, []);

  const confirm = useCallback<ConfirmFn>((opts) => {
    // ปิดคิวเก่าถ้ามี (กันค้าง)
    resolverRef.current?.(false);
    return new Promise<boolean>((resolve) => {
      resolverRef.current = resolve;
      setOptions({
        confirmText: opts.alertOnly ? 'ตกลง' : 'ยืนยัน',
        cancelText: 'ยกเลิก',
        variant: opts.alertOnly ? 'info' : 'default',
        ...opts,
      });
      setOpen(true);
    });
  }, []);

  const variant = options?.variant ?? 'default';
  const ui = VARIANT_UI[variant];

  const value = useMemo(() => confirm, [confirm]);

  return (
    <ConfirmContext.Provider value={value}>
      {children}

      <DialogPrimitive.Root
        open={open}
        onOpenChange={(next) => {
          if (!next) settle(false);
        }}
      >
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-[100] bg-slate-950/55 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
          <DialogPrimitive.Content
            className={cn(
              'fixed left-1/2 top-1/2 z-[101] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-hidden',
              'rounded-3xl border border-border bg-background shadow-2xl outline-none',
              'data-[state=open]:animate-in data-[state=closed]:animate-out',
              'data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
              'data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95'
            )}
            onOpenAutoFocus={(e) => {
              // โฟกัสปุ่มยืนยันแทน X
              e.preventDefault();
              const el = document.getElementById('app-confirm-primary');
              el?.focus();
            }}
          >
            <div className={cn('bg-gradient-to-b px-6 pt-6 pb-2', ui.stageClass)}>
              <div className="flex flex-col items-center gap-3 text-center sm:flex-row sm:items-center sm:text-left">
                <SccMascot mood={ui.mood} className="h-20 w-20 shrink-0" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <DialogPrimitive.Title className="font-display text-lg font-bold leading-snug text-foreground">
                    {options?.title}
                  </DialogPrimitive.Title>
                  {options?.description && (
                    <DialogPrimitive.Description className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
                      {options.description}
                    </DialogPrimitive.Description>
                  )}
                </div>
              </div>
            </div>

            <div className={cn(
              'flex flex-col-reverse gap-2 px-6 pb-6 pt-4 sm:flex-row sm:justify-end',
              options?.alertOnly && 'sm:justify-center'
            )}>
              {!options?.alertOnly && (
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-xl sm:min-w-[104px]"
                  onClick={() => settle(false)}
                >
                  {options?.cancelText || 'ยกเลิก'}
                </Button>
              )}
              <Button
                id="app-confirm-primary"
                type="button"
                className={cn('rounded-xl font-display font-bold sm:min-w-[104px]', ui.confirmClass)}
                onClick={() => settle(true)}
              >
                {options?.confirmText || 'ยืนยัน'}
              </Button>
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </ConfirmContext.Provider>
  );
}

/** ยืนยันก่อนทำกระบวนการ — คืน true เมื่อกดยืนยัน */
export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext);
  if (!ctx) {
    throw new Error('useConfirm ต้องอยู่ภายใน ConfirmDialogProvider');
  }
  return ctx;
}

const ALERT_TO_NOTICE: Record<ConfirmVariant, NoticeVariant> = {
  default: 'info',
  info: 'info',
  warning: 'warning',
  destructive: 'error',
};

/**
 * แจ้งเตือนข้อความเดียว (แทน alert) — แสดงในแถบสถานะ ไม่เด้งกล่องบังหน้าจอ
 * ยังคืน Promise เหมือนเดิม เพื่อให้โค้ดที่ await อยู่ทำงานต่อได้ทันที
 */
export function useAlertDialog() {
  return useCallback(
    async (title: string, description?: React.ReactNode, variant: ConfirmVariant = 'info') => {
      notify({
        title,
        description: typeof description === 'string' ? description : undefined,
        variant: ALERT_TO_NOTICE[variant],
      });
    },
    []
  );
}
