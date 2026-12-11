'use client';

/**
 * บัตรพิเศษของงาน (แอดมิน): ตั้งประเภทบัตรเอง (STAFF, VIP, MEDIA …) แล้วออกบัตรให้ทีละหลายคน
 * - บัตรใช้หัวบัตร/วันที่/สถานที่ของบัตรงาน แต่สี ป้าย และแถบมุมตามประเภท
 * - QR บนบัตรลงลายเซ็น — สแกนที่เครื่องสแกน/ตู้เช็กอินได้ และเปิดดู/ดาวน์โหลดบัตรจากลิงก์ได้
 */
import React, { useEffect, useMemo, useState } from 'react';
import { BadgeCheck, Ban, Copy, Eye, IdCard, Pencil, Plus, RotateCcw, Save, Search, Trash2, UserPlus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { enqueueSnackbar } from '@/lib/toast';
import { formatThai } from '@/lib/datetime';
import { useConfirm } from '@/components/providers/ConfirmDialogProvider';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import EventCard from '@/components/event/EventCard';
import { CARD_THEMES, type CardDesign, type CardTheme } from '@/lib/eventCardDesign';
import {
  SPECIAL_BAND_COLORS,
  SPECIAL_TYPE_PRESETS,
  parseSpecialPeople,
  specialCardDesign,
  specialCardHolder,
  type SpecialCard,
  type SpecialCardType,
} from '@/lib/specialCardDesign';
import { api, Field, Group, ToggleRow, selectCls } from './shared';

type CardRow = SpecialCard & { verifyUrl: string; photoUrl: string | null };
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
};

const errMsg = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

const typeName = (t: Pick<SpecialCardType, 'label' | 'title'>) => (t.title && t.title !== t.label ? `${t.label} · ${t.title}` : t.label);

function TypeSwatch({ t, className }: { t: Pick<SpecialCardType, 'theme' | 'bandColor' | 'label'>; className?: string }) {
  const th = CARD_THEMES[t.theme] ?? CARD_THEMES.midnight;
  return (
    <span
      className={cn('relative block overflow-hidden rounded-xl', className)}
      style={{ background: `linear-gradient(135deg, ${th.from}, ${th.via}, ${th.to})` }}
      aria-hidden
    >
      <span className="absolute -right-5 top-2 w-20 rotate-45 py-0.5 text-center text-[8px] font-black text-white" style={{ background: t.bandColor }}>
        {t.label || '—'}
      </span>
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

  const types = useMemo(() => data?.types ?? [], [data]);
  const typeMap = useMemo(() => new Map(types.map((t) => [t.id, t])), [types]);
  const effectiveIssueType = issueType && typeMap.has(issueType) ? issueType : (types[0]?.id ?? '');
  const parsed = useMemo(() => parseSpecialPeople(issueText), [issueText]);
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
              label="รายชื่อ"
              hint="ลำดับ: ชื่อ-นามสกุล, ชื่อเล่น, ตำแหน่ง/ฝ่าย, รหัสนักศึกษา, อีเมล — คั่นด้วยจุลภาค (,) หรือคัดลอกจาก Google Sheets มาวางได้เลย ช่องที่ไม่มีเว้นว่างได้"
            >
              <Textarea
                value={issueText}
                onChange={(e) => setIssueText(e.target.value)}
                rows={5}
                placeholder={'สมชาย ใจดี, ชาย, ฝ่ายลงทะเบียน, 6610210123\nสมหญิง รักเรียน, หญิง, ฝ่ายพยาบาล, , somying@psu.ac.th'}
                className="font-mono text-xs"
              />
            </Field>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">{parsed.length ? `จะออกบัตร ${parsed.length} ใบ` : 'ยังไม่มีรายชื่อ'}</p>
              <Button
                disabled={busy || !parsed.length || !effectiveIssueType}
                onClick={async () => {
                  const ok = await act({ action: 'add_cards', typeId: effectiveIssueType, people: parsed }, `ออกบัตรแล้ว ${parsed.length} ใบ`);
                  if (ok) setIssueText('');
                }}
              >
                <IdCard className="h-4 w-4" /> ออกบัตร {parsed.length || ''} ใบ
              </Button>
            </div>
          </div>
        )}
      </Group>

      {/* บัตรที่ออกแล้ว */}
      <Group icon={<IdCard className="h-5 w-5" />} title={`บัตรที่ออกแล้ว (${data.cards.length})`}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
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
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold">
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
          onSave={async (d) => {
            const { id, ...type } = d;
            if (await act({ action: 'save_type', id, type }, id ? 'บันทึกประเภทบัตรแล้ว' : 'เพิ่มประเภทบัตรแล้ว')) setTypeDraft(null);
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
        <ViewCardDialog card={viewing} type={typeMap.get(viewing.typeId)!} baseDesign={data.baseDesign} onClose={() => setViewing(null)} />
      )}

      {editing && (
        <EditCardDialog
          card={editing}
          types={types}
          busy={busy}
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
  onSave: (d: TypeDraft) => void;
  onDelete: (id: string, count: number) => void;
}) {
  const [d, setD] = useState<TypeDraft>(draft);
  const set = <K extends keyof TypeDraft>(k: K, v: TypeDraft[K]) => setD((x) => ({ ...x, [k]: v }));
  const design = useMemo(() => specialCardDesign(baseDesign, d), [baseDesign, d]);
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
            <Field label="สีบัตร">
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
            </Field>
            <Field label="สีแถบมุมบัตร">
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
            <div className="grid sm:grid-cols-3">
              <ToggleRow title="รูปโปรไฟล์" checked={d.showPhoto} onChange={(v) => set('showPhoto', v)} />
              <ToggleRow title="รหัสนักศึกษา" checked={d.showStudentId} onChange={(v) => set('showStudentId', v)} />
              <ToggleRow title="ลงเวลาเข้างาน" description="สแกนแล้วบันทึกเวลา" checked={d.allowCheckin} onChange={(v) => set('allowCheckin', v)} />
            </div>
          </div>
          <div className="space-y-2">
            <p className="text-center text-xs font-semibold text-muted-foreground">ตัวอย่างบัตร</p>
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
          <Button disabled={busy || !d.label.trim()} onClick={() => onSave(d)}>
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
  onClose,
  onSave,
}: {
  card: CardRow;
  types: SpecialCardType[];
  busy: boolean;
  onClose: () => void;
  onSave: (card: Record<string, unknown>) => void;
}) {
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
