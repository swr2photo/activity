'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  Film,
  Image as ImageIcon,
  ImagePlus,
  Link2,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { adminStorage } from '@/lib/firebaseAdminStorage';
import HeroCover from '@/components/HeroCover';
import {
  DEFAULT_HERO_COVER_SETTINGS,
  resolveHeroCover,
  type HeroCoverOverlay,
  type HeroCoverPosition,
  type HeroCoverSettings,
  type HeroCoverType,
} from '@/lib/heroCover';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

type Props = {
  value: HeroCoverSettings;
  onChange: (next: HeroCoverSettings) => void;
  onNotice?: (notice: { type: 'success' | 'destructive'; text: string }) => void;
};

const MAX_IMAGE_WIDTH = 1920;
const TARGET_IMAGE_BYTES = 380 * 1024;
const MAX_VIDEO_BYTES = 30 * 1024 * 1024;

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, b64] = dataUrl.split(',');
  const mime = /^data:([^;]+);base64$/.exec(header)?.[1] || 'image/jpeg';
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/** ย่อรูปภาพในเบราว์เซอร์ (สูงสุด 1920px, เป้าหมาย <= 380KB WebP/JPEG) */
async function compressHeroImage(file: File): Promise<{ dataUrl: string; blob: Blob; mime: string }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_IMAGE_WIDTH / Math.max(bitmap.width, 1));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('ไม่สามารถเตรียมรูปภาพได้');
  }
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const bytesOf = (url: string) => Math.ceil(((url.length - url.indexOf(',') - 1) * 3) / 4);
  for (const mime of ['image/webp', 'image/jpeg'] as const) {
    for (const q of [0.86, 0.76, 0.66, 0.56, 0.46]) {
      const url = canvas.toDataURL(mime, q);
      if (!url.startsWith(`data:${mime}`)) break;
      if (bytesOf(url) <= TARGET_IMAGE_BYTES) {
        return { dataUrl: url, blob: dataUrlToBlob(url), mime };
      }
    }
  }
  const fallbackUrl = canvas.toDataURL('image/jpeg', 0.42);
  return { dataUrl: fallbackUrl, blob: dataUrlToBlob(fallbackUrl), mime: 'image/jpeg' };
}

/** อัปโหลดรูปขึ้น Firebase Storage (banners/system/...) — หากไม่ได้เปิด Storage จะใช้รูปย่ออัตโนมัติแทน */
async function uploadHeroImage(file: File, prefix: 'hero_cover' | 'hero_poster'): Promise<string> {
  const { dataUrl, blob, mime } = await compressHeroImage(file);
  const ext = mime === 'image/webp' ? 'webp' : 'jpg';
  try {
    const path = `banners/system/${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`;
    const storageRef = ref(adminStorage, path);
    await uploadBytes(storageRef, blob, {
      contentType: mime,
      cacheControl: 'public,max-age=31536000',
    });
    return await getDownloadURL(storageRef);
  } catch {
    // Fallback เมื่อยังไม่ได้เปิด Firebase Storage billing — เก็บรูปที่ย่อแล้วลงการตั้งค่าแทน
    return dataUrl;
  }
}

async function uploadHeroVideo(file: File): Promise<string> {
  if (file.size > MAX_VIDEO_BYTES) {
    throw new Error('ไฟล์วิดีโอใหญ่เกิน 30MB — แนะนำบีบอัดหรือวางลิงก์วิดีโอตรงแทน');
  }
  const ext = file.type === 'video/webm' ? 'webm' : 'mp4';
  const path = `banners/system/hero_video_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`;
  const storageRef = ref(adminStorage, path);
  await uploadBytes(storageRef, file, {
    contentType: file.type || 'video/mp4',
    cacheControl: 'public,max-age=31536000',
  });
  return await getDownloadURL(storageRef);
}

const MODE_OPTIONS: {
  value: HeroCoverType;
  label: string;
  desc: string;
  icon: typeof Sparkles;
}[] = [
  { value: 'default', label: 'ค่าเริ่มต้น', desc: 'ใช้ภาพปกมาตรฐานของเว็บ', icon: Sparkles },
  { value: 'image', label: 'รูปภาพ', desc: 'อัปโหลดหรือวางลิงก์รูป', icon: ImageIcon },
  { value: 'video', label: 'วิดีโอ', desc: 'วิดีโอพื้นหลัง MP4 / WebM', icon: Film },
];

