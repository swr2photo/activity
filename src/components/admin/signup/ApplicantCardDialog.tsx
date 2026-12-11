'use client';

/** ดูบัตรเข้างานของผู้สมัครคนหนึ่ง (แอดมิน) — ใช้ดีไซน์ที่บันทึกไว้ ดาวน์โหลด PNG ได้ */
import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, IdCard } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import EventCard from '@/components/event/EventCard';
import type { CardDesign, CardHolder } from '@/lib/eventCardDesign';
import { formatThai } from '@/lib/datetime';
import { api } from './shared';

export type CardPreviewResp = { design: CardDesign; holder: CardHolder | null; note: string | null; checkedInAt: string | null };

export function fetchApplicantCard(eventKey: string, formId: string, appId: number, design?: CardDesign) {
  return api<CardPreviewResp>(`/api/admin/events/${encodeURIComponent(eventKey)}/card/preview`, {
    method: 'POST',
    body: JSON.stringify({ formId, appId, ...(design ? { design } : {}) }),
  });
}

export function CardPreviewNotes({ data }: { data: CardPreviewResp }) {
  return (
    <div className="space-y-2">
      {data.note && (
        <p className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {data.note}
        </p>
      )}
      {data.checkedInAt && (
        <p className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-3.5 w-3.5" />
          เช็กอินแล้วเมื่อ {formatThai(new Date(data.checkedInAt), { dateStyle: 'medium', timeStyle: 'short' })}
        </p>
      )}
    </div>
  );
}

export default function ApplicantCardDialog({
  eventKey,
  formId,
  appId,
  name,
  onClose,
}: {
  eventKey: string;
  formId: string;
  appId: number;
  name: string;
  onClose: () => void;
}) {
  const [data, setData] = useState<CardPreviewResp | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    fetchApplicantCard(eventKey, formId, appId).then(
      (d) => alive && setData(d),
      (e: unknown) => alive && setError(e instanceof Error ? e.message : 'โหลดบัตรไม่สำเร็จ')
    );
    return () => {
      alive = false;
    };
  }, [eventKey, formId, appId]);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <IdCard className="h-5 w-5 text-primary" />
            บัตรเข้างานของ {name}
          </DialogTitle>
          <DialogDescription>หน้าตาเดียวกับที่ผู้สมัครเห็น — ดาวน์โหลดเป็นรูปได้</DialogDescription>
        </DialogHeader>
        {error ? (
          <p className="text-sm font-semibold text-rose-600">{error}</p>
        ) : !data ? (
          <Skeleton className="mx-auto aspect-[16/25] w-full max-w-[340px] rounded-[23px]" />
        ) : (
          <div className="space-y-3">
            <CardPreviewNotes data={data} />
            {data.holder ? (
              <div className="flex justify-center">
                <EventCard design={data.design} holder={data.holder} />
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">สร้างบัตรของผู้สมัครนี้ไม่ได้</p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
