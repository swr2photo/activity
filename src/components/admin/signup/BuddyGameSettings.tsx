'use client';

/**
 * ค่าตั้งเกมพี่ฉลาก/พี่รหัสของงาน + จัดการพี่ที่ร่วมเล่น
 * - เลข CS บนบัตรน้อง, ให้พี่ดูน้องก่อนประกาศผล, เฉลยพี่ที่ไม่มาวันงาน
 * - รายชื่อพี่: น้องกี่คน / คำใบ้ครบไหม / เช็กอินแล้วไหม / ร่วมเล่นไหม
 * - ปรับสมดุล: ย้ายน้องออกจากพี่ที่ไม่เล่น และกระจายจากพี่ที่มีหลายคนไปพี่ที่ยังไม่มี (ดูแผนก่อนยืนยัน)
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, Gamepad2, GraduationCap, History, Lightbulb, RotateCcw, Save, Scale, Search, UserX } from 'lucide-react';
import { enqueueSnackbar } from '@/lib/toast';
import { formatThai } from '@/lib/datetime';
import { cn } from '@/lib/utils';
import { useConfirm } from '@/components/providers/ConfirmDialogProvider';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { DEFAULT_BUDDY_GAME, parseStudentIds, type BuddyGameSettings as Settings } from '@/lib/buddyGameCore';
import { api, Field, fromLocalInput, Group, Segmented, toLocalInput, ToggleRow } from './shared';

type SeniorRow = {
  appId: number;
  name: string;
  studentId: string | null;
  juniors: number;
  found: number;
  cluesFilled: number;
  cluesTotal: number;
  checkedIn: boolean;
  playing: boolean;
  /** ชั้นปี (2 หลักแรกของรหัส) — '' = ไม่มีรหัส */
  cohort: string;
  /** สาขาที่ตั้งไว้ (เช่น ICT) */
  track?: string | null;
  /** คำตอบของพี่เอง: true = ยืนยันเล่น / false = ขอไม่เล่น / null = ยังไม่ตอบ */
  selfChoice?: boolean | null;
};
type LogEntry = {
  id: number;
  action: string;
  actor: string | null;
  summary: string | null;
  changed: number;
  createdAt: string;
  undoneAt: string | null;
};
type Snapshot = {
  settings: Settings;
  seniors: SeniorRow[];
  times: { startsAt: string | null; endsAt: string | null };
  log?: LogEntry[];
  tracks?: { label: string; count: number }[];
};
const ACTION_LABEL: Record<string, string> = {
  run_all: 'สุ่มใหม่ทั้งหมด',
  run_unmatched: 'สุ่มเติม',
  clear: 'ล้างผลจับคู่',
  edit: 'แก้ไขคู่',
  delete: 'ลบคู่',
  rebalance: 'ปรับสมดุล',
  restore: 'คืนคู่เดิม',
  undo: 'ย้อนกลับ',
  import: 'นำเข้า',
};
type Spread = { zero: number; max: number; min: number };
type Plan = {
  applied: boolean;
  before: Spread;
  after: Spread;
  stuck: number;
  playing: number;
  moves: Array<{ matchId: number; junior: string; from: string; to: string; reason: 'not_playing' | 'balance' }>;
};
type Filter = 'all' | 'noClue' | 'noJunior' | 'notPlaying' | 'absent' | 'selfSkip' | 'noAnswer';

