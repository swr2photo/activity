'use client';

import React, { useRef, useState } from 'react';
import { ImagePlus, RotateCcw, Trash2 } from 'lucide-react';
import { enqueueSnackbar } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import FormCover from '@/components/event/FormCover';
import type { AdminForm } from './shared';

const MAX_WIDTH = 1600;
const TARGET_BYTES = 380 * 1024;

/** รูปที่เลือกไว้แต่ยังไม่บันทึก — อัปโหลด/ลบจริงตอนกด “บันทึก” ของฟอร์ม */
export type PendingCover = { kind: 'upload'; dataUrl: string } | { kind: 'remove' } | null;

/** ย่อรูปในเบราว์เซอร์ → WebP (หรือ JPEG ถ้าเบราว์เซอร์ทำ WebP ไม่ได้) ให้ไฟล์เล็กก่อนอัปโหลด */
async function compress(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_WIDTH / bitmap.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const bytesOf = (dataUrl: string) => Math.ceil(((dataUrl.length - dataUrl.indexOf(',') - 1) * 3) / 4);
  for (const type of ['image/webp', 'image/jpeg']) {
    for (const q of [0.85, 0.75, 0.65, 0.55, 0.45]) {
      const url = canvas.toDataURL(type, q);
      if (!url.startsWith(`data:${type}`)) break; // เบราว์เซอร์ไม่รองรับชนิดนี้ → ลองชนิดถัดไป
      if (bytesOf(url) <= TARGET_BYTES) return url;
    }
  }
  return canvas.toDataURL('image/jpeg', 0.4);
}

/** เลือก/เปลี่ยน/ลบรูปหัวฟอร์ม — แสดงตัวอย่างทันที แต่บันทึกพร้อมการกด “บันทึก” ของฟอร์ม */
export default function CoverUploader({
  form,
  pending,
  onPendingChange,
}: {
  form: AdminForm;
  pending: PendingCover;
  onPendingChange: (p: PendingCover) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const savedUrl = form.coverVersion ? `/api/signup-cover/${form.slug}?v=${form.coverVersion}` : null;
  const shownUrl = pending?.kind === 'upload' ? pending.dataUrl : pending?.kind === 'remove' ? null : savedUrl;

  const pick = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      enqueueSnackbar('กรุณาเลือกไฟล์รูปภาพ', { variant: 'warning' });
      return;
    }
    setBusy(true);
    try {
      onPendingChange({ kind: 'upload', dataUrl: await compress(file) });
    } catch {
      enqueueSnackbar('อ่านรูปไม่ได้ — ลองใช้ไฟล์ JPG หรือ PNG', { variant: 'error' });
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-2">
      <div className="relative">
        <FormCover coverUrl={shownUrl} accent={form.accent} alt={form.title} className="aspect-[16/6] w-full rounded-xl border border-border" />
        {pending && (
          <span className="absolute left-2 top-2 rounded-full bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-white shadow">
            {pending.kind === 'upload' ? 'รูปใหม่ — ยังไม่บันทึก' : 'จะลบรูปเมื่อกดบันทึก'}
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void pick(f);
          }}
        />
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => inputRef.current?.click()} className="motion-trigger">
          <ImagePlus className="mi mi-pop h-4 w-4" />
          {busy ? 'กำลังเตรียมรูป…' : shownUrl ? 'เปลี่ยนรูป' : 'เลือกรูป'}
        </Button>
        {shownUrl && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => onPendingChange(savedUrl ? { kind: 'remove' } : null)}
            className="text-rose-600 hover:bg-rose-500/10 hover:text-rose-600"
          >
            <Trash2 className="h-4 w-4" />
            ลบรูป
          </Button>
        )}
        {pending && (
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => onPendingChange(null)}>
            <RotateCcw className="h-4 w-4" />
            ยกเลิก
          </Button>
        )}
        <span className="text-[11px] text-muted-foreground">แนวนอน เช่น 1600×600 · ย่อให้อัตโนมัติ · กด “บันทึก” ด้านบนเพื่อใช้รูป</span>
      </div>
    </div>
  );
}
