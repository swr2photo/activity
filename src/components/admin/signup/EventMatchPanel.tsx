'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Clock3, Dices, DoorOpen, Download, Eye, EyeOff, GitMerge, GraduationCap, Megaphone, Pencil, RefreshCw, Search, Shuffle, Sparkles, Trash2, UserPlus, Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatThai } from '@/lib/datetime';
import { enqueueSnackbar } from '@/lib/toast';
import { useConfirm } from '@/components/providers/ConfirmDialogProvider';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { CustomSelect } from '@/components/ui/custom-select';
import CountUp from '@/components/graphics/CountUp';
import { formatCsNo, pairLabels, type PairKind } from '@/lib/signupBuddy';
import type { CardContact } from '@/lib/eventCardDesign';
import ContactLinksBar from '@/components/event/ContactLinksBar';
import BuddyScanSettings from './BuddyScanSettings';
import BuddyGameSettings from './BuddyGameSettings';
import CsNameTagList from './CsNameTagList';
import RevealCircleMap from './RevealCircleMap';
import { api, downloadCsv, Field, firstYearCohort, fromLocalInput, Group, toLocalInput, ToggleRow, yearLabel } from './shared';
import { DateTimeField } from '@/components/ui/date-time-field';

type CohortBucket = { role: 'junior' | 'senior'; cohort: string; count: number };
type Summary = {
  pairKind?: PairKind;
  juniors: number;
  seniors: number;
  cohorts?: CohortBucket[];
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
  junior_nickname?: string | null;
  junior_contacts?: CardContact[];
  /** เลขคิวเฉลยทั้งงาน (CS01 …) */
  junior_cs_no?: number | null;
  senior_id: string;
  senior_sid: string | null;
  senior_title: string | null;
  senior_first: string | null;
  senior_last: string | null;
  /** เวลาเช็กอินเข้างาน (null = ยังไม่มา) */
  junior_checked_in_at?: string | null;
  senior_checked_in_at?: string | null;
};
type RunStats = {
  juniors: number;
  seniors: number;
  minPerSenior: number;
  maxPerSenior: number;
  sameLine: number;
  unmatchedSeniors: number;
  /** น้องที่ยังได้พี่คนเดิม (สลับแก้ไม่ได้) */
  avoidedLeft?: number;
} | null;
type SeniorOption = { id: string; sid: string | null; name: string };
type EditPair = { pairId: string; juniorName: string; juniorSid: string | null; seniorId: string; seniorName: string };
type JuniorView = {
  pairId: string;
  name: string;
  sid: string | null;
  csNo: number | null;
  nickname: string | null;
  contacts: CardContact[];
  seniorId: string;
  seniorName: string;
  seniorTitle: string | null;
  seniorFirst: string | null;
  seniorLast: string | null;
  checkedInAt: string | null;
};

/** เวลา HH:mm (เวลาไทย) */
const hhmm = (iso: string) => formatThai(new Date(iso), { hour: '2-digit', minute: '2-digit' });

const nm = (t: string | null, f: string | null, l: string | null) => `${t ?? ''}${f ?? ''} ${l ?? ''}`.trim();

const cohortNumber = (c: string) => (/^\d{2}$/.test(c) ? Number(c) : null);
const yearNumberOfCohort = (c: string) => {
  const n = cohortNumber(c);
  if (n == null) return null;
  const y = firstYearCohort() - n + 1;
  return y >= 1 && y <= 8 ? y : null;
};
const formatCohortPill = (c: string) => {
  const n = cohortNumber(c);
  if (n == null) return 'ไม่ระบุรหัส';
  const y = firstYearCohort() - n + 1;
  return y >= 1 && y <= 8 ? `${yearLabel(n)} (รหัส ${c})` : `รุ่น ${c}`;
};
const yearBadgeFromSid = (sid: string | null) => {
  if (!sid || !/^\d{2}/.test(sid)) return null;
  const n = Number(sid.slice(0, 2));
  return yearLabel(n);
};

