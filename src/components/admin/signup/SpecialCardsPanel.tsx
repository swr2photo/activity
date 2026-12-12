'use client';

/**
 * บัตรพิเศษของงาน (แอดมิน): ตั้งประเภทบัตรเอง (STAFF, VIP, MEDIA …) แล้วออกบัตรให้ทีละหลายคน
 * - บัตรใช้หัวบัตร/วันที่/สถานที่ของบัตรงาน แต่สี ป้าย และแถบมุมตามประเภท
 * - QR บนบัตรลงลายเซ็น — สแกนที่เครื่องสแกน/ตู้เช็กอินได้ และเปิดดู/ดาวน์โหลดบัตรจากลิงก์ได้
 */
import React, { useEffect, useMemo, useState } from 'react';
import { BadgeCheck, Ban, Camera, ChevronDown, Copy, Eye, IdCard, ImageUp, Link2, Pencil, Plus, Printer, RotateCcw, Save, Search, SlidersHorizontal, Trash2, UserPlus, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { enqueueSnackbar } from '@/lib/toast';
import { formatThai } from '@/lib/datetime';
import { compressImageToDataUrl } from '@/lib/imageCompress';
import { useConfirm } from '@/components/providers/ConfirmDialogProvider';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import EventCard from '@/components/event/EventCard';
import { CARD_THEMES, type CardDesign, type CardTheme } from '@/lib/eventCardDesign';
import {
  DEFAULT_SPECIAL_FINE,
  DEFAULT_SPECIAL_STYLE,
  FOIL_STOPS,
  SPECIAL_BAND_COLORS,
  SPECIAL_FOIL_LABEL,
  SPECIAL_FOILS,
  SPECIAL_PATTERN_LABEL,
  SPECIAL_PATTERNS,
  SPECIAL_TYPE_PRESETS,
  parseSpecialPeople,
  specialCardDesign,
  specialCardHolder,
  type SpecialCard,
  type SpecialCardType,
} from '@/lib/specialCardDesign';
import { api, Field, Group, ToggleRow, selectCls } from './shared';

type CardRow = SpecialCard & { verifyUrl: string; photoUrl: string | null; photoUploaded?: boolean };
type Candidate = { source: 'applicant' | 'roster'; appId: number | null; name: string; nickname: string; studentId: string; email: string; detail: string };
type Picked = Candidate & { key: string; position: string };
const candKey = (c: Pick<Candidate, 'appId' | 'studentId' | 'name'>) => (c.appId ? `a${c.appId}` : c.studentId ? `s${c.studentId}` : `n${c.name}`);
type Snapshot = { types: SpecialCardType[]; baseDesign: CardDesign; cards: CardRow[] };
type TypeDraft = Omit<SpecialCardType, 'id' | 'eventKey'> & { id?: string };

const EMPTY_TYPE: TypeDraft = {
  label: '',
  title: '',
  theme: 'midnight',
  bandColor: SPECIAL_BAND_COLORS[0],
  footerNote: '',
  showPhoto: true,
  showStudentId: false,
  allowCheckin: true,
  sort: 0,
  style: DEFAULT_SPECIAL_STYLE,
};

type Fine = SpecialCardType['style']['fine'];

/** แถบเลื่อนค่าตัวเลข + ค่าปัจจุบัน */
function RangeRow({ label, value, min, max, step = 1, unit = '%', onChange }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void }) {
  return (
    <label className="grid grid-cols-[7.5rem_minmax(0,1fr)_3.2rem] items-center gap-2 text-xs font-semibold">
      <span className="truncate">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full" />
      <span className="text-right tabular-nums text-muted-foreground">
        {value}
        {unit}
      </span>
    </label>
  );
}