const when = (iso: string | null) =>
  iso ? formatThai(new Date(iso), { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
const missingClues = (s: SeniorRow) => s.cluesTotal > 0 && s.cluesFilled === 0;

export default function BuddyGameSettings({
  eventKey,
  seniorLabel,
  juniorLabel,
  published,
  hasPairs,
  onChanged,
}: {
  eventKey: string;
  seniorLabel: string;
  juniorLabel: string;
  /** ประกาศผลให้น้องแล้วหรือยัง (เตือนตอนย้ายคู่) */
  published: boolean;
  hasPairs: boolean;
  /** เรียกเมื่อคู่เปลี่ยน (ให้แผงจับคู่โหลดใหม่) */
  onChanged: () => void;
}) {
  const base = `/api/admin/events/${encodeURIComponent(eventKey)}/buddy-game`;
  const confirm = useConfirm();
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [draft, setDraft] = useState<Settings>(DEFAULT_BUDDY_GAME);
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [moveFound, setMoveFound] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [trackLabel, setTrackLabel] = useState('ICT');
  const [trackText, setTrackText] = useState('');
  const [trackFilter, setTrackFilter] = useState('');
  const [trackSaving, setTrackSaving] = useState(false);

  const apply = useCallback((r: Snapshot) => {
    setSnap(r);
    setDraft(r.settings);
  }, []);
  const reload = useCallback(
    () =>
      api<Snapshot>(base)
        .then(apply)
        .catch((e) => enqueueSnackbar(e instanceof Error ? e.message : 'โหลดค่าตั้งเกมไม่สำเร็จ', { variant: 'error' })),
    [base, apply]
  );
  useEffect(() => {
    void reload();
  }, [reload]);
  // จำนวนน้องของพี่เปลี่ยนเมื่อสุ่ม/แก้คู่ในแผงหลัก → โหลดสถานะพี่ใหม่
  useEffect(() => {
    if (snap) void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasPairs]);

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => {
    setDraft((d) => ({ ...d, [k]: v }));
    setPlan(null);
  };
  const excluded = useMemo(() => new Set(draft.excludedSeniors), [draft.excludedSeniors]);
  const setPlaying = (ids: number[], playing: boolean) => {
    const next = new Set(draft.excludedSeniors);
    for (const id of ids) {
      if (playing) next.delete(id);
      else next.add(id);
    }
    set('excludedSeniors', [...next]);
  };
  const dirty = snap ? JSON.stringify(snap.settings) !== JSON.stringify(draft) : false;

  const save = async () => {
    setSaving(true);
    try {
      apply(await api<Snapshot>(base, { method: 'PUT', body: JSON.stringify({ settings: draft }) }));
      enqueueSnackbar('บันทึกค่าตั้งเกมแล้ว', { variant: 'success' });
    } catch (e) {
      enqueueSnackbar(e instanceof Error ? e.message : 'บันทึกไม่สำเร็จ', { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const runPlan = async (doApply: boolean) => {
    if (doApply && plan) {
      const ok = await confirm({
        title: `ย้าย${juniorLabel} ${plan.moves.length} คน?`,
        description: published
          ? `ประกาศผลแล้ว — ${juniorLabel}ที่ถูกย้ายจะเห็นคำใบ้ของ${seniorLabel}คนใหม่ทันที และ${seniorLabel}คนเดิมจะไม่เห็นน้องคนนั้นอีก`
          : `${juniorLabel}ยังไม่เห็นผล — ย้ายได้โดยไม่มีใครรู้`,
        confirmText: 'ยืนยันย้าย',
      });
      if (!ok) return;
    }
    setPlanning(true);
    try {
      const r = await api<Snapshot & { plan: Plan }>(base, { method: 'POST', body: JSON.stringify({ apply: doApply, moveFound }) });
      setSnap((s) => (s ? { ...s, seniors: r.seniors, times: r.times, log: r.log, tracks: r.tracks } : s));
      if (doApply) {
        setPlan(null);
        enqueueSnackbar(r.plan.moves.length ? `ย้าย${juniorLabel}แล้ว ${r.plan.moves.length} คน` : 'สมดุลอยู่แล้ว ไม่ต้องย้าย', { variant: 'success' });
        onChanged();
      } else {
        setPlan(r.plan);
      }
    } catch (e) {
      enqueueSnackbar(e instanceof Error ? e.message : 'ปรับสมดุลไม่สำเร็จ', { variant: 'error' });
    } finally {
      setPlanning(false);
    }
  };

  /** ตั้งสาขาให้รหัสที่วาง (remove = เอาออกจากสาขา) */
  const saveTrack = async (remove: boolean) => {
    const ids = parseStudentIds(trackText);
    if (!ids.length) return;
    const label = trackLabel.trim();
    if (!remove && !label) return;
    setTrackSaving(true);
    try {
      const r = await api<Snapshot & { trackIds: number }>(base, {
        method: 'POST',
        body: JSON.stringify({ track: { label: remove ? '' : label, ids: trackText, replace: !remove } }),
      });
      setSnap((s) => (s ? { ...s, seniors: r.seniors, times: r.times, log: r.log, tracks: r.tracks } : s));
      setTrackText('');
      enqueueSnackbar(remove ? `เอา ${r.trackIds} คนออกจากสาขาแล้ว` : `ตั้งสาขา ${label} ให้ ${r.trackIds} คนแล้ว`, { variant: 'success' });
    } catch (err) {
      enqueueSnackbar(err instanceof Error ? err.message : 'บันทึกสาขาไม่สำเร็จ', { variant: 'error' });
    } finally {
      setTrackSaving(false);
    }
  };

  const undo = async (e: LogEntry) => {
    const ok = await confirm({
      title: `ย้อนกลับรายการ #${e.id}?`,
      description: `คืนคู่ของ${juniorLabel} ${e.changed} คนให้เป็นเหมือนก่อน "${ACTION_LABEL[e.action] ?? e.action}"${
        published ? ` — ประกาศผลแล้ว ${juniorLabel}จะเห็นคำใบ้ของ${seniorLabel}คนเดิมทันที` : ''
      }`,
      confirmText: 'ย้อนกลับ',
    });
    if (!ok) return;
    setPlanning(true);
    try {
      const r = await api<Snapshot & { undone: { restored: number; skipped: number } }>(base, { method: 'POST', body: JSON.stringify({ undo: e.id }) });
      setSnap((s) => (s ? { ...s, seniors: r.seniors, times: r.times, log: r.log, tracks: r.tracks } : s));
      setPlan(null);
      enqueueSnackbar(
        `ย้อนกลับแล้ว — คืนคู่ ${r.undone.restored} คน${r.undone.skipped ? ` (ข้าม ${r.undone.skipped} คนที่ยกเลิกการสมัครแล้ว)` : ''}`,
        { variant: 'success' }
      );
      onChanged();
    } catch (err) {
      enqueueSnackbar(err instanceof Error ? err.message : 'ย้อนกลับไม่สำเร็จ', { variant: 'error' });
    } finally {
      setPlanning(false);
    }
  };

  if (!snap) return <Skeleton className="h-72 rounded-2xl" />;

  // ร่วมเล่น = ไม่ถูกปิดสวิตช์ และอยู่ในชั้นปีที่เปิดให้เล่น (ตามค่าที่กำลังแก้)
  const cohortAllowed = (c: string) => draft.playingCohorts.length === 0 || draft.playingCohorts.includes(c);
  // พี่ที่กด "ไม่เล่น" เอง ไม่ร่วมเล่น (เฉพาะเมื่อเปิดให้พี่เลือกเอง)
  const selfSkip = (s: SeniorRow) => draft.seniorSelfChoice && s.selfChoice === false;
  const seniors = snap.seniors.map((s) => ({ ...s, playing: !excluded.has(s.appId) && cohortAllowed(s.cohort) && !selfSkip(s) }));
  const cohortsPresent = Array.from(new Set(snap.seniors.map((s) => s.cohort))).sort((a, b) => (a || '99').localeCompare(b || '99'));
  const playing = seniors.filter((s) => s.playing);
  const counts = {
    all: seniors.length,
    noClue: seniors.filter(missingClues).length,
    noJunior: playing.filter((s) => s.juniors === 0).length,
    notPlaying: seniors.length - playing.length,
    absent: seniors.filter((s) => !s.checkedIn).length,
    selfPlay: seniors.filter((s) => s.selfChoice === true).length,
    selfSkip: seniors.filter((s) => s.selfChoice === false).length,
    noAnswer: seniors.filter((s) => s.selfChoice == null && !excluded.has(s.appId) && cohortAllowed(s.cohort)).length,
  };
  const orphanJuniors = seniors.filter((s) => !s.playing).reduce((n, s) => n + s.juniors, 0);
  const perSenior = playing.map((s) => s.juniors);
  const unbalanced = perSenior.length > 0 && Math.max(...perSenior) - Math.min(...perSenior) > 1;
  const needle = q.trim().toLowerCase();
  const shown = seniors.filter((s) => {
    if (filter === 'noClue' && !missingClues(s)) return false;
    if (filter === 'noJunior' && !(s.playing && s.juniors === 0)) return false;
    if (filter === 'notPlaying' && s.playing) return false;
    if (filter === 'absent' && s.checkedIn) return false;
    if (filter === 'selfSkip' && s.selfChoice !== false) return false;
    if (filter === 'noAnswer' && !(s.selfChoice == null && !excluded.has(s.appId) && cohortAllowed(s.cohort))) return false;
    if (trackFilter && s.track !== trackFilter) return false;
    return !needle || s.name.toLowerCase().includes(needle) || (s.studentId ?? '').includes(needle) || (s.track ?? '').toLowerCase().includes(needle);
  });

  return (
    <>
      <Group
        icon={<Gamepad2 className="h-5 w-5" />}
        title={`ตั้งค่าเกม${seniorLabel}–${juniorLabel}`}
        description="เลขคิวบนบัตร การดูผลล่วงหน้า และการเฉลยเมื่อพี่ไม่มาวันงาน"
      >
        <div className="space-y-4">
          <Field
            label={`เลขคิว CS บนบัตรเข้างานของ${juniorLabel}`}
            hint={`บัตรของ${seniorLabel}ไม่แสดงเลข CS — ${seniorLabel}ดูคิวของน้องได้ในหน้าผลจับคู่ของตัวเอง`}
          >
            <Segmented
              value={draft.csOnJuniorCard}
              onChange={(v) => set('csOnJuniorCard', v)}
              options={[
                { value: 'off', label: 'ไม่แสดง' },
                { value: 'published', label: 'หลังประกาศผล' },
                { value: 'always', label: 'ทันทีที่จับคู่' },
              ]}
            />
          </Field>

          <ToggleRow
            title={`ให้${seniorLabel}กดยืนยันเล่น / ไม่เล่นเอง`}
            description={`มีเมนู “ยืนยันการเล่น” ในหน้างานของ${seniorLabel} — คนที่กดไม่เล่นจะไม่ถูกสุ่มให้ และถูกย้าย${juniorLabel}ออกตอนปรับสมดุล · ปิด = ไม่ใช้คำตอบของพี่ (แอดมินเลือกเองทั้งหมด)`}
            checked={draft.seniorSelfChoice}
            onChange={(v) => set('seniorSelfChoice', v)}
          />
          {draft.seniorSelfChoice && (
            <Field
              label={`ปิดรับคำตอบของ${seniorLabel}เมื่อ (ไม่บังคับ)`}
              hint={
                draft.selfChoiceUntil
                  ? `เปลี่ยนคำตอบได้ถึง ${when(draft.selfChoiceUntil)} หรือจนกว่าจะประกาศผล`
                  : 'ไม่ตั้ง = เปลี่ยนได้จนกว่าจะประกาศผลจับคู่'
              }
            >
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  type="datetime-local"
                  className="h-10 max-w-xs"
                  value={toLocalInput(draft.selfChoiceUntil)}
                  onChange={(e) => set('selfChoiceUntil', fromLocalInput(e.target.value))}
                />
                {draft.selfChoiceUntil && (
                  <Button size="sm" variant="ghost" onClick={() => set('selfChoiceUntil', null)}>
                    ไม่จำกัด
                  </Button>
                )}
              </div>
              <p className="mt-2 text-xs font-semibold">
                คำตอบตอนนี้: เล่น {counts.selfPlay} · ไม่เล่น {counts.selfSkip} · ยังไม่ตอบ {counts.noAnswer} คน
              </p>
            </Field>
          )}

          <ToggleRow
            title={`ให้${seniorLabel}ดูว่าได้${juniorLabel}คนไหน ก่อนประกาศผล`}
            description={`${seniorLabel}เห็นรายชื่อและคิว CS ของน้องได้ทันที ส่วน${juniorLabel}ยังไม่เห็นคำใบ้จนกว่าจะกดประกาศผล`}
            checked={draft.seniorEarlyView}
            onChange={(v) => set('seniorEarlyView', v)}
          />

          <Field
            label={`${seniorLabel}ที่ไม่ได้มาวันงาน (ไม่ได้เช็กอิน): เฉลยชื่อให้${juniorLabel}เมื่อ`}
            hint={
              draft.absentReveal === 'eventEnd'
                ? `เฉลยหลังจบงาน: ${when(snap.times.endsAt)}${snap.times.endsAt ? '' : ' (ยังไม่ได้ตั้งเวลาจัดงานในฟอร์ม)'}`
                : draft.absentReveal === 'custom'
                  ? 'เฉลยตามเวลาที่ตั้ง เฉพาะคู่ที่พี่ไม่ได้เช็กอิน'
                  : 'ไม่เฉลยอัตโนมัติ — ใช้เวลาเฉลยปกติของงาน'
            }
          >
            <Segmented
              value={draft.absentReveal}
              onChange={(v) => {
                set('absentReveal', v);
                if (v === 'custom' && !draft.absentRevealAt) set('absentRevealAt', snap.times.endsAt);
              }}
              options={[
                { value: 'off', label: 'ไม่เฉลยอัตโนมัติ' },
                { value: 'eventEnd', label: 'หลังจบงาน' },
                { value: 'custom', label: 'ตั้งเวลาเอง' },
              ]}
            />
            {draft.absentReveal === 'custom' && (
              <Input
                type="datetime-local"
                className="mt-2 h-10 max-w-xs"
                value={toLocalInput(draft.absentRevealAt)}
                onChange={(e) => set('absentRevealAt', fromLocalInput(e.target.value))}
              />
            )}
          </Field>
        </div>
      </Group>

      <Group
        icon={<UserX className="h-5 w-5" />}
        title={`${seniorLabel}ที่ร่วมเล่น (${playing.length}/${seniors.length} คน)`}
        description={`ปิดสวิตช์คนที่ไม่เล่น ระบบจะไม่สุ่ม${juniorLabel}ให้ และย้าย${juniorLabel}ที่มีอยู่ไปให้คนอื่นตอนปรับสมดุล`}
      >
        <div className="mb-4 rounded-xl border border-border bg-muted/30 p-3">
          <p className="text-xs font-bold">ชั้นปี{seniorLabel}ที่ร่วมเล่น</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            เลือกชั้นปีที่เล่น — ชั้นปีอื่นถือว่าไม่เล่นทั้งหมด (ไม่ถูกสุ่ม/ปรับสมดุลให้) · ไม่เลือกเลย = ทุกชั้นปี
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {cohortsPresent.map((c) => {
              const on = draft.playingCohorts.includes(c);
              const n = snap.seniors.filter((x) => x.cohort === c).length;
              return (
                <button
                  key={c || 'none'}
                  type="button"
                  disabled={!c}
                  title={c ? undefined : 'พี่ที่ไม่มีรหัสนักศึกษาเลือกตามชั้นปีไม่ได้ — ใช้สวิตช์รายคน'}
                  onClick={() =>
                    set('playingCohorts', on ? draft.playingCohorts.filter((x) => x !== c) : [...draft.playingCohorts, c].sort())
                  }
                  className={cn(
                    'rounded-full border px-3 py-1 text-xs font-semibold transition-colors',
                    on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background text-muted-foreground hover:text-foreground',
                    !c && 'cursor-not-allowed opacity-60'
                  )}
                >
                  {c ? `รหัส ${c}` : 'ไม่มีรหัส'} · {n} คน
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[11px] font-semibold">
            {draft.playingCohorts.length ? `เล่นเฉพาะรหัส ${draft.playingCohorts.join(', ')}` : 'ทุกชั้นปีร่วมเล่น'}
          </p>
        </div>

        <div className="mb-4 rounded-xl border border-border bg-muted/30 p-3">
          <p className="flex items-center gap-1.5 text-xs font-bold">
            <GraduationCap className="h-4 w-4" />
            สาขาของ{seniorLabel}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            บันทึกไว้ดูในรายชื่อและชีตรวม (คอลัมน์ “สาขา”) — ไม่มีผลกับการสุ่ม · วางรหัสนักศึกษาทั้งคอลัมน์หรือทั้งแถวจากชีตได้
          </p>
          {(snap.tracks?.length ?? 0) > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {snap.tracks!.map((t) => (
                <button
                  key={t.label}
                  type="button"
                  aria-pressed={trackFilter === t.label}
                  onClick={() => {
                    setTrackFilter(trackFilter === t.label ? '' : t.label);
                    setTrackLabel(t.label);
                  }}
                  className={cn(
                    'rounded-full border px-3 py-1 text-xs font-semibold transition-colors',
                    trackFilter === t.label
                      ? 'border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground'
                  )}
                >
                  {t.label} · {t.count} คน
                </button>
              ))}
            </div>
          )}
          <div className="mt-2 grid gap-2 sm:grid-cols-[8rem_1fr]">
            <Input value={trackLabel} onChange={(e) => setTrackLabel(e.target.value)} placeholder="ชื่อสาขา เช่น ICT" maxLength={24} className="h-9" />
            <textarea
              value={trackText}
              onChange={(e) => setTrackText(e.target.value)}
              rows={3}
              placeholder="วางรหัสนักศึกษา 10 หลัก (บรรทัดละคน หรือคัดลอกจากชีตทั้งตาราง)"
              className="min-h-[4.5rem] w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => void saveTrack(false)} disabled={trackSaving || !trackLabel.trim() || parseStudentIds(trackText).length === 0}>
              <Save className="h-4 w-4" />
              ตั้งเป็น {trackLabel.trim() || '…'} ({parseStudentIds(trackText).length} คน)
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void saveTrack(true)} disabled={trackSaving || parseStudentIds(trackText).length === 0}>
              เอาออกจากสาขา
            </Button>
            <span className="text-[11px] text-muted-foreground">ตั้งซ้ำ = รายชื่อสาขานี้จะเหลือเฉพาะรหัสที่วางล่าสุด</span>
          </div>
        </div>

        <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(
            [
              ['ยังไม่กรอกคำใบ้', counts.noClue, counts.noClue ? 'text-rose-600 dark:text-rose-400' : ''],
              [`ยังไม่มี${juniorLabel}`, counts.noJunior, counts.noJunior ? 'text-amber-600 dark:text-amber-400' : ''],
              ['ไม่ร่วมเล่น', counts.notPlaying, ''],
              ['ยังไม่เช็กอิน', counts.absent, ''],
            ] as const
          ).map(([label, n, tone]) => (
            <div key={label} className="rounded-xl bg-muted/50 px-3 py-2">
              <p className="text-[11px] font-semibold text-muted-foreground">{label}</p>
              <p className={cn('text-xl font-extrabold tabular-nums', tone)}>{n}</p>
            </div>
          ))}
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div role="radiogroup" aria-label="ตัวกรอง" className="flex flex-wrap gap-1">
            {(
              [
                ['all', 'ทั้งหมด', counts.all],
                ['noClue', 'ไม่มีคำใบ้', counts.noClue],
                ['noJunior', `ไม่มี${juniorLabel}`, counts.noJunior],
                ['notPlaying', 'ไม่เล่น', counts.notPlaying],
                ['absent', 'ยังไม่เช็กอิน', counts.absent],
                ...(draft.seniorSelfChoice
                  ? ([
                      ['selfSkip', 'ขอไม่เล่น', counts.selfSkip],
                      ['noAnswer', 'ยังไม่ตอบ', counts.noAnswer],
                    ] as const)
                  : []),
              ] as const
            ).map(([value, label, n]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={filter === value}
                onClick={() => setFilter(value)}
                className={cn(
                  'whitespace-nowrap rounded-full border px-3 py-1 text-xs font-semibold transition-colors',
                  filter === value ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:text-foreground'
                )}
              >
                {label} <span className="tabular-nums opacity-70">{n}</span>
              </button>
            ))}
          </div>
          <div className="relative min-w-[12rem] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหาชื่อหรือรหัส" className="h-9 pl-9" />
          </div>
        </div>

        <div className="mb-3 flex flex-wrap gap-2">
          {counts.noClue > 0 && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setPlaying(seniors.filter(missingClues).map((s) => s.appId), false)}
              title="ตั้งเป็นไม่ร่วมเล่น แล้วกดบันทึก + ปรับสมดุล"
            >
              <Lightbulb className="h-4 w-4" />
              ตั้งคนที่ยังไม่กรอกคำใบ้เป็น “ไม่เล่น” ({counts.noClue})
            </Button>
          )}
          {counts.notPlaying > 0 && (
            <Button size="sm" variant="ghost" onClick={() => set('excludedSeniors', [])}>
              ให้ทุกคนร่วมเล่น
            </Button>
          )}
        </div>

        <ul className="max-h-[26rem] divide-y divide-border overflow-y-auto rounded-xl border border-border">
          {shown.length === 0 ? (
            <li className="py-8 text-center text-sm text-muted-foreground">ไม่มีรายชื่อในตัวกรองนี้</li>
          ) : (
            shown.map((s) => (
              <li key={s.appId} className={cn('flex items-center gap-3 px-3 py-2.5', !s.playing && 'bg-muted/40 opacity-70')}>
                <div className="min-w-0 flex-1">
                  <p className={cn('truncate text-sm font-semibold', !s.playing && 'line-through decoration-muted-foreground/60')}>{s.name}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                    {s.studentId && <span className="font-mono text-muted-foreground">{s.studentId}</span>}
                    {draft.seniorSelfChoice && s.selfChoice === true && (
                      <span className="rounded-md bg-emerald-500/12 px-1.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">ยืนยันเล่น</span>
                    )}
                    {draft.seniorSelfChoice && s.selfChoice === false && (
                      <span className="rounded-md bg-rose-500/12 px-1.5 py-0.5 font-semibold text-rose-700 dark:text-rose-300">ขอไม่เล่น</span>
                    )}
                    {s.track && (
                      <span className="rounded-md bg-sky-500/12 px-1.5 py-0.5 font-semibold text-sky-700 dark:text-sky-300">{s.track}</span>
                    )}
                    <span
                      className={cn(
                        'rounded-md px-1.5 py-0.5 font-semibold',
                        s.juniors === 0 ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300' : 'bg-muted text-foreground'
                      )}
                    >
                      {juniorLabel} {s.juniors}
                    </span>
                    {s.cluesTotal > 0 && (
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold',
                          s.cluesFilled === 0
                            ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300'
                            : s.cluesFilled < s.cluesTotal
                              ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
                              : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                        )}
                      >
                        <Lightbulb className="h-3 w-3" />
                        คำใบ้ {s.cluesFilled}/{s.cluesTotal}
                      </span>
                    )}
                    {s.checkedIn && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/12 px-1.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" />
                        เช็กอินแล้ว
                      </span>
                    )}
                  </div>
                </div>
                <label className="flex shrink-0 items-center gap-2 text-xs font-semibold text-muted-foreground">
                  {s.playing ? 'เล่น' : selfSkip(s) ? 'ขอไม่เล่นเอง' : 'ไม่เล่น'}
                  <Switch
                    checked={s.playing}
                    disabled={selfSkip(s)}
                    onCheckedChange={(v) => setPlaying([s.appId], v)}
                    aria-label={`${s.name} ร่วมเล่น`}
                  />
                </label>
              </li>
            ))
          )}
        </ul>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button onClick={() => void save()} disabled={saving || !dirty} className="motion-trigger">
            <Save className="mi mi-pop h-4 w-4" />
            {saving ? 'กำลังบันทึก…' : dirty ? 'บันทึกค่าตั้งเกม' : 'บันทึกแล้ว'}
          </Button>
          {dirty && <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">มีการแก้ไขที่ยังไม่บันทึก</span>}
        </div>
      </Group>

      {hasPairs && (
        <Group
          icon={<Scale className="h-5 w-5" />}
          title={`ปรับสมดุล${juniorLabel}ต่อ${seniorLabel}`}
          description={`ย้าย${juniorLabel}ออกจาก${seniorLabel}ที่ไม่เล่น แล้วกระจายจากคนที่มีหลายคนไปคนที่ยังไม่มี ให้ทุกคนต่างกันไม่เกิน 1 คน (เลข CS ของน้องไม่เปลี่ยน)`}
        >
          {(orphanJuniors > 0 || unbalanced || counts.noJunior > 0) && !plan && (
            <p className="mb-3 rounded-xl bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-200">
              {orphanJuniors > 0 && `มี${juniorLabel} ${orphanJuniors} คนอยู่กับ${seniorLabel}ที่ไม่เล่น · `}
              {counts.noJunior > 0 && `${seniorLabel} ${counts.noJunior} คนยังไม่มี${juniorLabel} · `}
              {unbalanced && `จำนวนน้องต่อพี่ไม่เท่ากัน (${Math.min(...perSenior)}–${Math.max(...perSenior)} คน)`}
            </p>
          )}

          <label className="mb-3 flex items-center gap-2 text-sm">
            <Switch
              checked={moveFound}
              onCheckedChange={(v) => {
                setMoveFound(v);
                setPlan(null);
              }}
            />
            ย้ายคู่ที่สแกนเจอกันแล้วได้ด้วย <span className="text-xs text-muted-foreground">(ปกติไม่ย้าย)</span>
          </label>

          {plan && (
            <div className="mb-3 space-y-3 rounded-xl border border-border bg-muted/30 p-3">
              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                {(
                  [
                    [`${seniorLabel}ที่ไม่มีน้อง`, plan.before.zero, plan.after.zero],
                    ['น้อยสุดต่อคน', plan.before.min, plan.after.min],
                    ['มากสุดต่อคน', plan.before.max, plan.after.max],
                  ] as const
                ).map(([label, a, b]) => (
                  <div key={label} className="rounded-lg bg-background px-2 py-2">
                    <p className="font-semibold text-muted-foreground">{label}</p>
                    <p className="mt-0.5 inline-flex items-center gap-1 text-base font-extrabold tabular-nums">
                      {a} <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" /> <span className="text-primary">{b}</span>
                    </p>
                  </div>
                ))}
              </div>
              {plan.stuck > 0 && (
                <p className="text-xs text-muted-foreground">
                  {plan.stuck} คู่ของ{seniorLabel}ที่ไม่เล่นเจอกันแล้ว จึงไม่ย้าย (เปิด “ย้ายคู่ที่สแกนเจอกันแล้ว” ถ้าต้องการย้าย)
                </p>
              )}
              {plan.moves.length === 0 ? (
                <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">สมดุลอยู่แล้ว ไม่ต้องย้ายใคร</p>
              ) : (
                <ul className="max-h-60 space-y-1 overflow-y-auto text-xs">
                  {plan.moves.map((m) => (
                    <li key={m.matchId} className="flex flex-wrap items-center gap-1.5 rounded-lg bg-background px-2.5 py-1.5">
                      <span className="font-semibold">{m.junior}</span>
                      <span className="text-muted-foreground">จาก</span>
                      <span className={cn(m.reason === 'not_playing' && 'line-through')}>{m.from}</span>
                      <ArrowRight className="h-3 w-3 text-muted-foreground" />
                      <span className="font-semibold text-primary">{m.to}</span>
                      {m.reason === 'not_playing' && (
                        <span className="rounded bg-rose-500/12 px-1.5 py-0.5 font-semibold text-rose-700 dark:text-rose-300">พี่ไม่เล่น</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => void runPlan(false)} disabled={planning || dirty}>
              <Scale className="h-4 w-4" />
              {planning && !plan ? 'กำลังคำนวณ…' : plan ? 'คำนวณใหม่' : 'ดูแผนการย้าย'}
            </Button>
            {plan && plan.moves.length > 0 && (
              <Button onClick={() => void runPlan(true)} disabled={planning || dirty}>
                ยืนยันย้าย {plan.moves.length} คน
              </Button>
            )}
            {dirty && <span className="self-center text-xs text-muted-foreground">บันทึกค่าตั้งเกมก่อน แล้วค่อยปรับสมดุล</span>}
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">ระบบสุ่มว่าใครย้ายไปหาใคร (สุ่มแบบเข้ารหัส) — ดูแผนกี่ครั้งก็ได้ ยังไม่บันทึกจนกว่าจะกดยืนยัน</p>
        </Group>
      )}

      <Group
        icon={<History className="h-5 w-5" />}
        title="ประวัติการเปลี่ยนคู่"
        description="ทุกครั้งที่สุ่ม ล้าง แก้ไข ลบ หรือปรับสมดุล ระบบเก็บคู่ก่อน/หลังไว้ — กดย้อนกลับเพื่อคืนคู่เดิม (ย้อนจากรายการล่าสุดก่อน)"
      >
        {!snap.log?.length ? (
          <p className="rounded-xl bg-muted/40 py-6 text-center text-sm text-muted-foreground">ยังไม่มีประวัติ (เริ่มบันทึกตั้งแต่เวอร์ชันนี้)</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {snap.log.map((e) => (
              <li key={e.id} className={cn('flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm', e.undoneAt && 'opacity-60')}>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    #{e.id} {ACTION_LABEL[e.action] ?? e.action}
                    <span className="ml-2 text-xs font-normal text-muted-foreground">
                      {juniorLabel} {e.changed} คน
                    </span>
                  </p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {when(e.createdAt)}
                    {e.actor ? ` · ${e.actor}` : ''}
                    {e.summary ? ` · ${e.summary}` : ''}
                    {e.undoneAt ? ` · ย้อนกลับแล้ว ${when(e.undoneAt)}` : ''}
                  </p>
                </div>
                {!e.undoneAt && e.action !== 'undo' && (
                  <Button size="sm" variant="outline" disabled={planning} onClick={() => void undo(e)}>
                    <RotateCcw className="h-3.5 w-3.5" />
                    ย้อนกลับ
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Group>
    </>
  );
}
