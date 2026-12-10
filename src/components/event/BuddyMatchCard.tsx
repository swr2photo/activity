'use client';

import React from 'react';
import {
  Clock3,
  HeartHandshake,
  Info,
  Lightbulb,
  Lock,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatThai } from '@/lib/datetime';
import { pairLabels, type PairKind } from '@/lib/signupBuddy';
import type { CardContact } from '@/lib/eventCardDesign';
import ContactLinksBar from '@/components/event/ContactLinksBar';
import ContactAvatar from '@/components/event/ContactAvatar';

export type BuddyMatchData = {
  role: 'junior' | 'senior';
  pairKind?: PairKind;
  published: boolean;
  isDemo?: boolean;
  revealAt?: string | null;
  senior?: {
    name: string | null;
    studentId: string | null;
    nickname?: string | null;
    photoUrl?: string | null;
    contacts?: CardContact[];
    clues: { question: string; answer: string }[];
  };
  juniors?: {
    name: string;
    studentId: string | null;
    nickname?: string | null;
    photoUrl?: string | null;
    contacts?: CardContact[];
  }[];
};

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

/**
 * การ์ดแสดงผลจับคู่สายฉลาก/สายรหัสแบบมินิมอลสะอาดตา:
 * - มุมมองน้อง: การ์ดคำใบ้เรียบหรูไม่มีกรอบสี/แถบข้าง + การ์ดเฉลยแบบโปรไฟล์สมสมัยพร้อมดึงรูปจากช่องทางติดต่อ
 * - มุมมองพี่: การ์ดโปรไฟล์น้องฉลากพร้อมรูปโปรไฟล์และปุ่มกดเปิดช่องทางติดต่อทันที
 */
