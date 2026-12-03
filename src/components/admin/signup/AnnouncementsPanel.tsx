'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Eye, EyeOff, Megaphone, Pencil, Pin, Plus, Save, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatThai } from '@/lib/datetime';
import { enqueueSnackbar } from '@/lib/toast';
import { useConfirm } from '@/components/providers/ConfirmDialogProvider';
import { useRealtimeSignal } from '@/lib/useRealtimeSignal';
import { audienceText, type Announcement, type AnnouncementAudience } from '@/lib/announcementShared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { CustomSelect } from '@/components/ui/custom-select';
import { api, Field, firstYearCohort, Segmented, ToggleRow, yearLabel, type AdminForm } from './shared';

type Draft = {
  id: number | null;
  title: string;
  body: string;
  audience: AnnouncementAudience;
  idPrefixes: string[];
  eventKey: string;
  formId: string;
  pinned: boolean;
  published: boolean;
};

const EMPTY: Draft = { id: null, title: '', body: '', audience: 'all', idPrefixes: [], eventKey: '', formId: '', pinned: false, published: true };

/** ประกาศข่าวในระบบสมัคร — ส่งถึงทุกคน / ตามชั้นปี / ตามงาน / ตามฟอร์ม (แสดงในหน้า /signup และหน้าฟอร์ม) */
export default function AnnouncementsPanel({ forms, eventKeys }: { forms: AdminForm[]; eventKeys: string[] }) {
  const confirm = useConfirm();
  const [list, setList] = useState<Announcement[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setList((await api<{ announcements: Announcement[] }>('/api/admin/announcements')).announcements);
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'โหลดประกาศไม่สำเร็จ', { variant: 'error' });
      setList((l) => l ?? []);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  useRealtimeSignal(['signup-announcements'], () => void load());

  const save = async (d: Draft) => {
    setBusy(true);
    try {
      const body = JSON.stringify({ ...d, eventKey: d.eventKey || null, formId: d.formId || null });
      if (d.id) await api(`/api/admin/announcements/${d.id}`, { method: 'PUT', body });
      else await api('/api/admin/announcements', { method: 'POST', body });
      enqueueSnackbar(d.published ? 'เผยแพร่ประกาศแล้ว' : 'บันทึกฉบับร่างแล้ว', { variant: 'success' });
      setDraft(null);
      await load();
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'บันทึกไม่สำเร็จ', { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const toDraft = (a: Announcement): Draft => ({
    id: a.id,
    title: a.title,
    body: a.body ?? '',
    audience: a.audience,
    idPrefixes: a.idPrefixes,
    eventKey: a.eventKey ?? '',
    formId: a.formId ?? '',
    pinned: a.pinned,
    published: a.published,
  });

  const remove = async (a: Announcement) => {
    const ok = await confirm({
      title: 'ลบประกาศนี้?',
      description: `“${a.title}” จะหายจากทุกหน้าทันที`,
      confirmText: 'ลบ',
      cancelText: 'ยกเลิก',
      variant: 'destructive',
    });
    if (!ok) return;
    try {
      await api(`/api/admin/announcements/${a.id}`, { method: 'DELETE' });
      await load();
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'ลบไม่สำเร็จ', { variant: 'error' });
    }
  };

  return (
    <div className="animate-section space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">ประกาศแสดงในหน้า “สมัครเข้าร่วมงาน” และหน้าฟอร์มที่เกี่ยวข้อง — อัปเดตให้ผู้ใช้ทันที</p>
        <Button onClick={() => setDraft({ ...EMPTY })} className="motion-trigger">
          <Plus className="mi mi-spin h-4 w-4" />
          สร้างประกาศ
        </Button>
      </div>

      {list === null ? (
        <div className="space-y-2">
          <Skeleton className="h-24 rounded-2xl" />
          <Skeleton className="h-24 rounded-2xl" />
        </div>
      ) : list.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border py-12 text-center text-sm text-muted-foreground">
          <Megaphone className="mx-auto mb-2 h-8 w-8 opacity-50" />
          ยังไม่มีประกาศ
        </div>
      ) : (
        <div className="stagger space-y-2">
          {list.map((a, i) => (
            <article
              key={a.id}
              style={{ '--i': i } as React.CSSProperties}
              className={cn('rounded-2xl border border-border bg-card p-4', !a.published && 'border-dashed opacity-75')}
            >
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
                  {a.pinned ? <Pin className="h-4 w-4" /> : <Megaphone className="h-4 w-4" />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="rounded-md bg-muted px-1.5 py-0.5 font-semibold text-muted-foreground">{audienceText(a)}</span>
                    {!a.published && <span className="rounded-md bg-slate-500/12 px-1.5 py-0.5 font-semibold text-slate-600 dark:text-slate-300">ฉบับร่าง</span>}
                    {a.pinned && <span className="rounded-md bg-amber-500/12 px-1.5 py-0.5 font-semibold text-amber-700 dark:text-amber-300">ปักหมุด</span>}
                    <span className="text-muted-foreground">{formatThai(new Date(a.createdAt), { dateStyle: 'medium', timeStyle: 'short' })}</span>
                  </div>
                  <p className="mt-1 font-bold">{a.title}</p>
                  {a.body && <p className="mt-0.5 line-clamp-2 whitespace-pre-line text-sm text-muted-foreground">{a.body}</p>}
                </div>
                <div className="flex shrink-0 gap-0.5">
                  <Button size="icon" variant="ghost" title={a.published ? 'ซ่อน' : 'เผยแพร่'} disabled={busy} onClick={() => void save({ ...toDraft(a), published: !a.published })}>
                    {a.published ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </Button>
                  <Button size="icon" variant="ghost" title="แก้ไข" onClick={() => setDraft(toDraft(a))}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button size="icon" variant="ghost" title="ลบ" className="text-rose-600 hover:bg-rose-500/10 hover:text-rose-600" onClick={() => void remove(a)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {draft && (
        <AnnouncementEditor draft={draft} forms={forms} eventKeys={eventKeys} busy={busy} onCancel={() => setDraft(null)} onSave={(d) => void save(d)} />
      )}
    </div>
  );
}

function AnnouncementEditor({
  draft: initial,
  forms,
  eventKeys,
  busy,
  onCancel,
  onSave,
}: {
  draft: Draft;
  forms: AdminForm[];
  eventKeys: string[];
  busy: boolean;
  onCancel: () => void;
  onSave: (d: Draft) => void;
}) {
  const [d, setD] = useState<Draft>(initial);
  const [extraPrefix, setExtraPrefix] = useState('');
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const first = firstYearCohort();
  const yearChips = [0, 1, 2, 3].map((i) => String(first - i));
  const togglePrefix = (p: string) =>
    set('idPrefixes', d.idPrefixes.includes(p) ? d.idPrefixes.filter((x) => x !== p) : [...d.idPrefixes, p]);

  const formTitle = forms.find((f) => f.id === d.formId)?.title ?? null;

  return (
    <Dialog open onOpenChange={(o) => !o && onCancel()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{d.id ? 'แก้ไขประกาศ' : 'สร้างประกาศ'}</DialogTitle>
          <DialogDescription>เลือกผู้รับ แล้วเผยแพร่ — ผู้ใช้ที่เปิดหน้าอยู่จะเห็นทันที</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <Field label="หัวข้อ">
            <Input value={d.title} maxLength={150} onChange={(e) => set('title', e.target.value)} placeholder="เช่น ประกาศผลจับคู่สายรหัสแล้ว!" />
          </Field>
          <Field label="รายละเอียด">
            <Textarea rows={4} maxLength={4000} value={d.body} onChange={(e) => set('body', e.target.value)} placeholder="วัน เวลา สถานที่ สิ่งที่ต้องเตรียม ลิงก์กลุ่ม ฯลฯ" />
          </Field>

          <Field label="ส่งถึง">
            <Segmented
              value={d.audience}
              onChange={(v) => set('audience', v)}
              options={[
                { value: 'all', label: 'ทุกคน' },
                { value: 'years', label: 'ตามชั้นปี' },
                { value: 'event', label: 'ตามงาน' },
                { value: 'form', label: 'ตามฟอร์ม' },
              ]}
            />
          </Field>

          {d.audience === 'years' && (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-1.5">
                {[...new Set([...yearChips, ...d.idPrefixes])].map((p) => {
                  const on = d.idPrefixes.includes(p);
                  const label = /^\d{2}$/.test(p) ? `${yearLabel(Number(p))} · รหัส ${p}` : `รหัส ${p}`;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => togglePrefix(p)}
                      aria-pressed={on}
                      className={cn(
                        'rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors',
                        on ? 'border-primary/40 bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:text-foreground'
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <div className="flex gap-2">
                <Input
                  value={extraPrefix}
                  inputMode="numeric"
                  placeholder="เพิ่มรหัสขึ้นต้นอื่น เช่น 6710"
                  onChange={(e) => setExtraPrefix(e.target.value.replace(/\D/g, '').slice(0, 6))}
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={!extraPrefix}
                  onClick={() => {
                    if (!d.idPrefixes.includes(extraPrefix)) set('idPrefixes', [...d.idPrefixes, extraPrefix]);
                    setExtraPrefix('');
                  }}
                >
                  เพิ่ม
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground">นักศึกษาเห็นประกาศเมื่อเข้าสู่ระบบด้วยบัญชี PSU ที่รหัสขึ้นต้นตามที่เลือก</p>
            </div>
          )}

          {d.audience === 'event' && (
            <Field label="งาน" hint="ผู้ที่เปิดฟอร์มในงานนี้ หรือสมัครฟอร์มในงานนี้ไว้ จะเห็นประกาศ">
              <CustomSelect
                portal={false}
                value={d.eventKey}
                onChange={(v) => set('eventKey', v)}
                placeholder="เลือกงาน…"
                options={eventKeys.map((k) => ({ value: k, label: k }))}
              />
            </Field>
          )}

          {d.audience === 'form' && (
            <Field label="ฟอร์ม" hint="ผู้ที่เปิดฟอร์มนี้ หรือสมัครฟอร์มนี้ไว้ จะเห็นประกาศ">
              <CustomSelect
                portal={false}
                value={d.formId}
                onChange={(v) => set('formId', v)}
                placeholder="เลือกฟอร์ม…"
                searchable={forms.length > 5}
                options={forms.map((f) => ({
                  value: f.id,
                  label: f.title,
                  description: `/signup/${f.slug}`,
                }))}
              />
            </Field>
          )}

          <div className="grid sm:grid-cols-2">
            <ToggleRow title="ปักหมุดไว้บนสุด" checked={d.pinned} onChange={(v) => set('pinned', v)} />
            <ToggleRow title="เผยแพร่ทันที" description="ปิด = เก็บเป็นฉบับร่าง" checked={d.published} onChange={(v) => set('published', v)} />
          </div>

          {d.title.trim() && (
            <div className="rounded-2xl border border-dashed border-border p-3">
              <p className="mb-2 text-[11px] font-semibold text-muted-foreground">ตัวอย่างที่ผู้ใช้เห็น</p>
              <div className="flex items-start gap-3 rounded-xl bg-muted/40 p-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
                  {d.pinned ? <Pin className="h-4 w-4" /> : <Megaphone className="h-4 w-4" />}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-bold">{d.title}</p>
                  {d.body && <p className="mt-0.5 line-clamp-3 whitespace-pre-line text-sm text-muted-foreground">{d.body}</p>}
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {audienceText({ audience: d.audience, idPrefixes: d.idPrefixes, eventKey: d.eventKey || null, formTitle })}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            ยกเลิก
          </Button>
          <Button onClick={() => onSave(d)} disabled={busy || !d.title.trim()} className="motion-trigger">
            <Save className="mi mi-pop h-4 w-4" />
            {busy ? 'กำลังบันทึก…' : d.published ? 'เผยแพร่' : 'บันทึกฉบับร่าง'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
