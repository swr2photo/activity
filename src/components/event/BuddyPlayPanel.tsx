'use client';

/**
 * เมนู "ยืนยันการเล่น" ของพี่ฉลาก/พี่รหัส — กดเลือกเล่นหรือไม่เล่นเกมจับคู่
 * ไม่เล่น = ระบบไม่สุ่มน้องให้ และน้องที่มีอยู่จะถูกย้ายไปให้พี่คนอื่นตอนทีมงานปรับสมดุล
 * เปลี่ยนคำตอบได้จนกว่าจะประกาศผล (หรือถึงเวลาที่ทีมงานตั้ง)
 */
import React, { useState } from 'react';
import { CheckCircle2, Clock, Gamepad2, Lock, XCircle } from 'lucide-react';
import { auth } from '@/lib/firebase';
import { cn } from '@/lib/utils';
import { formatThai } from '@/lib/datetime';
import { enqueueSnackbar } from '@/lib/toast';
import { pairLabels, type PairKind } from '@/lib/signupBuddy';
import { useConfirm } from '@/components/providers/ConfirmDialogProvider';

export type BuddyPlayState = {
  choice: boolean | null;
  decidedAt: string | null;
  lock: 'off' | 'admin' | 'published' | 'deadline' | null;
  deadline: string | null;
  juniors: number;
  playingCohorts: string[];
};

