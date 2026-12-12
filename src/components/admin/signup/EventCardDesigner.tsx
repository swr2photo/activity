'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Printer, Search, Users, X } from 'lucide-react';
import { Atom, BadgeCheck, FlaskConical, Heart, IdCard, Palette, Save, ScanLine, Sparkles, Star, Type } from 'lucide-react';
import { cn } from '@/lib/utils';
import { enqueueSnackbar } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import EventCard from '@/components/event/EventCard';
import {
  CARD_THEMES,
  DEFAULT_CARD_DESIGN,
  MAX_CARD_CONTACTS,
  contactLabelOf,
  formatCardName,
  guessNicknameQuestionId,
  type CardDesign,
  type CardFinish,
  type CardHolder,
  type CardTheme,
  type NameStyle,
} from '@/lib/eventCardDesign';
import { CustomSelect } from '@/components/ui/custom-select';
import { buddyRoleLabel, pairLabels } from '@/lib/signupBuddy';
import { api, Field, Group, Segmented, ToggleRow, type AdminApplication, type AdminForm } from './shared';
import { CardPreviewNotes, fetchApplicantCard, type CardPreviewResp } from './ApplicantCardDialog';

type CardResp = {
  enabled: boolean;
  design: CardDesign;
  updatedAt: string | null;
  inherited: boolean;
  stats: { holders: number; checked_in: number };
};

