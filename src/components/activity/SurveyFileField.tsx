'use client';

/**
 * คำถาม "อัปโหลดไฟล์" ในแบบประเมิน
 * - รูปจากมือถือย่อขนาดให้ก่อนส่ง (ไม่เกิน ~4MB ต่อไฟล์)
 * - ไฟล์เก็บแบบไม่เปิดสาธารณะ — เฉพาะผู้ดูแลกิจกรรมเปิดดูได้
 */
import React, { useRef, useState } from 'react';
import { FileText, ImageIcon, Loader2, Paperclip, Trash2, UploadCloud } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  getFileAccept,
  getMaxFiles,
  SURVEY_FILE_ACCEPT,
  SURVEY_FILE_MAX_BYTES,
  surveyFileName,
  type SurveyAnswerValue,
  type SurveyQuestion,
} from '@/lib/surveyModel';

export type SurveyUploadFn = (q: SurveyQuestion, file: File) => Promise<{ path: string }>;
export type SurveyRemoveFn = (q: SurveyQuestion, path: string) => Promise<void>;

const MB = 1024 * 1024;

/** path จำลองของโหมดทดลอง (ไม่ได้อัปโหลดจริง) */
const previewPath = (name: string) => `survey-uploads/PREVIEW/preview/${Date.now()}_prev_${name}`;

/** ย่อรูปที่ใหญ่เกินให้เป็น JPEG (รูปมือถือ 6–12MB → ~1MB) */
async function shrinkImage(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/i.test(file.type) || file.size <= 1.5 * MB) return file;
  const { compressImageFile } = await import('@/utils/cropImage');
  const { blob } = await compressImageFile(file, { maxEdge: 2000, quality: 0.82, mimeType: 'image/jpeg' });
  const name = file.name.replace(/\.(png|webp|jpe?g)$/i, '') + '.jpg';
  return new File([blob], name, { type: 'image/jpeg' });
}

export default function SurveyFileField({
  q,
  value,
  onChange,
  upload,
  remove,
  disabled,
  invalid,
}: {
  q: SurveyQuestion;
  value: SurveyAnswerValue | undefined;
  onChange: (v: SurveyAnswerValue | undefined) => void;
  upload?: SurveyUploadFn;
  remove?: SurveyRemoveFn;
  disabled?: boolean;
  invalid?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const files = (Array.isArray(value) ? value : value ? [value] : []).map(String);
  const max = getMaxFiles(q);
  const rule = SURVEY_FILE_ACCEPT[getFileAccept(q)];
  const full = files.length >= max;

  const pick = async (list: FileList | null) => {
    if (!list?.length) return;
    setErr('');
    setBusy(true);
    const next = [...files];
    try {
      for (const raw of Array.from(list).slice(0, max - next.length)) {
        if (!rule.exts.test(raw.name)) throw new Error(`รับเฉพาะไฟล์${rule.label}`);
        const f = await shrinkImage(raw).catch(() => raw);
        if (f.size > SURVEY_FILE_MAX_BYTES) throw new Error(`"${raw.name}" ใหญ่เกิน ${SURVEY_FILE_MAX_BYTES / MB} MB`);
        // โหมดทดลอง (ไม่มีตัวอัปโหลด) → จำลองชื่อไฟล์ ไม่ส่งไปเซิร์ฟเวอร์
        const res = upload ? await upload(q, f) : { path: previewPath(f.name) };
        next.push(res.path);
        onChange([...next]);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'อัปโหลดไม่สำเร็จ');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const drop = async (path: string) => {
    const next = files.filter((p) => p !== path);
    onChange(next.length ? next : undefined);
    if (remove) await remove(q, path).catch(() => undefined);
  };

  return (
    <div className="space-y-2.5">
      {files.length > 0 && (
        <ul className="space-y-1.5">
          {files.map((p) => {
            const name = surveyFileName(p);
            const isImg = /\.(jpe?g|png|webp|heic|heif)$/i.test(name);
            return (
              <li key={p} className="flex items-center gap-2.5 rounded-xl border border-border/80 bg-muted/25 px-3 py-2">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  {isImg ? <ImageIcon className="size-4" /> : <FileText className="size-4" />}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{name}</span>
                {!disabled && (
                  <button
                    type="button"
                    onClick={() => void drop(p)}
                    aria-label={`ลบไฟล์ ${name}`}
                    className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="size-4" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {!full && (
        <button
          type="button"
          id={`survey-input-${q.id}`}
          disabled={disabled || busy}
          onClick={() => inputRef.current?.click()}
          className={cn(
            'flex w-full flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed px-4 py-6 text-center transition-colors',
            invalid ? 'border-destructive/60 bg-destructive/[0.03]' : 'border-border hover:border-primary/50 hover:bg-primary/[0.03]',
            (disabled || busy) && 'cursor-not-allowed opacity-70'
          )}
        >
          {busy ? <Loader2 className="size-6 animate-spin text-primary" /> : <UploadCloud className="size-6 text-primary" />}
          <span className="text-sm font-semibold">{busy ? 'กำลังอัปโหลด…' : files.length ? 'เพิ่มไฟล์' : 'แตะเพื่อเลือกไฟล์'}</span>
          <span className="text-[11px] text-muted-foreground">
            {rule.label} · ไม่เกิน {SURVEY_FILE_MAX_BYTES / MB} MB ต่อไฟล์ · {max > 1 ? `สูงสุด ${max} ไฟล์` : '1 ไฟล์'}
          </span>
        </button>
      )}
      <input
        ref={inputRef}
        type="file"
        className="sr-only"
        tabIndex={-1}
        accept={rule.accept}
        multiple={max - files.length > 1}
        onChange={(e) => void pick(e.target.files)}
      />
      {err && (
        <p className="flex items-center gap-1.5 text-xs font-medium text-destructive">
          <Paperclip className="size-3.5" />
          {err}
        </p>
      )}
    </div>
  );
}