const OVERLAY_OPTIONS: { value: HeroCoverOverlay; label: string }[] = [
  { value: 'light', label: 'เบา' },
  { value: 'medium', label: 'กลาง (แนะนำ)' },
  { value: 'strong', label: 'เข้ม' },
];

const POSITION_OPTIONS: { value: HeroCoverPosition; label: string }[] = [
  { value: 'top', label: 'ด้านบน' },
  { value: 'center', label: 'กึ่งกลาง' },
  { value: 'bottom', label: 'ด้านล่าง' },
];

export default function HeroCoverSettingsSection({ value, onChange, onNotice }: Props) {
  const imageInputRef = useRef<HTMLInputElement>(null);
  const posterInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState<'image' | 'poster' | 'video' | null>(null);

  const previewCover = useMemo(() => resolveHeroCover(value), [value]);

  const patch = (partial: Partial<HeroCoverSettings>) => {
    onChange({ ...value, ...partial });
  };

  const handleImageFile = async (file: File, target: 'image' | 'poster') => {
    if (!file.type.startsWith('image/')) {
      onNotice?.({ type: 'destructive', text: 'กรุณาเลือกไฟล์รูปภาพ (JPG, PNG หรือ WebP)' });
      return;
    }
    setUploading(target);
    try {
      const url = await uploadHeroImage(file, target === 'image' ? 'hero_cover' : 'hero_poster');
      if (target === 'image') {
        patch({ type: 'image', imageUrl: url });
      } else {
        patch({ posterUrl: url });
      }
      onNotice?.({
        type: 'success',
        text: 'อัปโหลดรูปภาพเรียบร้อยแล้ว — กด "บันทึกการตั้งค่า" ด้านล่างเพื่อใช้งานบนหน้าแรก',
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'ไม่สามารถอ่านไฟล์รูปภาพได้';
      onNotice?.({ type: 'destructive', text: msg });
    } finally {
      setUploading(null);
      if (target === 'image' && imageInputRef.current) imageInputRef.current.value = '';
      if (target === 'poster' && posterInputRef.current) posterInputRef.current.value = '';
    }
  };

  const handleVideoFile = async (file: File) => {
    if (!['video/mp4', 'video/webm'].includes(file.type)) {
      onNotice?.({ type: 'destructive', text: 'รองรับเฉพาะไฟล์วิดีโอ .mp4 หรือ .webm' });
      return;
    }
    setUploading('video');
    try {
      const url = await uploadHeroVideo(file);
      patch({ type: 'video', videoUrl: url });
      onNotice?.({
        type: 'success',
        text: 'อัปโหลดวิดีโอเรียบร้อยแล้ว — กด "บันทึกการตั้งค่า" ด้านล่างเพื่อใช้งานบนหน้าแรก',
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      onNotice?.({
        type: 'destructive',
        text: msg.includes('30MB')
          ? msg
          : 'อัปโหลดไฟล์วิดีโอไม่สำเร็จ (Firebase Storage อาจยังไม่เปิดใช้งาน) — สามารถวางลิงก์วิดีโอ .mp4/.webm โดยตรงแทนได้',
      });
    } finally {
      setUploading(null);
      if (videoInputRef.current) videoInputRef.current.value = '';
    }
  };

  const isInlineImage = Boolean(value.imageUrl?.startsWith('data:image/'));
  const isInlinePoster = Boolean(value.posterUrl?.startsWith('data:image/'));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">ปกหน้าแรกเว็บไซต์ (Hero Cover)</h3>
          <p className="text-sm text-muted-foreground">
            เปลี่ยนภาพหรือวิดีโอพื้นหลังเต็มจอของหน้าแรก พร้อมปรับความเข้มเงาและตำแหน่งโฟกัสได้ทันที
          </p>
        </div>
        {value.type !== 'default' && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onChange({ ...DEFAULT_HERO_COVER_SETTINGS })}
            className="gap-1.5 text-muted-foreground hover:text-foreground"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            รีเซ็ตเป็นค่าเริ่มต้น
          </Button>
        )}
      </div>

      {/* ตัวอย่างปกแบบเรียลไทม์ */}
      <div className="relative aspect-[21/9] w-full overflow-hidden rounded-2xl border border-slate-200 bg-[#050914] shadow-sm sm:aspect-[24/9]">
        <HeroCover cover={previewCover} preview showVideoControls={false} />

        {/* แถบเมนูจำลองด้านบน */}
        <div
          aria-hidden
          className="pointer-events-none relative z-10 flex items-center justify-between px-4 pt-2.5 sm:px-5"
        >
          <span className="text-[10px] font-black tracking-wider text-white/95 drop-shadow">
            SCC <span className="ml-0.5 rounded bg-primary px-1 py-0.5 text-[8px]">EVENT</span>
          </span>
          <span className="rounded-full border border-white/20 bg-slate-950/35 px-2.5 py-0.5 text-[10px] font-semibold text-white/85 backdrop-blur-md">
            {previewCover.mode === 'video' ? 'วิดีโอ' : 'รูปภาพ'}
          </span>
        </div>

        {/* ข้อความปกจำลองกึ่งกลาง + ช่องค้นหา */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center px-5 pt-4 text-center"
        >
          <p className="font-display text-[9px] font-bold uppercase tracking-[0.22em] text-emerald-300">
            PSU SCC EVENTS
          </p>
          <p className="mt-1 font-display text-base font-bold leading-tight text-white drop-shadow sm:text-xl">
            ระบบจัดการกิจกรรม <span className="text-gradient-hero">SCC</span>
          </p>
          <p className="mt-0.5 hidden text-[10px] text-slate-200/90 sm:block">
            ค้นพบและลงทะเบียนกิจกรรมชุมนุมคอมพิวเตอร์ คณะวิทยาศาสตร์ ม.อ.
          </p>
          <div className="mt-2.5 flex h-7 w-full max-w-[260px] items-center gap-1.5 rounded-lg bg-[#ffffff] px-2.5 text-[10px] text-slate-400 shadow sm:h-8 sm:max-w-[300px]">
            <Search className="h-3 w-3 shrink-0 text-slate-400" />
            <span>ค้นหากิจกรรมหรือสถานที่...</span>
          </div>
        </div>
      </div>

      {/* เลือกรูปแบบปก */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        {MODE_OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const active = value.type === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => patch({ type: opt.value })}
              className={cn(
                'flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 text-left transition-all',
                active
                  ? 'border-primary bg-primary/5 ring-2 ring-primary/15'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              )}
            >
              <span
                className={cn(
                  'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
                  active ? 'bg-primary text-primary-foreground' : 'bg-slate-100 text-slate-600'
                )}
              >
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-bold">{opt.label}</span>
                <span className="block text-xs text-muted-foreground">{opt.desc}</span>
              </span>
            </button>
          );
        })}
      </div>

      {/* ตั้งค่าเฉพาะโหมดรูปภาพ */}
      {value.type === 'image' && (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={imageInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImageFile(file, 'image');
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={uploading !== null}
              onClick={() => imageInputRef.current?.click()}
              className="gap-1.5"
            >
              <ImagePlus className="h-4 w-4" />
              {uploading === 'image' ? 'กำลังอัปโหลดรูป...' : 'อัปโหลดรูปภาพปก'}
            </Button>
            {value.imageUrl && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={uploading !== null}
                onClick={() => patch({ imageUrl: '' })}
                className="gap-1.5 text-rose-600 hover:bg-rose-500/10 hover:text-rose-600"
              >
                <Trash2 className="h-4 w-4" />
                ล้างรูป
              </Button>
            )}
            <span className="text-xs text-muted-foreground">
              แนะนำแนวนอน 16:9 (1920×1080) · ย่อขนาดให้อัตโนมัติ
            </span>
          </div>

          <div className="space-y-1.5">
            <Label className="flex items-center gap-1.5 text-xs">
              <Link2 className="h-3.5 w-3.5" />
              หรือวางลิงก์รูปภาพ (URL)
            </Label>
            {isInlineImage ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
                <span className="font-semibold">ใช้รูปที่อัปโหลดแล้ว (บีบอัดพร้อมบันทึก)</span>
                <button
                  type="button"
                  onClick={() => patch({ imageUrl: '' })}
                  className="font-bold underline hover:opacity-80"
                >
                  เปลี่ยนเป็นลิงก์ URL
                </button>
              </div>
            ) : (
              <Input
                type="url"
                placeholder="https://example.com/hero-cover.jpg หรือ /hero-cover.jpg"
                value={value.imageUrl || ''}
                onChange={(e) => patch({ imageUrl: e.target.value })}
              />
            )}
          </div>
        </div>
      )}

      {/* ตั้งค่าเฉพาะโหมดวิดีโอ */}
      {value.type === 'video' && (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={videoInputRef}
                type="file"
                accept="video/mp4,video/webm"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleVideoFile(file);
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={uploading !== null}
                onClick={() => videoInputRef.current?.click()}
                className="gap-1.5"
              >
                <Upload className="h-4 w-4" />
                {uploading === 'video' ? 'กำลังอัปโหลดวิดีโอ...' : 'อัปโหลดวิดีโอ (.mp4 / .webm)'}
              </Button>
              {value.videoUrl && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={uploading !== null}
                  onClick={() => patch({ videoUrl: '' })}
                  className="gap-1.5 text-rose-600 hover:bg-rose-500/10 hover:text-rose-600"
                >
                  <Trash2 className="h-4 w-4" />
                  ล้างวิดีโอ
                </Button>
              )}
              <span className="text-xs text-muted-foreground">
                เล่นวนอัตโนมัติแบบปิดเสียง · แนะนำไฟล์ไม่เกิน 15–30MB
              </span>
            </div>

            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5 text-xs">
                <Link2 className="h-3.5 w-3.5" />
                ลิงก์วิดีโอโดยตรง (.mp4 หรือ .webm)
              </Label>
              <Input
                type="url"
                placeholder="https://example.com/campus-hero.mp4"
                value={value.videoUrl || ''}
                onChange={(e) => patch({ videoUrl: e.target.value })}
              />
            </div>
          </div>

          <div className="space-y-2 border-t border-slate-200 pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={posterInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleImageFile(file, 'poster');
                }}
              />
              <Label className="text-xs font-semibold">ภาพโปสเตอร์สำรอง (แสดงระหว่างโหลดวิดีโอ / โหมดประหยัดเน็ต)</Label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={uploading !== null}
                onClick={() => posterInputRef.current?.click()}
                className="gap-1.5"
              >
                <ImagePlus className="h-4 w-4" />
                {uploading === 'poster' ? 'กำลังอัปโหลด...' : 'อัปโหลดภาพโปสเตอร์'}
              </Button>
              {value.posterUrl && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={uploading !== null}
                  onClick={() => patch({ posterUrl: '' })}
                  className="gap-1.5 text-rose-600 hover:bg-rose-500/10 hover:text-rose-600"
                >
                  <Trash2 className="h-4 w-4" />
                  ใช้ภาพเริ่มต้น
                </Button>
              )}
            </div>
            {isInlinePoster ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
                <span className="font-semibold">ใช้ภาพโปสเตอร์ที่อัปโหลดแล้ว</span>
                <button
                  type="button"
                  onClick={() => patch({ posterUrl: '' })}
                  className="font-bold underline hover:opacity-80"
                >
                  ล้างภาพโปสเตอร์
                </button>
              </div>
            ) : (
              <Input
                type="url"
                placeholder="เว้นว่างไว้เพื่อใช้ภาพปกเริ่มต้น (/hero-cover.jpg)"
                value={value.posterUrl || ''}
                onChange={(e) => patch({ posterUrl: e.target.value })}
              />
            )}
          </div>
        </div>
      )}

      {/* ปรับความเข้มเงาและจุดโฟกัส */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label className="text-xs font-semibold">ความเข้มเงาทับพื้นหลัง (เพื่อความชัดของตัวหนังสือ)</Label>
          <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-1">
            {OVERLAY_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => patch({ overlay: opt.value })}
                className={cn(
                  'cursor-pointer rounded-lg px-2 py-2 text-xs font-semibold transition-colors',
                  (value.overlay || 'medium') === opt.value
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <Label className="text-xs font-semibold">ตำแหน่งโฟกัสภาพ/วิดีโอ</Label>
          <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-1">
            {POSITION_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => patch({ position: opt.value })}
                className={cn(
                  'cursor-pointer rounded-lg px-2 py-2 text-xs font-semibold transition-colors',
                  (value.position || 'center') === opt.value
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