/** ระบบจับคู่พี่รหัส-น้องรหัสของงาน (ใช้ร่วมกันทุกฟอร์มที่มีรหัสงานเดียวกัน) */
export default function EventMatchPanel({ eventKey }: { eventKey: string }) {
  const confirm = useConfirm();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [pairs, setPairs] = useState<PairRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [strategyOverride, setStrategyOverride] = useState<'random' | 'code-line' | null>(null);
  const [digits, setDigits] = useState(2);
  const [selectedJuniors, setSelectedJuniors] = useState<string[] | null>(null);
  const [selectedSeniors, setSelectedSeniors] = useState<string[] | null>(null);
  const [lastRun, setLastRun] = useState<RunStats>(null);
  // สุ่มใหม่ทั้งหมด: ไม่ให้น้องได้พี่ที่เคยจับคู่ด้วย (กันน้องที่รู้คู่แล้ว)
  const [avoidPrevious, setAvoidPrevious] = useState(true);
  const [published, setPublished] = useState(false);
  const [revealAt, setRevealAt] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [seniorOptions, setSeniorOptions] = useState<SeniorOption[]>([]);
  const [editPair, setEditPair] = useState<EditPair | null>(null);
  const [editSeniorId, setEditSeniorId] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const base = `/api/admin/events/${encodeURIComponent(eventKey)}/match`;

  const apply = (r: { summary: Summary; pairs?: PairRow[]; seniors?: SeniorOption[] }) => {
    setSummary(r.summary);
    if (r.pairs) setPairs(r.pairs);
    if (r.seniors) setSeniorOptions(r.seniors);
    setPublished(r.summary.published);
    setRevealAt(r.summary.revealNameAt);
  };

  const load = useCallback(async () => {
    try {
      apply(await api<{ summary: Summary; pairs: PairRow[]; seniors: SeniorOption[] }>(base));
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'โหลดผลจับคู่ไม่สำเร็จ', { variant: 'error' });
    }
  }, [base]);

  useEffect(() => {
    void load();
  }, [load]);

  const juniorBuckets = useMemo(
    () => (summary?.cohorts ?? []).filter((c) => c.role === 'junior'),
    [summary?.cohorts]
  );
  const seniorBuckets = useMemo(
    () => (summary?.cohorts ?? []).filter((c) => c.role === 'senior'),
    [summary?.cohorts]
  );

  const activeJuniors = useMemo(() => {
    const valid = new Set(juniorBuckets.map((b) => b.cohort));
    if (selectedJuniors === null) return juniorBuckets.map((b) => b.cohort);
    return selectedJuniors.filter((c) => valid.has(c));
  }, [juniorBuckets, selectedJuniors]);

  const activeSeniors = useMemo(() => {
    const valid = new Set(seniorBuckets.map((b) => b.cohort));
    if (selectedSeniors === null) return seniorBuckets.map((b) => b.cohort);
    return selectedSeniors.filter((c) => valid.has(c));
  }, [seniorBuckets, selectedSeniors]);

  const activeJuniorSet = useMemo(() => new Set(activeJuniors), [activeJuniors]);
  const activeSeniorSet = useMemo(() => new Set(activeSeniors), [activeSeniors]);

  const upperSeniorBuckets = useMemo(
    () =>
      seniorBuckets.filter((b) => {
        const y = yearNumberOfCohort(b.cohort);
        return y != null && y >= 3;
      }),
    [seniorBuckets]
  );
  const year2SeniorBucket = useMemo(
    () => seniorBuckets.find((b) => yearNumberOfCohort(b.cohort) === 2) ?? null,
    [seniorBuckets]
  );
  const upperSeniorCount = useMemo(
    () => upperSeniorBuckets.reduce((s, b) => s + b.count, 0),
    [upperSeniorBuckets]
  );
  const includeUpperSeniors = useMemo(
    () => upperSeniorBuckets.some((b) => activeSeniorSet.has(b.cohort)),
    [upperSeniorBuckets, activeSeniorSet]
  );

  const toggleJuniorCohort = (cohort: string) => {
    setSelectedJuniors((prev) => {
      const baseList = prev ?? juniorBuckets.map((b) => b.cohort);
      return baseList.includes(cohort) ? baseList.filter((c) => c !== cohort) : [...baseList, cohort];
    });
  };
  const toggleSeniorCohort = (cohort: string) => {
    setSelectedSeniors((prev) => {
      const baseList = prev ?? seniorBuckets.map((b) => b.cohort);
      return baseList.includes(cohort) ? baseList.filter((c) => c !== cohort) : [...baseList, cohort];
    });
  };
  const toggleUpperSeniors = (include: boolean) => {
    const upperIds = new Set(upperSeniorBuckets.map((b) => b.cohort));
    setSelectedSeniors((prev) => {
      const baseList = prev ?? seniorBuckets.map((b) => b.cohort);
      if (include) {
        return Array.from(new Set([...baseList, ...upperSeniorBuckets.map((b) => b.cohort)]));
      }
      const next = baseList.filter((c) => !upperIds.has(c));
      if (next.length === 0 && year2SeniorBucket) return [year2SeniorBucket.cohort];
      return next;
    });
  };

  const pickedJuniors = juniorBuckets.length
    ? juniorBuckets.filter((b) => activeJuniorSet.has(b.cohort)).reduce((s, b) => s + b.count, 0)
    : (summary?.juniors ?? 0);
  const pickedSeniors = seniorBuckets.length
    ? seniorBuckets.filter((b) => activeSeniorSet.has(b.cohort)).reduce((s, b) => s + b.count, 0)
    : (summary?.seniors ?? 0);

  const strategy: 'random' | 'code-line' =
    strategyOverride ?? (summary?.pairKind === 'raffle' ? 'random' : 'code-line');

  const run = async (mode: 'all' | 'unmatched') => {
    if (pickedJuniors === 0 || pickedSeniors === 0) {
      enqueueSnackbar('กรุณาเลือกชั้นปีของน้องและพี่อย่างน้อยฝั่งละ 1 ชั้นปี', { variant: 'warning' });
      return;
    }
    if (mode === 'all' && summary && summary.pairs > 0) {
      const seniorDesc = seniorBuckets.length
        ? activeSeniors.map(formatCohortPill).join(', ')
        : 'ทุกชั้นปี';
      const ok = await confirm({
        title: `ล้างผลเดิม ${summary.pairs} คู่ แล้วสุ่มใหม่ทั้งหมด?`,
        description: `คำเตือน: คู่เดิมทั้งหมด ${summary.pairs} คู่ (รวมคู่ที่นำเข้าจากชีต) จะถูกลบและจับคู่ใหม่ทั้งหมด (${pickedJuniors} น้อง ↔ ${pickedSeniors} พี่ · ${seniorDesc}) หากต้องการจับคู่เฉพาะน้องที่สมัครเพิ่ม ให้กดยกเลิกแล้วใช้ปุ่ม "สุ่มเติมเฉพาะน้องที่ยังไม่มีพี่" แทน${summary.published ? ' — และหลังสุ่มใหม่ต้องกดประกาศผลอีกครั้ง' : ''}`,
        confirmText: 'ยืนยันล้างและสุ่มใหม่ทั้งหมด',
        cancelText: 'ยกเลิก (เก็บคู่เดิมไว้)',
        variant: 'destructive',
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const started = performance.now();
      const res = await api<{ result: { added: number; stats: RunStats }; summary: Summary; pairs: PairRow[] }>(base, {
        method: 'POST',
        body: JSON.stringify({
          strategy,
          suffixDigits: digits,
          mode,
          ...(mode === 'all' ? { avoidPrevious } : {}),
          ...(juniorBuckets.length ? { juniorCohorts: activeJuniors } : {}),
          ...(seniorBuckets.length ? { seniorCohorts: activeSeniors } : {}),
        }),
      });
      // ให้แอนิเมชันสุ่มเล่นอย่างน้อยครู่หนึ่ง (รู้สึกถึงการสุ่ม)
      const wait = 700 - (performance.now() - started);
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      apply(res);
      setLastRun(res.result.stats);
      enqueueSnackbar(res.result.added ? `จับคู่แล้ว ${res.result.added} คู่` : 'ไม่มีน้องที่ต้องจับคู่เพิ่ม', { variant: 'success' });
      if (res.result.stats?.avoidedLeft) {
        enqueueSnackbar(`มีน้อง ${res.result.stats.avoidedLeft} คนที่ยังได้พี่คนเดิม เพราะจำนวนพี่น้อยเกินกว่าจะสลับให้ครบ`, { variant: 'warning' });
      }
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'จับคู่ไม่สำเร็จ', { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const savePublish = async (nextPublished = published) => {
    // กันเผลอกด: ประกาศผล/ซ่อนผลมีผลกับผู้สมัครทันที — ต้องยืนยันก่อนเสมอ
    const revealNow = !revealAt || Date.now() >= Date.parse(revealAt);
    if (nextPublished) {
      const ok = await confirm({
        title: revealNow ? `ประกาศผลและเฉลยชื่อ${labels.senior}ทันที?` : 'ประกาศผลจับคู่?',
        description: revealNow
          ? `ไม่ได้ตั้งเวลาเฉลย (หรือเวลาผ่านแล้ว) — เมื่อยืนยัน น้องทุกคนจะเห็นชื่อและรหัสของ${labels.senior}ทันที และย้อนกลับไม่ได้หากน้องแคปหน้าจอไว้แล้ว\n\nหากยังไม่อยากเฉลย ให้กดยกเลิก แล้วตั้ง "เฉลยชื่อ${labels.senior}ให้น้องเห็นเมื่อ" เป็นเวลาในอนาคตก่อน`
          : `น้องจะเห็นคำใบ้จาก${labels.senior}ทันที ส่วนชื่อจะเฉลยตอน ${formatThai(new Date(revealAt!), { dateStyle: 'medium', timeStyle: 'short' })}`,
        confirmText: revealNow ? 'ยืนยันประกาศและเฉลยชื่อทันที' : 'ยืนยันประกาศผล (ยังไม่เฉลยชื่อ)',
        cancelText: 'ยกเลิก',
        variant: revealNow ? 'warning' : 'default',
      });
      if (!ok) return;
    } else if (summary?.published) {
      const ok = await confirm({
        title: 'ซ่อนผลจับคู่จากทุกคน?',
        description: `${labels.junior}และ${labels.senior}จะไม่เห็นข้อมูลจับคู่จนกว่าจะประกาศอีกครั้ง (คู่ทั้งหมดในระบบยังอยู่ครบ)`,
        confirmText: 'ยืนยันซ่อนผล',
        cancelText: 'ยกเลิก',
        variant: 'warning',
      });
      if (!ok) return;
    }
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

  const openEditPair = (pair: PairRow) => {
    const seniorName = nm(pair.senior_title, pair.senior_first, pair.senior_last);
    setEditPair({
      pairId: pair.id,
      juniorName: nm(pair.junior_title, pair.junior_first, pair.junior_last),
      juniorSid: pair.junior_sid,
      seniorId: pair.senior_id,
      seniorName,
    });
    setEditSeniorId(pair.senior_id);
  };

  const saveEditPair = async () => {
    if (!editPair || !editSeniorId || editSeniorId === editPair.seniorId) return;
    const target = seniorOptions.find((s) => s.id === editSeniorId);
    const ok = await confirm({
      title: `ย้าย ${editPair.juniorName} ไปอยู่กับพี่คนใหม่?`,
      description: `${editPair.juniorName} (${editPair.juniorSid ?? 'ไม่ระบุรหัส'}) จะย้ายจาก ${editPair.seniorName} ไปอยู่กับ ${target?.name ?? editSeniorId}${summary?.published ? ` — ${labels.junior}จะเห็นข้อมูล${labels.senior}คนใหม่ทันที` : ''}`,
      confirmText: 'ยืนยันย้ายคู่',
      cancelText: 'ยกเลิก',
      variant: 'warning',
    });
    if (!ok) return;
    setEditBusy(true);
    try {
      apply(await api<{ summary: Summary; pairs: PairRow[] }>(`${base}/${encodeURIComponent(editPair.pairId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ seniorAppId: Number(editSeniorId) }),
      }));
      enqueueSnackbar(`ย้าย ${editPair.juniorName} ไปอยู่กับ ${target?.name ?? 'พี่คนใหม่'} แล้ว`, { variant: 'success' });
      setEditPair(null);
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'แก้ไขคู่ไม่สำเร็จ', { variant: 'error' });
    } finally {
      setEditBusy(false);
    }
  };

  const removePair = async () => {
    if (!editPair) return;
    const ok = await confirm({
      title: `ลบคู่ของ ${editPair.juniorName}?`,
      description: `คู่นี้ (${editPair.juniorName} ↔ ${editPair.seniorName}) จะถูกลบ — ${labels.junior}จะกลับไปสถานะ "ยังไม่มี${labels.senior}" และสุ่มเติมภายหลังได้${summary?.published ? ` และจะไม่เห็นข้อมูล${labels.senior}อีกจนกว่าจะมีคู่ใหม่` : ''}`,
      confirmText: 'ยืนยันลบคู่นี้',
      cancelText: 'ยกเลิก (เก็บคู่ไว้)',
      variant: 'destructive',
    });
    if (!ok) return;
    setEditBusy(true);
    try {
      apply(await api<{ summary: Summary; pairs: PairRow[] }>(`${base}/${encodeURIComponent(editPair.pairId)}`, { method: 'DELETE' }));
      enqueueSnackbar(`ลบคู่ของ ${editPair.juniorName} แล้ว — สุ่มเติมเฉพาะน้องที่ยังไม่มีพี่ได้`, { variant: 'success' });
      setEditPair(null);
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'ลบคู่ไม่สำเร็จ', { variant: 'error' });
    } finally {
      setEditBusy(false);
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
    const map = new Map<
      string,
      {
        senior: string;
        sid: string | null;
        checkedInAt: string | null;
        juniors: JuniorView[];
      }
    >();
    for (const p of pairs) {
      let g = map.get(p.senior_id);
      if (!g)
        map.set(
          p.senior_id,
          (g = { senior: nm(p.senior_title, p.senior_first, p.senior_last), sid: p.senior_sid, checkedInAt: p.senior_checked_in_at ?? null, juniors: [] })
        );
      g.juniors.push({
        pairId: p.id,
        name: nm(p.junior_title, p.junior_first, p.junior_last),
        sid: p.junior_sid,
        csNo: p.junior_cs_no ?? null,
        nickname: p.junior_nickname ?? null,
        contacts: p.junior_contacts ?? [],
        seniorId: p.senior_id,
        seniorName: g.senior,
        seniorTitle: p.senior_title,
        seniorFirst: p.senior_first,
        seniorLast: p.senior_last,
        checkedInAt: p.junior_checked_in_at ?? null,
      });
    }
    const all = [...map.values()];
    return s
      ? all.filter((g) =>
          `${g.senior} ${g.sid} ${g.juniors.map((j) => `${j.name} ${j.nickname ?? ''} ${j.sid} ${j.contacts.map((c) => c.value).join(' ')}`).join(' ')}`
            .toLowerCase()
            .includes(s)
        )
      : all;
  }, [pairs, q]);

  // ข้อมูลสำหรับผังวงกลม/ลำดับเรียกเฉลย (ใช้สถานะเช็กอินจริง)
  const revealPairs = useMemo(
    () =>
      pairs.map((p) => ({
        pairId: String(p.id),
        csNo: p.junior_cs_no ?? null,
        juniorName: nm(p.junior_title, p.junior_first, p.junior_last),
        nickname: p.junior_nickname ?? null,
        juniorSid: p.junior_sid ?? null,
        juniorPresent: Boolean(p.junior_checked_in_at),
        seniorKey: String(p.senior_id),
        seniorName: nm(p.senior_title, p.senior_first, p.senior_last),
        seniorSid: p.senior_sid ?? null,
        seniorPresent: Boolean(p.senior_checked_in_at),
      })),
    [pairs]
  );

  if (!summary) return <Skeleton className="h-96 rounded-2xl" />;

  const labels = pairLabels(summary.pairKind);
  const ratio = pickedSeniors ? pickedJuniors / pickedSeniors : 0;
  const lo = Math.floor(ratio);
  const hi = Math.ceil(ratio);

  return (
    <div className="animate-section space-y-4">
      <div className="stagger grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          { label: 'น้องที่เข้าร่วม', value: summary.juniors },
          { label: 'พี่ที่เข้าร่วม', value: summary.seniors },
          { label: 'จับคู่แล้ว', value: summary.pairs },
          { label: 'น้องที่ยังไม่มีพี่', value: summary.unmatchedJuniors },
        ].map((c, i) => (
          <div key={c.label} style={{ '--i': i } as React.CSSProperties} className="rounded-2xl border border-border bg-card p-3.5">
            <p className="text-2xl font-extrabold tabular-nums">
              <CountUp value={c.value} />
            </p>
            <p className="text-xs font-semibold text-muted-foreground">{c.label}</p>
          </div>
        ))}
      </div>

      <Group
        icon={<Dices className={cn('h-5 w-5', busy && 'mi mi-spin mi-loop')} />}
        title={`สุ่มจับคู่${labels.senior}–${labels.junior}`}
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
              onClick={() => setStrategyOverride(o.k)}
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

        {(seniorBuckets.length > 0 || juniorBuckets.length > 0) && (
          <div className="mt-4 space-y-3 rounded-2xl border border-border bg-muted/35 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                <GraduationCap className="h-4 w-4 text-primary" />
                เลือกชั้นปีที่จะนำมาสุ่มจับ{labels.pair}
              </span>
              {seniorBuckets.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {year2SeniorBucket && (
                    <button
                      type="button"
                      onClick={() => setSelectedSeniors([year2SeniorBucket.cohort])}
                      className={cn(
                        'rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors',
                        activeSeniors.length === 1 && activeSeniorSet.has(year2SeniorBucket.cohort)
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-background text-muted-foreground hover:text-foreground'
                      )}
                    >
                      เฉพาะพี่ปี 2
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedSeniors(seniorBuckets.map((b) => b.cohort))}
                    className={cn(
                      'rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors',
                      activeSeniors.length === seniorBuckets.length
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-background text-muted-foreground hover:text-foreground'
                    )}
                  >
                    พี่ทุกชั้นปี
                  </button>
                </div>
              )}
            </div>

            {seniorBuckets.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-muted-foreground">
                  รุ่นพี่ที่ร่วมสุ่ม ({pickedSeniors} / {summary.seniors} คน)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {seniorBuckets.map((b) => {
                    const on = activeSeniorSet.has(b.cohort);
                    return (
                      <button
                        key={`senior-${b.cohort}`}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleSeniorCohort(b.cohort)}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors',
                          on
                            ? 'border-violet-500/60 bg-violet-500/12 text-violet-800 dark:text-violet-200'
                            : 'border-border bg-background text-muted-foreground hover:bg-muted'
                        )}
                      >
                        <span
                          className={cn(
                            'flex h-3.5 w-3.5 items-center justify-center rounded-full border',
                            on ? 'border-violet-600 bg-violet-600 text-white' : 'border-muted-foreground/40'
                          )}
                        >
                          {on && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                        </span>
                        <span>{formatCohortPill(b.cohort)}</span>
                        <span className="tabular-nums opacity-75">· {b.count} คน</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {upperSeniorBuckets.length > 0 && (
              <div className="border-t border-border/70 pt-2">
                <ToggleRow
                  title={`รวมรุ่นพี่ปี 3–4 เข้าสุ่มด้วย (${upperSeniorCount} คน)`}
                  description={
                    includeUpperSeniors
                      ? `กำลังนำพี่ ${upperSeniorBuckets.map((b) => formatCohortPill(b.cohort)).join(', ')} มาร่วมสุ่มจับคู่ด้วย`
                      : `ปิดอยู่ — ข้ามพี่ ${upperSeniorBuckets.map((b) => formatCohortPill(b.cohort)).join(', ')} ออกจากการสุ่ม`
                  }
                  checked={includeUpperSeniors}
                  onChange={toggleUpperSeniors}
                />
              </div>
            )}

            {juniorBuckets.length > 0 && (
              <div className="space-y-1.5 border-t border-border/70 pt-2.5">
                <p className="text-xs font-semibold text-muted-foreground">
                  รุ่นน้องที่ร่วมสุ่ม ({pickedJuniors} / {summary.juniors} คน)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {juniorBuckets.map((b) => {
                    const on = activeJuniorSet.has(b.cohort);
                    return (
                      <button
                        key={`junior-${b.cohort}`}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleJuniorCohort(b.cohort)}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors',
                          on
                            ? 'border-sky-500/60 bg-sky-500/12 text-sky-800 dark:text-sky-200'
                            : 'border-border bg-background text-muted-foreground hover:bg-muted'
                        )}
                      >
                        <span
                          className={cn(
                            'flex h-3.5 w-3.5 items-center justify-center rounded-full border',
                            on ? 'border-sky-600 bg-sky-600 text-white' : 'border-muted-foreground/40'
                          )}
                        >
                          {on && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                        </span>
                        <span>{formatCohortPill(b.cohort)}</span>
                        <span className="tabular-nums opacity-75">· {b.count} คน</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {pickedSeniors > 0 && pickedJuniors > 0 ? (
          <p className="mt-3 text-xs text-muted-foreground">
            เลือกจับคู่ น้อง <b className="text-foreground">{pickedJuniors}</b> คน ↔ พี่ <b className="text-foreground">{pickedSeniors}</b> คน · พี่ 1 คนจะดูแลน้อง{' '}
            <b className="text-foreground">{lo === hi ? lo : `${lo}–${hi}`}</b> คน
            {ratio < 1 && ' (น้องน้อยกว่าพี่ — พี่บางคนจะไม่มีน้อง)'}
          </p>
        ) : (
          summary.seniors > 0 &&
          summary.juniors > 0 && (
            <p className="mt-3 text-xs font-medium text-amber-700 dark:text-amber-300">
              กรุณาเลือกชั้นปีของน้องและพี่อย่างน้อยฝั่งละ 1 ชั้นปีก่อนเริ่มสุ่ม
            </p>
          )
        )}

        {summary.pairs > 0 && summary.unmatchedJuniors > 0 && (
          <div className="mt-3 flex items-start gap-2.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/8 px-3.5 py-2.5 text-xs text-emerald-900 dark:text-emerald-200">
            <UserPlus className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <p className="leading-relaxed">
              มีคู่เดิมอยู่ในระบบแล้ว <b>{summary.pairs} คู่</b> และมีน้องใหม่ที่ยังไม่มีพี่ <b>{summary.unmatchedJuniors} คน</b> — แนะนำให้กดปุ่มสีหลัก{' '}
              <b>“สุ่มเติมเฉพาะน้องที่ยังไม่มีพี่”</b> เพื่อเก็บคู่เดิมทั้งหมดไว้ไม่ให้เปลี่ยน
            </p>
          </div>
        )}

        {summary.pairs > 0 && summary.unmatchedJuniors === 0 && (
          <div className="mt-3 flex items-start gap-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/8 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <p className="leading-relaxed">
              น้องทุกคนมีคู่ครบแล้ว ({summary.pairs} คู่) — ปุ่ม <b>“สุ่มใหม่ทั้งหมด”</b> ด้านล่างจะล้างคู่เดิมทั้งหมดและจับคู่ใหม่ หากมีน้องสมัครเพิ่มในภายหลัง ปุ่มสุ่มเติมเฉพาะคนใหม่จะเปิดให้กดอัตโนมัติ
            </p>
          </div>
        )}

        {summary.pairs > 0 && (
          <label className="mt-4 flex cursor-pointer items-start gap-2 text-xs">
            <input
              type="checkbox"
              checked={avoidPrevious}
              onChange={(e) => setAvoidPrevious(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-primary"
            />
            <span>
              <b>สุ่มใหม่ทั้งหมด: ไม่ให้น้องได้พี่คนเดิม</b>
              <span className="block text-muted-foreground">
                ใช้เมื่อน้องรู้คู่แล้ว — น้องจะไม่ได้พี่คนปัจจุบันหรือพี่ที่เคยได้ในประวัติการเปลี่ยนคู่
              </span>
            </span>
          </label>
        )}

        <div className="mt-4 flex flex-wrap gap-2">
          {summary.pairs > 0 && summary.unmatchedJuniors > 0 ? (
            <>
              <Button disabled={busy || !pickedSeniors} onClick={() => void run('unmatched')} className="motion-trigger shine">
                <UserPlus className="mi mi-pop h-4 w-4" />
                {busy ? 'กำลังสุ่ม…' : `สุ่มเติมเฉพาะน้องที่ยังไม่มีพี่ (${summary.unmatchedJuniors})`}
              </Button>
              <Button
                variant="outline"
                disabled={busy || !pickedJuniors || !pickedSeniors}
                onClick={() => void run('all')}
                className="motion-trigger border-rose-500/40 text-rose-600 hover:bg-rose-500/10 hover:text-rose-700 dark:text-rose-400"
              >
                <Sparkles className={cn('mi mi-pop h-4 w-4', busy && 'mi-loop')} />
                สุ่มใหม่ทั้งหมด (ล้าง {summary.pairs} คู่เดิม)
              </Button>
            </>
          ) : summary.pairs > 0 ? (
            <>
              <Button variant="outline" disabled className="cursor-default opacity-70">
                <UserPlus className="h-4 w-4" />
                เติมเฉพาะน้องที่ยังไม่มีพี่ (0)
              </Button>
              <Button
                variant="outline"
                disabled={busy || !pickedJuniors || !pickedSeniors}
                onClick={() => void run('all')}
                className="motion-trigger border-rose-500/40 text-rose-600 hover:bg-rose-500/10 hover:text-rose-700 dark:text-rose-400"
              >
                <Sparkles className={cn('mi mi-pop h-4 w-4', busy && 'mi-loop')} />
                {busy ? 'กำลังสุ่ม…' : `สุ่มใหม่ทั้งหมด (ล้าง ${summary.pairs} คู่เดิม)`}
              </Button>
            </>
          ) : (
            <Button disabled={busy || !pickedJuniors || !pickedSeniors} onClick={() => void run('all')} className="motion-trigger shine">
              <Sparkles className={cn('mi mi-pop h-4 w-4', busy && 'mi-loop')} />
              {busy ? 'กำลังสุ่ม…' : 'เริ่มสุ่มจับคู่'}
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
            <DateTimeField value={toLocalInput(revealAt)} onChange={(value) => setRevealAt(fromLocalInput(value))} />
          </Field>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button disabled={busy} onClick={() => void savePublish()} className="motion-trigger">
              {published ? <Eye className="mi mi-pop h-4 w-4" /> : <EyeOff className="mi mi-pop h-4 w-4" />}
              บันทึกการประกาศ
            </Button>
            {summary.createdAt && (
              <span className="text-xs text-muted-foreground">
                อัปเดตล่าสุด {formatThai(new Date(summary.createdAt), { dateStyle: 'medium', timeStyle: 'short' })}
                {summary.strategy === 'code-line'
                  ? ' · ตามสายรหัส'
                  : summary.strategy === 'random'
                    ? ' · สุ่มล้วน'
                    : summary.strategy === 'imported' || summary.strategy === 'imported-sheet'
                      ? ' · นำเข้าจากชีต'
                      : ''}
              </span>
            )}
          </div>
        </Group>
      )}

      <BuddyGameSettings
        eventKey={eventKey}
        seniorLabel={labels.senior}
        juniorLabel={labels.junior}
        published={summary.published}
        hasPairs={summary.pairs > 0}
        onChanged={() => void load()}
      />

      <BuddyScanSettings eventKey={eventKey} seniorLabel={labels.senior} juniorLabel={labels.junior} />

      {summary.pairs > 0 && (
        <CsNameTagList
          eventKey={eventKey}
          juniorLabel={labels.junior}
          onChanged={() => void load()}
          rows={pairs.map((p) => ({
            csNo: p.junior_cs_no ?? null,
            nickname: p.junior_nickname ?? null,
            name: nm(p.junior_title, p.junior_first, p.junior_last),
            studentId: p.junior_sid ?? null,
            seniorName: nm(p.senior_title, p.senior_first, p.senior_last),
          }))}
        />
      )}

      {summary.pairs > 0 && (
        <RevealCircleMap
          eventKey={eventKey}
          juniorLabel={labels.junior}
          seniorLabel={labels.senior}
          pairs={revealPairs}
        />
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
                  ['คิวเฉลย', 'รหัสพี่', 'ชั้นปีพี่', 'ชื่อพี่', 'พี่เช็กอิน', 'รหัสน้อง', 'ชั้นปีน้อง', 'ชื่อน้อง', 'ชื่อเล่นน้อง', 'น้องเช็กอิน', 'ช่องทางติดต่อน้อง'],
                  // เรียงตามคิวเฉลย (CS01 ก่อน) — ใช้เป็นลำดับเรียกขึ้นเฉลยวันงานได้ทันที
                  ...[...pairs].sort((a, b) => (a.junior_cs_no ?? Infinity) - (b.junior_cs_no ?? Infinity)).map((p) => [
                    formatCsNo(p.junior_cs_no) ?? '',
                    p.senior_sid,
                    yearBadgeFromSid(p.senior_sid) ?? '',
                    nm(p.senior_title, p.senior_first, p.senior_last),
                    p.senior_checked_in_at ? hhmm(p.senior_checked_in_at) : '',
                    p.junior_sid,
                    yearBadgeFromSid(p.junior_sid) ?? '',
                    nm(p.junior_title, p.junior_first, p.junior_last),
                    p.junior_nickname ?? '',
                    p.junior_checked_in_at ? hhmm(p.junior_checked_in_at) : '',
                    (p.junior_contacts ?? []).map((c) => `${c.label}: ${c.value}`).join(' | '),
                  ]),
                ])
              }
            >
              <Download className="mi mi-bounce h-4 w-4" />
              CSV
            </Button>
          </div>
          <div className="max-h-[60vh] space-y-2 overflow-y-auto pr-1 [content-visibility:auto]">
            {groups.map((g) => {
              const seniorYear = yearBadgeFromSid(g.sid);
              return (
                <div key={`${g.sid}-${g.senior}`} className="rounded-xl border border-border p-3">
                  <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                    <span className="font-bold text-violet-600 dark:text-violet-400">{g.senior}</span>
                    <span className="font-mono text-xs text-muted-foreground">{g.sid}</span>
                    {seniorYear && (
                      <span className="rounded-md bg-violet-500/10 px-1.5 py-0.5 text-[11px] font-semibold text-violet-700 dark:text-violet-300">
                        {seniorYear}
                      </span>
                    )}
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold',
                        g.checkedInAt ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300' : 'bg-muted text-muted-foreground'
                      )}
                      title={g.checkedInAt ? `เช็กอิน ${hhmm(g.checkedInAt)} น.` : 'ยังไม่เช็กอินเข้างาน'}
                    >
                      {g.checkedInAt ? <DoorOpen className="h-3 w-3" /> : <Clock3 className="h-3 w-3" />}
                      {g.checkedInAt ? `มาแล้ว ${hhmm(g.checkedInAt)}` : 'ยังไม่มา'}
                    </span>
                    <span className="ml-auto text-xs text-muted-foreground">
                      น้อง {g.juniors.length} คน · มาแล้ว {g.juniors.filter((j) => j.checkedInAt).length}
                    </span>
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {g.juniors.map((j) => (
                      <span
                        key={`${j.sid}-${j.name}`}
                        className="inline-flex flex-wrap items-center gap-1.5 rounded-lg bg-sky-500/10 px-2.5 py-1 text-xs text-sky-900 dark:text-sky-200"
                      >
                        {formatCsNo(j.csNo) && (
                          <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[11px] font-extrabold text-violet-700 dark:text-violet-300" title="คิวเฉลยวันงาน">
                            {formatCsNo(j.csNo)}
                          </span>
                        )}
                        <span
                          className={cn('h-2 w-2 shrink-0 rounded-full', j.checkedInAt ? 'bg-emerald-500' : 'bg-muted-foreground/35')}
                          title={j.checkedInAt ? `เช็กอินเข้างาน ${hhmm(j.checkedInAt)} น.` : 'ยังไม่เช็กอินเข้างาน'}
                          aria-label={j.checkedInAt ? 'มาแล้ว' : 'ยังไม่มา'}
                        />
                        <span className="font-semibold">{j.name}</span>
                        {j.nickname && (
                          <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[11px] font-bold">
                            “{j.nickname}”
                          </span>
                        )}
                        <span className="font-mono opacity-65">{j.sid?.slice(-4)}</span>
                        {j.contacts.length > 0 && (
                          <ContactLinksBar contacts={j.contacts} size="sm" />
                        )}
                        <button
                          type="button"
                          title={`แก้ไข/ลบคู่ของ ${j.name}`}
                          aria-label={`แก้ไขหรือลบคู่ของ ${j.name}`}
                          disabled={busy}
                          onClick={() =>
                            openEditPair({
                              id: j.pairId,
                              junior_id: '',
                              junior_sid: j.sid,
                              junior_title: null,
                              junior_first: j.name,
                              junior_last: null,
                              senior_id: j.seniorId,
                              senior_sid: null,
                              senior_title: j.seniorTitle,
                              senior_first: j.seniorFirst,
                              senior_last: j.seniorLast,
                            })
                          }
                          className="ml-0.5 flex h-6 w-6 items-center justify-center rounded-md text-sky-700/70 transition-colors hover:bg-sky-500/20 hover:text-sky-800 disabled:opacity-50 dark:text-sky-300/70 dark:hover:text-sky-200"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-4 flex justify-end border-t border-border pt-3">
            <Button variant="ghost" disabled={busy} onClick={() => void clear()} className="motion-trigger text-rose-600 hover:bg-rose-500/10 hover:text-rose-600">
              <Trash2 className="mi mi-shake h-4 w-4" />
              ล้างผลจับคู่
            </Button>
          </div>
        </Group>
      )}

      <Dialog open={editPair !== null} onOpenChange={(next) => { if (!next && !editBusy) setEditPair(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>แก้ไขคู่จับคู่</DialogTitle>
            <DialogDescription>
              {editPair?.juniorName} ({editPair?.juniorSid ?? 'ไม่ระบุรหัส'}) — ปัจจุบันอยู่กับ {editPair?.seniorName}
            </DialogDescription>
          </DialogHeader>
          <Field label={`ย้ายไปอยู่กับ${labels.senior}คนใหม่`} hint="เลือกพี่คนใหม่แล้วกดยืนยันย้ายคู่ — หรือกดลบคู่นี้เพื่อให้น้องกลับไปสถานะยังไม่มีพี่">
            <CustomSelect
              value={editSeniorId}
              onChange={setEditSeniorId}
              searchable
              searchPlaceholder="ค้นหาชื่อหรือรหัสพี่…"
              portal={false}
              disabled={editBusy}
              options={seniorOptions.map((s) => ({
                value: s.id,
                label: `${s.name}${s.sid ? ` (${s.sid})` : ''}`,
                disabled: s.id === editPair?.seniorId,
              }))}
              placeholder={`เลือก${labels.senior}…`}
            />
          </Field>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="ghost"
              disabled={editBusy}
              onClick={() => void removePair()}
              className="text-rose-600 hover:bg-rose-500/10 hover:text-rose-600 sm:mr-auto"
            >
              <Trash2 className="h-4 w-4" />
              ลบคู่นี้
            </Button>
            <Button variant="outline" disabled={editBusy} onClick={() => setEditPair(null)}>
              ยกเลิก
            </Button>
            <Button
              disabled={editBusy || !editSeniorId || editSeniorId === editPair?.seniorId}
              onClick={() => void saveEditPair()}
            >
              <Check className="h-4 w-4" />
              {editBusy ? 'กำลังบันทึก…' : 'ยืนยันย้ายคู่'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