const when = (iso: string) => formatThai(new Date(iso), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function BuddyPlayPanel({
  slug,
  pairKind,
  state,
  onSaved,
}: {
  slug: string;
  pairKind?: PairKind | null;
  state: BuddyPlayState;
  onSaved: (state: BuddyPlayState) => void;
}) {
  const labels = pairLabels(pairKind);
  const confirm = useConfirm();
  const [saving, setSaving] = useState<boolean | null>(null);
  const locked = state.lock !== null;

  const choose = async (playing: boolean) => {
    if (locked || saving !== null || state.choice === playing) return;
    if (!playing && state.juniors > 0) {
      const ok = await confirm({
        title: `ไม่เล่น${labels.pair}?`,
        description: `ตอนนี้คุณมี${labels.junior} ${state.juniors} คน — ถ้าไม่เล่น ทีมงานจะย้าย${labels.junior}ไปให้${labels.senior}คนอื่น`,
        confirmText: 'ยืนยันไม่เล่น',
        cancelText: 'ยกเลิก',
      });
      if (!ok) return;
    }
    setSaving(playing);
    try {
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch(`/api/signup/${encodeURIComponent(slug)}/buddy-play`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ playing }),
      });
      const json = (await res.json().catch(() => ({}))) as { state?: BuddyPlayState; error?: string };
      if (json.state) onSaved(json.state);
      if (!res.ok) throw new Error(json.error || 'บันทึกไม่สำเร็จ');
      enqueueSnackbar(playing ? `ยืนยันเล่น${labels.pair}แล้ว` : `บันทึกว่าไม่เล่น${labels.pair}แล้ว`, { variant: 'success' });
    } catch (e) {
      enqueueSnackbar(e instanceof Error ? e.message : 'บันทึกไม่สำเร็จ', { variant: 'error' });
    } finally {
      setSaving(null);
    }
  };

  const option = (playing: boolean) => {
    const on = state.choice === playing;
    const Icon = playing ? CheckCircle2 : XCircle;
    return (
      <button
        type="button"
        role="radio"
        aria-checked={on}
        disabled={locked || saving !== null}
        onClick={() => void choose(playing)}
        className={cn(
          'flex flex-1 items-start gap-3 rounded-2xl border-2 p-4 text-left transition-all',
          on
            ? playing
              ? 'border-emerald-500 bg-emerald-500/10'
              : 'border-rose-400 bg-rose-500/10'
            : 'border-[var(--page-border)] bg-[var(--page-card-solid)] hover:border-foreground/30',
          (locked || saving !== null) && !on && 'opacity-60',
          locked ? 'cursor-default' : 'cursor-pointer'
        )}
      >
        <Icon
          className={cn(
            'mt-0.5 h-6 w-6 shrink-0',
            on ? (playing ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400') : 'text-muted-foreground'
          )}
        />
        <span className="min-w-0">
          <span className="block text-base font-extrabold">{saving === playing ? 'กำลังบันทึก…' : playing ? 'เล่น' : 'ไม่เล่น'}</span>
          <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
            {playing
              ? `รับ${labels.junior} 1–2 คน และกรอกคำใบ้ให้น้องตามหา`
              : `ไม่รับ${labels.junior} — ระบบจะไม่สุ่มน้องให้คุณ`}
          </span>
        </span>
      </button>
    );
  };

  const lockText =
    state.lock === 'admin'
      ? `ทีมงานตั้งให้คุณไม่ร่วมเล่นในรอบนี้${state.playingCohorts.length ? ` (รอบนี้เล่นเฉพาะรหัส ${state.playingCohorts.join(', ')})` : ''}`
      : state.lock === 'published'
        ? 'ประกาศผลจับคู่แล้ว — เปลี่ยนคำตอบไม่ได้ หากจำเป็นกรุณาติดต่อทีมงาน'
        : state.lock === 'deadline'
          ? 'เลยเวลายืนยันแล้ว — หากต้องการเปลี่ยน กรุณาติดต่อทีมงาน'
          : null;

  return (
    <section className="rounded-3xl border border-[var(--page-border)] bg-[var(--page-card-solid)] p-5 shadow-[var(--page-shadow)] sm:p-7">
      <h2 className="flex items-center gap-2 text-lg font-bold">
        <Gamepad2 className="signup-accent-text h-5 w-5" />
        จะร่วมเล่น{labels.pair}ไหม?
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
        เลือกให้ทีมงานรู้ก่อนสุ่มจับคู่ — {labels.senior}ที่ไม่เล่นจะไม่ได้{labels.junior} และ{labels.junior}ที่มีอยู่จะถูกย้ายไปให้{labels.senior}คนอื่น
      </p>

      {state.lock === 'admin' ? (
        <div className="mt-4 flex items-start gap-2 rounded-2xl bg-muted/60 p-4 text-sm">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
          <p>{lockText}</p>
        </div>
      ) : (
        <>
          <div role="radiogroup" aria-label={`ร่วมเล่น${labels.pair}`} className="mt-4 flex flex-col gap-3 sm:flex-row">
            {option(true)}
            {option(false)}
          </div>

          <div className="mt-4 space-y-1.5 text-xs text-muted-foreground">
            <p className="font-semibold text-foreground">
              {state.choice === null
                ? 'คุณยังไม่ได้ตอบ — ถ้าไม่ตอบ ระบบจะถือว่าเล่น'
                : `คุณเลือก “${state.choice ? 'เล่น' : 'ไม่เล่น'}”${state.decidedAt ? ` · บันทึกเมื่อ ${when(state.decidedAt)}` : ''}`}
            </p>
            {state.choice !== false && state.juniors > 0 && !state.lock && (
              <p>ระบบจับคู่{labels.junior}ให้คุณแล้ว {state.juniors} คน — ทีมงานจะประกาศผลภายหลัง</p>
            )}
            {state.choice === false && state.juniors > 0 && !state.lock && (
              <p>ทีมงานจะย้าย{labels.junior} {state.juniors} คนที่จับคู่ไว้ไปให้{labels.senior}คนอื่น</p>
            )}
            {lockText ? (
              <p className="flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5" />
                {lockText}
              </p>
            ) : (
              <p className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5" />
                {state.deadline ? `เปลี่ยนคำตอบได้ถึง ${when(state.deadline)}` : 'เปลี่ยนคำตอบได้จนกว่าทีมงานจะประกาศผลจับคู่'}
              </p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
