'use client';

import React, { useState } from 'react';
import { CheckCircle2, Clock3, DoorOpen, EyeOff, HeartHandshake, Info, Lightbulb, ListOrdered, Lock, ScanLine, Search, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatThai } from '@/lib/datetime';
import { formatCsNo, pairLabels, type PairKind } from '@/lib/signupBuddy';
import type { CardContact } from '@/lib/eventCardDesign';
import { cn } from '@/lib/utils';
import ContactLinksBar from '@/components/event/ContactLinksBar';
import ContactAvatar from '@/components/event/ContactAvatar';
import BuddyScanDialog from '@/components/event/BuddyScanDialog';

export type BuddyMatchData = {
  role: 'junior' | 'senior';
  pairKind?: PairKind;
  published: boolean;
  isDemo?: boolean;
  revealAt?: string | null;
  /** น้องสแกนบัตรพี่ถูกแล้วเมื่อ (มุมมองน้อง) */
  foundAt?: string | null;
  /** เลขคิวเฉลยของน้องทั้งงาน (มุมมองน้อง) — แสดงเป็น CS01, CS02 … */
  csNo?: number | null;
  /** มุมมองพี่: ยังไม่ประกาศผลให้น้อง (แอดมินเปิดให้พี่ดูก่อน) */
  early?: boolean;
  /** มุมมองน้อง: เฉลยชื่อพี่เพราะพี่ไม่ได้มาวันงาน */
  revealedForAbsence?: boolean;
  /** ค่าตั้งระบบสแกนตามหาพี่ของงานนี้ */
  scan?: { enabled: boolean; revealOnScan: boolean; checkInOnScan: boolean };
  senior?: {
    name: string | null;
    studentId: string | null;
    nickname?: string | null;
    photoUrl?: string | null;
    contacts?: CardContact[];
    clues: { question: string; answer: string }[];
    /** พี่เช็กอินเข้างานเมื่อ (null = ยังไม่มา) */
    checkedInAt?: string | null;
  };
  juniors?: {
    name: string;
    studentId: string | null;
    nickname?: string | null;
    photoUrl?: string | null;
    contacts?: CardContact[];
    /** น้องคนนี้สแกนบัตรเราแล้วเมื่อ */
    foundAt?: string | null;
    /** น้องเช็กอินเข้างานเมื่อ (null = ยังไม่มา) */
    checkedInAt?: string | null;
    /** เลขคิวเฉลยทั้งงาน (CS01 …) — วันงานเรียกน้องขึ้นเฉลยตามคิวนี้ */
    csNo?: number | null;
  }[];
};

