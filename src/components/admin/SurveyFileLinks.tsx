'use client';

/** ไฟล์ที่ผู้ตอบอัปโหลด (คำถามอัปโหลดไฟล์) — เปิด/ดาวน์โหลดผ่าน API ของแอดมิน (ต้องล็อกอินแอดมิน) */
import React, { useState } from 'react';
import { Download, FileText, ImageIcon, Loader2 } from 'lucide-react';
import { getAdminIdToken } from '@/lib/adminApiClient';
import { enqueueSnackbar } from '@/lib/toast';
import { surveyFileName } from '@/lib/surveyModel';

export async function openSurveyFile(path: string) {
  // เปิดหน้าต่างก่อน (กันเบราว์เซอร์บล็อกป๊อปอัป) แล้วค่อยใส่ไฟล์
  const win = window.open('', '_blank');
  try {
    const res = await fetch(`/api/admin/surveys/file?path=${encodeURIComponent(path)}`, {
      headers: { Authorization: `Bearer ${await getAdminIdToken()}` },
      cache: 'no-store',
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error || 'เปิดไฟล์ไม่สำเร็จ');
    const url = URL.createObjectURL(await res.blob());
    const inline = /^(image\/|application\/pdf)/.test(res.headers.get('content-type') || '');
    if (inline && win) {
      win.location.href = url;
    } else {
      win?.close();
      const a = document.createElement('a');
      a.href = url;
      a.download = surveyFileName(path);
      a.click();
    }
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (e) {
    win?.close();
    enqueueSnackbar(e instanceof Error ? e.message : 'เปิดไฟล์ไม่สำเร็จ', { variant: 'error' });
  }
}

export default function SurveyFileLinks({ files }: { files: string[] }) {
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <span className="flex flex-wrap gap-1.5">
      {files.map((p) => {
        const name = surveyFileName(p);
        const isImg = /\.(jpe?g|png|webp|heic|heif)$/i.test(name);
        return (
          <button
            key={p}
            type="button"
            disabled={busy === p}
            onClick={async () => {
              setBusy(p);
              await openSurveyFile(p);
              setBusy(null);
            }}
            className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-2 py-1 text-[11px] font-semibold text-primary hover:bg-primary/10"
          >
            {busy === p ? <Loader2 className="size-3.5 animate-spin" /> : isImg ? <ImageIcon className="size-3.5" /> : <FileText className="size-3.5" />}
            <span className="truncate">{name}</span>
            <Download className="size-3 opacity-60" />
          </button>
        );
      })}
    </span>
  );
}