/** ปุ่มเลือกแบบชิปเล็ก */
function ChipChoice<T extends string>({ value, options, onChange }: { value: T; options: Array<[T, string]>; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          className={cn(
            'rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors',
            value === v ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:bg-muted/60'
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** ปรับละเอียด: ลาย + ตำแหน่ง/ขนาดองค์ประกอบ (ตัวอย่างด้านขวาเปลี่ยนตามทันที) */
function FineTune({ fine, premium, onChange }: { fine: Fine; premium: boolean; onChange: (f: Fine) => void }) {
  const [open, setOpen] = useState(false);
  const set = <K extends keyof Fine>(k: K, v: Fine[K]) => onChange({ ...fine, [k]: v });
  const changed = JSON.stringify(fine) !== JSON.stringify(DEFAULT_SPECIAL_FINE);
  return (
    <div className="rounded-xl border border-border">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm font-bold" aria-expanded={open}>
        <SlidersHorizontal className="h-4 w-4 text-primary" />
        ปรับละเอียด (ลาย ตำแหน่ง ขนาด)
        {changed && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">ปรับแล้ว</span>}
        <ChevronDown className={cn('ml-auto h-4 w-4 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="space-y-4 border-t border-border px-3 py-3">
          <div className="space-y-2">
            <p className="text-xs font-bold text-muted-foreground">ลวดลาย</p>
            <RangeRow label="ความเข้มลาย" value={fine.patternOpacity} min={0} max={250} step={5} onChange={(v) => set('patternOpacity', v)} />
            <RangeRow label="ขนาดลาย" value={fine.patternScale} min={40} max={250} step={5} onChange={(v) => set('patternScale', v)} />
            <RangeRow label="หมุนลาย" value={fine.patternAngle} min={-180} max={180} step={5} unit="°" onChange={(v) => set('patternAngle', v)} />
            <RangeRow label="จุดกลางลาย ซ้าย–ขวา" value={fine.patternX} min={0} max={100} onChange={(v) => set('patternX', v)} />
            <RangeRow label="จุดกลางลาย บน–ล่าง" value={fine.patternY} min={0} max={100} onChange={(v) => set('patternY', v)} />
            <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-2 text-xs font-semibold">
              <span>สีลาย</span>
              <ChipChoice
                value={fine.patternColor}
                options={[
                  ['white', 'ขาว'],
                  ['foil', 'สีเคลือบ'],
                  ['band', 'สีแถบ'],
                ]}
                onChange={(v) => set('patternColor', v)}
              />
            </div>
            {premium && <RangeRow label="ขอบมืดรอบบัตร" value={fine.vignette} min={0} max={200} step={5} onChange={(v) => set('vignette', v)} />}
          </div>

          {premium ? (
            <>
              <div className="space-y-2">
                <p className="text-xs font-bold text-muted-foreground">ตำแหน่งและขนาด</p>
                <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-2 text-xs font-semibold">
                  <span>แถบข้าง</span>
                  <ChipChoice
                    value={fine.stripSide}
                    options={[
                      ['left', 'ซ้าย'],
                      ['right', 'ขวา'],
                      ['none', 'ไม่มี'],
                    ]}
                    onChange={(v) => set('stripSide', v)}
                  />
                </div>
                {fine.stripSide !== 'none' && (
                  <RangeRow label="ความกว้างแถบ" value={fine.stripWidth} min={36} max={110} unit="px" onChange={(v) => set('stripWidth', v)} />
                )}
                <RangeRow label="ขนาดป้ายใหญ่" value={fine.labelScale} min={55} max={115} onChange={(v) => set('labelScale', v)} />
                <RangeRow label="ขนาดรูป" value={fine.photoScale} min={70} max={125} onChange={(v) => set('photoScale', v)} />
                <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-2 text-xs font-semibold">
                  <span>ตำแหน่ง QR</span>
                  <ChipChoice
                    value={fine.qrSide}
                    options={[
                      ['right', 'ขวาล่าง'],
                      ['left', 'ซ้ายล่าง'],
                    ]}
                    onChange={(v) => set('qrSide', v)}
                  />
                </div>
                <RangeRow label="ขนาด QR" value={fine.qrScale} min={85} max={115} onChange={(v) => set('qrScale', v)} />
              </div>
              <div className="space-y-1">
                <p className="text-xs font-bold text-muted-foreground">แสดงบนบัตร</p>
                <div className="grid grid-cols-2 gap-x-3">
                  {(
                    [
                      ['showEmblem', 'ตราสัญลักษณ์'],
                      ['showSubtitle', 'คำอธิบายใต้ชื่องาน'],
                      ['showDate', 'วันที่'],
                      ['showLocation', 'สถานที่'],
                      ['showSerial', 'เลขบัตร'],
                      ['showSeal', 'ตราประทับโฮโลแกรม'],
                    ] as const
                  ).map(([k, label]) => (
                    <label key={k} className="flex cursor-pointer items-center gap-2 py-1 text-xs font-semibold">
                      <input type="checkbox" checked={fine[k]} onChange={(e) => set(k, e.target.checked)} />
                      {label}
                    </label>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <p className="text-[11px] text-muted-foreground">ตำแหน่งและขนาดองค์ประกอบปรับได้เมื่อเลือกรูปแบบ “พรีเมียม”</p>
          )}

          {changed && (
            <Button size="sm" variant="ghost" className="h-8" onClick={() => onChange(DEFAULT_SPECIAL_FINE)}>
              <RotateCcw className="h-3.5 w-3.5" /> คืนค่าเริ่มต้น
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

type ArtChange = { kind: 'upload'; dataUrl: string } | { kind: 'remove' } | null;
const foilCss = (f: keyof typeof FOIL_STOPS) => `linear-gradient(135deg, ${FOIL_STOPS[f].join(', ')})`;

const errMsg = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

const typeName = (t: Pick<SpecialCardType, 'label' | 'title'>) => (t.title && t.title !== t.label ? `${t.label} · ${t.title}` : t.label);

function TypeSwatch({ t, className }: { t: Pick<SpecialCardType, 'theme' | 'bandColor' | 'label' | 'style'>; className?: string }) {
  const th = CARD_THEMES[t.theme] ?? CARD_THEMES.midnight;
  const from = t.style.colorFrom ?? th.from;
  const to = t.style.colorTo ?? th.to;
  const premium = t.style.layout === 'premium';
  return (
    <span className={cn('relative block overflow-hidden rounded-xl', className)} style={{ background: `linear-gradient(160deg, ${from}, ${to})` }} aria-hidden>
      {premium ? (
        <>
          <span className="absolute inset-y-0 left-0 w-2" style={{ background: t.bandColor }} />
          <span
            className="absolute left-3 top-1/2 -translate-y-1/2 bg-clip-text text-[10px] font-black text-transparent"
            style={{ backgroundImage: foilCss(t.style.foil) }}
          >
            {t.label || '—'}
          </span>
        </>
      ) : (
        <span className="absolute -right-5 top-2 w-20 rotate-45 py-0.5 text-center text-[8px] font-black text-white" style={{ background: t.bandColor }}>
          {t.label || '—'}
        </span>
      )}
    </span>
  );
}

export default function SpecialCardsPanel({ eventKey }: { eventKey: string }) {
  const confirm = useConfirm();
  const base = `/api/admin/events/${encodeURIComponent(eventKey)}/special-cards`;
  const [data, setData] = useState<Snapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [typeDraft, setTypeDraft] = useState<TypeDraft | null>(null);
  const [issueType, setIssueType] = useState('');
  const [issueText, setIssueText] = useState('');
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [viewing, setViewing] = useState<CardRow | null>(null);
  const [editing, setEditing] = useState<CardRow | null>(null);
  const [findQ, setFindQ] = useState('');
  const [found, setFound] = useState<{ q: string; people: Candidate[] } | null>(null);
  const [picked, setPicked] = useState<Picked[]>([]);

  // ค้นหาคนในระบบ (ผู้สมัครของงานนี้ + รายชื่อนักศึกษา) — หน่วงเวลาระหว่างพิมพ์
  useEffect(() => {
    let alive = true;
    const q = findQ.trim();
    const id = window.setTimeout(() => {
      api<{ people: Candidate[] }>(`${base}/people?q=${encodeURIComponent(q)}`).then(
        (r) => alive && setFound({ q, people: r.people }),
        () => undefined
      );
    }, 300);
    return () => {
      alive = false;
      window.clearTimeout(id);
    };
  }, [base, findQ]);

  useEffect(() => {
    let alive = true;
    api<Snapshot>(base).then(
      (d) => alive && setData(d),
      (e: unknown) => enqueueSnackbar(errMsg(e, 'โหลดบัตรพิเศษไม่สำเร็จ'), { variant: 'error' })
    );
    return () => {
      alive = false;
    };
  }, [base]);

  const act = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    try {
      setData(await api<Snapshot>(base, { method: 'POST', body: JSON.stringify(body) }));
      enqueueSnackbar(done, { variant: 'success' });
      return true;
    } catch (e: unknown) {
      enqueueSnackbar(errMsg(e, 'ทำรายการไม่สำเร็จ'), { variant: 'error' });
      return false;
    } finally {
      setBusy(false);
    }
  };

  // รูปโปรไฟล์บนบัตร: ย่อในเบราว์เซอร์แล้วอัปโหลด (ใช้ก่อนรูปจากบัญชีผู้ใช้)
  const uploadPhoto = async (cardId: number, file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataUrl(file, { maxWidth: 800, targetBytes: 300 * 1024 });
      await act({ action: 'save_photo', id: cardId, dataUrl }, 'บันทึกรูปโปรไฟล์แล้ว');
    } catch {
      enqueueSnackbar('อ่านรูปไม่สำเร็จ ลองรูปอื่น', { variant: 'error' });
    }
  };
  const removePhoto = (cardId: number) => act({ action: 'delete_photo', id: cardId }, 'ลบรูปที่อัปโหลดแล้ว');

  const types = useMemo(() => data?.types ?? [], [data]);
  const typeMap = useMemo(() => new Map(types.map((t) => [t.id, t])), [types]);
  const effectiveIssueType = issueType && typeMap.has(issueType) ? issueType : (types[0]?.id ?? '');
  const parsed = useMemo(() => parseSpecialPeople(issueText), [issueText]);
  const pickedKeys = useMemo(() => new Set(picked.map((p) => p.key)), [picked]);
  const hasCardOfType = (c: Candidate) =>
    (data?.cards ?? []).some(
      (x) => x.typeId === effectiveIssueType && !x.revoked && ((c.appId && x.appId === c.appId) || (c.studentId && x.studentId === c.studentId))
    );
  const addPick = (c: Candidate) => setPicked((p) => (p.some((x) => x.key === candKey(c)) ? p : [...p, { ...c, key: candKey(c), position: '' }]));
  const issueCount = picked.length + parsed.length;
  const cards = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data?.cards ?? []).filter(
      (c) =>
        (filter === 'all' || c.typeId === filter) &&
        (!s || `${c.name} ${c.nickname} ${c.position} ${c.studentId} ${c.email}`.toLowerCase().includes(s))
    );
  }, [data, filter, q]);

  if (!data) return <Skeleton className="h-96 rounded-2xl" />;

  const countOf = (typeId: string) => data.cards.filter((c) => c.typeId === typeId && !c.revoked).length;
  const checkedOf = (typeId: string) => data.cards.filter((c) => c.typeId === typeId && c.checkedInAt).length;

  return (
    <div className="space-y-4">
      {/* ประเภทบัตร */}
      <Group
        icon={<BadgeCheck className="h-5 w-5" />}
        title="ประเภทบัตรพิเศษ"
        description="ตั้งบัตรได้เองต่องาน เช่น STAFF, VIP, ช่างภาพ — ใช้หัวบัตร วันที่ และสถานที่เดียวกับบัตรผู้สมัคร แต่สีและแถบมุมต่างกันให้เห็นชัด"
      >
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {types.map((t) => (
            <div key={t.id} className="flex items-center gap-3 rounded-2xl border border-border bg-background/60 p-3">
              <TypeSwatch t={t} className="h-14 w-11 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-extrabold">{typeName(t)}</p>
                <p className="text-xs text-muted-foreground">
                  {countOf(t.id)} ใบ{t.allowCheckin ? ` · เช็กอิน ${checkedOf(t.id)}` : ' · ไม่ลงเวลา'}
                </p>
              </div>
              <Button size="sm" variant="ghost" className="h-8" onClick={() => setTypeDraft({ ...t })}>
                <Pencil className="h-3.5 w-3.5" /> แก้ไข
              </Button>
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-muted-foreground">เพิ่มประเภท:</span>
          {SPECIAL_TYPE_PRESETS.filter((p) => !types.some((t) => t.label === p.label)).map((p) => (
            <Button key={p.label} size="sm" variant="outline" className="h-8" onClick={() => setTypeDraft({ ...EMPTY_TYPE, ...p, sort: types.length })}>
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: p.bandColor }} />
              {p.label}
            </Button>
          ))}
          <Button size="sm" variant="outline" className="h-8" onClick={() => setTypeDraft({ ...EMPTY_TYPE, sort: types.length })}>
            <Plus className="h-3.5 w-3.5" /> กำหนดเอง
          </Button>
        </div>
      </Group>

      {/* ออกบัตร */}
      <Group icon={<UserPlus className="h-5 w-5" />} title="ออกบัตร" description="วางรายชื่อบรรทัดละคน — ใส่รหัสนักศึกษาหรืออีเมลไว้ ระบบจะดึงรูปโปรไฟล์มาใส่บัตรให้">
        {types.length === 0 ? (
          <p className="rounded-xl bg-muted/50 px-3 py-4 text-center text-sm text-muted-foreground">เพิ่มประเภทบัตรก่อน แล้วจึงออกบัตรได้</p>
        ) : (
          <div className="space-y-3">
            <Field label="ประเภทบัตร">
              <select value={effectiveIssueType} onChange={(e) => setIssueType(e.target.value)} className={selectCls}>
                {types.map((t) => (
                  <option key={t.id} value={t.id}>
                    {typeName(t)}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="เลือกจากรายชื่อในระบบ"
              hint="ผู้สมัครของงานนี้ขึ้นก่อน (บัตรจะผูกกับใบสมัคร สแกนบัตรใดก็ได้ ระบบเช็กอินให้ทั้งคู่) — พิมพ์ชื่อหรือรหัสเพื่อค้นรายชื่อนักศึกษาทั้งหมด"
            >
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input value={findQ} onChange={(e) => setFindQ(e.target.value)} placeholder="ค้นหาชื่อ / รหัสนักศึกษา / อีเมล" className="pl-9" />
              </div>
              <ul className="mt-2 max-h-60 space-y-1 overflow-y-auto rounded-xl border border-border p-1">
                {found === null ? (
                  <li className="px-3 py-3 text-center text-xs text-muted-foreground">กำลังโหลดรายชื่อ…</li>
                ) : found.people.length === 0 ? (
                  <li className="px-3 py-3 text-center text-xs text-muted-foreground">
                    {found.q ? 'ไม่พบรายชื่อ' : 'งานนี้ยังไม่มีผู้สมัคร — พิมพ์ชื่อหรือรหัสเพื่อค้นรายชื่อนักศึกษา'}
                  </li>
                ) : (
                  found.people.map((c) => {
                    const k = candKey(c);
                    const already = hasCardOfType(c);
                    return (
                      <li key={k} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted/50">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold">
                            {c.name}
                            {c.nickname && <span className="font-medium text-muted-foreground"> ({c.nickname})</span>}
                          </p>
                          <p className="truncate text-[11px] text-muted-foreground">
                            {c.studentId ? `${c.studentId} · ` : ''}
                            {c.detail}
                          </p>
                        </div>
                        {c.source === 'applicant' && (
                          <span className="hidden shrink-0 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] font-bold text-emerald-700 sm:inline dark:text-emerald-300">
                            สมัครงานนี้แล้ว
                          </span>
                        )}
                        <Button
                          size="sm"
                          variant={pickedKeys.has(k) ? 'secondary' : 'outline'}
                          className="h-7 shrink-0 px-2 text-xs"
                          disabled={pickedKeys.has(k) || already}
                          onClick={() => addPick(c)}
                        >
                          {already ? 'มีบัตรแล้ว' : pickedKeys.has(k) ? 'เลือกแล้ว' : 'เพิ่ม'}
                        </Button>
                      </li>
                    );
                  })
                )}
              </ul>
            </Field>

            {picked.length > 0 && (
              <div className="space-y-1.5 rounded-xl border border-primary/30 bg-primary/5 p-2">
                <p className="px-1 text-xs font-bold">ที่เลือกไว้ ({picked.length}) — ใส่ตำแหน่ง/ฝ่ายได้</p>
                {picked.map((p) => (
                  <div key={p.key} className="flex flex-wrap items-center gap-2 rounded-lg bg-background px-2 py-1.5">
                    <div className="min-w-[140px] flex-1">
                      <p className="flex items-center gap-1 truncate text-sm font-semibold">
                        {p.appId && <Link2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-label="ผูกกับใบสมัคร" />}
                        {p.name}
                      </p>
                      <p className="truncate text-[11px] text-muted-foreground">{p.studentId || p.email || p.detail}</p>
                    </div>
                    <Input
                      value={p.nickname}
                      onChange={(e) => setPicked((all) => all.map((x) => (x.key === p.key ? { ...x, nickname: e.target.value.slice(0, 30) } : x)))}
                      placeholder="ชื่อเล่น"
                      className="h-8 w-24"
                    />
                    <Input
                      value={p.position}
                      onChange={(e) => setPicked((all) => all.map((x) => (x.key === p.key ? { ...x, position: e.target.value.slice(0, 60) } : x)))}
                      placeholder="ตำแหน่ง/ฝ่าย"
                      className="h-8 w-36"
                    />
                    <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="เอาออก" onClick={() => setPicked((all) => all.filter((x) => x.key !== p.key))}>
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            )}

            <Field
              label="หรือพิมพ์/วางรายชื่อเอง (คนนอกระบบ)"
              hint="ลำดับ: ชื่อ-นามสกุล, ชื่อเล่น, ตำแหน่ง/ฝ่าย, รหัสนักศึกษา, อีเมล — คั่นด้วยจุลภาค (,) หรือคัดลอกจาก Google Sheets มาวางได้เลย ช่องที่ไม่มีเว้นว่างได้ (ใส่รหัสนักศึกษาของผู้สมัคร ระบบผูกบัตรให้เอง)"
            >
              <Textarea
                value={issueText}
                onChange={(e) => setIssueText(e.target.value)}
                rows={3}
                placeholder={'สมชาย ใจดี, ชาย, ฝ่ายลงทะเบียน, 6610210123\nสมหญิง รักเรียน, หญิง, ฝ่ายพยาบาล, , somying@psu.ac.th'}
                className="font-mono text-xs"
              />
            </Field>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">{issueCount ? `จะออกบัตร ${issueCount} ใบ` : 'ยังไม่มีรายชื่อ — เลือกจากรายชื่อด้านบน หรือพิมพ์เอง'}</p>
              <Button
                disabled={busy || !issueCount || !effectiveIssueType}
                onClick={async () => {
                  const people = [
                    ...picked.map((p) => ({ name: p.name, nickname: p.nickname, position: p.position, studentId: p.studentId, email: p.email, appId: p.appId })),
                    ...parsed,
                  ];
                  const ok = await act({ action: 'add_cards', typeId: effectiveIssueType, people }, `ออกบัตรแล้ว ${people.length} ใบ`);
                  if (ok) {
                    setIssueText('');
                    setPicked([]);
                  }
                }}
              >
                <IdCard className="h-4 w-4" /> ออกบัตร{issueCount ? ` ${issueCount} ใบ` : ''}
              </Button>
            </div>
          </div>
        )}
      </Group>

      {/* บัตรที่ออกแล้ว */}
      <Group icon={<IdCard className="h-5 w-5" />} title={`บัตรที่ออกแล้ว (${data.cards.length})`}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            disabled={!data.cards.some((c) => !c.revoked)}
            onClick={() => window.open(`/admin/print-cards?event=${encodeURIComponent(eventKey)}&special=1`, '_blank')}
          >
            <Printer className="h-4 w-4" /> พิมพ์บัตร
          </Button>
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหาชื่อ / ฝ่าย / รหัส" className="pl-9" />
          </div>
          <select value={filter} onChange={(e) => setFilter(e.target.value)} className={cn(selectCls, 'w-auto min-w-[160px]')}>
            <option value="all">ทุกประเภท</option>
            {types.map((t) => (
              <option key={t.id} value={t.id}>
                {typeName(t)}
              </option>
            ))}
          </select>
        </div>
        {cards.length === 0 ? (
          <p className="rounded-xl bg-muted/50 px-3 py-6 text-center text-sm text-muted-foreground">ยังไม่มีบัตร</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {cards.map((c) => {
              const t = typeMap.get(c.typeId);
              return (
                <li key={c.id} className={cn('flex flex-wrap items-center gap-3 px-3 py-2.5', c.revoked && 'opacity-60')}>
                  <span className="h-8 w-1.5 shrink-0 rounded-full" style={{ background: t?.bandColor ?? '#94a3b8' }} />
                  <label
                    className="group relative h-10 w-10 shrink-0 cursor-pointer overflow-hidden rounded-full bg-muted ring-1 ring-border"
                    title={c.photoUrl ? 'เปลี่ยนรูปโปรไฟล์บนบัตร' : 'เพิ่มรูปโปรไฟล์บนบัตร'}
                  >
                    {c.photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={c.photoUrl} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center text-sm font-bold text-muted-foreground">{Array.from(c.nickname || c.name)[0]}</span>
                    )}
                    <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100">
                      <Camera className="h-4 w-4" />
                    </span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="sr-only"
                      disabled={busy}
                      onChange={(e) => {
                        void uploadPhoto(c.id, e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1 truncate text-sm font-bold">
                      {c.appId && (
                        <span title="ผูกกับใบสมัคร — สแกนบัตรใดก็ได้ เช็กอินทั้งคู่">
                          <Link2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-label="ผูกกับใบสมัคร" />
                        </span>
                      )}
                      {c.name}
                      {c.nickname && <span className="font-medium text-muted-foreground"> ({c.nickname})</span>}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {t ? t.label : '—'}
                      {c.position ? ` · ${c.position}` : ''}
                      {c.studentId ? ` · ${c.studentId}` : ''}
                      {c.revoked
                        ? ' · ยกเลิกแล้ว'
                        : c.checkedInAt
                          ? ` · เช็กอิน ${formatThai(new Date(c.checkedInAt), { hour: '2-digit', minute: '2-digit' })}`
                          : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button size="sm" variant="outline" className="h-8" onClick={() => setViewing(c)}>
                      <Eye className="h-3.5 w-3.5" /> ดูบัตร
                    </Button>
                    <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="แก้ไข" onClick={() => setEditing(c)}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8"
                      aria-label={c.revoked ? 'คืนสิทธิ์บัตร' : 'ยกเลิกบัตร'}
                      title={c.revoked ? 'คืนสิทธิ์บัตร' : 'ยกเลิกบัตร (สแกนแล้วจะขึ้นว่าใช้ไม่ได้)'}
                      disabled={busy}
                      onClick={() =>
                        void act({ action: 'update_card', id: c.id, card: { revoked: !c.revoked } }, c.revoked ? 'คืนสิทธิ์บัตรแล้ว' : 'ยกเลิกบัตรแล้ว')
                      }
                    >
                      {c.revoked ? <RotateCcw className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 text-rose-600 hover:bg-rose-500/10 hover:text-rose-600"
                      aria-label="ลบบัตร"
                      disabled={busy}
                      onClick={async () => {
                        const ok = await confirm({
                          title: 'ลบบัตรนี้?',
                          description: `บัตรของ ${c.name} จะถูกลบถาวร — QR บนบัตรที่พิมพ์ไปแล้วจะใช้ไม่ได้`,
                          confirmText: 'ลบ',
                          cancelText: 'ยกเลิก',
                          variant: 'destructive',
                        });
                        if (ok) void act({ action: 'delete_card', id: c.id }, 'ลบบัตรแล้ว');
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Group>

      {typeDraft && (
        <TypeEditor
          draft={typeDraft}
          baseDesign={data.baseDesign}
          busy={busy}
          cardCount={typeDraft.id ? data.cards.filter((c) => c.typeId === typeDraft.id).length : 0}
          onClose={() => setTypeDraft(null)}
          onSave={async (d, art) => {
            const { id, ...type } = d;
            setBusy(true);
            try {
              let snap = await api<Snapshot>(base, { method: 'POST', body: JSON.stringify({ action: 'save_type', id, type }) });
              // ประเภทใหม่: หา id จากรายการที่ได้กลับมา แล้วจึงอัปโหลดรูปลาย
              const typeId = id ?? snap.types.find((t) => !types.some((o) => o.id === t.id))?.id;
              if (art && typeId) {
                snap = await api<Snapshot>(base, {
                  method: 'POST',
                  body: JSON.stringify(art.kind === 'upload' ? { action: 'save_art', typeId, dataUrl: art.dataUrl } : { action: 'delete_art', typeId }),
                });
              }
              setData(snap);
              enqueueSnackbar(id ? 'บันทึกประเภทบัตรแล้ว' : 'เพิ่มประเภทบัตรแล้ว', { variant: 'success' });
              setTypeDraft(null);
            } catch (e: unknown) {
              enqueueSnackbar(errMsg(e, 'บันทึกไม่สำเร็จ'), { variant: 'error' });
            } finally {
              setBusy(false);
            }
          }}
          onDelete={async (id, count) => {
            const ok = await confirm({
              title: 'ลบประเภทบัตรนี้?',
              description: count ? `บัตรของประเภทนี้ ${count} ใบจะถูกลบไปด้วย และใช้สแกนไม่ได้อีก` : 'ลบประเภทบัตรนี้ถาวร',
              confirmText: 'ลบ',
              cancelText: 'ยกเลิก',
              variant: 'destructive',
            });
            if (ok && (await act({ action: 'delete_type', id }, 'ลบประเภทบัตรแล้ว'))) setTypeDraft(null);
          }}
        />
      )}

      {viewing && typeMap.get(viewing.typeId) && (
        <ViewCardDialog
          card={data.cards.find((c) => c.id === viewing.id) ?? viewing}
          type={typeMap.get(viewing.typeId)!}
          baseDesign={data.baseDesign}
          onClose={() => setViewing(null)}
        />
      )}

      {editing && (
        <EditCardDialog
          card={data.cards.find((c) => c.id === editing.id) ?? editing}
          types={types}
          busy={busy}
          onPhoto={(file) => void uploadPhoto(editing.id, file)}
          onRemovePhoto={() => void removePhoto(editing.id)}
          onClose={() => setEditing(null)}
          onSave={async (card) => {
            if (await act({ action: 'update_card', id: editing.id, card }, 'บันทึกบัตรแล้ว')) setEditing(null);
          }}
        />
      )}
    </div>
  );
}

/* ───────────── แก้ไขประเภทบัตร (พร้อมตัวอย่างสด) ───────────── */

function TypeEditor({
  draft,
  baseDesign,
  busy,
  cardCount,
  onClose,
  onSave,
  onDelete,
}: {
  draft: TypeDraft;
  baseDesign: CardDesign;
  busy: boolean;
  cardCount: number;
  onClose: () => void;
  onSave: (d: TypeDraft, art: ArtChange) => void;
  onDelete: (id: string, count: number) => void;
}) {
  const [d, setD] = useState<TypeDraft>(draft);
  const [art, setArt] = useState<ArtChange>(null);
  const [artBusy, setArtBusy] = useState(false);
  const set = <K extends keyof TypeDraft>(k: K, v: TypeDraft[K]) => setD((x) => ({ ...x, [k]: v }));
  const setStyle = <K extends keyof TypeDraft['style']>(k: K, v: TypeDraft['style'][K]) => setD((x) => ({ ...x, style: { ...x.style, [k]: v } }));
  const customColors = Boolean(d.style.colorFrom && d.style.colorTo);
  const hasArt = art?.kind === 'upload' || (art === null && Boolean(d.style.imageVersion));
  // ตัวอย่าง: รูปที่เพิ่งเลือก (ยังไม่บันทึก) / ลบรูป / รูปที่อัปโหลดไว้
  const artPreview = art?.kind === 'upload' ? art.dataUrl : art?.kind === 'remove' ? null : undefined;
  const design = useMemo(() => specialCardDesign(baseDesign, { ...d, id: draft.id }, artPreview), [artPreview, baseDesign, d, draft.id]);
  const pickArt = async (file: File | undefined) => {
    if (!file) return;
    setArtBusy(true);
    try {
      setArt({ kind: 'upload', dataUrl: await compressImageToDataUrl(file, { maxWidth: 1280, targetBytes: 450 * 1024 }) });
    } catch {
      enqueueSnackbar('อ่านรูปไม่สำเร็จ ลองรูปอื่น', { variant: 'error' });
    } finally {
      setArtBusy(false);
    }
  };
  const holder = useMemo(
    () =>
      specialCardHolder(
        { id: 1, name: 'สมชาย ใจดีมาก', nickname: 'ชาย', position: 'ฝ่ายลงทะเบียน', studentId: '6610210123' },
        { label: d.label || 'LABEL', title: d.title, bandColor: d.bandColor },
        { verifyUrl: `${typeof window !== 'undefined' ? window.location.origin : ''}/card/sample` }
      ),
    [d.bandColor, d.label, d.title]
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[94vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{draft.id ? `แก้ไขบัตร ${draft.label}` : 'เพิ่มประเภทบัตรพิเศษ'}</DialogTitle>
          <DialogDescription>เปลี่ยนแล้วบัตรทุกใบของประเภทนี้เปลี่ยนตามทันที (QR เดิมยังใช้ได้)</DialogDescription>
        </DialogHeader>
        <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_300px]">
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="ป้ายบนบัตร" hint="ตัวพิมพ์ใหญ่สั้น ๆ เช่น STAFF, VIP">
                <Input value={d.label} maxLength={14} onChange={(e) => set('label', e.target.value.toUpperCase())} placeholder="STAFF" />
              </Field>
              <Field label="ชื่อเต็ม" hint="แสดงคู่กับป้าย เช่น ทีมงาน">
                <Input value={d.title} maxLength={40} onChange={(e) => set('title', e.target.value)} placeholder="ทีมงาน" />
              </Field>
            </div>
            <Field label="รูปแบบบัตร">
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['premium', 'พรีเมียม', 'ป้ายใหญ่เคลือบโลหะ + แถบข้าง'],
                    ['classic', 'แบบบัตรงาน', 'เหมือนบัตรผู้เข้าร่วม + แถบมุม'],
                  ] as const
                ).map(([v, title, desc]) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setStyle('layout', v)}
                    className={cn(
                      'rounded-xl border px-3 py-2 text-left transition-colors',
                      d.style.layout === v ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted/60'
                    )}
                  >
                    <span className="block text-sm font-bold">{title}</span>
                    <span className="block text-[11px] text-muted-foreground">{desc}</span>
                  </button>
                ))}
              </div>
            </Field>
            <Field label="ลวดลาย">
              <div className="flex flex-wrap gap-1.5">
                {SPECIAL_PATTERNS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setStyle('pattern', p)}
                    className={cn(
                      'rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors',
                      d.style.pattern === p ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:bg-muted/60'
                    )}
                  >
                    {SPECIAL_PATTERN_LABEL[p]}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="สีเคลือบโลหะ" hint="ใช้กับป้ายใหญ่ ขอบรูป ขอบ QR และรายละเอียดต่าง ๆ">
              <div className="flex flex-wrap gap-2">
                {SPECIAL_FOILS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setStyle('foil', f)}
                    className={cn(
                      'flex items-center gap-2 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors',
                      d.style.foil === f ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted/60'
                    )}
                  >
                    <span className="h-4 w-4 rounded-full ring-1 ring-black/10" style={{ background: foilCss(f) }} />
                    {SPECIAL_FOIL_LABEL[f]}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="สีบัตร">
              <label className="mb-2 flex cursor-pointer items-center gap-2 text-xs font-semibold">
                <input
                  type="checkbox"
                  checked={customColors}
                  onChange={(e) =>
                    setD((x) => ({
                      ...x,
                      style: e.target.checked
                        ? { ...x.style, colorFrom: CARD_THEMES[x.theme].from, colorTo: CARD_THEMES[x.theme].to }
                        : { ...x.style, colorFrom: null, colorTo: null },
                    }))
                  }
                />
                กำหนดสีไล่เฉดเอง
              </label>
              {customColors ? (
                <div className="flex flex-wrap items-center gap-3">
                  {(['colorFrom', 'colorTo'] as const).map((k, i) => (
                    <label key={k} className="flex items-center gap-2 text-xs font-semibold">
                      <input
                        type="color"
                        value={d.style[k] ?? '#000000'}
                        onChange={(e) => setStyle(k, e.target.value)}
                        className="h-9 w-12 cursor-pointer rounded-lg border border-border bg-transparent p-0.5"
                      />
                      {i === 0 ? 'สีบน' : 'สีล่าง'}
                    </label>
                  ))}
                  <span className="h-9 flex-1 rounded-lg" style={{ background: `linear-gradient(90deg, ${d.style.colorFrom}, ${d.style.colorTo})` }} />
                </div>
              ) : (
              <div className="flex flex-wrap gap-2">
                {(Object.keys(CARD_THEMES) as CardTheme[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => set('theme', k)}
                    title={CARD_THEMES[k].label}
                    aria-label={CARD_THEMES[k].label}
                    className={cn('h-9 w-9 rounded-xl ring-offset-2 ring-offset-background transition', d.theme === k ? 'ring-2 ring-primary' : 'hover:scale-105')}
                    style={{ background: `linear-gradient(135deg, ${CARD_THEMES[k].from}, ${CARD_THEMES[k].via}, ${CARD_THEMES[k].to})` }}
                  />
                ))}
              </div>
              )}
            </Field>
            <Field label="รูปลายกำหนดเอง" hint="อัปโหลดลาย/โลโก้/ภาพบรรยากาศงาน ใช้เป็นพื้นบัตร — ระบบย่อรูปให้อัตโนมัติ">
              <div className="flex flex-wrap items-center gap-2">
                <label className={cn('inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted/60', artBusy && 'pointer-events-none opacity-60')}>
                  <ImageUp className="h-3.5 w-3.5" />
                  {artBusy ? 'กำลังย่อรูป…' : hasArt ? 'เปลี่ยนรูป' : 'เลือกรูป'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={(e) => {
                      void pickArt(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
                {hasArt && (
                  <Button size="sm" variant="ghost" className="h-8 text-rose-600 hover:bg-rose-500/10 hover:text-rose-600" onClick={() => setArt(draft.id && d.style.imageVersion ? { kind: 'remove' } : null)}>
                    <Trash2 className="h-3.5 w-3.5" /> เอารูปออก
                  </Button>
                )}
              </div>
              {hasArt && (
                <label className="mt-2 flex items-center gap-3 text-xs font-semibold">
                  ความเข้มของรูป
                  <input
                    type="range"
                    min={10}
                    max={100}
                    step={5}
                    value={Math.round(d.style.imageOpacity * 100)}
                    onChange={(e) => setStyle('imageOpacity', Number(e.target.value) / 100)}
                    className="flex-1"
                  />
                  <span className="w-9 text-right tabular-nums">{Math.round(d.style.imageOpacity * 100)}%</span>
                </label>
              )}
            </Field>
            <Field label={d.style.layout === 'premium' ? 'สีแถบข้างบัตร' : 'สีแถบมุมบัตร'}>
              <div className="flex flex-wrap gap-2">
                {SPECIAL_BAND_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => set('bandColor', c)}
                    aria-label={`สี ${c}`}
                    className={cn('h-8 w-8 rounded-full ring-offset-2 ring-offset-background transition', d.bandColor === c ? 'ring-2 ring-primary' : 'hover:scale-105')}
                    style={{ background: c }}
                  />
                ))}
              </div>
            </Field>
            <Field label="ข้อความท้ายบัตร" hint="ว่างไว้ = ใช้ข้อความเดียวกับบัตรผู้สมัคร">
              <Input value={d.footerNote} maxLength={80} onChange={(e) => set('footerNote', e.target.value)} placeholder="เข้าได้ทุกพื้นที่ของงาน" />
            </Field>
            <FineTune fine={d.style.fine} premium={d.style.layout === 'premium'} onChange={(fine) => setStyle('fine', fine)} />
            {d.style.layout === 'premium' && d.showPhoto && (
              <Field label="กรอบรูป">
                <div className="flex gap-2">
                  {(
                    [
                      ['circle', 'วงกลม'],
                      ['rounded', 'สี่เหลี่ยมมุมมน'],
                    ] as const
                  ).map(([v, label]) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setStyle('photoShape', v)}
                      className={cn(
                        'rounded-lg border px-3 py-1 text-xs font-semibold transition-colors',
                        d.style.photoShape === v ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:bg-muted/60'
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </Field>
            )}
            <div className="grid sm:grid-cols-3">
              <ToggleRow title="รูปโปรไฟล์" checked={d.showPhoto} onChange={(v) => set('showPhoto', v)} />
              <ToggleRow title="รหัสนักศึกษา" checked={d.showStudentId} onChange={(v) => set('showStudentId', v)} />
              <ToggleRow title="ลงเวลาเข้างาน" description="สแกนแล้วบันทึกเวลา" checked={d.allowCheckin} onChange={(v) => set('allowCheckin', v)} />
            </div>
          </div>
          <div className="space-y-2 md:sticky md:top-0 md:self-start">
            <p className="text-center text-xs font-semibold text-muted-foreground">ตัวอย่างบัตร (อัปเดตทันที)</p>
            <EventCard design={design} holder={holder} downloadable={false} />
          </div>
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          {draft.id ? (
            <Button variant="ghost" className="text-rose-600 hover:bg-rose-500/10 hover:text-rose-600" disabled={busy} onClick={() => onDelete(draft.id!, cardCount)}>
              <Trash2 className="h-4 w-4" /> ลบประเภทนี้
            </Button>
          ) : (
            <span />
          )}
          <Button disabled={busy || artBusy || !d.label.trim()} onClick={() => onSave(d, art)}>
            <Save className="h-4 w-4" /> บันทึก
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ───────────── ดูบัตร / ดาวน์โหลด / คัดลอกลิงก์ ───────────── */

function ViewCardDialog({ card, type, baseDesign, onClose }: { card: CardRow; type: SpecialCardType; baseDesign: CardDesign; onClose: () => void }) {
  const design = useMemo(() => specialCardDesign(baseDesign, type), [baseDesign, type]);
  const holder = useMemo(() => specialCardHolder(card, type, { verifyUrl: card.verifyUrl, photoUrl: card.photoUrl }), [card, type]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(card.verifyUrl);
      enqueueSnackbar('คัดลอกลิงก์บัตรแล้ว — ส่งให้เจ้าของบัตรเปิดดู/ดาวน์โหลดได้', { variant: 'success' });
    } catch {
      enqueueSnackbar('คัดลอกไม่สำเร็จ', { variant: 'error' });
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[94vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            บัตร {type.label} ของ {card.name}
          </DialogTitle>
          <DialogDescription>{card.revoked ? 'บัตรนี้ถูกยกเลิกแล้ว — สแกนแล้วจะขึ้นว่าใช้ไม่ได้' : 'ดาวน์โหลดเป็นรูปเพื่อพิมพ์ หรือส่งลิงก์ให้เจ้าของบัตร'}</DialogDescription>
        </DialogHeader>
        <div className="flex justify-center">
          <EventCard design={design} holder={holder} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => void copy()}>
            <Copy className="h-4 w-4" /> คัดลอกลิงก์บัตร
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ───────────── แก้ไขข้อมูลบัตร ───────────── */

function EditCardDialog({
  card,
  types,
  busy,
  onPhoto,
  onRemovePhoto,
  onClose,
  onSave,
}: {
  card: CardRow;
  types: SpecialCardType[];
  busy: boolean;
  onPhoto: (file: File | undefined) => void;
  onRemovePhoto: () => void;
  onClose: () => void;
  onSave: (card: Record<string, unknown>) => void;
}) {
  const photoOff = types.find((t) => t.id === card.typeId)?.showPhoto === false;
  const [f, setF] = useState({
    name: card.name,
    nickname: card.nickname,
    position: card.position,
    studentId: card.studentId,
    email: card.email,
    note: card.note,
    typeId: card.typeId,
  });
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>แก้ไขบัตรของ {card.name}</DialogTitle>
          <DialogDescription>QR บนบัตรยังเป็นอันเดิม ไม่ต้องพิมพ์ใหม่ถ้าแก้แค่ข้อมูล</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-4 rounded-xl border border-border p-3">
          <span className="h-20 w-20 shrink-0 overflow-hidden rounded-full bg-muted ring-2 ring-border">
            {card.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={card.photoUrl} alt="รูปโปรไฟล์บนบัตร" className="h-full w-full object-cover" />
            ) : (
              <span className="flex h-full w-full items-center justify-center text-2xl font-bold text-muted-foreground">{Array.from(card.nickname || card.name)[0]}</span>
            )}
          </span>
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-sm font-bold">รูปโปรไฟล์บนบัตร</p>
            <p className="text-[11px] text-muted-foreground">
              {photoOff
                ? 'ประเภทบัตรนี้ปิดการแสดงรูปอยู่ — เปิด “รูปโปรไฟล์” ในการตั้งค่าประเภทก่อน'
                : card.photoUploaded
                  ? 'ใช้รูปที่อัปโหลดไว้'
                  : card.photoUrl
                    ? 'ใช้รูปจากบัญชีผู้ใช้ (รหัสนักศึกษา/อีเมล) — อัปโหลดรูปใหม่เพื่อใช้แทนได้'
                    : 'ยังไม่มีรูป — อัปโหลดหรือถ่ายรูปได้เลย'}
            </p>
            <div className="flex flex-wrap gap-2">
              <label className={cn('inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted/60', busy && 'pointer-events-none opacity-60')}>
                <Camera className="h-3.5 w-3.5" />
                {card.photoUploaded ? 'เปลี่ยนรูป' : 'อัปโหลด / ถ่ายรูป'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  onChange={(e) => {
                    onPhoto(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </label>
              {card.photoUploaded && (
                <Button size="sm" variant="ghost" className="h-8 text-rose-600 hover:bg-rose-500/10 hover:text-rose-600" disabled={busy} onClick={onRemovePhoto}>
                  <Trash2 className="h-3.5 w-3.5" /> ลบรูปที่อัปโหลด
                </Button>
              )}
            </div>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="ชื่อ-นามสกุล" className="sm:col-span-2">
            <Input value={f.name} maxLength={80} onChange={(e) => set('name', e.target.value)} />
          </Field>
          <Field label="ชื่อเล่น">
            <Input value={f.nickname} maxLength={30} onChange={(e) => set('nickname', e.target.value)} />
          </Field>
          <Field label="ตำแหน่ง/ฝ่าย">
            <Input value={f.position} maxLength={60} onChange={(e) => set('position', e.target.value)} />
          </Field>
          <Field label="รหัสนักศึกษา">
            <Input value={f.studentId} inputMode="numeric" maxLength={12} onChange={(e) => set('studentId', e.target.value)} />
          </Field>
          <Field label="อีเมล">
            <Input value={f.email} type="email" maxLength={120} onChange={(e) => set('email', e.target.value)} />
          </Field>
          <Field label="ประเภทบัตร">
            <select value={f.typeId} onChange={(e) => set('typeId', e.target.value)} className={selectCls}>
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {typeName(t)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="หมายเหตุ (แอดมินเห็นเท่านั้น)">
            <Input value={f.note} maxLength={200} onChange={(e) => set('note', e.target.value)} />
          </Field>
        </div>
        <DialogFooter>
          <Button disabled={busy || !f.name.trim()} onClick={() => onSave(f)}>
            <Save className="h-4 w-4" /> บันทึก
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