const tint = (pct: number) => `color-mix(in oklab, var(--acc-a, #0a6bcf) ${pct}%, transparent)`;
const clock = (iso: string) => formatThai(new Date(iso), { hour: '2-digit', minute: '2-digit' });
const formatRevealTime = (iso: string) =>
  formatThai(new Date(iso), { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' });

const remainingText = (iso: string | null | undefined) => {
  if (!iso) return null;
  const ms = Date.parse(iso) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return d > 0 ? `${d} วัน ${h} ชม.` : h > 0 ? `${h} ชม. ${m} นาที` : `${Math.max(1, m)} นาที`;
};

/** ป้ายสถานะเช็กอินเข้างาน: มาแล้ว (เวลา) / ยังไม่มา */
function ArrivalPill({ at, who, className }: { at?: string | null; who: string; className?: string }) {
  const here = Boolean(at);
  return (
    <span
      className={cn(
        'inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold',
        here ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300' : 'bg-muted text-muted-foreground',
        className
      )}
    >
      {here ? <DoorOpen className="h-3.5 w-3.5" /> : <Clock3 className="h-3.5 w-3.5" />}
      {here ? `${who}มาถึงงานแล้ว · ${clock(at!)} น.` : `${who}ยังไม่เช็กอินเข้างาน`}
    </span>
  );
}

/** วงแหวนความคืบหน้า "เจอแล้ว x/y" */
function ProgressRing({ done, total }: { done: number; total: number }) {
  const r = 22;
  const c = 2 * Math.PI * r;
  const pct = total ? done / total : 0;
  return (
    <div className="relative h-14 w-14 shrink-0" role="img" aria-label={`เจอแล้ว ${done} จาก ${total} คน`}>
      <svg viewBox="0 0 56 56" className="h-full w-full -rotate-90">
        <circle cx="28" cy="28" r={r} fill="none" stroke={tint(14)} strokeWidth="6" />
        <circle
          cx="28"
          cy="28"
          r={r}
          fill="none"
          stroke={done === total && total ? '#10b981' : 'var(--acc-a, #0a6bcf)'}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
          className="transition-[stroke-dashoffset] duration-700"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-xs font-extrabold tabular-nums text-[var(--page-text)]">
        {done}/{total}
      </span>
    </div>
  );
}

/** กราฟิก: โทรศัพท์สแกน QR บนบัตรคล้องคอ */
function ScanArt({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 120 96" className={className}>
      <path d="M38 0v14M54 0v14" stroke="var(--acc-a, #0a6bcf)" strokeOpacity="0.35" strokeWidth="3" strokeLinecap="round" />
      <rect x="28" y="12" width="36" height="54" rx="6" fill="var(--page-card-solid)" stroke="var(--acc-a, #0a6bcf)" strokeOpacity="0.45" strokeWidth="2" />
      <rect x="38" y="16" width="16" height="3" rx="1.5" fill="var(--acc-a, #0a6bcf)" fillOpacity="0.35" />
      <g fill="var(--page-text)" fillOpacity="0.7">
        <rect x="36" y="34" width="8" height="8" rx="1" />
        <rect x="48" y="34" width="8" height="8" rx="1" />
        <rect x="36" y="46" width="8" height="8" rx="1" />
        <rect x="48" y="48" width="4" height="4" />
        <rect x="53" y="52" width="3" height="3" />
      </g>
      <rect x="66" y="26" width="34" height="62" rx="7" fill="var(--page-card-solid)" stroke="var(--page-text)" strokeOpacity="0.55" strokeWidth="2.5" transform="rotate(-10 83 57)" />
      <path d="M62 48h40" stroke="#10b981" strokeWidth="2.5" strokeLinecap="round" className="animate-pulse" transform="rotate(-10 83 57)" />
      <circle cx="104" cy="22" r="9" fill="#10b981" fillOpacity="0.15" />
      <path d="M100 22l3 3 5-6" fill="none" stroke="#10b981" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * การ์ดผลจับคู่สายฉลาก/สายรหัส
 * - มุมมองพี่: วงแหวน "น้องหาเจอแล้ว x/y" + การ์ดน้องแต่ละคน (เลข CS ตรงกับบัตรน้อง, สถานะเจอแล้ว, ช่องทางติดต่อ)
 * - มุมมองน้อง: การ์ดคำใบ้แบบมีลำดับ + ปุ่มสแกนบัตรพี่เมื่อหาเจอ → เฉลย/เช็กอินอัตโนมัติ (ตามค่าตั้งของงาน)
 */
export default function BuddyMatchCard({
  match,
  onExitDemo,
  onFound,
}: {
  match: BuddyMatchData;
  onExitDemo?: () => void;
  /** สแกนบัตรพี่ถูกแล้ว → ให้หน้าโหลดข้อมูลใหม่ (เฉลยชื่อ/สถานะเช็กอิน) */
  onFound?: () => void;
}) {
  const [scanOpen, setScanOpen] = useState(false);
  if (!match.published) return null;
  const labels = pairLabels(match.pairKind);
  const scan = match.scan;

  const demoBanner = match.isDemo ? (
    <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl bg-amber-500/10 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200">
      <div className="flex items-start gap-2">
        <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <div>
          <p className="font-bold">โหมดตัวอย่าง (ข้อมูลสมมุติ)</p>
          <p className="opacity-85">ใช้ทดสอบ UI และปุ่มกดเปิด IG / Facebook / LINE / โทร — ไม่ได้บันทึกลงฐานข้อมูลหรือชีตรวม</p>
        </div>
      </div>
      {onExitDemo && (
        <Button size="sm" variant="outline" onClick={onExitDemo} className="h-7 shrink-0 rounded-xl bg-background text-xs">
          ปิดโหมดตัวอย่าง
        </Button>
      )}
    </div>
  ) : null;

  /* ════════════════════ มุมมองพี่ — น้องของฉัน ════════════════════ */
  if (match.role === 'senior') {
    const list = match.juniors ?? [];
    const found = list.filter((j) => j.foundAt).length;
    const arrived = list.filter((j) => j.checkedInAt).length;
    const queue = list.map((j) => formatCsNo(j.csNo)).filter((q): q is string => Boolean(q));
    return (
      <div className="animate-fade-up space-y-4">
        {demoBanner}

        <section className="overflow-hidden rounded-3xl border border-[var(--page-border)] bg-[var(--page-card-solid)] shadow-[var(--page-shadow)]">
          <header
            className="flex items-center gap-3.5 border-b border-[var(--page-border)] px-5 py-4 sm:px-6"
            style={{ background: `linear-gradient(120deg, ${tint(9)}, transparent 70%)` }}
          >
            <span className="signup-accent-text flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl" style={{ background: tint(13) }}>
              <HeartHandshake className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-extrabold leading-tight sm:text-xl">{labels.junior}ของฉัน</h2>
              <p className="mt-0.5 text-xs text-[var(--page-text-secondary)]">
                {list.length} คน · {scan?.enabled ? 'น้องจะสแกน QR บนบัตรเข้างานของคุณเมื่อหาเจอ' : 'แตะช่องทางติดต่อเพื่อทักทายน้องได้เลย'}
              </p>
              {list.length > 0 && (
                <p className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-[var(--page-text-secondary)]">
                  <DoorOpen className={cn('h-3.5 w-3.5', arrived > 0 && 'text-emerald-600 dark:text-emerald-400')} />
                  มาถึงงานแล้ว {arrived}/{list.length} คน
                </p>
              )}
              {queue.length > 0 && (
                <p className="mt-1.5 flex flex-wrap items-center gap-1 text-[11px] font-semibold text-[var(--page-text-secondary)]">
                  <ListOrdered className="h-3.5 w-3.5" />
                  คิวเฉลยวันงาน:
                  {queue.map((q) => (
                    <span key={q} className="signup-accent-text rounded-md px-1.5 py-0.5 font-extrabold" style={{ background: tint(12) }}>
                      {q}
                    </span>
                  ))}
                </p>
              )}
            </div>
            {scan?.enabled && list.length > 0 && <ProgressRing done={found} total={list.length} />}
          </header>

          {match.early && (
            <div className="flex items-start gap-2.5 border-b border-amber-500/25 bg-amber-500/10 px-5 py-3 text-xs leading-relaxed text-amber-800 dark:text-amber-200 sm:px-6">
              <EyeOff className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                <b>ยังไม่ประกาศผลให้{labels.junior}</b> — คุณเห็นรายชื่อก่อน เพื่อเตรียมตัวและเขียนคำใบ้ น้องยังไม่รู้ว่าได้ใคร อย่าเพิ่งทักหรือบอกใบ้นอกระบบนะ
              </p>
            </div>
          )}

          <div className="p-4 sm:p-5">
            {list.length === 0 ? (
              <div className="rounded-2xl bg-[var(--page-bg)]/80 py-10 text-center text-sm text-muted-foreground">
                รอบนี้ยังไม่มี{labels.junior} (น้องมีน้อยกว่าพี่)
              </div>
            ) : (
              <ul className="stagger grid gap-3 sm:grid-cols-2">
                {list.map((j, i) => {
                  const isFound = Boolean(j.foundAt);
                  return (
                    <li
                      key={`${j.studentId}-${i}`}
                      style={{ '--i': i } as React.CSSProperties}
                      className={cn(
                        'relative flex flex-col gap-3 overflow-hidden rounded-2xl border p-4 transition-colors',
                        isFound ? 'border-emerald-500/30 bg-emerald-500/[0.06]' : 'border-[var(--page-border)] bg-[var(--page-bg)]/60'
                      )}
                    >
                      {/* เลข CS ตรงกับมุมขวาบนบัตรเข้างานของน้อง */}
                      <span
                        className="signup-accent-text absolute right-3 top-3 rounded-full px-2 py-0.5 text-[11px] font-extrabold tracking-wide"
                        style={{ background: tint(12) }}
                      >
                        {formatCsNo(j.csNo) ?? `CS${i + 1}`}
                      </span>
                      <div className="flex items-center gap-3.5 pr-12">
                        <ContactAvatar photoUrl={j.photoUrl} contacts={j.contacts} nickname={j.nickname} name={j.name} size="md" />
                        <div className="min-w-0 flex-1">
                          {j.nickname && <p className="signup-accent-text truncate text-base font-extrabold leading-tight">“{j.nickname}”</p>}
                          <p className={cn('truncate font-bold text-[var(--page-text)]', j.nickname ? 'text-sm' : 'text-base')}>{j.name}</p>
                          {j.studentId && <p className="mt-0.5 font-mono text-xs text-muted-foreground">{j.studentId}</p>}
                        </div>
                      </div>

                      <ArrivalPill at={j.checkedInAt} who="น้อง" />

                      {scan?.enabled && (
                        <p
                          className={cn(
                            'inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold',
                            isFound ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300' : 'bg-muted text-muted-foreground'
                          )}
                        >
                          {isFound ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Search className="h-3.5 w-3.5" />}
                          {isFound ? `น้องหาเจอแล้ว · ${clock(j.foundAt!)} น.` : 'น้องกำลังตามหาคุณ'}
                        </p>
                      )}

                      <div className="mt-auto border-t border-[var(--page-border)]/70 pt-2.5">
                        {j.contacts && j.contacts.length > 0 ? (
                          <ContactLinksBar contacts={j.contacts} size="md" />
                        ) : (
                          <p className="text-xs italic text-muted-foreground">น้องยังไม่ได้ระบุช่องทางติดต่อ</p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            <p className="mt-4 flex items-start gap-2 text-xs text-muted-foreground">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
              <span>
                {scan?.enabled
                  ? `วันงานพกบัตรเข้างานไว้ (แท็บ “บัตรเข้างาน”) — เมื่อ${labels.junior}หาเจอ ให้น้องสแกน QR บนบัตรของคุณ${scan.checkInOnScan ? ' ระบบจะเช็กอินให้ทั้งคู่อัตโนมัติ' : ''}`
                  : 'น้องเห็นคำใบ้ที่พี่กรอกไว้ — อย่าเพิ่งบอกใบ้เกินไปจนเฉลยก่อนวันงานนะ'}
              </span>
            </p>
          </div>
        </section>
      </div>
    );
  }

  /* ════════════════════ มุมมองน้อง — คำใบ้ + สแกนบัตรพี่ ════════════════════ */
  const senior = match.senior;
  const clues = senior?.clues ?? [];
  const revealed = Boolean(senior?.name);
  const foundAt = match.foundAt ?? null;
  const left = remainingText(match.revealAt);
  const canScan = Boolean(scan?.enabled && !foundAt && !match.isDemo);

  return (
    <div className="animate-fade-up space-y-4">
      {demoBanner}

      {/* 1. การ์ดคำใบ้ */}
      <section className="overflow-hidden rounded-3xl border border-[var(--page-border)] bg-[var(--page-card-solid)] shadow-[var(--page-shadow)]">
        <header className="flex items-center gap-3 border-b border-[var(--page-border)] bg-amber-500/[0.06] px-5 py-4 sm:px-6">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
            <Lightbulb className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="flex flex-wrap items-center gap-2 text-lg font-extrabold leading-tight sm:text-xl">
              คำใบ้จาก{labels.senior}
              {formatCsNo(match.csNo) && (
                <span
                  className="signup-accent-text rounded-full px-2 py-0.5 text-[11px] font-extrabold tracking-wide"
                  style={{ background: tint(12) }}
                  title="เลขคิวเรียกขึ้นเฉลยวันงาน"
                >
                  คิว {formatCsNo(match.csNo)}
                </span>
              )}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--page-text-secondary)] sm:text-sm">
              {foundAt ? `คุณหา${labels.senior}เจอแล้ว` : `อ่านคำใบ้ให้ดี แล้วตามหา${labels.senior}ให้เจอในวันงาน`}
            </p>
            {/* พี่มางานหรือยัง — บอกได้ก่อนเฉลย (ไม่บอกว่าเป็นใคร) */}
            {!match.isDemo && <ArrivalPill at={senior?.checkedInAt} who={labels.senior} className="mt-1.5" />}
          </div>
          {/* สถานะการตามหา — แสดงเฉพาะเมื่อแอดมินเปิดระบบสแกนบัตรพี่ (หรือเคยสแกนเจอแล้ว) */}
          {(scan?.enabled || foundAt) && (
            <span
              className={cn(
                'inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold',
                foundAt ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300' : 'bg-[var(--page-bg)] text-[var(--page-text-secondary)]'
              )}
            >
              {foundAt ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Search className="h-3.5 w-3.5" />}
              {foundAt ? `เจอแล้ว ${clock(foundAt)} น.` : 'กำลังตามหา'}
            </span>
          )}
        </header>

        <div className="p-4 sm:p-5">
          {clues.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--page-bg)]/75 px-5 py-8 text-center">
              <Clock3 className="mb-2 h-6 w-6 text-muted-foreground/70" />
              <p className="text-sm font-bold text-foreground">{labels.senior}ยังไม่ได้ใส่คำใบ้</p>
              <p className="mt-0.5 text-xs text-muted-foreground">กลับมาเช็กใหม่ได้ตลอด เมื่อพี่บันทึกคำใบ้หน้านี้จะอัปเดตทันที</p>
            </div>
          ) : (
            <ol className="space-y-2.5">
              {clues.map((c, i) => (
                <li
                  key={i}
                  style={{ animationDelay: `${i * 90}ms` }}
                  className="flex animate-[clue-in_0.45s_var(--ease-out-expo)_backwards] gap-3 rounded-2xl border border-[var(--page-border)] bg-[var(--page-bg)]/60 p-3.5 sm:p-4"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-sm font-extrabold tabular-nums text-amber-700 dark:text-amber-300">
                    {i + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-muted-foreground">{c.question}</p>
                    <p className="mt-0.5 whitespace-pre-line break-words text-base font-bold leading-relaxed text-foreground sm:text-[17px]">{c.answer}</p>
                  </div>
                </li>
              ))}
            </ol>
          )}

          {/* ปุ่มสแกนบัตรพี่ */}
          {canScan && (
            <div
              className="mt-4 flex flex-col items-center gap-4 rounded-2xl border border-dashed p-4 text-center sm:flex-row sm:text-left"
              style={{ borderColor: tint(35), background: tint(5) }}
            >
              <ScanArt className="h-20 w-24 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-extrabold text-[var(--page-text)]">เจอ{labels.senior}แล้ว? สแกน QR บนบัตรเข้างานของพี่</p>
                <p className="mt-0.5 text-xs leading-relaxed text-[var(--page-text-secondary)]">
                  ระบบตรวจว่าใช่คู่ของคุณจริง
                  {scan?.revealOnScan ? ' แล้วเฉลยชื่อพี่ทันที' : ''}
                  {scan?.checkInOnScan ? ' พร้อมเช็กอินเข้างานให้ทั้งคู่' : ''} — สแกนผิดหลายครั้งจะถูกพักการสแกนชั่วคราว
                </p>
              </div>
              <Button onClick={() => setScanOpen(true)} className="motion-trigger shrink-0">
                <ScanLine className="mi mi-pop h-4 w-4" />
                สแกนบัตรพี่
              </Button>
            </div>
          )}
        </div>
      </section>

      {/* 2. การ์ดเฉลย */}
      {revealed && senior ? (
        <section className="animate-pop-in relative overflow-hidden rounded-3xl border border-[var(--page-border)] bg-[var(--page-card-solid)] p-6 shadow-[var(--page-shadow)] sm:p-7">
          <div aria-hidden className="pointer-events-none absolute -left-16 -top-16 h-56 w-56 rounded-full blur-3xl" style={{ background: tint(14) }} />
          <div className="relative flex flex-col items-center gap-5 text-center sm:flex-row sm:items-center sm:gap-6 sm:text-left">
            <ContactAvatar photoUrl={senior.photoUrl} contacts={senior.contacts} nickname={senior.nickname} name={senior.name} size="lg" className="shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="signup-accent-text inline-flex items-center gap-1.5 text-xs font-extrabold tracking-wide">
                <Sparkles className="h-3.5 w-3.5" />
                เฉลย{labels.senior}ของคุณ
              </p>
              <div className="mt-1 flex flex-wrap items-baseline justify-center gap-x-2.5 gap-y-1 sm:justify-start">
                <h3 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-[1.75rem]">{senior.name}</h3>
                {senior.nickname && <span className="signup-accent-text text-lg font-extrabold">“{senior.nickname}”</span>}
              </div>
              <p className="mt-1 text-xs font-medium text-muted-foreground sm:text-sm">
                {labels.senior}
                {senior.studentId ? (
                  <>
                    <span className="mx-1.5 opacity-50">·</span>
                    <span className="font-mono">{senior.studentId}</span>
                  </>
                ) : null}
              </p>
              {senior.contacts && senior.contacts.length > 0 && (
                <div className="mt-4">
                  <ContactLinksBar contacts={senior.contacts} size="md" className="justify-center sm:justify-start" />
                </div>
              )}
              {match.revealedForAbsence && (
                <p className="mt-3 inline-flex items-start gap-1.5 rounded-xl bg-[var(--page-bg)] px-3 py-2 text-left text-xs leading-relaxed text-[var(--page-text-secondary)]">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  {labels.senior}ไม่ได้มาร่วมงานวันนี้ ระบบจึงเฉลยให้หลังจบงาน ทักไปทำความรู้จักกันได้เลย
                </p>
              )}
            </div>
          </div>
        </section>
      ) : (
        <section className="rounded-3xl border border-[var(--page-border)] bg-[var(--page-card-solid)] px-5 py-7 text-center shadow-[var(--page-shadow)]">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[var(--page-bg)] text-muted-foreground">
            <Lock className="h-6 w-6" />
          </div>
          <p className="mt-3 text-base font-extrabold text-foreground">ยังไม่ถึงเวลาเฉลยชื่อ{labels.senior}</p>
          {match.revealAt ? (
            <p className="mt-1.5 inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-muted-foreground sm:text-sm">
              <span className="inline-flex items-center gap-1.5">
                <Clock3 className="h-4 w-4 text-amber-500" />
                เฉลยอัตโนมัติเมื่อ <b className="text-foreground">{formatRevealTime(match.revealAt)}</b>
              </span>
              {left && <span className="signup-accent-text font-bold">· อีก {left}</span>}
            </p>
          ) : (
            <p className="mt-1 text-xs text-muted-foreground sm:text-sm">รอเฉลยชื่อและช่องทางติดต่อของ{labels.senior}ในวันงาน!</p>
          )}
          {canScan && scan?.revealOnScan && <p className="mt-2 text-xs font-semibold text-[var(--page-text-secondary)]">หรือสแกนบัตรพี่ให้ถูกเพื่อเฉลยทันที</p>}
        </section>
      )}

      {/* คง mount ไว้ระหว่างเปิด เพื่อให้เห็นผล "เจอแล้ว" แม้หน้าโหลดข้อมูลใหม่ */}
      {(canScan || scanOpen) && (
        <BuddyScanDialog
          open={scanOpen}
          onOpenChange={setScanOpen}
          seniorLabel={labels.senior}
          onFound={() => onFound?.()}
        />
      )}
    </div>
  );
}
