'use client';

import React, { useRef, useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { enqueueSnackbar } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import FormCover from '@/components/event/FormCover';
import { api, type AdminForm } from './shared';

const MAX_WIDTH = 1600;
const TARGET_BYTES = 380 * 1024;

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

/** อัปโหลด/เปลี่ยน/ลบรูปหัวฟอร์ม (บันทึกทันที ไม่ต้องกดบันทึกฟอร์ม) */
export default function CoverUploader({ form, onFormChange }: { form: AdminForm; onFormChange: (f: AdminForm) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const coverUrl = form.coverVersion ? `/api/signup-cover/${form.slug}?v=${form.coverVersion}` : null;

  const upload = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      enqueueSnackbar('กรุณาเลือกไฟล์รูปภาพ', { variant: 'warning' });
      return;
    }
    setBusy(true);
    try {
      const dataUrl = await compress(file);
      const res = await api<{ form: AdminForm }>(`/api/admin/signup-forms/${form.id}/cover`, { method: 'POST', body: JSON.stringify({ dataUrl }) });
      onFormChange({ ...form, coverVersion: res.form.coverVersion });
      enqueueSnackbar('อัปโหลดรูปหัวฟอร์มแล้ว', { variant: 'success' });
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'อัปโหลดรูปไม่สำเร็จ (ลองใช้ไฟล์ JPG/PNG)', { variant: 'error' });
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      const res = await api<{ form: AdminForm }>(`/api/admin/signup-forms/${form.id}/cover`, { method: 'DELETE' });
      onFormChange({ ...form, coverVersion: res.form.coverVersion });
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'ลบรูปไม่สำเร็จ', { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <FormCover coverUrl={coverUrl} accent={form.accent} alt={form.title} className="aspect-[16/6] w-full rounded-xl border border-border" />
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void upload(f);
          }}
        />
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => inputRef.current?.click()} className="motion-trigger">
          <ImagePlus className="mi mi-pop h-4 w-4" />
          {busy ? 'กำลังอัปโหลด…' : coverUrl ? 'เปลี่ยนรูป' : 'อัปโหลดรูป'}
        </Button>
        {coverUrl && (
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void remove()} className="text-rose-600 hover:bg-rose-500/10 hover:text-rose-600">
            <Trash2 className="h-4 w-4" />
            ลบรูป
          </Button>
        )}
        <span className="text-[11px] text-muted-foreground">แนวนอน (เช่น 1600×600) · ย่อให้อัตโนมัติ · ไม่มีรูปจะใช้กราฟิกตามโทนสี</span>
      </div>
    </div>
  );
}
