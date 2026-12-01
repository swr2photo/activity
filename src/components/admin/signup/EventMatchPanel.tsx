'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Dices, Download, Eye, EyeOff, GitMerge, Megaphone, RefreshCw, Search, Shuffle, Sparkles, Trash2, UserPlus, Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatThai } from '@/lib/datetime';
import { enqueueSnackbar } from '@/lib/toast';
import { useConfirm } from '@/components/providers/ConfirmDialogProvider';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import CountUp from '@/components/graphics/CountUp';
import { api, downloadCsv, Field, fromLocalInput, Group, toLocalInput, ToggleRow } from './shared';

type Summary = {
  juniors: number;
  seniors: number;
  pairs: number;
  seniorsUsed: number;
  unmatchedJuniors: number;
  published: boolean;
  strategy: string | null;
  createdAt: string | null;
  revealNameAt: string | null;
};
type PairRow = {
  id: string;
  junior_id: string;
  junior_sid: string | null;
  junior_title: string | null;
  junior_first: string | null;
  junior_last: string | null;
  senior_id: string;
  senior_sid: string | null;
  senior_title: string | null;
  senior_first: string | null;
  senior_last: string | null;
};
type RunStats = { juniors: number; seniors: number; minPerSenior: number; maxPerSenior: number; sameLine: number; unmatchedSeniors: number } | null;

const nm = (t: string | null, f: string | null, l: string | null) => `${t ?? ''}${f ?? ''} ${l ?? ''}`.trim();

