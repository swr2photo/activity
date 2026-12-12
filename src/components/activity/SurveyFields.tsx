'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  Hash,
  Heart,
  Info,
  Mail,
  Phone,
  RotateCcw,
  Search,
  Star,
  X,
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { DatePicker } from '@/components/ui/date-picker';
import { TimePicker } from '@/components/ui/time-picker';
import { MonthPicker } from '@/components/ui/month-picker';
import { YearPicker } from '@/components/ui/year-picker';
import { cn } from '@/lib/utils';
import SurveyFileField, { type SurveyRemoveFn, type SurveyUploadFn } from './SurveyFileField';
import {
  getChoiceOptions,
  getLikertConfig,
  getLikertOptions,
  isSurveyAnswered,
  normalizeQuestionType,
  type SurveyAnswerValue,
  type SurveyQuestion,
} from '@/lib/surveyModel';

function sortOptions<T extends { value: string; label: string }>(options: T[]): T[] {
  const hasNumbers = options.some((o) => /^\s*\d+[.)]/.test(o.label));
  if (!hasNumbers) return options;
  return [...options].sort((a, b) => {
    const aOther = a.value === 'other' || a.label.includes('อื่น');
    const bOther = b.value === 'other' || b.label.includes('อื่น');
    if (aOther && !bOther) return 1;
    if (!aOther && bOther) return -1;
    const numA = a.label.match(/^\s*(\d+)[.)]/);
    const numB = b.label.match(/^\s*(\d+)[.)]/);
    if (numA && numB) return parseInt(numA[1], 10) - parseInt(numB[1], 10);
    if (numA) return -1;
    if (numB) return 1;
    return a.label.localeCompare(b.label, 'th');
  });
}

function formatOptionLabel(label: string): string {
  return label.replace(/^(\d+)[.)]\s*/, '$1. ');
}

function shouldUseGridLayout(
  q: SurveyQuestion,
  options: { value: string; label: string }[]
): boolean {
  if (q.optionLayout === 'list') return false;
  if (q.optionLayout === 'grid') return true;
  // auto: ใช้ 2 คอลัมน์เมื่อมีหลายตัวเลือกและข้อความสั้นกระชับ (เช่น ไซซ์เสื้อ, ใช่/ไม่ใช่)
  if (options.length < 2) return false;
  const maxLen = Math.max(...options.map((o) => o.label.length));
  return maxLen <= 26;
}

const BASE_INPUT_CLS =
  'h-11 w-full rounded-xl border border-border/90 bg-muted/25 px-3.5 text-sm text-foreground placeholder:text-muted-foreground/65 transition-all hover:border-primary/40 hover:bg-muted/35 focus-visible:bg-background focus-visible:border-primary focus-visible:ring-4 focus-visible:ring-primary/10 focus-visible:outline-none';

const MISSING_INPUT_CLS =
  'border-destructive/80 bg-destructive/[0.04] hover:border-destructive focus-visible:border-destructive focus-visible:ring-destructive/15';

