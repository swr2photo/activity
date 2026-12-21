'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image as ImageIcon, RefreshCw, Sparkles, Wand2 } from 'lucide-react';
import { adminAuth as auth } from '@/lib/firebaseAdminClient';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Spinner } from '@/components/ui/spinner';
import { CustomSelect } from '@/components/ui/custom-select';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { AIImageProviderId, AspectRatioKey } from '@/app/api/ai-image/route';
import { Skeleton } from '@/components/ui/skeleton';

export type MagnificAspectRatio = AspectRatioKey;

interface ProviderInfo {
  id: AIImageProviderId;
  label: string;
  description: string;
  envVar: string;
  configured: boolean;
  freeFallback?: boolean;
  models: { value: string; label: string; badge?: string }[];
}

export interface AIImageDialogProps {
  open: boolean;
  onClose: () => void;
  /** เรียกเมื่อผู้ใช้กด "ใช้รูปภาพนี้" — file คือไฟล์รูปที่สร้างสำเร็จ */
  onUseImage: (file: File, objectUrl: string) => void | Promise<void>;
  title?: string;
  useButtonLabel?: string;
  initialPrompt?: string;
  initialRatio?: AspectRatioKey;
}

const ASPECT_OPTIONS: { value: AspectRatioKey; label: string; description: string }[] = [
  { value: 'widescreen_16_9', label: '16:9 แนวนอนกว้าง', description: 'แนะนำสำหรับแบนเนอร์กิจกรรมและจอแสดงผล' },
  { value: 'classic_4_3', label: '4:3 แนวนอนคลาสสิก', description: 'เหมาะกับรูปประกอบรายละเอียด' },
  { value: 'square_1_1', label: '1:1 จัตุรัส', description: 'เหมาะกับโพสต์ทั่วไปและไอคอน' },
  { value: 'social_post_4_5', label: '4:5 แนวตั้งโซเชียล', description: 'เหมาะกับโปสเตอร์แนวตั้ง' },
  { value: 'social_story_9_16', label: '9:16 สตอรี่เต็มจอ', description: 'เหมาะกับหน้าจอมือถือแนวตั้ง' },
];

const STYLE_CHIPS: { value: string; label: string }[] = [
  { value: 'auto', label: 'อัตโนมัติ' },
  { value: 'poster', label: 'โปสเตอร์โมเดิร์น' },
  { value: 'minimal', label: 'มินิมอลคลีน' },
  { value: 'photo', label: 'ภาพถ่ายสมจริง' },
  { value: '3d', label: 'ภาพ 3D' },
  { value: 'scifi', label: 'วิทย์ / เทคโนโลยี' },
];

const FALLBACK_PROVIDERS: ProviderInfo[] = [
  {
    id: 'pollinations',
    label: 'Pollinations AI (FLUX)',
    description: 'สร้างรูปด้วย FLUX / Turbo',
    envVar: 'POLLINATIONS_API_KEY',
    configured: true,
    freeFallback: true,
    models: [
      { value: 'flux', label: 'FLUX (สมดุล สวยงาม · แนะนำ)', badge: 'FLUX' },
      { value: 'turbo', label: 'Turbo (สร้างเร็วพิเศษ)' },
      { value: 'gptimage', label: 'GPT Image (เน้นความตรง Prompt)' },
    ],
  },
];

