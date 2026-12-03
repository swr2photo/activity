'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Atom, BadgeCheck, FlaskConical, Heart, IdCard, Palette, Save, ScanLine, Star, Type } from 'lucide-react';
import { cn } from '@/lib/utils';
import { enqueueSnackbar } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import EventCard from '@/components/event/EventCard';
import { CARD_THEMES, DEFAULT_CARD_DESIGN, type CardDesign, type CardHolder, type CardTheme } from '@/lib/eventCardDesign';
import { CustomSelect } from '@/components/ui/custom-select';
import { api, Field, Group, Segmented, ToggleRow, type AdminForm } from './shared';

type CardResp = { enabled: boolean; design: CardDesign; updatedAt: string | null; stats: { holders: number; checked_in: number } };

/** ออกแบบบัตรเข้างาน (ใช้ร่วมกันทุกฟอร์มในงานเดียวกัน) พร้อมตัวอย่างสด */
export default function EventCardDesigner({ eventKey, form }: { eventKey: string; form: AdminForm }) {
  const [saved, setSaved] = useState<CardResp | null>(null);
  const [design, setDesign] = useState<CardDesign>(DEFAULT_CARD_DESIGN);
  const [enabled, setEnabled] = useState(false);
  const [saving, setSaving] = useState(false);
  const base = `/api/admin/events/${encodeURIComponent(eventKey)}/card`;

  const load = useCallback(async () => {
    try {
      const r = await api<CardResp>(base);
      setSaved(r);
      setDesign(r.design);
      setEnabled(r.enabled);
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'โหลดดีไซน์บัตรไม่สำเร็จ', { variant: 'error' });
    }
  }, [base]);
  useEffect(() => {
    void load();
  }, [load]);

  const set = <K extends keyof CardDesign>(k: K, v: CardDesign[K]) => setDesign((d) => ({ ...d, [k]: v }));
  const dirty = saved ? JSON.stringify(saved.design) !== JSON.stringify(design) || saved.enabled !== enabled : false;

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

  const textQuestions = form.form.questions.filter((q) => q.type === 'text');
  const sample: CardHolder = useMemo(
    () => ({
      name: 'นางสาวตัวอย่าง ใจดีมาก',
      nickname: design.nicknameQuestionId ? 'มิวมิว' : null,
      studentId: form.role === 'senior' ? '6810210123' : '6910210123',
      role: form.role,
      pairLabel: design.showPair ? (form.role === 'senior' ? 'พี่รหัสของน้อง 3 คน' : 'มีพี่รหัสแล้ว — ตามหาให้เจอ!') : null,
      verifyUrl: `${typeof window !== 'undefined' ? window.location.origin : ''}/card/sample`,
      serial: `${form.slug.slice(0, 6).toUpperCase()}-00123`,
    }),
    [design.nicknameQuestionId, design.showPair, form.role, form.slug]
  );

  if (!saved) return <Skeleton className="h-[32rem] rounded-2xl" />;
  const pct = saved.stats.holders ? Math.round((saved.stats.checked_in / saved.stats.holders) * 100) : 0;

  return (
    <div className="animate-section grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-4">
        <Group icon={<IdCard className="h-5 w-5" />} title="บัตรเข้างาน" description={`ใช้กับทุกฟอร์มในงาน “${eventKey}”`}>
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
          <Field label="แสดงชื่อเล่นตัวใหญ่จากคำถาม" hint="ฟอร์มน้องและพี่ควรใช้คำถามรหัสเดียวกัน (ชุดเริ่มต้นใช้ “nickname”)">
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
          <div className="mt-2 grid sm:grid-cols-3">
            <ToggleRow title="รหัสนักศึกษา" checked={design.showStudentId} onChange={(v) => set('showStudentId', v)} />
            <ToggleRow title="ป้ายบทบาท" checked={design.showRole} onChange={(v) => set('showRole', v)} />
            <ToggleRow title="สถานะพี่/น้องรหัส" checked={design.showPair} onChange={(v) => set('showPair', v)} />
          </div>
        </Group>
      </div>

      <div className="space-y-3 lg:sticky lg:top-20">
        <p className="text-center text-xs font-semibold text-muted-foreground">ตัวอย่างสด — ลองเลื่อนเมาส์บนบัตร</p>
        <EventCard design={design} holder={sample} />
        <Button onClick={() => void save()} disabled={saving || !dirty} className="motion-trigger shine w-full">
          <Save className="mi mi-pop h-4 w-4" />
          {saving ? 'กำลังบันทึก…' : dirty ? 'บันทึกดีไซน์บัตร' : 'บันทึกแล้ว'}
        </Button>
      </div>
    </div>
  );
}