function SearchableOptionSelect({
  id,
  options,
  value,
  onChange,
  placeholder,
  isMissing = false,
  disabled = false,
}: {
  id: string;
  options: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  isMissing?: boolean;
  disabled?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const query = search.trim().toLocaleLowerCase('th');
  const defaultOption = { value: '', label: 'ยังไม่เลือก (ล้างคำตอบ)' };
  const allOptions = [defaultOption, ...options];
  const filtered = allOptions.filter((option) =>
    option.value === ''
      ? !query || option.label.toLocaleLowerCase('th').includes(query)
      : `${option.label} ${option.value}`.toLocaleLowerCase('th').includes(query)
  );
  const selected = options.find((option) => option.value === value);
  const isUnselected = !value || value === '';

  useEffect(() => {
    if (!isOpen) return;
    const timer = setTimeout(() => searchInputRef.current?.focus(), 40);
    return () => clearTimeout(timer);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    function handleClickOutside(event: PointerEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener('pointerdown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  return (
    <div ref={containerRef} className={cn('relative', isOpen ? 'z-30' : 'z-10')}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        role="combobox"
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        aria-controls={`${id}-options`}
        aria-label="เลือกคำตอบ"
        onClick={() => {
          if (!disabled) {
            setSearch('');
            setIsOpen((prev) => !prev);
          }
        }}
        className={cn(
          'group flex h-11 w-full items-center justify-between gap-3 rounded-xl border px-3.5 text-left text-sm transition-all',
          isMissing
            ? 'border-destructive/80 bg-destructive/[0.04] ring-2 ring-destructive/15'
            : isOpen
              ? 'border-primary bg-background ring-4 ring-primary/10'
              : 'border-border/90 bg-muted/25 hover:border-primary/40 hover:bg-muted/35',
          disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
        )}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className={cn(
              'flex size-6 shrink-0 items-center justify-center rounded-lg text-xs transition-colors',
              selected ? 'bg-primary/12 text-primary font-semibold' : 'bg-muted text-muted-foreground'
            )}
          >
            {selected ? <Check className="size-3.5" /> : <Search className="size-3" />}
          </span>
          <span className={cn('truncate', selected ? 'font-medium text-foreground' : 'text-muted-foreground/80')}>
            {selected ? formatOptionLabel(selected.label) : placeholder || 'เลือกคำตอบ...'}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {selected && !disabled && (
            <span
              role="button"
              tabIndex={0}
              title="ล้างคำตอบ"
              aria-label="ล้างคำตอบ"
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
                setIsOpen(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.stopPropagation();
                  onChange('');
                  setIsOpen(false);
                }
              }}
              className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors cursor-pointer"
            >
              <X className="size-3.5" />
            </span>
          )}
          <ChevronDown
            className={cn(
              'size-4 text-muted-foreground transition-transform duration-200',
              isOpen ? 'rotate-180 text-primary' : 'group-hover:text-foreground'
            )}
          />
        </div>
      </button>

      {isOpen && (
        <div
          id={`${id}-panel`}
          className="absolute left-0 right-0 top-[calc(100%+6px)] z-[60] rounded-2xl border border-border bg-popover p-2.5 text-popover-foreground shadow-xl ring-1 ring-black/5 animate-in fade-in-0 zoom-in-95 duration-150 space-y-2"
        >
          {options.length > 5 && (
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                ref={searchInputRef}
                type="text"
                role="searchbox"
                aria-label="ค้นหาตัวเลือก"
                placeholder="พิมพ์เพื่อค้นหาตัวเลือก..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-9 rounded-xl bg-muted/40 pl-9 pr-8 text-sm border-border/80 focus:bg-background"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                  title="ล้างคำค้นหา"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          )}

          <div
            id={`${id}-options`}
            role="listbox"
            aria-label="รายการตัวเลือก"
            className="max-h-60 sm:max-h-72 overflow-y-auto overscroll-contain space-y-0.5"
          >
            {filtered.length === 0 ? (
              <div className="py-6 text-center text-sm text-muted-foreground">
                <p>ไม่พบตัวเลือกที่ตรงกับ &ldquo;{search}&rdquo;</p>
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="mt-1.5 text-xs font-semibold text-primary underline underline-offset-2 cursor-pointer"
                >
                  ล้างคำค้นหา
                </button>
              </div>
            ) : (
              filtered.map((option) => {
                const isDefault = option.value === '';
                const isOptionSelected = isDefault ? isUnselected : option.value === value;
                return (
                  <button
                    key={option.value || '__unselected__'}
                    type="button"
                    role="option"
                    aria-selected={isOptionSelected}
                    onClick={() => {
                      onChange(option.value);
                      setIsOpen(false);
                      setSearch('');
                      triggerRef.current?.focus();
                    }}
                    className={cn(
                      'flex min-h-[40px] w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm transition-colors cursor-pointer',
                      isOptionSelected
                        ? isDefault
                          ? 'bg-muted font-medium text-foreground'
                          : 'bg-primary font-medium text-primary-foreground'
                        : isDefault
                          ? 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
                          : 'text-foreground hover:bg-primary/10 hover:text-primary'
                    )}
                  >
                    <span className={isDefault ? 'text-muted-foreground font-normal text-xs' : 'leading-snug'}>
                      {isDefault ? option.label : formatOptionLabel(option.label)}
                    </span>
                    {isOptionSelected && (
                      <Check
                        className={cn('size-4 shrink-0', isDefault ? 'text-muted-foreground' : 'text-primary-foreground')}
                        aria-hidden
                      />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function SurveyFields({
  questions,
  sectionLabel,
  answers,
  otherAnswers,
  onChange,
  onOtherChange,
  disabled = false,
  missingIds = [],
  startIndex = 0,
  uploadFile,
  removeFile,
}: {
  questions: SurveyQuestion[];
  sectionLabel?: string;
  answers: Record<string, SurveyAnswerValue>;
  otherAnswers: Record<string, string>;
  onChange: (id: string, value: SurveyAnswerValue | undefined) => void;
  onOtherChange: (id: string, other: string) => void;
  disabled?: boolean;
  missingIds?: string[];
  startIndex?: number;
  /** อัปโหลดไฟล์ของคำถาม "อัปโหลดไฟล์" (ไม่ส่ง = โหมดทดลอง ไม่อัปโหลดจริง) */
  uploadFile?: SurveyUploadFn;
  removeFile?: SurveyRemoveFn;
}) {
  const firstLikert = questions.find((q) => normalizeQuestionType(q.type) === 'likert');
  const guideOptions = firstLikert ? getLikertOptions(firstLikert) : [];
  const guideRange =
    guideOptions.length > 0
      ? `${guideOptions[0].value} - ${guideOptions[guideOptions.length - 1].value}`
      : '';

  return (
    <div className="space-y-4">
      {sectionLabel && (
        <div className="flex items-center gap-2 px-0.5">
          <span className="h-1.5 w-1.5 rounded-full bg-primary" />
          <p className="text-xs font-bold uppercase tracking-wide text-primary">{sectionLabel}</p>
        </div>
      )}

      {firstLikert && guideOptions.length >= 3 && guideOptions.length <= 7 && (
        <div className="rounded-2xl border border-border/80 bg-muted/30 p-4">
          <div className="mb-3 flex items-center gap-2.5">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Info className="size-4" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-foreground">เกณฑ์ระดับคะแนน ({guideRange})</h3>
              <p className="text-xs text-muted-foreground">เลือกระดับคะแนนที่ตรงกับความคิดเห็นของคุณมากที่สุด</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-none sm:grid-flow-col sm:auto-cols-fr">
            {guideOptions.map((opt) => (
              <div
                key={opt.value}
                className="flex items-center gap-2 rounded-xl border border-border/70 bg-background px-2.5 py-2 sm:flex-col sm:justify-center sm:text-center"
              >
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 font-mono text-xs font-bold text-primary">
                  {opt.value}
                </span>
                <span className="min-w-0 text-xs font-medium leading-tight text-foreground">
                  {opt.label}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 sm:gap-4">
        {questions.map((q, i) => {
          const canonical = normalizeQuestionType(q.type);
          const raw = answers[q.id];
          const strVal = typeof raw === 'string' ? raw : '';
          const otherText = otherAnswers[q.id] || '';
          const selected = Array.isArray(raw) ? raw : strVal ? [strVal] : [];
          const answered = isSurveyAnswered(q, raw, otherText);
          const isMissing = Boolean(q.required && missingIds.includes(q.id) && !answered);
          const choiceOptions = sortOptions(getChoiceOptions(q));
          const likertConfig = canonical === 'likert' ? getLikertConfig(q) : null;
          const likertOptions = canonical === 'likert' ? getLikertOptions(q) : [];
          const isHalf =
            q.width === 'half' &&
            canonical !== 'likert' &&
            canonical !== 'textarea' &&
            canonical !== 'single_select' &&
            canonical !== 'multiple_select';
          const useGridChoices = shouldUseGridLayout(q, choiceOptions);
          // ตัวเลือกแบบรูปภาพ: รูปของแต่ละตัวเลือก (จับคู่ตามลำดับใน options)
          const optionImage = new Map<string, string>();
          (q.options || []).forEach((o, idx) => {
            const img = q.optionImages?.[idx];
            if (img && String(o ?? '').trim()) optionImage.set(String(o).trim(), img);
          });
          const imageChoices = optionImage.size > 0;
          const questionNumber = startIndex + i + 1;

          const textRulesHint =
            canonical === 'text' || canonical === 'textarea'
              ? [
                  canonical === 'text' && q.validationType === 'number' && 'ตัวเลขเท่านั้น',
                  canonical === 'text' && q.validationType === 'thai' && 'ภาษาไทยเท่านั้น',
                  canonical === 'text' && q.validationType === 'english' && 'ภาษาอังกฤษเท่านั้น',
                  canonical === 'text' && q.validationType === 'email' && 'รูปแบบอีเมล',
                  canonical === 'text' && q.prefix && `ขึ้นต้นด้วย "${q.prefix}"`,
                  canonical === 'text' && q.postfix && `ลงท้ายด้วย "${q.postfix}"`,
                  canonical === 'text' && q.allowSpaces === false && 'ห้ามเว้นวรรค',
                  q.minLength ? `อย่างน้อย ${q.minLength} ตัวอักษร` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')
              : '';

          return (
            <div
              key={q.id}
              id={`survey-question-${q.id}`}
              role="group"
              aria-labelledby={`survey-label-${q.id}`}
              tabIndex={-1}
              className={cn(
                'scroll-mt-36 min-w-0 rounded-2xl border p-4 sm:p-5 transition-all duration-150 outline-none',
                isHalf ? 'sm:col-span-1' : 'sm:col-span-2',
                isMissing
                  ? 'border-destructive/80 bg-destructive/[0.02] ring-2 ring-destructive/15'
                  : 'border-border/80 bg-card shadow-xs focus-within:border-primary/45 focus-within:ring-2 focus-within:ring-primary/10',
                disabled && 'opacity-70'
              )}
            >
              {/* Clean single-row question header (no redundant legend notch) */}
              <div className="mb-3 flex items-start justify-between gap-2.5">
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  <span
                    className={cn(
                      'mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold transition-colors',
                      answered
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        : isMissing
                          ? 'bg-destructive text-destructive-foreground'
                          : 'bg-muted text-muted-foreground'
                    )}
                  >
                    {answered ? <Check className="size-3.5 stroke-[2.5]" /> : questionNumber}
                  </span>

                  <div className="min-w-0 flex-1">
                    <label
                      id={`survey-label-${q.id}`}
                      htmlFor={`survey-input-${q.id}`}
                      className="block text-[15px] font-semibold leading-snug break-words text-foreground"
                    >
                      {q.question}
                      {q.required ? (
                        <span className="ml-1 text-destructive" aria-label="จำเป็น">
                          *
                        </span>
                      ) : (
                        <span className="ml-1.5 rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground align-middle">
                          ไม่บังคับ
                        </span>
                      )}
                    </label>
                    {q.description?.trim() && (
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        {q.description}
                      </p>
                    )}
                    {q.imageUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={q.imageUrl}
                        alt={`รูปประกอบคำถาม: ${q.question}`}
                        loading="lazy"
                        className="mt-2.5 max-h-80 w-auto max-w-full rounded-xl border border-border/70 bg-muted/30 object-contain"
                      />
                    )}
                  </div>
                </div>

                {answered && !disabled && (
                  <button
                    type="button"
                    onClick={() => {
                      onChange(q.id, undefined);
                      if (otherText) onOtherChange(q.id, '');
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors cursor-pointer"
                    title="ล้างคำตอบข้อนี้"
                  >
                    <RotateCcw className="size-3" />
                    <span className="hidden sm:inline">ล้าง</span>
                  </button>
                )}
              </div>

              {/* 1. Number */}
              {canonical === 'number' && (
                <div className="space-y-1.5">
                  <div className="relative">
                    <Hash className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground/70" />
                    <Input
                      id={`survey-input-${q.id}`}
                      type="number"
                      disabled={disabled}
                      min={q.min}
                      max={q.max}
                      step={q.step ?? 'any'}
                      placeholder={q.placeholder || 'กรอกตัวเลข...'}
                      className={cn(BASE_INPUT_CLS, 'pl-10', isMissing && MISSING_INPUT_CLS)}
                      value={strVal}
                      onChange={(e) => onChange(q.id, e.target.value === '' ? undefined : e.target.value)}
                    />
                  </div>
                  {(q.min !== undefined || q.max !== undefined) && (
                    <p className="px-0.5 text-[11px] text-muted-foreground">
                      {[
                        q.min !== undefined ? `ต่ำสุด ${q.min}` : null,
                        q.max !== undefined ? `สูงสุด ${q.max}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                </div>
              )}

              {/* 2. Textarea */}
              {canonical === 'textarea' && (
                <div className="space-y-1.5">
                  <textarea
                    id={`survey-input-${q.id}`}
                    rows={3}
                    disabled={disabled}
                    maxLength={q.maxLength}
                    placeholder={q.placeholder || 'พิมพ์รายละเอียดหรือข้อเสนอแนะของคุณ...'}
                    className={cn(
                      'w-full min-h-[104px] rounded-xl border border-border/90 bg-muted/25 p-3.5 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground/65 transition-all resize-y hover:border-primary/40 hover:bg-muted/35 focus-visible:bg-background focus-visible:border-primary focus-visible:ring-4 focus-visible:ring-primary/10 focus-visible:outline-none',
                      isMissing && MISSING_INPUT_CLS
                    )}
                    value={strVal}
                    onChange={(e) => onChange(q.id, e.target.value === '' ? undefined : e.target.value)}
                  />
                  {(textRulesHint || q.maxLength) && (
                    <div className="flex items-center justify-between gap-2 px-0.5 text-[11px] text-muted-foreground">
                      <span>{textRulesHint}</span>
                      {q.maxLength ? (
                        <span className="ml-auto tabular-nums">
                          {strVal.length} / {q.maxLength}
                        </span>
                      ) : null}
                    </div>
                  )}
                </div>
              )}

              {/* 3. Date / Time / Month / Year */}
              {canonical === 'date' && (
                <DatePicker
                  id={`survey-input-${q.id}`}
                  ariaLabel={q.question}
                  value={strVal}
                  onChange={(val) => onChange(q.id, val === '' ? undefined : val)}
                  disabled={disabled}
                  className={cn('h-11 rounded-xl bg-muted/25', isMissing && MISSING_INPUT_CLS)}
                />
              )}
              {canonical === 'time' && (
                <TimePicker
                  id={`survey-input-${q.id}`}
                  ariaLabel={q.question}
                  value={strVal}
                  onChange={(val) => onChange(q.id, val === '' ? undefined : val)}
                  disabled={disabled}
                  className={cn('h-11 rounded-xl bg-muted/25', isMissing && MISSING_INPUT_CLS)}
                />
              )}
              {canonical === 'month' && (
                <MonthPicker
                  id={`survey-input-${q.id}`}
                  ariaLabel={q.question}
                  value={strVal}
                  onChange={(val) => onChange(q.id, val === '' ? undefined : val)}
                  disabled={disabled}
                  className={cn('h-11 rounded-xl bg-muted/25', isMissing && MISSING_INPUT_CLS)}
                />
              )}
              {canonical === 'year' && (
                <YearPicker
                  id={`survey-input-${q.id}`}
                  ariaLabel={q.question}
                  value={strVal}
                  onChange={(val) => onChange(q.id, val === '' ? undefined : val)}
                  disabled={disabled}
                  className={cn('h-11 rounded-xl bg-muted/25', isMissing && MISSING_INPUT_CLS)}
                />
              )}

              {/* 4. Text / Email / Tel — full-width crisp input */}
              {(canonical === 'text' || canonical === 'email' || canonical === 'tel') && (
                <div className="space-y-1.5">
                  <div className="relative">
                    {canonical === 'email' && (
                      <Mail className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground/70" />
                    )}
                    {canonical === 'tel' && (
                      <Phone className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground/70" />
                    )}
                    <Input
                      id={`survey-input-${q.id}`}
                      disabled={disabled}
                      maxLength={q.maxLength}
                      type={canonical === 'tel' ? 'tel' : canonical === 'email' ? 'email' : 'text'}
                      placeholder={
                        q.placeholder ||
                        (canonical === 'email'
                          ? 'เช่น name@psu.ac.th'
                          : canonical === 'tel'
                            ? 'เช่น 081-234-5678'
                            : 'พิมพ์คำตอบของคุณ...')
                      }
                      className={cn(
                        BASE_INPUT_CLS,
                        (canonical === 'email' || canonical === 'tel') && 'pl-10',
                        isMissing && MISSING_INPUT_CLS
                      )}
                      value={strVal}
                      onChange={(e) => onChange(q.id, e.target.value === '' ? undefined : e.target.value)}
                    />
                  </div>
                  {(textRulesHint || q.maxLength) && (
                    <div className="flex items-center justify-between gap-2 px-0.5 text-[11px] text-muted-foreground">
                      <span>{textRulesHint}</span>
                      {q.maxLength ? (
                        <span className="ml-auto tabular-nums">
                          {strVal.length} / {q.maxLength}
                        </span>
                      ) : null}
                    </div>
                  )}
                </div>
              )}

              {/* 5. Searchable Dropdown */}
              {canonical === 'dropdown' && (
                <SearchableOptionSelect
                  id={`survey-input-${q.id}`}
                  options={choiceOptions}
                  value={strVal}
                  placeholder={q.placeholder}
                  onChange={(val) => onChange(q.id, val === '' ? undefined : val)}
                  isMissing={isMissing}
                  disabled={disabled}
                />
              )}

              {/* 6. Likert / Rating */}
              {canonical === 'likert' && likertConfig && (
                <div className="space-y-2.5 pt-1">
                  <div
                    className={cn(
                      'relative grid items-center justify-items-center gap-1.5 py-1.5 sm:gap-2.5',
                      likertConfig.connect &&
                        'before:absolute before:left-6 before:right-6 before:top-1/2 before:h-0.5 before:-translate-y-1/2 before:bg-primary/20 sm:before:left-10 sm:before:right-10'
                    )}
                    style={{
                      gridTemplateColumns: `repeat(${likertOptions.length}, minmax(0, 1fr))`,
                    }}
                  >
                    {likertOptions.map((o) => {
                      const isSelected = selected.includes(o.value);
                      const ShapeIcon =
                        likertConfig.shape === 'star'
                          ? Star
                          : likertConfig.shape === 'heart'
                            ? Heart
                            : null;
                      return (
                        <label
                          key={o.value}
                          htmlFor={`survey-${q.id}-${o.value}`}
                          title={`${o.value}: ${o.label}`}
                          onClick={(e) => {
                            if (disabled) return;
                            if (isSelected) {
                              e.preventDefault();
                              onChange(q.id, undefined);
                            }
                          }}
                          className={cn(
                            'relative z-10 flex aspect-square w-full max-w-12 sm:max-w-13 cursor-pointer flex-col items-center justify-center rounded-full border-2 transition-all duration-150 select-none',
                            isSelected
                              ? 'scale-105 border-primary bg-primary text-primary-foreground shadow-sm ring-4 ring-primary/15'
                              : 'border-border/90 bg-background text-foreground hover:border-primary/50 hover:bg-primary/5 active:scale-95',
                            disabled && 'cursor-not-allowed'
                          )}
                        >
                          <input
                            id={`survey-${q.id}-${o.value}`}
                            type="radio"
                            disabled={disabled}
                            name={`survey-q-${q.id}`}
                            value={o.value}
                            checked={isSelected}
                            onChange={() => onChange(q.id, o.value)}
                            className="sr-only"
                          />
                          {ShapeIcon ? (
                            <>
                              <ShapeIcon
                                aria-hidden
                                className={cn('size-3.5 sm:size-4 shrink-0', isSelected && 'fill-current')}
                              />
                              <span className="mt-0.5 font-mono text-[10px] font-bold leading-none">
                                {o.value}
                              </span>
                            </>
                          ) : (
                            <span className="font-mono text-sm sm:text-base font-bold leading-none">
                              {o.value}
                            </span>
                          )}
                        </label>
                      );
                    })}
                  </div>

                  {/* Anchor labels left & right */}
                  {likertOptions.length >= 2 && (
                    <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-muted-foreground">
                      <span className="truncate">{likertOptions[0].label}</span>
                      {answered && (
                        <span className="shrink-0 rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                          {selected[0]} · {likertOptions.find((o) => o.value === selected[0])?.label}
                        </span>
                      )}
                      <span className="truncate text-right">{likertOptions[likertOptions.length - 1].label}</span>
                    </div>
                  )}
                </div>
              )}

              {/* อัปโหลดไฟล์ */}
              {canonical === 'file_upload' && (
                <SurveyFileField
                  q={q}
                  value={raw}
                  onChange={(v) => onChange(q.id, v)}
                  upload={uploadFile}
                  remove={removeFile}
                  disabled={disabled}
                  invalid={isMissing}
                />
              )}

              {/* 7b. ตัวเลือกแบบรูปภาพ */}
              {(canonical === 'single_select' || canonical === 'multiple_select') && imageChoices && (
                <div id={`survey-input-${q.id}`} className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {choiceOptions.map((o) => {
                    const isChecked = selected.includes(o.value);
                    const isMulti = canonical === 'multiple_select';
                    const img = optionImage.get(o.value);
                    return (
                      <label
                        key={o.value}
                        onClick={(e) => {
                          if (disabled) return;
                          if (!isMulti && isChecked) {
                            e.preventDefault();
                            onChange(q.id, undefined);
                          }
                        }}
                        className={cn(
                          'group relative flex cursor-pointer flex-col overflow-hidden rounded-2xl border bg-card text-sm transition-all select-none',
                          isChecked ? 'border-primary ring-2 ring-primary/30' : 'border-border/85 hover:border-primary/40',
                          disabled && 'cursor-not-allowed'
                        )}
                      >
                        <input
                          type={isMulti ? 'checkbox' : 'radio'}
                          disabled={disabled}
                          name={`survey-q-${q.id}`}
                          checked={isChecked}
                          onChange={(e) => {
                            if (!isMulti) {
                              onChange(q.id, o.value);
                              return;
                            }
                            const values = e.target.checked
                              ? o.value === 'none'
                                ? ['none']
                                : [...selected.filter((v) => v !== 'none'), o.value]
                              : selected.filter((v) => v !== o.value);
                            onChange(q.id, values.length > 0 ? values : undefined);
                          }}
                          className="sr-only"
                        />
                        <span className="relative block aspect-[4/3] w-full bg-muted/40">
                          {img ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={img} alt="" loading="lazy" className="h-full w-full object-cover" />
                          ) : (
                            <span className="flex h-full items-center justify-center text-2xl font-bold text-muted-foreground/50">?</span>
                          )}
                          <span
                            aria-hidden
                            className={cn(
                              'absolute right-2 top-2 flex size-6 items-center justify-center border-2 shadow-sm transition-all',
                              isMulti ? 'rounded-md' : 'rounded-full',
                              isChecked ? 'border-primary bg-primary text-primary-foreground' : 'border-white bg-black/25'
                            )}
                          >
                            {isChecked && <Check className="size-3.5 stroke-[3]" />}
                          </span>
                        </span>
                        <span className={cn('px-3 py-2 leading-snug', isChecked && 'font-semibold text-primary')}>{formatOptionLabel(o.label)}</span>
                      </label>
                    );
                  })}
                </div>
              )}

              {/* 7. Single Select / Multiple Select with custom styled indicators */}
              {(canonical === 'single_select' || canonical === 'multiple_select') && !imageChoices && (
                <div className="space-y-2">
                  <div
                    id={`survey-input-${q.id}`}
                    className={cn('grid gap-2', useGridChoices ? 'sm:grid-cols-2' : 'grid-cols-1')}
                  >
                    {choiceOptions.map((o) => {
                      const isChecked = selected.includes(o.value);
                      const isMulti = canonical === 'multiple_select';
                      return (
                        <label
                          key={o.value}
                          onClick={(e) => {
                            if (disabled) return;
                            if (!isMulti && isChecked) {
                              e.preventDefault();
                              onChange(q.id, undefined);
                            }
                          }}
                          className={cn(
                            'group flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-3 text-sm transition-all select-none',
                            isChecked
                              ? 'border-primary bg-primary/[0.07] font-medium text-foreground ring-1 ring-primary/20'
                              : 'border-border/85 bg-muted/20 text-foreground hover:border-primary/40 hover:bg-muted/40',
                            disabled && 'cursor-not-allowed'
                          )}
                        >
                          <input
                            type={isMulti ? 'checkbox' : 'radio'}
                            disabled={disabled}
                            name={`survey-q-${q.id}`}
                            checked={isChecked}
                            onChange={(e) => {
                              if (!isMulti) {
                                onChange(q.id, o.value);
                                return;
                              }
                              const values = e.target.checked
                                ? o.value === 'none'
                                  ? ['none']
                                  : [...selected.filter((v) => v !== 'none'), o.value]
                                : selected.filter((v) => v !== o.value);
                              onChange(q.id, values.length > 0 ? values : undefined);
                            }}
                            className="sr-only"
                          />
                          <span
                            aria-hidden
                            className={cn(
                              'flex size-5 shrink-0 items-center justify-center border transition-all',
                              isMulti ? 'rounded-md' : 'rounded-full',
                              isChecked
                                ? 'border-primary bg-primary text-primary-foreground'
                                : 'border-muted-foreground/40 bg-background group-hover:border-primary/60'
                            )}
                          >
                            {isChecked &&
                              (isMulti ? (
                                <Check className="size-3.5 stroke-[3]" />
                              ) : (
                                <span className="size-2 rounded-full bg-primary-foreground" />
                              ))}
                          </span>
                          <span className="min-w-0 leading-snug">{formatOptionLabel(o.label)}</span>
                        </label>
                      );
                    })}
                  </div>

                  {canonical === 'multiple_select' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-[11px] text-muted-foreground">
                      <span>
                        {[
                          'เลือกได้หลายข้อ',
                          q.minSelect ? `อย่างน้อย ${q.minSelect} ข้อ` : null,
                          q.maxSelect ? `สูงสุด ${q.maxSelect} ข้อ` : null,
                          q.exclusiveNone ? 'เลือก “ไม่มี” เพื่อยกเลิกข้ออื่น' : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                      {selected.length > 0 && !selected.includes('none') && (
                        <span className="font-medium text-primary tabular-nums">
                          เลือกแล้ว {selected.length}
                          {q.maxSelect ? ` / ${q.maxSelect}` : ''} ข้อ
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Other specify input */}
              {selected.includes('other') && (
                <div className="mt-2.5">
                  <Input
                    disabled={disabled}
                    aria-label={`ระบุเพิ่มเติม: ${q.question}`}
                    placeholder="กรุณาระบุรายละเอียดเพิ่มเติม..."
                    maxLength={300}
                    value={otherText}
                    onChange={(e) => onOtherChange(q.id, e.target.value)}
                    className={cn(BASE_INPUT_CLS, isMissing && !otherText.trim() && MISSING_INPUT_CLS)}
                  />
                </div>
              )}

              {/* Missing error hint */}
              {isMissing && (
                <p className="mt-2.5 flex items-center gap-1.5 text-xs font-medium text-destructive">
                  <AlertCircle className="size-3.5 shrink-0" />
                  <span>กรุณาตอบคำถามข้อนี้ให้ครบถ้วน</span>
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