/** ระบบจับคู่พี่รหัส-น้องรหัสของงาน (ใช้ร่วมกันทุกฟอร์มที่มีรหัสงานเดียวกัน) */
export default function EventMatchPanel({ eventKey }: { eventKey: string }) {
  const confirm = useConfirm();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [pairs, setPairs] = useState<PairRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [strategy, setStrategy] = useState<'random' | 'code-line'>('code-line');
  const [digits, setDigits] = useState(2);
  const [lastRun, setLastRun] = useState<RunStats>(null);
  const [published, setPublished] = useState(false);
  const [revealAt, setRevealAt] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const base = `/api/admin/events/${encodeURIComponent(eventKey)}/match`;

  const apply = (r: { summary: Summary; pairs?: PairRow[] }) => {
    setSummary(r.summary);
    if (r.pairs) setPairs(r.pairs);
    setPublished(r.summary.published);
    setRevealAt(r.summary.revealNameAt);
  };

  const load = useCallback(async () => {
    try {
      apply(await api<{ summary: Summary; pairs: PairRow[] }>(base));
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'โหลดผลจับคู่ไม่สำเร็จ', { variant: 'error' });
    }
  }, [base]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (mode: 'all' | 'unmatched') => {
    if (mode === 'all' && summary && summary.pairs > 0) {
      const ok = await confirm({
        title: 'สุ่มจับคู่ใหม่ทั้งหมด?',
        description: `ผลเดิม ${summary.pairs} คู่จะถูกแทนที่${summary.published ? ' และต้องกดประกาศผลใหม่อีกครั้ง' : ''}`,
        confirmText: 'สุ่มใหม่',
        cancelText: 'ยกเลิก',
        variant: 'warning',
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const started = performance.now();
      const res = await api<{ result: { added: number; stats: RunStats }; summary: Summary; pairs: PairRow[] }>(base, {
        method: 'POST',
        body: JSON.stringify({ strategy, suffixDigits: digits, mode }),
      });
      // ให้แอนิเมชันสุ่มเล่นอย่างน้อยครู่หนึ่ง (รู้สึกถึงการสุ่ม)
      const wait = 700 - (performance.now() - started);
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      apply(res);
      setLastRun(res.result.stats);
      enqueueSnackbar(res.result.added ? `จับคู่แล้ว ${res.result.added} คู่` : 'ไม่มีน้องที่ต้องจับคู่เพิ่ม', { variant: 'success' });
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'จับคู่ไม่สำเร็จ', { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const savePublish = async (nextPublished = published) => {
    setBusy(true);
    try {
      apply(await api<{ summary: Summary }>(base, { method: 'PATCH', body: JSON.stringify({ published: nextPublished, revealNameAt: revealAt }) }));
      enqueueSnackbar(nextPublished ? 'ประกาศผลแล้ว — น้องเห็นคำใบ้ในหน้าสมัครของตัวเอง' : 'ซ่อนผลจับคู่แล้ว', { variant: 'success' });
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'บันทึกไม่สำเร็จ', { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    const ok = await confirm({
      title: 'ล้างผลจับคู่ทั้งหมด?',
      description: 'น้องและพี่จะไม่เห็นข้อมูลจับคู่อีก จนกว่าจะสุ่มใหม่',
      confirmText: 'ล้างผล',
      cancelText: 'ยกเลิก',
      variant: 'destructive',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const r = await api<{ summary: Summary }>(base, { method: 'DELETE' });
      apply({ ...r, pairs: [] });
      setLastRun(null);
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'ล้างไม่สำเร็จ', { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const groups = useMemo(() => {
    const s = q.trim().toLowerCase();
    const map = new Map<string, { senior: string; sid: string | null; juniors: { name: string; sid: string | null }[] }>();
    for (const p of pairs) {
      let g = map.get(p.senior_id);
      if (!g) map.set(p.senior_id, (g = { senior: nm(p.senior_title, p.senior_first, p.senior_last), sid: p.senior_sid, juniors: [] }));
      g.juniors.push({ name: nm(p.junior_title, p.junior_first, p.junior_last), sid: p.junior_sid });
    }
    const all = [...map.values()];
    return s ? all.filter((g) => `${g.senior} ${g.sid} ${g.juniors.map((j) => `${j.name} ${j.sid}`).join(' ')}`.toLowerCase().includes(s)) : all;
  }, [pairs, q]);

  if (!summary) return <Skeleton className="h-96 rounded-2xl" />;

  const ratio = summary.seniors ? summary.juniors / summary.seniors : 0;
  const lo = Math.floor(ratio);
  const hi = Math.ceil(ratio);

  return (
    <div className="animate-section space-y-4">
      <div className="stagger grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          { label: 'น้องที่เข้าร่วม', value: summary.juniors, cls: 'from-sky-500 to-cyan-500' },
          { label: 'พี่ที่เข้าร่วม', value: summary.seniors, cls: 'from-violet-500 to-fuchsia-500' },
          { label: 'จับคู่แล้ว', value: summary.pairs, cls: 'from-emerald-500 to-teal-500' },
          { label: 'น้องที่ยังไม่มีพี่', value: summary.unmatchedJuniors, cls: 'from-amber-500 to-orange-500' },
        ].map((c, i) => (
          <div key={c.label} style={{ '--i': i } as React.CSSProperties} className="relative overflow-hidden rounded-2xl border border-border bg-card p-3">
            <span aria-hidden className={cn('absolute inset-x-0 top-0 h-1 bg-gradient-to-r', c.cls)} />
            <p className="text-2xl font-extrabold tabular-nums">
              <CountUp value={c.value} />
            </p>
            <p className="text-xs font-semibold text-muted-foreground">{c.label}</p>
          </div>
        ))}
      </div>

      <Group
        icon={<Dices className={cn('h-5 w-5', busy && 'mi mi-spin mi-loop')} />}
        title="สุ่มจับคู่พี่รหัส–น้องรหัส"
        description="สุ่มด้วยตัวสุ่มเข้ารหัส (คาดเดาไม่ได้) และกระจายน้องให้พี่ทุกคนเท่า ๆ กัน"
      >
        <div className="grid gap-2 sm:grid-cols-2">
          {(
            [
              { k: 'code-line', icon: GitMerge, title: 'ตามสายรหัส', desc: 'ให้น้องที่เลขท้ายรหัสตรงกับพี่อยู่สายเดียวกันก่อน ที่เหลือสุ่มเติม' },
              { k: 'random', icon: Shuffle, title: 'สุ่มล้วน', desc: 'สุ่มทั้งหมด ไม่สนเลขรหัส — ทุกคนได้น้องเท่า ๆ กัน' },
            ] as const
          ).map((o) => (
            <button
              key={o.k}
              type="button"
              onClick={() => setStrategy(o.k)}
              className={cn(
                'motion-trigger flex gap-3 rounded-2xl border p-3.5 text-left transition-colors',
                strategy === o.k ? 'border-primary bg-primary/5 ring-2 ring-primary/20' : 'border-border hover:border-primary/40'
              )}
            >
              <o.icon className="mi mi-wiggle mt-0.5 h-5 w-5 shrink-0 text-primary" />
              <span>
                <span className="block text-sm font-bold">{o.title}</span>
                <span className="block text-xs text-muted-foreground">{o.desc}</span>
              </span>
            </button>
          ))}
        </div>
        {strategy === 'code-line' && (
          <Field label="จำนวนเลขท้ายที่ใช้เทียบสาย" hint="เช่น 2 หลัก: 6810210512 กับ 6910210012 อยู่สาย “12” เดียวกัน" className="mt-3 max-w-xs">
            <Input type="number" min={1} max={6} value={digits} onChange={(e) => setDigits(Math.min(6, Math.max(1, Number(e.target.value) || 1)))} />
          </Field>
        )}

        {summary.seniors > 0 && summary.juniors > 0 && (
          <p className="mt-3 text-xs text-muted-foreground">
            พี่ 1 คนจะดูแลน้อง <b className="text-foreground">{lo === hi ? lo : `${lo}–${hi}`}</b> คน
            {ratio < 1 && ' (น้องน้อยกว่าพี่ — พี่บางคนจะไม่มีน้อง)'}
          </p>
        )}

        <div className="mt-4 flex flex-wrap gap-2">
          <Button disabled={busy || !summary.juniors || !summary.seniors} onClick={() => void run('all')} className="motion-trigger shine">
            <Sparkles className={cn('mi mi-pop h-4 w-4', busy && 'mi-loop')} />
            {busy ? 'กำลังสุ่ม…' : summary.pairs ? 'สุ่มใหม่ทั้งหมด' : 'เริ่มสุ่มจับคู่'}
          </Button>
          {summary.pairs > 0 && (
            <Button variant="outline" disabled={busy || !summary.unmatchedJuniors} onClick={() => void run('unmatched')} className="motion-trigger">
              <UserPlus className="mi mi-pop h-4 w-4" />
              เติมเฉพาะน้องที่ยังไม่มีพี่ ({summary.unmatchedJuniors})
            </Button>
          )}
        </div>

        {lastRun && (
          <div className="mt-4 grid animate-fade-down grid-cols-3 gap-2 rounded-2xl bg-emerald-500/10 p-3 text-center text-xs text-emerald-900 dark:text-emerald-200">
            <div>
              <p className="text-lg font-extrabold">
                {lastRun.minPerSenior === lastRun.maxPerSenior ? lastRun.minPerSenior : `${lastRun.minPerSenior}–${lastRun.maxPerSenior}`}
              </p>
              น้อง/พี่ 1 คน
            </div>
            <div>
              <p className="text-lg font-extrabold">{lastRun.sameLine}</p>
              คู่ที่สายรหัสตรงกัน
            </div>
            <div>
              <p className="text-lg font-extrabold">{lastRun.unmatchedSeniors}</p>
              พี่ที่ยังไม่มีน้อง
            </div>
          </div>
        )}
      </Group>

      {summary.pairs > 0 && (
        <Group icon={<Megaphone className="h-5 w-5" />} title="ประกาศผลและเฉลยชื่อ" description="ก่อนเฉลย น้องเห็นแค่คำใบ้จากพี่ — หลังเฉลยจะเห็นชื่อและรหัสของพี่">
          <ToggleRow
            title="ประกาศผลจับคู่"
            description={published ? 'น้องเห็นคำใบ้ และพี่เห็นรายชื่อน้องรหัสแล้ว' : 'ยังซ่อนอยู่ — ไม่มีใครเห็นผล'}
            checked={published}
            onChange={setPublished}
          />
          <Field label="เฉลยชื่อพี่ให้น้องเห็นเมื่อ" hint="เว้นว่าง = เห็นชื่อทันทีที่ประกาศผล" className="mt-2 max-w-sm">
            <Input type="datetime-local" value={toLocalInput(revealAt)} onChange={(e) => setRevealAt(fromLocalInput(e.target.value))} />
          </Field>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button disabled={busy} onClick={() => void savePublish()} className="motion-trigger">
              {published ? <Eye className="mi mi-pop h-4 w-4" /> : <EyeOff className="mi mi-pop h-4 w-4" />}
              บันทึกการประกาศ
            </Button>
            {summary.createdAt && (
              <span className="text-xs text-muted-foreground">
                สุ่มล่าสุด {formatThai(new Date(summary.createdAt), { dateStyle: 'medium', timeStyle: 'short' })}
                {summary.strategy === 'code-line' ? ' · ตามสายรหัส' : summary.strategy === 'random' ? ' · สุ่มล้วน' : ''}
              </span>
            )}
          </div>
        </Group>
      )}

      {summary.pairs > 0 && (
        <Group icon={<Users className="h-5 w-5" />} title={`ผลจับคู่ (${groups.length} พี่)`}>
          <div className="mb-3 flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหาชื่อหรือรหัส…" className="pl-9" />
            </div>
            <Button variant="outline" onClick={() => void load()} className="motion-trigger">
              <RefreshCw className="mi mi-spin h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              className="motion-trigger text-emerald-600"
              onClick={() =>
                downloadCsv(`จับคู่_${eventKey}.csv`, [
                  ['รหัสพี่', 'ชื่อพี่', 'รหัสน้อง', 'ชื่อน้อง'],
                  ...pairs.map((p) => [p.senior_sid, nm(p.senior_title, p.senior_first, p.senior_last), p.junior_sid, nm(p.junior_title, p.junior_first, p.junior_last)]),
                ])
              }
            >
              <Download className="mi mi-bounce h-4 w-4" />
              CSV
            </Button>
          </div>
          <div className="max-h-[60vh] space-y-2 overflow-y-auto pr-1 [content-visibility:auto]">
            {groups.map((g) => (
              <div key={`${g.sid}-${g.senior}`} className="rounded-xl border border-border p-3">
                <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                  <span className="font-bold text-violet-600 dark:text-violet-400">{g.senior}</span>
                  <span className="font-mono text-xs text-muted-foreground">{g.sid}</span>
                  <span className="ml-auto text-xs text-muted-foreground">น้อง {g.juniors.length} คน</span>
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {g.juniors.map((j) => (
                    <span key={`${j.sid}-${j.name}`} className="rounded-lg bg-sky-500/10 px-2 py-1 text-xs text-sky-800 dark:text-sky-200">
                      {j.name} <span className="font-mono opacity-60">{j.sid?.slice(-4)}</span>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-4 flex justify-end border-t border-border pt-3">
            <Button variant="ghost" disabled={busy} onClick={() => void clear()} className="motion-trigger text-rose-600 hover:bg-rose-500/10 hover:text-rose-600">
              <Trash2 className="mi mi-shake h-4 w-4" />
              ล้างผลจับคู่
            </Button>
          </div>
        </Group>
      )}
    </div>
  );
}