export default function BuddyMatchCard({
  match,
  onExitDemo,
}: {
  match: BuddyMatchData;
  onExitDemo?: () => void;
}) {
  if (!match.published) return null;
  const labels = pairLabels(match.pairKind);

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

  /* ════════════════════════════════════════════════════════════════
     มุมมองพี่ฉลาก / พี่รหัส — รายชื่อน้องที่ได้ + รูปโปรไฟล์ + ช่องทางติดต่อ
     ════════════════════════════════════════════════════════════════ */
  if (match.role === 'senior') {
    const list = match.juniors ?? [];
    return (
      <div className="animate-fade-up space-y-4">
        {demoBanner}

        <section className="rounded-3xl border border-[var(--page-border)] bg-[var(--page-card-solid)] p-5 shadow-[var(--page-shadow)] sm:p-6">
          <div className="mb-5 flex items-center gap-3">
            <span className="signup-accent-text flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[color-mix(in_oklab,var(--acc-a)_10%,transparent)]">
              <HeartHandshake className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-lg font-extrabold leading-tight sm:text-xl">
                {labels.junior}ของฉัน
                <span className="ml-2 text-sm font-semibold text-muted-foreground">({list.length} คน)</span>
              </h2>
              <p className="mt-0.5 text-xs text-[var(--page-text-secondary)]">
                แตะที่ช่องทางติดต่อเพื่อเปิดโปรไฟล์หรือทักทายน้องได้เลย
              </p>
            </div>
          </div>

          {list.length === 0 ? (
            <div className="rounded-2xl bg-[var(--page-bg)]/80 py-10 text-center text-sm text-muted-foreground">
              รอบนี้ยังไม่มี{labels.junior} (น้องมีน้อยกว่าพี่)
            </div>
          ) : (
            <ul className="stagger grid gap-3.5 sm:grid-cols-2">
              {list.map((j, i) => (
                <li
                  key={`${j.studentId}-${i}`}
                  style={{ '--i': i } as React.CSSProperties}
                  className="flex flex-col gap-3 rounded-2xl bg-[var(--page-bg)]/80 p-4 transition-colors hover:bg-[var(--page-bg)]"
                >
                  <div className="flex items-center gap-3.5">
                    <ContactAvatar
                      photoUrl={j.photoUrl}
                      contacts={j.contacts}
                      nickname={j.nickname}
                      name={j.name}
                      size="md"
                      indexBadge={i + 1}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-extrabold text-foreground sm:text-base">{j.name}</span>
                        {j.nickname && (
                          <span className="signup-accent-text rounded-full bg-[color-mix(in_oklab,var(--acc-a)_10%,transparent)] px-2 py-0.5 text-xs font-bold">
                            “{j.nickname}”
                          </span>
                        )}
                      </div>
                      {j.studentId && (
                        <p className="mt-0.5 font-mono text-xs text-muted-foreground">{j.studentId}</p>
                      )}
                    </div>
                  </div>

                  <div className="mt-auto border-t border-[var(--page-border)]/70 pt-2.5">
                    {j.contacts && j.contacts.length > 0 ? (
                      <ContactLinksBar contacts={j.contacts} size="md" />
                    ) : (
                      <p className="text-xs italic text-muted-foreground">น้องยังไม่ได้ระบุช่องทางติดต่อ</p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

          <p className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
            <Info className="h-3.5 w-3.5 shrink-0 text-amber-500" />
            <span>น้องเห็นคำใบ้ที่พี่กรอกไว้ — อย่าเพิ่งบอกใบ้เกินไปจนเฉลยก่อนวันงานนะ</span>
          </p>
        </section>
      </div>
    );
  }

  /* ════════════════════════════════════════════════════════════════
     มุมมองน้องฉลาก / น้องรหัส — การ์ดคำใบ้เรียบสะอาด + การ์ดเฉลยดีไซน์ใหม่
     ════════════════════════════════════════════════════════════════ */
  const senior = match.senior;
  const clues = senior?.clues ?? [];
  const revealed = Boolean(senior?.name);
  const left = remainingText(match.revealAt);

  return (
    <div className="animate-fade-up space-y-4">
      {demoBanner}

      {/* 1. การ์ดคำใบ้จากพี่ฉลาก (เรียบสะอาด ไม่มีกรอบสี/แถบข้าง และไม่แสดงป้ายซ้ำซ้อน) */}
      <section className="rounded-3xl border border-[var(--page-border)] bg-[var(--page-card-solid)] p-5 shadow-[var(--page-shadow)] sm:p-6">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-500/12 text-amber-600 dark:text-amber-400">
            <Lightbulb className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h2 className="text-lg font-extrabold leading-tight sm:text-xl">
              คำใบ้จาก{labels.senior}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--page-text-secondary)] sm:text-sm">
              อ่านคำใบ้ให้ดี แล้วลองตามหา{labels.senior}ของคุณให้เจอในวันงาน!
            </p>
          </div>
        </div>

        <div className="mt-4">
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
                  className="animate-[clue-in_0.45s_var(--ease-out-expo)_backwards] rounded-2xl bg-[var(--page-bg)]/80 px-4 py-3.5 sm:px-5 sm:py-4"
                >
                  <p className="text-xs font-semibold text-muted-foreground">
                    {clues.length > 1 ? `คำใบ้ที่ ${i + 1} · ${c.question}` : c.question}
                  </p>
                  <p className="mt-1 whitespace-pre-line text-base font-bold leading-relaxed text-foreground sm:text-[17px]">
                    {c.answer}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </div>
      </section>

      {/* 2. การ์ดเฉลยพี่ฉลาก (ดีไซน์ใหม่: โปรไฟล์แนวนอนสะอาดตา แสงเรืองอ่อนด้านหลังรูป ไม่มีแถบหัวสีทึบ) */}
      {revealed && senior ? (
        <section className="animate-pop-in relative overflow-hidden rounded-3xl border border-[var(--page-border)] bg-[var(--page-card-solid)] p-6 shadow-[var(--page-shadow)] sm:p-7">
          {/* แสงเรืองอ่อนเฉพาะมุมด้านหลังรูปโปรไฟล์ */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -left-16 -top-16 h-56 w-56 rounded-full bg-[color-mix(in_oklab,var(--acc-a)_16%,transparent)] blur-3xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-20 -right-16 h-56 w-56 rounded-full bg-[color-mix(in_oklab,var(--acc-b)_14%,transparent)] blur-3xl"
          />

          <div className="relative flex flex-col items-center gap-5 text-center sm:flex-row sm:items-center sm:gap-6 sm:text-left">
            <ContactAvatar
              photoUrl={senior.photoUrl}
              contacts={senior.contacts}
              nickname={senior.nickname}
              name={senior.name}
              size="lg"
              className="shrink-0"
            />

            <div className="min-w-0 flex-1">
              <p className="signup-accent-text inline-flex items-center gap-1.5 text-xs font-extrabold tracking-wide">
                <Sparkles className="h-3.5 w-3.5" />
                เฉลย{labels.senior}ของคุณ
              </p>

              <div className="mt-1 flex flex-wrap items-baseline justify-center gap-x-2.5 gap-y-1 sm:justify-start">
                <h3 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-[1.75rem]">
                  {senior.name}
                </h3>
                {senior.nickname && (
                  <span className="signup-accent-text text-lg font-extrabold">
                    “{senior.nickname}”
                  </span>
                )}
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
                  <ContactLinksBar
                    contacts={senior.contacts}
                    size="md"
                    className="justify-center sm:justify-start"
                  />
                </div>
              )}
            </div>
          </div>
        </section>
      ) : (
        <section className="rounded-3xl border border-[var(--page-border)] bg-[var(--page-card-solid)] px-5 py-7 text-center shadow-[var(--page-shadow)]">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[var(--page-bg)] text-muted-foreground">
            <Lock className="h-6 w-6" />
          </div>
          <p className="mt-3 text-base font-extrabold text-foreground">
            ยังไม่ถึงเวลาเฉลยชื่อ{labels.senior}
          </p>
          {match.revealAt ? (
            <p className="mt-1.5 inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-muted-foreground sm:text-sm">
              <span className="inline-flex items-center gap-1.5">
                <Clock3 className="h-4 w-4 text-amber-500" />
                เฉลยอัตโนมัติเมื่อ <b className="text-foreground">{formatRevealTime(match.revealAt)}</b>
              </span>
              {left && <span className="signup-accent-text font-bold">· อีก {left}</span>}
            </p>
          ) : (
            <p className="mt-1 text-xs text-muted-foreground sm:text-sm">
              รอเฉลยชื่อและช่องทางติดต่อของ{labels.senior}ในวันงาน!
            </p>
          )}
        </section>
      )}
    </div>
  );
}
