'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Save, ScanLine } from 'lucide-react';
import { enqueueSnackbar } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { CustomSelect } from '@/components/ui/custom-select';
import { DEFAULT_BUDDY_SCAN, type BuddyScanSettings as Settings } from '@/lib/buddyScanCore';
import { api, Field, Group, ToggleRow } from './shared';

type Stats = { pairs: number; found: number; wrongToday: number; wrongPeopleToday: number };

/** ตั้งค่า "น้องสแกนบัตรพี่เพื่อยืนยันว่าเจอกัน" ของงานนี้ + สถิติเจอกันแล้วกี่คู่ */
export default function BuddyScanSettings({ eventKey, seniorLabel, juniorLabel }: { eventKey: string; seniorLabel: string; juniorLabel: string }) {
  const base = `/api/admin/events/${encodeURIComponent(eventKey)}/buddy-scan`;
  const [saved, setSaved] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<Settings>(DEFAULT_BUDDY_SCAN);
  const [stats, setStats] = useState<Stats | null>(null);
  const [saving, setSaving] = useState(false);

  const apply = useCallback((r: { settings: Settings; stats: Stats }) => {
    setSaved(r.settings);
    setDraft(r.settings);
    setStats(r.stats);
  }, []);
  useEffect(() => {
    let alive = true;
    api<{ settings: Settings; stats: Stats }>(base)
      .then((r) => alive && apply(r))
      .catch((e) => enqueueSnackbar(e instanceof Error ? e.message : 'โหลดค่าตั้งการสแกนไม่สำเร็จ', { variant: 'error' }));
    return () => {
      alive = false;
    };
  }, [base, apply]);

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const dirty = saved ? JSON.stringify(saved) !== JSON.stringify(draft) : false;

  const save = async () => {
    setSaving(true);
    try {
      const r = await api<{ settings: Settings; stats: Stats }>(base, { method: 'PUT', body: JSON.stringify({ settings: draft }) });
      apply(r);
      enqueueSnackbar(r.settings.enabled ? `เปิดให้${juniorLabel}สแกนบัตร${seniorLabel}แล้ว` : 'บันทึกแล้ว (ปิดการสแกนอยู่)', { variant: 'success' });
    } catch (e) {
      enqueueSnackbar(e instanceof Error ? e.message : 'บันทึกไม่สำเร็จ', { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  if (!saved) return <Skeleton className="h-56 rounded-2xl" />;
  const pct = stats?.pairs ? Math.round((stats.found / stats.pairs) * 100) : 0;

  return (
    <Group
      icon={<ScanLine className="h-5 w-5" />}
      title={`สแกนบัตรตามหา${seniorLabel}`}
      description={`วันงาน ${juniorLabel}ที่หาเจอสแกน QR บนบัตรเข้างานของ${seniorLabel} → ระบบตรวจคู่ให้อัตโนมัติ (ต้องเปิดบัตรเข้างานของฟอร์ม${seniorLabel}ไว้)`}
    >
      <ToggleRow
        title={`เปิดให้${juniorLabel}สแกนบัตร${seniorLabel}`}
        description={`ปุ่ม “สแกนบัตรพี่” จะขึ้นในการ์ดคำใบ้ของ${juniorLabel}`}
        checked={draft.enabled}
        onChange={(v) => set('enabled', v)}
      />
      <ToggleRow
        title="สแกนถูก → เฉลยชื่อทันที"
        description="ไม่ต้องรอเวลาเฉลยที่ตั้งไว้ (เฉพาะคู่ที่สแกนถูก)"
        checked={draft.revealOnScan}
        onChange={(v) => set('revealOnScan', v)}
      />
      <ToggleRow
        title="สแกนถูก → เช็กอินเข้างานทั้งคู่"
        description="บันทึกเวลาเช็กอินของทั้งน้องและพี่ + ซิงก์ชีตรวม/กิจกรรมที่เชื่อมไว้"
        checked={draft.checkInOnScan}
        onChange={(v) => set('checkInOnScan', v)}
      />
      <ToggleRow
        title="สแกนได้เฉพาะช่วงวันงาน"
        description="3 ชม. ก่อนเริ่มงาน ถึง 6 ชม. หลังจบ (ตามวันเวลาจัดงานของฟอร์มน้อง)"
        checked={draft.onlyDuringEvent}
        onChange={(v) => set('onlyDuringEvent', v)}
      />
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label="กันไล่สแกนบัตรทุกคน: สแกนผิดได้" hint="ผิดครบ → พักการสแกนชั่วคราว">
          <CustomSelect
            value={String(draft.maxWrongScans)}
            onChange={(v) => set('maxWrongScans', Number(v))}
            options={[
              { value: '2', label: '2 ครั้ง (เข้มงวด)' },
              { value: '3', label: '3 ครั้ง (แนะนำ)' },
              { value: '5', label: '5 ครั้ง' },
              { value: '10', label: '10 ครั้ง' },
              { value: '0', label: 'ไม่จำกัด' },
            ]}
          />
        </Field>
        <Field label="พักการสแกน">
          <CustomSelect
            value={String(draft.lockMinutes)}
            onChange={(v) => set('lockMinutes', Number(v))}
            options={[5, 10, 15, 30, 60].map((m) => ({ value: String(m), label: `${m} นาที` }))}
          />
        </Field>
      </div>

      {stats && stats.pairs > 0 && (
        <div className="mt-4 rounded-xl bg-muted/50 p-3">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span>เจอกันแล้ว</span>
            <span className="tabular-nums">
              {stats.found} / {stats.pairs} คู่ ({pct}%)
            </span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-background">
            <div className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-cyan-500 transition-[width] duration-700" style={{ width: `${pct}%` }} />
          </div>
          {stats.wrongToday > 0 && (
            <p className="mt-2 text-[11px] text-muted-foreground">
              24 ชม. ล่าสุด: สแกนผิด {stats.wrongToday} ครั้ง จาก {stats.wrongPeopleToday} คน
            </p>
          )}
        </div>
      )}

      <div className="mt-4">
        <Button onClick={() => void save()} disabled={saving || !dirty} className="motion-trigger">
          <Save className="mi mi-pop h-4 w-4" />
          {saving ? 'กำลังบันทึก…' : dirty ? 'บันทึกค่าตั้งการสแกน' : 'บันทึกแล้ว'}
        </Button>
      </div>
    </Group>
  );
}