async function dataUrlToFile(dataUrl: string, filePrefix = 'ai_image'): Promise<File> {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  const ext = (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
  return new File([blob], `${filePrefix}_${Date.now()}.${ext}`, { type: blob.type || 'image/png' });
}

export const AIImageDialog: React.FC<AIImageDialogProps> = ({
  open,
  onClose,
  onUseImage,
  title = 'สร้างรูปภาพด้วย AI',
  useButtonLabel = 'ใช้รูปภาพนี้',
  initialPrompt = '',
  initialRatio = 'widescreen_16_9',
}) => {
  const [providers, setProviders] = useState<ProviderInfo[]>(FALLBACK_PROVIDERS);
  const [provider, setProvider] = useState<AIImageProviderId>('pollinations');
  const [model, setModel] = useState<string>('flux');
  const [prompt, setPrompt] = useState(initialPrompt);
  const [ratio, setRatio] = useState<AspectRatioKey>(initialRatio);
  const [style, setStyle] = useState<string>('poster');
  const [generating, setGenerating] = useState(false);
  const [enhancing, setEnhancing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [resultDataUrl, setResultDataUrl] = useState<string | null>(null);
  const [resultMeta, setResultMeta] = useState<{ provider: string; model: string } | null>(null);
  const [error, setError] = useState('');
  const openedRef = useRef(false);

  // โหลดสถานะผู้ให้บริการ AI เมื่อเปิดหน้าต่าง
  useEffect(() => {
    if (!open) {
      openedRef.current = false;
      return;
    }
    if (!openedRef.current) {
      openedRef.current = true;
      setPrompt(initialPrompt);
      setRatio(initialRatio);
      setResultDataUrl(null);
      setResultMeta(null);
      setError('');
      setGenerating(false);
      setApplying(false);
    }

    let alive = true;
    (async () => {
      try {
        const idToken = await auth.currentUser?.getIdToken();
        if (!idToken) return;
        const res = await fetch('/api/ai-image', {
          headers: { Authorization: `Bearer ${idToken}` },
          cache: 'no-store',
        });
        if (!res.ok) return;
        const json = (await res.json()) as {
          providers?: ProviderInfo[];
          defaultProvider?: AIImageProviderId;
        };
        if (!alive || !Array.isArray(json.providers) || json.providers.length === 0) return;
        setProviders(json.providers);
        const def = json.defaultProvider || json.providers[0].id;
        setProvider(def);
        const defObj = json.providers.find((p) => p.id === def) || json.providers[0];
        if (defObj?.models?.[0]) setModel(defObj.models[0].value);
      } catch {
        /* fallback silently */
      }
    })();

    return () => {
      alive = false;
    };
  }, [open, initialPrompt, initialRatio]);

  const activeProvider = useMemo(
    () => providers.find((p) => p.id === provider) || providers[0],
    [providers, provider]
  );

  const handleProviderChange = (nextId: string) => {
    const id = nextId as AIImageProviderId;
    setProvider(id);
    const nextObj = providers.find((p) => p.id === id);
    if (nextObj?.models?.[0]) setModel(nextObj.models[0].value);
    setError('');
  };

  const handleGenerate = async () => {
    if (!prompt.trim()) return;
    try {
      setGenerating(true);
      setError('');

      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) throw new Error('ไม่พบข้อมูลการเข้าสู่ระบบ');

      const res = await fetch('/api/ai-image', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          prompt: prompt.trim(),
          provider,
          model,
          aspectRatio: ratio,
          style,
        }),
      });

      const json = (await res.json().catch(() => ({}))) as {
        dataUrl?: string;
        provider?: string;
        model?: string;
        error?: string;
      };
      if (!res.ok || !json.dataUrl) {
        throw new Error(json.error || 'ไม่สามารถสร้างรูปภาพได้ กรุณาลองใหม่');
      }

      setResultDataUrl(json.dataUrl);
      setResultMeta({ provider: json.provider || provider, model: json.model || model });
    } catch (err: any) {
      setError(err?.message || 'เกิดข้อผิดพลาดในการสร้างรูปภาพ');
    } finally {
      setGenerating(false);
    }
  };

  const handleUse = async () => {
    if (!resultDataUrl) return;
    try {
      setApplying(true);
      setError('');
      const file = await dataUrlToFile(resultDataUrl, `ai_${provider}`);
      await onUseImage(file, URL.createObjectURL(file));
      onClose();
    } catch (err: any) {
      setError(err?.message || 'ไม่สามารถนำรูปภาพไปใช้งานได้');
    } finally {
      setApplying(false);
    }
  };

  const handleEnhancePrompt = async () => {
    if (!prompt.trim()) {
      setError('กรุณาพิมพ์ไอเดียภาพเบื้องต้นก่อนให้ AI ช่วยแต่ง Prompt');
      return;
    }
    setEnhancing(true);
    setError('');
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) throw new Error('กรุณาเข้าสู่ระบบแอดมินก่อนใช้งาน');
      const res = await fetch('/api/admin/ai-assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ mode: 'banner_prompt', prompt: prompt.trim(), style }),
      });
      const json = (await res.json().catch(() => null)) as { prompt?: string; error?: string } | null;
      if (!res.ok || !json?.prompt) throw new Error(json?.error || 'แต่ง Prompt ไม่สำเร็จ');
      setPrompt(json.prompt);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถแต่ง Prompt ได้');
    } finally {
      setEnhancing(false);
    }
  };

  const busy = generating || applying || enhancing;

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v && !busy) onClose();
      }}
    >
      <DialogContent className="max-w-4xl overflow-hidden rounded-3xl p-0 gap-0">
        <DialogHeader className="flex-row items-center justify-between space-y-0 border-b px-6 py-4">
          <DialogTitle className="flex items-center gap-2.5 text-base sm:text-lg font-bold">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl text-primary">
              <Sparkles className="h-4.5 w-4.5" />
            </span>
            {title}
          </DialogTitle>
        </DialogHeader>

        <div className="max-h-[75vh] overflow-y-auto bg-muted/20 px-6 py-5">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left side: Controls */}
            <div className="space-y-4 lg:col-span-6">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="ai-image-prompt" className="text-xs font-semibold">
                    คำอธิบายรูปภาพ (รองรับทั้งภาษาไทยและภาษาอังกฤษ)
                  </Label>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy || !prompt.trim()}
                    onClick={handleEnhancePrompt}
                    className="h-7 rounded-lg text-[11px] gap-1 px-2 border-indigo-500/40 text-indigo-700 hover:bg-indigo-500/10 dark:text-indigo-300"
                  >
                    {enhancing ? <Spinner className="h-3 w-3" /> : <Sparkles className="h-3 w-3" />}
                    {enhancing ? 'กำลังแต่ง...' : 'AI แต่ง Prompt ให้สวยขึ้น'}
                  </Button>
                </div>
                <Textarea
                  id="ai-image-prompt"
                  rows={3}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="เช่น แบนเนอร์กิจกรรมรับน้องคณะวิทยาศาสตร์ สไตล์โมเดิร์นโทนฟ้า-ม่วง สะอาดตา..."
                  disabled={busy}
                  className="rounded-xl bg-background text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">สไตล์ภาพ</Label>
                <div className="flex flex-wrap gap-1.5">
                  {STYLE_CHIPS.map((s) => (
                    <button
                      key={s.value}
                      type="button"
                      disabled={busy}
                      onClick={() => setStyle(s.value)}
                      className={cn(
                        'rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer',
                        style === s.value
                          ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                          : 'border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground'
                      )}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">ระบบสร้างรูป (Engine)</Label>
                  <CustomSelect
                    portal={false}
                    size="sm"
                    value={provider}
                    disabled={busy}
                    onChange={handleProviderChange}
                    options={providers.map((p) => ({
                      value: p.id,
                      label: p.label,
                      description: p.description,
                      badge: p.configured ? (p.freeFallback ? 'ฟรี' : 'พร้อมใช้') : 'ต้องตั้ง Key',
                      badgeColor: p.configured
                        ? p.freeFallback
                          ? 'bg-primary/12 text-primary '
                          : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                        : 'bg-muted text-muted-foreground',
                    }))}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">โมเดล</Label>
                  <CustomSelect
                    portal={false}
                    size="sm"
                    value={model}
                    disabled={busy}
                    onChange={setModel}
                    options={activeProvider?.models || []}
                  />
                </div>
              </div>

              {activeProvider && !activeProvider.configured && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200">
                  ผู้ให้บริการนี้ต้องกำหนดค่า <code className="font-mono font-semibold">{activeProvider.envVar}</code> ใน Environment Variables ของโปรเจกต์ก่อน หรือสลับไปใช้ <b>Pollinations AI (FLUX)</b> ได้ทันที
                </div>
              )}

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">สัดส่วนภาพ (Aspect Ratio)</Label>
                <CustomSelect
                  portal={false}
                  size="sm"
                  value={ratio}
                  disabled={busy}
                  onChange={(v) => setRatio(v as AspectRatioKey)}
                  options={ASPECT_OPTIONS}
                />
              </div>

              {error && (
                <Alert variant="destructive" className="rounded-xl">
                  <AlertDescription className="text-xs leading-relaxed">{error}</AlertDescription>
                </Alert>
              )}

              <Button
                size="lg"
                disabled={!prompt.trim() || busy || (activeProvider && !activeProvider.configured)}
                onClick={handleGenerate}
                className="w-full gap-2 rounded-xl font-semibold"
              >
                {generating ? (
                  <>
                    <Spinner size="sm" className="text-primary-foreground" />
                    กำลังสร้างรูปภาพ...
                  </>
                ) : resultDataUrl ? (
                  <>
                    <RefreshCw className="h-4 w-4" />
                    สร้างรูปใหม่
                  </>
                ) : (
                  <>
                    <Wand2 className="h-4 w-4" />
                    เริ่มสร้างรูปภาพ
                  </>
                )}
              </Button>
            </div>

            {/* Right side: Preview */}
            <div className="flex flex-col gap-2 lg:col-span-6">
              <div className="relative flex min-h-[280px] sm:min-h-[340px] flex-1 flex-col items-center justify-center overflow-hidden rounded-2xl border border-border bg-muted/40">
                {resultDataUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={resultDataUrl}
                    alt="AI Generated"
                    className={cn(
                      'max-h-[360px] w-full object-contain transition-opacity',
                      generating && 'opacity-40'
                    )}
                  />
                ) : (
                  <div className="flex flex-col items-center gap-3 px-8 text-center text-muted-foreground">
                    {generating ? (
                      <>
                        <Skeleton className="absolute inset-0 h-full w-full rounded-none" aria-label="กำลังสร้างรูป" />
                        <p className="relative text-sm font-semibold text-foreground">
                          กำลังสร้างรูปด้วย {activeProvider?.label}...
                        </p>
                        <p className="relative text-xs">โดยปกติใช้เวลาประมาณ 5–15 วินาที</p>
                      </>
                    ) : (
                      <>
                        <ImageIcon className="h-14 w-14 opacity-25" />
                        <p className="text-xs sm:text-sm">
                          พิมพ์คำอธิบาย เลือกสไตล์และสัดส่วน แล้วกด &ldquo;เริ่มสร้างรูปภาพ&rdquo;
                        </p>
                      </>
                    )}
                  </div>
                )}

                {generating && resultDataUrl && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background/50 backdrop-blur-[2px]">
                    <Skeleton className="absolute inset-0 h-full w-full rounded-none opacity-70" aria-label="กำลังสร้างรูปใหม่" />
                    <span className="relative text-xs font-semibold">กำลังสร้างรูปใหม่...</span>
                  </div>
                )}
              </div>

              {resultMeta && (
                <p className="text-right text-[11px] text-muted-foreground">
                  สร้างโดย <span className="font-mono font-medium">{resultMeta.provider}</span> ·{' '}
                  <span className="font-mono">{resultMeta.model}</span>
                </p>
              )}
            </div>
          </div>
        </div>

        <DialogFooter className="border-t px-6 py-4 sm:justify-end">
          <Button variant="outline" onClick={onClose} disabled={busy} className="rounded-xl">
            ยกเลิก
          </Button>
          <Button
            className="gap-2 rounded-xl bg-emerald-600 font-semibold text-white hover:bg-emerald-700"
            disabled={!resultDataUrl || busy}
            onClick={handleUse}
          >
            {applying && <Spinner size="sm" className="text-white" />}
            {useButtonLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default AIImageDialog;
