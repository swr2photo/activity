'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { ClipboardList, Save, UserPlus } from 'lucide-react';
import { adminAuth } from '@/lib/firebaseAdminClient';
import { logAdminEvent } from '@/lib/adminFirebase';
import { cn } from '@/lib/utils';
import { enqueueSnackbar } from '@/lib/toast';
import { NAME_TITLE_OPTIONS } from '@/utils/validation';
import { STUDENT_ID_RE, parseRosterLines } from '@/lib/rosterParse';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export type RosterRowLite = {
  student_id: string;
  title: string | null;
  first_name: string;
  last_name: string;
  faculty?: string | null;
  department?: string | null;
  linked: boolean;
};

type Mode = { kind: 'add' } | { kind: 'edit'; row: RosterRowLite };

async function call(path: string, init: RequestInit) {
  const token = await adminAuth.currentUser?.getIdToken();
  const res = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((json as any).error || `HTTP ${res.status}`);
  return json as any;
}

const audit = (action: string, details: Record<string, unknown>) => {
  const u = adminAuth.currentUser;
  if (u) void logAdminEvent(action, details, { uid: u.uid, email: u.email || '' }).catch(() => {});
};

/** เพิ่มรายชื่อ (ทีละคน / วางหลายคน) และแก้ไขรายชื่อนักศึกษา */
export default function RosterEditDialog({
  mode,
  onClose,
  onSaved,
}: {
  mode: Mode | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const editing = mode?.kind === 'edit' ? mode.row : null;
  const [tab, setTab] = useState<'single' | 'paste'>('single');
  const [form, setForm] = useState({ studentId: '', title: '', firstName: '', lastName: '', department: 'วิทยาการคำนวณ' });
  const [paste, setPaste] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!mode) return;
    setTab('single');
    setPaste('');
    setForm(
      editing
        ? {
            studentId: editing.student_id,
            title: editing.title || '',
            firstName: editing.first_name,
            lastName: editing.last_name,
            department: editing.department || 'วิทยาการคำนวณ',
          }
        : { studentId: '', title: '', firstName: '', lastName: '', department: 'วิทยาการคำนวณ' }
    );
  }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const parsed = useMemo(() => parseRosterLines(paste), [paste]);
  const idOk = STUDENT_ID_RE.test(form.studentId.trim());

  const submitSingle = async () => {
    if (!idOk) return enqueueSnackbar('รหัสนักศึกษาต้องเป็นตัวเลข 8–12 หลัก', { variant: 'warning' });
    if (!form.firstName.trim()) return enqueueSnackbar('กรุณากรอกชื่อ', { variant: 'warning' });
    setSaving(true);
    try {
      const payload = {
        studentId: form.studentId.trim(),
        title: form.title || null,
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        department: form.department.trim() || null,
      };
      if (editing) {
        await call(`/api/admin/roster/${editing.student_id}`, { method: 'PATCH', body: JSON.stringify(payload) });
        audit('ROSTER_UPDATE', { studentId: editing.student_id, newStudentId: payload.studentId });
        enqueueSnackbar('บันทึกการแก้ไขแล้ว', { variant: 'success' });
      } else {
        const res = await call('/api/admin/roster', { method: 'POST', body: JSON.stringify({ rows: [payload] }) });
        if (res.added === 0) throw new Error(`มีรหัส ${payload.studentId} ในรายชื่ออยู่แล้ว`);
        audit('ROSTER_ADD', { count: 1, studentIds: [payload.studentId] });
        enqueueSnackbar(`เพิ่ม ${payload.firstName} ${payload.lastName} แล้ว`, { variant: 'success' });
      }
      onSaved();
      onClose();
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'บันทึกไม่สำเร็จ', { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const submitPaste = async () => {
    if (parsed.rows.length === 0) return enqueueSnackbar('ยังไม่มีรายชื่อที่ถูกต้อง', { variant: 'warning' });
    setSaving(true);
    try {
      const res = await call('/api/admin/roster', {
        method: 'POST',
        body: JSON.stringify({
          rows: parsed.rows.map((r) => ({ ...r, department: form.department.trim() || 'วิทยาการคำนวณ' })),
        }),
      });
      audit('ROSTER_ADD', { count: res.added, skippedExisting: res.skippedExisting?.length ?? 0 });
      const skipped = res.skippedExisting?.length ?? 0;
      enqueueSnackbar(`เพิ่มแล้ว ${res.added} คน`, {
        variant: res.added > 0 ? 'success' : 'warning',
        description: skipped ? `ข้าม ${skipped} คนที่มีรหัสอยู่แล้ว` : undefined,
      });
      onSaved();
      onClose();
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'เพิ่มรายชื่อไม่สำเร็จ', { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={!!mode} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-gradient text-white">
              {editing ? <Save className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
            </span>
            {editing ? 'แก้ไขรายชื่อ' : 'เพิ่มรายชื่อนักศึกษา'}
          </DialogTitle>
          <DialogDescription>
            {editing
              ? editing.linked
                ? 'นักศึกษาคนนี้เข้าระบบแล้ว — แก้ชื่อได้ แต่เปลี่ยนรหัสไม่ได้'
                : 'แก้ไขคำนำหน้า ชื่อ นามสกุล หรือรหัสนักศึกษา'
              : 'เพิ่มทีละคน หรือวางรายชื่อหลายคนจาก Excel ได้ในครั้งเดียว'}
          </DialogDescription>
        </DialogHeader>

        {!editing && (
          <div className="inline-flex w-full rounded-xl border border-border bg-muted/60 p-1">
            {(
              [
                { k: 'single', label: 'ทีละคน', icon: UserPlus },
                { k: 'paste', label: 'วางหลายคน', icon: ClipboardList },
              ] as const
            ).map((t) => (
              <button
                key={t.k}
                type="button"
                onClick={() => setTab(t.k)}
                className={cn(
                  'flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-sm font-semibold transition-colors',
                  tab === t.k ? 'bg-background text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <t.icon className="h-4 w-4" />
                {t.label}
              </button>
            ))}
          </div>
        )}

        {editing || tab === 'single' ? (
          <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
            <div className="space-y-1.5 sm:col-span-2">
              <Label>รหัสนักศึกษา *</Label>
              <Input
                value={form.studentId}
                inputMode="numeric"
                maxLength={12}
                disabled={Boolean(editing?.linked)}
                onChange={(e) => setForm((f) => ({ ...f, studentId: e.target.value.replace(/\D/g, '') }))}
                placeholder="เช่น 6910210999"
                className={cn(form.studentId && !idOk && 'border-rose-500')}
              />
            </div>
            <div className="space-y-1.5">
              <Label>คำนำหน้า</Label>
              <select
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
              >
                <option value="">—</option>
                {NAME_TITLE_OPTIONS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>ชื่อ *</Label>
              <Input value={form.firstName} maxLength={100} onChange={(e) => setForm((f) => ({ ...f, firstName: e.target.value }))} />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>นามสกุล</Label>
              <Input value={form.lastName} maxLength={100} onChange={(e) => setForm((f) => ({ ...f, lastName: e.target.value }))} />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>สาขาวิชา</Label>
              <Input
                value={form.department}
                maxLength={120}
                placeholder="เช่น วิทยาการคำนวณ"
                onChange={(e) => setForm((f) => ({ ...f, department: e.target.value }))}
              />
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <Textarea
              rows={8}
              value={paste}
              onChange={(e) => setPaste(e.target.value)}
              placeholder={'วางบรรทัดละ 1 คน เช่น\n6910210999 นายสมชาย ใจดี\n6910210998 น.ส. สมหญิง รักเรียน\n(คัดลอกคอลัมน์รหัสและชื่อจาก Excel มาวางได้เลย)'}
              className="font-mono text-xs"
            />
            {paste.trim() && (
              <div className="rounded-xl border border-border bg-muted/40 p-3 text-xs">
                <p className="font-semibold">
                  พร้อมเพิ่ม <span className="text-emerald-600">{parsed.rows.length}</span> คน
                  {parsed.errors.length > 0 && (
                    <>
                      {' '}· มีปัญหา <span className="text-rose-600">{parsed.errors.length}</span> บรรทัด
                    </>
                  )}
                </p>
                {parsed.rows.slice(0, 3).map((r) => (
                  <p key={r.studentId} className="mt-1 text-muted-foreground">
                    {r.studentId} · {r.title ?? ''}
                    {r.firstName} {r.lastName}
                  </p>
                ))}
                {parsed.rows.length > 3 && <p className="mt-1 text-muted-foreground">… และอีก {parsed.rows.length - 3} คน</p>}
                {parsed.errors.slice(0, 4).map((er) => (
                  <p key={er.line} className="mt-1 text-rose-600">
                    บรรทัด {er.line}: {er.reason}
                  </p>
                ))}
              </div>
            )}
            <p className="text-[11px] text-muted-foreground">รหัสที่มีอยู่แล้วจะถูกข้าม ไม่ทับข้อมูลเดิม — แก้ไขรายคนได้จากปุ่มดินสอในรายการ</p>
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>
            ยกเลิก
          </Button>
          <Button
            onClick={() => void (editing || tab === 'single' ? submitSingle() : submitPaste())}
            disabled={saving}
            className="motion-trigger"
          >
            <Save className="mi mi-pop h-4 w-4" />
            {saving ? 'กำลังบันทึก…' : editing ? 'บันทึก' : tab === 'paste' ? `เพิ่ม ${parsed.rows.length} คน` : 'เพิ่ม'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