/** ออกแบบบัตรเข้างานของฟอร์มนี้ (แต่ละฟอร์มในงานเดียวกันมีบัตรของตัวเอง) พร้อมตัวอย่างสด */
export default function EventCardDesigner({ eventKey, form }: { eventKey: string; form: AdminForm }) {
  const [saved, setSaved] = useState<CardResp | null>(null);
  const [design, setDesign] = useState<CardDesign>(DEFAULT_CARD_DESIGN);
  const [enabled, setEnabled] = useState(false);
  const [saving, setSaving] = useState(false);
  const base = `/api/admin/events/${encodeURIComponent(eventKey)}/card?formId=${encodeURIComponent(form.id)}`;
  const questions = form.form.questions;

  const load = useCallback(async () => {
    try {
      const r = await api<CardResp>(base);
      // ดีไซน์ร่วมเดิมอาจชี้คำถามของอีกฟอร์ม → เลือกคำถามของฟอร์มนี้ให้แทน / ตัดคำถามติดต่อที่ไม่มีในฟอร์มนี้
      const ids = new Set(questions.map((q) => q.id));
      const fixed: CardDesign = {
        ...r.design,
        nicknameQuestionId:
          r.design.nicknameQuestionId && !ids.has(r.design.nicknameQuestionId)
            ? guessNicknameQuestionId(questions)
            : r.design.nicknameQuestionId,
        contactQuestionIds: r.design.contactQuestionIds.filter((id) => ids.has(id)),
      };
      setSaved(r);
      setDesign(fixed);
      setEnabled(r.enabled);
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'โหลดดีไซน์บัตรไม่สำเร็จ', { variant: 'error' });
    }
  }, [base, questions]);
  useEffect(() => {
    void load();
  }, [load]);

  const set = <K extends keyof CardDesign>(k: K, v: CardDesign[K]) => setDesign((d) => ({ ...d, [k]: v }));
  const dirty = saved
    ? saved.inherited || JSON.stringify(saved.design) !== JSON.stringify(design) || saved.enabled !== enabled
    : false;

  const save = async () => {
    setSaving(true);
    try {
      await api(base, { method: 'PUT', body: JSON.stringify({ design, enabled }) });
      enqueueSnackbar(enabled ? 'บันทึกแล้ว — ผู้เข้าร่วมเห็นบัตรในหน้าสมัคร' : 'บันทึกดีไซน์แล้ว (ยังไม่เปิดให้เห็นบัตร)', { variant: 'success' });
      await load();
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'บันทึกไม่สำเร็จ', { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const textQuestions = questions.filter((q) => q.type === 'text');
  const contactOptions = questions.filter((q) => q.type === 'text' || q.type === 'textarea');
  const toggleContact = (id: string) =>
    setDesign((d) => {
      const has = d.contactQuestionIds.includes(id);
      if (!has && d.contactQuestionIds.length >= MAX_CARD_CONTACTS) {
        enqueueSnackbar(`เลือกช่องทางติดต่อได้สูงสุด ${MAX_CARD_CONTACTS} ช่อง`, { variant: 'warning' });
        return d;
      }
      return { ...d, contactQuestionIds: has ? d.contactQuestionIds.filter((x) => x !== id) : [...d.contactQuestionIds, id] };
    });

  const labels = pairLabels(form.pairKind);
  const sample: CardHolder = useMemo(
    () => ({
      name: formatCardName(design.nameStyle, 'นางสาว', 'ตัวอย่าง', 'ใจดีมาก'),
      nickname: design.nicknameQuestionId ? 'มิวมิว' : null,
      contacts: design.contactQuestionIds
        .map((id) => questions.find((q) => q.id === id))
        .filter((q): q is NonNullable<typeof q> => Boolean(q))
        .map((q, i) => ({ label: contactLabelOf(q.question), value: i === 0 ? '@mewmew.sci' : 'mewmew_line' })),
      studentId: form.role === 'senior' ? '6810210123' : '6910210123',
      role: form.role,
      roleLabel: buddyRoleLabel(form.role, form.pairKind),
      pairLabel: design.showPair
        ? form.role === 'senior'
          ? `${labels.senior}ของน้อง 3 คน`
          : `มี${labels.senior}แล้ว — ตามหาให้เจอ!`
        : null,
      verifyUrl: `${typeof window !== 'undefined' ? window.location.origin : ''}/card/sample`,
      serial: `${form.slug.slice(0, 6).toUpperCase()}-00123`,
    }),
    [design.contactQuestionIds, design.nameStyle, design.nicknameQuestionId, design.showPair, form.pairKind, form.role, form.slug, labels.senior, questions]
  );

  // ── ดูบัตรของผู้สมัครจริง (อัปเดตตามดีไซน์ที่กำลังแก้) ──
  const [people, setPeople] = useState<AdminApplication[] | null>(null);
  const [peopleQ, setPeopleQ] = useState('');
  const [person, setPerson] = useState<AdminApplication | null>(null);
  const [personCard, setPersonCard] = useState<CardPreviewResp | null>(null);
  const loadPeople = useCallback(async () => {
    try {
      const r = await api<{ applications: AdminApplication[] }>(`/api/admin/signup-forms/${encodeURIComponent(form.id)}/applications`);
      setPeople(r.applications);
    } catch (e: unknown) {
      enqueueSnackbar(e instanceof Error && e.message ? e.message : 'โหลดรายชื่อผู้สมัครไม่สำเร็จ', { variant: 'error' });
      setPeople([]);
    }
  }, [form.id]);
  useEffect(() => {
    if (!person) return;
    let alive = true;
    const id = window.setTimeout(() => {
      fetchApplicantCard(eventKey, form.id, person.id, design).then(
        (d) => alive && setPersonCard(d),
        () => undefined
      );
    }, 350);
    return () => {
      alive = false;
      window.clearTimeout(id);
    };
  }, [design, eventKey, form.id, person]);
  const filteredPeople = useMemo(() => {
    const q = peopleQ.trim().toLowerCase();
    const list = people ?? [];
    if (!q) return list.slice(0, 60);
    return list
      .filter((a) => `${a.title ?? ''}${a.firstName} ${a.lastName} ${a.studentId ?? ''} ${a.email ?? ''}`.toLowerCase().includes(q))
      .slice(0, 60);
  }, [people, peopleQ]);

  if (!saved) return <Skeleton className="h-[32rem] rounded-2xl" />;
  const pct = saved.stats.holders ? Math.round((saved.stats.checked_in / saved.stats.holders) * 100) : 0;

  return (
    <div className="animate-section grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-4">
        <Group
          icon={<IdCard className="h-5 w-5" />}
          title="บัตรเข้างาน"
          description={`เฉพาะฟอร์ม “${form.title}” — ฟอร์มอื่นในงาน “${eventKey}” ตั้งบัตรของตัวเองแยกกัน`}
        >
          {saved.inherited && (
            <p className="mb-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
              ตอนนี้ยังใช้ดีไซน์ร่วมเดิมของงานอยู่ — กด “บันทึกดีไซน์บัตร” เพื่อแยกเป็นของฟอร์มนี้ (ฟอร์มอื่นจะไม่เปลี่ยนตาม)
            </p>
          )}
          <ToggleRow
            title="เปิดให้ผู้เข้าร่วมเห็นบัตร"
            description="ผู้ที่ตอบรับเข้าร่วมจะเห็นบัตร + QR ในหน้าสมัครของตัวเอง และบันทึกเป็นรูปได้"
            checked={enabled}
            onChange={setEnabled}
          />
          <ToggleRow
            title="ออกบัตรเฉพาะผู้ที่อนุมัติแล้ว"
            description="ปิดไว้ = ทุกคนที่ส่งใบสมัครและตอบรับเข้าร่วมได้บัตรทันที"
            checked={design.requireApproved}
            onChange={(v) => set('requireApproved', v)}
          />
          <div className="mt-3 rounded-xl bg-muted/50 p-3">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="flex items-center gap-1.5">
                <ScanLine className="h-4 w-4 text-primary" /> เช็กอินหน้างาน
              </span>
              <span className="tabular-nums">
                {saved.stats.checked_in} / {saved.stats.holders} คน ({pct}%)
              </span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-background">
              <div className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-cyan-500 transition-[width] duration-700" style={{ width: `${pct}%` }} />
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">ทีมงานที่เข้าสู่ระบบแอดมินไว้ สแกน QR บนบัตรด้วยกล้องมือถือ แล้วกด “เช็กอิน” ได้ทันที</p>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-border p-3">
            <Printer className="h-4 w-4 text-primary" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold">พิมพ์บัตรลงกระดาษ A4</p>
              <p className="text-[11px] text-muted-foreground">เลือกขนาด 3 แบบ · หน้าเดียวหรือสองหน้า · มีเส้นตัด · ใช้ดีไซน์ที่บันทึกไว้</p>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => window.open(`/admin/print-cards?event=${encodeURIComponent(eventKey)}&form=${encodeURIComponent(form.id)}`, '_blank')}
              title={dirty ? 'บันทึกดีไซน์ก่อน — หน้าพิมพ์ใช้ดีไซน์ที่บันทึกไว้' : undefined}
            >
              <Printer className="h-4 w-4" /> พิมพ์บัตร
            </Button>
          </div>
        </Group>

        <Group icon={<Palette className="h-5 w-5" />} title="ธีมและลวดลาย">
          <div className="flex flex-wrap gap-2.5">
            {(Object.keys(CARD_THEMES) as CardTheme[]).map((k) => {
              const t = CARD_THEMES[k];
              return (
                <button
                  key={k}
                  type="button"
                  title={t.label}
                  aria-label={t.label}
                  aria-pressed={design.theme === k}
                  onClick={() => set('theme', k)}
                  className={cn(
                    'h-11 w-11 rounded-2xl shadow-sm transition-[scale,box-shadow] duration-200 hover:scale-110',
                    design.theme === k && 'scale-110 ring-2 ring-primary ring-offset-2 ring-offset-background'
                  )}
                  style={{ background: `linear-gradient(135deg, ${t.from}, ${t.via}, ${t.to})` }}
                />
              );
            })}
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Field label="สัญลักษณ์">
              <Segmented
                value={design.emblem}
                onChange={(v) => set('emblem', v)}
                options={[
                  { value: 'atom', label: <><Atom className="h-3.5 w-3.5 shrink-0" /><span>อะตอม</span></> },
                  { value: 'flask', label: <><FlaskConical className="h-3.5 w-3.5 shrink-0" /><span>ขวดทดลอง</span></> },
                  { value: 'star', label: <><Star className="h-3.5 w-3.5 shrink-0" /><span>ดาว</span></> },
                  { value: 'heart', label: <><Heart className="h-3.5 w-3.5 shrink-0" /><span>หัวใจ</span></> },
                  { value: 'none', label: 'ไม่มี' },
                ]}
              />
            </Field>
            <Field label="ลวดลายพื้นหลัง">
              <Segmented
                value={design.pattern}
                onChange={(v) => set('pattern', v)}
                options={[
                  { value: 'orbits', label: 'วงโคจร' },
                  { value: 'waves', label: 'คลื่น' },
                  { value: 'grid', label: 'ตาราง' },
                  { value: 'none', label: 'เรียบ' },
                ]}
              />
            </Field>
          </div>
        </Group>

        <Group
          icon={<Sparkles className="h-5 w-5" />}
          title="ความสมจริงของบัตร"
          description="บัตรพลาสติกแบบ 3 มิติ ผิวเคลือบ สายคล้อง และรูปผู้ถือบัตร — ดูผลได้ทันทีในตัวอย่างด้านขวา"
        >
          <ToggleRow
            title="รูปโปรไฟล์ผู้ถือบัตร"
            description="ใช้รูปจากบัญชีที่เข้าสู่ระบบ (Google / รูปที่อัปโหลดในโปรไฟล์) — ไม่มีรูปจะแสดงอักษรตัวแรกของชื่อแทน"
            checked={design.showPhoto}
            onChange={(v) => set('showPhoto', v)}
          />
          <ToggleRow
            title="แสดงแบบ 3 มิติ"
            description="บัตร PVC มีความหนา หมุน/พลิกดูด้านหลังได้ — เครื่องที่ไม่รองรับจะเห็นแบบเรียบอัตโนมัติ และผู้ใช้สลับเป็นแบบเรียบเพื่อสแกนได้"
            checked={design.view3d}
            onChange={(v) => set('view3d', v)}
          />
          <ToggleRow
            title="สายคล้องคอ"
            description="ห่วงโลหะร้อยช่องบัตร + สายผ้าสีตามธีม (มุมมอง 3 มิติ)"
            checked={design.lanyard}
            onChange={(v) => set('lanyard', v)}
          />
          <Field label="ผิวเคลือบบัตร" hint="โฮโลแกรม = ตราและแถบบนหัวบัตรสะท้อนแสงรุ้งเมื่อเอียงบัตร" className="mt-3">
            <Segmented<CardFinish>
              value={design.finish}
              onChange={(v) => set('finish', v)}
              options={[
                { value: 'holo', label: 'โฮโลแกรม' },
                { value: 'gloss', label: 'มันเงา' },
                { value: 'matte', label: 'ด้าน' },
              ]}
            />
          </Field>
        </Group>

        <Group icon={<Type className="h-5 w-5" />} title="ข้อความบนบัตร">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="ชื่องาน (ตัวใหญ่)">
              <Input value={design.title} maxLength={40} onChange={(e) => set('title', e.target.value)} />
            </Field>
            <Field label="คำบรรยาย">
              <Input value={design.subtitle} maxLength={60} onChange={(e) => set('subtitle', e.target.value)} />
            </Field>
            <Field label="วัน–เวลา" hint="เช่น ส. 12 ธ.ค. 2569 · 08:00 น.">
              <Input value={design.dateText} maxLength={60} onChange={(e) => set('dateText', e.target.value)} />
            </Field>
            <Field label="สถานที่">
              <Input value={design.location} maxLength={80} onChange={(e) => set('location', e.target.value)} />
            </Field>
            <Field label="ข้อความท้ายบัตร" className="sm:col-span-2">
              <Input value={design.footerNote} maxLength={80} onChange={(e) => set('footerNote', e.target.value)} />
            </Field>
          </div>
        </Group>

        <Group icon={<BadgeCheck className="h-5 w-5" />} title="ข้อมูลผู้ถือบัตร">
          <Field label="แสดงชื่อเล่นตัวใหญ่จากคำถาม" hint="เลือกคำถามชื่อเล่นของฟอร์มนี้ (แต่ละฟอร์มตั้งแยกกันได้ ไม่ทับกัน)">
            <CustomSelect
              value={design.nicknameQuestionId ?? ''}
              onChange={(v) => set('nicknameQuestionId', v || null)}
              placeholder="ไม่แสดงชื่อเล่น"
              options={[
                { value: '', label: 'ไม่แสดงชื่อเล่น' },
                ...textQuestions.map((q) => ({ value: q.id, label: q.question, description: q.id })),
              ]}
            />
          </Field>
          <Field label="ชื่อบนบัตร" className="mt-3">
            <Segmented<NameStyle>
              value={design.nameStyle}
              onChange={(v) => set('nameStyle', v)}
              options={[
                { value: 'full', label: 'คำนำหน้า+ชื่อ-สกุล' },
                { value: 'noTitle', label: 'ชื่อ-สกุล' },
                { value: 'first', label: 'ชื่ออย่างเดียว' },
                { value: 'none', label: 'ไม่แสดง' },
              ]}
            />
          </Field>
          <Field
            label={`ช่องทางติดต่อบนบัตร (เลือกได้สูงสุด ${MAX_CARD_CONTACTS})`}
            hint="เลือกคำถามในฟอร์มนี้ที่ถาม IG / LINE / Facebook ฯลฯ — แสดงใต้ชื่อบนบัตร"
            className="mt-3"
          >
            {contactOptions.length ? (
              <div className="flex flex-wrap gap-1.5">
                {contactOptions.map((q) => {
                  const on = design.contactQuestionIds.includes(q.id);
                  return (
                    <button
                      key={q.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleContact(q.id)}
                      className={cn(
                        'max-w-full truncate rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
                        on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background hover:bg-muted'
                      )}
                    >
                      {q.question}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">ฟอร์มนี้ยังไม่มีคำถามแบบข้อความให้เลือก</p>
            )}
          </Field>
          <div className="mt-2 grid sm:grid-cols-3">
            <ToggleRow title="รหัสนักศึกษา" checked={design.showStudentId} onChange={(v) => set('showStudentId', v)} />
            <ToggleRow title="ป้ายบทบาท" checked={design.showRole} onChange={(v) => set('showRole', v)} />
            <ToggleRow title="สถานะพี่/น้องรหัส" checked={design.showPair} onChange={(v) => set('showPair', v)} />
          </div>
        </Group>

        <Group icon={<Users className="h-5 w-5" />} title="ดูบัตรของผู้สมัครแต่ละคน" description="เลือกชื่อเพื่อดูบัตรจริงของคนนั้นในตัวอย่างด้านขวา — อัปเดตตามดีไซน์ที่กำลังแก้ทันที">
          {people === null ? (
            <Button variant="outline" onClick={() => void loadPeople()} className="w-full">
              <Users className="h-4 w-4" /> โหลดรายชื่อผู้สมัคร
            </Button>
          ) : (
            <div className="space-y-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input value={peopleQ} onChange={(e) => setPeopleQ(e.target.value)} placeholder="ค้นหาชื่อ / รหัสนักศึกษา / อีเมล" className="pl-9" />
              </div>
              <ul className="max-h-72 space-y-1 overflow-y-auto pr-1">
                {filteredPeople.map((a) => {
                  const nm = `${a.title ?? ''}${a.firstName} ${a.lastName}`.trim();
                  const active = person?.id === a.id;
                  return (
                    <li key={a.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setPerson(a);
                          setPersonCard(null);
                        }}
                        className={cn(
                          'flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left text-sm transition-colors',
                          active ? 'border-primary bg-primary/10' : 'border-transparent hover:bg-muted/60'
                        )}
                      >
                        <IdCard className={cn('h-4 w-4 shrink-0', active ? 'text-primary' : 'text-muted-foreground')} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">{nm || '(ไม่ระบุชื่อ)'}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {a.studentId ?? a.email ?? ''}
                            {a.status === 'approved' ? ' · อนุมัติแล้ว' : a.status === 'submitted' ? ' · รออนุมัติ' : a.status === 'rejected' ? ' · ไม่ผ่าน' : a.status === 'cancelled' ? ' · ยกเลิก' : ''}
                            {!a.attending ? ' · ไม่เข้าร่วม' : ''}
                            {a.checkedInAt ? ' · เช็กอินแล้ว' : ''}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
                {filteredPeople.length === 0 && <li className="px-3 py-4 text-center text-xs text-muted-foreground">ไม่พบผู้สมัคร</li>}
              </ul>
              <p className="text-[11px] text-muted-foreground">
                ผู้สมัครทั้งหมด {people.length} คน{peopleQ ? '' : people.length > 60 ? ' — แสดง 60 คนแรก พิมพ์ค้นหาเพื่อหาคนอื่น' : ''}
              </p>
            </div>
          )}
        </Group>
      </div>

      <div className="space-y-3 lg:sticky lg:top-20">
        {person ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2">
            <p className="min-w-0 truncate text-xs font-semibold">
              บัตรของ <span className="text-primary">{`${person.title ?? ''}${person.firstName} ${person.lastName}`.trim()}</span>
            </p>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 shrink-0 px-2 text-xs"
              onClick={() => {
                setPerson(null);
                setPersonCard(null);
              }}
            >
              <X className="h-3.5 w-3.5" /> กลับไปตัวอย่าง
            </Button>
          </div>
        ) : (
          <p className="text-center text-xs font-semibold text-muted-foreground">
            {design.view3d ? 'ตัวอย่างสด — ลากเพื่อหมุน แตะเพื่อพลิกดูด้านหลัง' : 'ตัวอย่างสด — ลองเลื่อนเมาส์บนบัตร'}
          </p>
        )}
        {person && personCard && <CardPreviewNotes data={personCard} />}
        {person && !personCard ? (
          <Skeleton className="mx-auto aspect-[16/25] w-full max-w-[340px] rounded-[23px]" />
        ) : (
          <EventCard design={design} holder={person && personCard?.holder ? personCard.holder : sample} />
        )}
        <Button onClick={() => void save()} disabled={saving || !dirty} className="motion-trigger shine w-full">
          <Save className="mi mi-pop h-4 w-4" />
          {saving ? 'กำลังบันทึก…' : dirty ? 'บันทึกดีไซน์บัตร' : 'บันทึกแล้ว'}
        </Button>
      </div>
    </div>
  );
}
