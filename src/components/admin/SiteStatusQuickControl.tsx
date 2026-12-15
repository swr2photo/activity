'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  Power,
  PowerOff,
  Settings,
  Wrench,
  X,
} from 'lucide-react';
import type { AdminProfile } from '@/types/admin';
import { can } from '@/types/admin';
import {
  logAdminEvent,
  subscribeSystemSettings,
  updateSystemSettings,
} from '@/lib/adminFirebase';
import { adminAuth } from '@/lib/firebaseAdminClient';
import {
  DEFAULT_ACTIVITIES_MAINTENANCE_MESSAGE,
  DEFAULT_ACTIVITIES_MAINTENANCE_TITLE,
  DEFAULT_SITE_CLOSED_MESSAGE,
  DEFAULT_SITE_CLOSED_TITLE,
  DEFAULT_SITE_MAINTENANCE,
  type SiteMaintenanceSettings,
} from '@/lib/siteMaintenance';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

type Props = {
  currentAdmin: AdminProfile;
  onOpenFullSettings?: () => void;
};

const QUICK_DURATIONS = [
  { label: '+30 นาที', minutes: 30 },
  { label: '+1 ชม.', minutes: 60 },
  { label: '+2 ชม.', minutes: 120 },
];

function toDatetimeLocalValue(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromDatetimeLocalValue(val: string): string | null {
  const trimmed = val.trim();
  if (!trimmed) return null;
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

export default function SiteStatusQuickControl({ currentAdmin, onOpenFullSettings }: Props) {
  const canManage = can(currentAdmin, 'system_settings');
  const [live, setLive] = useState<SiteMaintenanceSettings>(DEFAULT_SITE_MAINTENANCE);
  const [loaded, setLoaded] = useState(false);

  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<SiteMaintenanceSettings>(DEFAULT_SITE_MAINTENANCE);
  const [confirmShutdown, setConfirmShutdown] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    const unsub = subscribeSystemSettings((s) => {
      const m = s.siteMaintenance ?? DEFAULT_SITE_MAINTENANCE;
      setLive(m);
      setLoaded(true);
    });
    return () => unsub();
  }, []);

  const openModal = () => {
    setDraft(live);
    setConfirmShutdown(false);
    setFeedback(null);
    setOpen(true);
  };

  const persist = async (next: SiteMaintenanceSettings, okText: string) => {
    try {
      setSaving(true);
      setFeedback(null);
      const updated = await updateSystemSettings({
        siteMaintenance: next,
        maintenanceEnabled: next.siteClosed.enabled,
        maintenanceMessage: next.siteClosed.message,
      });
      const latest = updated.siteMaintenance ?? next;
      setLive(latest);
      setDraft(latest);
      setConfirmShutdown(false);

      // รีเฟรชแคชหน้าแรก/หน้ากิจกรรมทันที
      try {
        const token = await adminAuth.currentUser?.getIdToken();
        if (token) {
          await fetch('/api/admin/hero-cover/revalidate', {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
          });
        }
      } catch {
        // best-effort
      }

      await logAdminEvent(
        'SITE_MAINTENANCE_UPDATED',
        {
          siteClosed: {
            enabled: latest.siteClosed.enabled,
            title: latest.siteClosed.title,
            resumeAt: latest.siteClosed.resumeAt,
          },
          activitiesMaintenance: {
            enabled: latest.activitiesMaintenance.enabled,
            title: latest.activitiesMaintenance.title,
            blockRegistration: latest.activitiesMaintenance.blockRegistration,
            resumeAt: latest.activitiesMaintenance.resumeAt,
          },
        },
        { uid: currentAdmin.uid, email: currentAdmin.email }
      );
      setFeedback({ type: 'ok', text: okText });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'บันทึกสถานะไม่สำเร็จ กรุณาลองใหม่',
      });
    } finally {
      setSaving(false);
    }
  };

  if (!loaded) return null;

  const siteClosed = live.siteClosed.enabled;
  const actMaint = live.activitiesMaintenance.enabled;

  // แอดมินที่ไม่มีสิทธิ์ตั้งค่าระบบ: แสดงเฉพาะป้ายแจ้งเตือนเมื่อกำลังปิดเว็บ/ปิดหน้ากิจกรรม
  if (!canManage) {
    if (!siteClosed && !actMaint) return null;
    return (
      <span
        className={cn(
          'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold',
          siteClosed
            ? 'border-rose-500/40 bg-rose-500/12 text-rose-700 dark:text-rose-300'
            : 'border-amber-500/40 bg-amber-500/12 text-amber-800 dark:text-amber-300'
        )}
      >
        <span className={cn('h-2 w-2 animate-pulse rounded-full', siteClosed ? 'bg-rose-500' : 'bg-amber-500')} />
        <span className="hidden sm:inline">{siteClosed ? 'ปิดเว็บชั่วคราวอยู่' : 'ปิดปรับปรุงหน้ากิจกรรม'}</span>
      </span>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={openModal}
        title="ควบคุมการปิดเว็บไซต์ชั่วคราว และโหมดปิดปรับปรุงหน้ากิจกรรม"
        className={cn(
          'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 text-xs font-bold transition-colors sm:px-3',
          siteClosed
            ? 'border-rose-500/50 bg-rose-500/15 text-rose-700 hover:bg-rose-500/22 dark:text-rose-300'
            : actMaint
              ? 'border-amber-500/50 bg-amber-500/15 text-amber-800 hover:bg-amber-500/22 dark:text-amber-300'
              : 'border-border bg-background/70 text-foreground hover:border-rose-500/40 hover:bg-rose-500/5'
        )}
      >
        <span
          className={cn(
            'h-2 w-2 shrink-0 rounded-full',
            siteClosed
              ? 'animate-pulse bg-rose-500'
              : actMaint
                ? 'animate-pulse bg-amber-500'
                : 'bg-emerald-500'
          )}
        />
        {siteClosed ? (
          <>
            <PowerOff className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">ปิดเว็บชั่วคราว</span>
          </>
        ) : actMaint ? (
          <>
            <Wrench className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">ปิดปรับปรุงกิจกรรม</span>
          </>
        ) : (
          <>
            <Power className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span className="hidden lg:inline">สถานะเว็บ: เปิดปกติ</span>
            <span className="hidden sm:inline lg:hidden">เว็บปกติ</span>
          </>
        )}
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Power className="h-5 w-5 text-primary" />
              ควบคุมสถานะเว็บไซต์ & หน้ากิจกรรม
            </DialogTitle>
            <DialogDescription>
              สั่งปิดเว็บไซต์ชั่วคราวหรือปิดปรับปรุงเฉพาะหน้ากิจกรรมได้ทันที หน้า{' '}
              <code className="rounded bg-muted px-1">/admin</code> ยังเปิดให้แอดมินใช้งานได้เสมอ
            </DialogDescription>
          </DialogHeader>

          {feedback && (
            <div
              className={cn(
                'rounded-xl border px-3.5 py-2.5 text-xs font-semibold',
                feedback.type === 'ok'
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300'
              )}
            >
              {feedback.text}
            </div>
          )}

          {/* ── 1) ปุ่มปิดเว็บไซต์ชั่วคราวทั้งเว็บ ── */}
          <div
            className={cn(
              'space-y-3.5 rounded-2xl border p-4',
              live.siteClosed.enabled
                ? 'border-rose-500/45 bg-rose-500/8'
                : 'border-border bg-muted/25'
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-foreground">ปิดเว็บไซต์ชั่วคราว (ทั้งเว็บ)</p>
                <p className="text-xs text-muted-foreground">
                  {live.siteClosed.enabled
                    ? 'กำลังปิดทุกหน้าสาธารณะ (แสดงหน้า HTTP 503)'
                    : 'เว็บเปิดให้เข้าใช้งานตามปกติ'}
                </p>
              </div>
              <Button asChild size="sm" variant="ghost" className="h-7 gap-1 px-2 text-xs">
                <a href="/maintenance?preview=site" target="_blank" rel="noopener noreferrer">
                  ตัวอย่าง
                  <ExternalLink className="h-3 w-3" />
                </a>
              </Button>
            </div>

            <div className="space-y-2">
              <Label htmlFor="quick-site-msg" className="text-xs font-semibold">
                ข้อความแจ้งผู้ใช้เมื่อปิดเว็บ
              </Label>
              <Textarea
                id="quick-site-msg"
                rows={2}
                value={draft.siteClosed.message}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    siteClosed: { ...d.siteClosed, message: e.target.value },
                  }))
                }
                placeholder={DEFAULT_SITE_CLOSED_MESSAGE}
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="quick-site-resume" className="text-xs font-semibold">
                  เวลาที่คาดว่าจะเปิดกลับ (ไม่บังคับ)
                </Label>
                {draft.siteClosed.resumeAt && (
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((d) => ({ ...d, siteClosed: { ...d.siteClosed, resumeAt: null } }))
                    }
                    className="inline-flex cursor-pointer items-center gap-0.5 text-[11px] text-muted-foreground hover:text-destructive"
                  >
                    <X className="h-3 w-3" />
                    ล้าง
                  </button>
                )}
              </div>
              <Input
                id="quick-site-resume"
                type="datetime-local"
                value={toDatetimeLocalValue(draft.siteClosed.resumeAt)}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    siteClosed: { ...d.siteClosed, resumeAt: fromDatetimeLocalValue(e.target.value) },
                  }))
                }
                className="h-9 text-xs"
              />
              <div className="flex flex-wrap gap-1.5">
                {QUICK_DURATIONS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() =>
                      setDraft((d) => ({
                        ...d,
                        siteClosed: {
                          ...d.siteClosed,
                          resumeAt: new Date(Date.now() + p.minutes * 60_000).toISOString(),
                        },
                      }))
                    }
                    className="cursor-pointer rounded-full border border-border bg-background px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground hover:border-primary/40 hover:text-primary"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {!live.siteClosed.enabled && confirmShutdown ? (
              <div className="space-y-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3">
                <p className="flex items-start gap-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  ยืนยันปิดเว็บไซต์ชั่วคราวทันที? ผู้ใช้ทั่วไปจะไม่สามารถเข้าหน้าสาธารณะทุกหน้าได้จนกว่าคุณจะกดเปิดกลับ
                </p>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={saving}
                    onClick={() => setConfirmShutdown(false)}
                    className="flex-1 text-xs"
                  >
                    ยกเลิก
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={saving}
                    onClick={() =>
                      void persist(
                        {
                          ...draft,
                          siteClosed: {
                            ...draft.siteClosed,
                            enabled: true,
                            title: draft.siteClosed.title.trim() || DEFAULT_SITE_CLOSED_TITLE,
                            message: draft.siteClosed.message.trim() || DEFAULT_SITE_CLOSED_MESSAGE,
                          },
                        },
                        'ปิดเว็บไซต์ชั่วคราวเรียบร้อยแล้ว'
                      )
                    }
                    className="flex-1 gap-1.5 text-xs font-bold"
                  >
                    <PowerOff className="h-3.5 w-3.5" />
                    {saving ? 'กำลังบันทึก...' : 'ยืนยันปิดเว็บทันที'}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {live.siteClosed.enabled ? (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      disabled={saving}
                      onClick={() =>
                        void persist(
                          {
                            ...draft,
                            siteClosed: { ...draft.siteClosed, enabled: false },
                          },
                          'เปิดเว็บไซต์กลับมาให้บริการตามปกติแล้ว'
                        )
                      }
                      className="flex-1 gap-1.5 bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700"
                    >
                      <Power className="h-4 w-4" />
                      {saving ? 'กำลังเปิดเว็บ...' : 'เปิดเว็บไซต์กลับมาใช้งาน'}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={saving}
                      onClick={() =>
                        void persist(
                          {
                            ...draft,
                            siteClosed: {
                              ...draft.siteClosed,
                              enabled: true,
                              title: draft.siteClosed.title.trim() || DEFAULT_SITE_CLOSED_TITLE,
                              message: draft.siteClosed.message.trim() || DEFAULT_SITE_CLOSED_MESSAGE,
                            },
                          },
                          'อัปเดตข้อความ/เวลาหน้าปิดเว็บไซต์แล้ว'
                        )
                      }
                      className="text-xs"
                    >
                      อัปเดตข้อความ
                    </Button>
                  </>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={saving}
                    onClick={() => setConfirmShutdown(true)}
                    className="w-full gap-1.5 text-xs font-bold"
                  >
                    <PowerOff className="h-4 w-4" />
                    ปิดเว็บไซต์ชั่วคราว
                  </Button>
                )}
              </div>
            )}
          </div>

          {/* ── 2) ปิดปรับปรุงเฉพาะหน้ากิจกรรม ── */}
          <div
            className={cn(
              'space-y-3 rounded-2xl border p-4',
              live.activitiesMaintenance.enabled
                ? 'border-amber-500/45 bg-amber-500/8'
                : 'border-border bg-muted/25'
            )}
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-foreground">ปิดปรับปรุงเฉพาะหน้ากิจกรรม</p>
                <p className="text-xs text-muted-foreground">
                  ปิด <code className="rounded bg-muted px-1">/</code>,{' '}
                  <code className="rounded bg-muted px-1">/activities</code>
                  {draft.activitiesMaintenance.blockRegistration && (
                    <>
                      {' '}และ <code className="rounded bg-muted px-1">/register</code>
                    </>
                  )}{' '}
                  โดย <code className="rounded bg-muted px-1">/signup</code> ยังเปิดปกติ
                </p>
              </div>
              <Switch
                checked={draft.activitiesMaintenance.enabled}
                disabled={saving}
                onCheckedChange={(checked) =>
                  setDraft((d) => ({
                    ...d,
                    activitiesMaintenance: { ...d.activitiesMaintenance, enabled: checked },
                  }))
                }
                className={draft.activitiesMaintenance.enabled ? 'data-[state=checked]:bg-amber-500' : ''}
              />
            </div>

            <div className="space-y-2">
              <Textarea
                rows={2}
                value={draft.activitiesMaintenance.message}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    activitiesMaintenance: { ...d.activitiesMaintenance, message: e.target.value },
                  }))
                }
                placeholder={DEFAULT_ACTIVITIES_MAINTENANCE_MESSAGE}
                className="text-xs"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={draft.activitiesMaintenance.blockRegistration}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        activitiesMaintenance: {
                          ...d.activitiesMaintenance,
                          blockRegistration: e.target.checked,
                        },
                      }))
                    }
                    className="h-3.5 w-3.5 accent-amber-600"
                  />
                  ปิดหน้าลงทะเบียน (/register) ด้วย
                </label>

                <Button
                  type="button"
                  size="sm"
                  variant={draft.activitiesMaintenance.enabled ? 'default' : 'outline'}
                  disabled={saving}
                  onClick={() =>
                    void persist(
                      {
                        ...draft,
                        activitiesMaintenance: {
                          ...draft.activitiesMaintenance,
                          title:
                            draft.activitiesMaintenance.title.trim() ||
                            DEFAULT_ACTIVITIES_MAINTENANCE_TITLE,
                          message:
                            draft.activitiesMaintenance.message.trim() ||
                            DEFAULT_ACTIVITIES_MAINTENANCE_MESSAGE,
                        },
                      },
                      draft.activitiesMaintenance.enabled
                        ? 'บันทึกและเปิดโหมดปิดปรับปรุงหน้ากิจกรรมแล้ว'
                        : 'บันทึกแล้ว — หน้ากิจกรรมเปิดใช้งานตามปกติ'
                    )
                  }
                  className={cn(
                    'h-8 gap-1.5 text-xs font-bold',
                    draft.activitiesMaintenance.enabled && 'bg-amber-600 text-white hover:bg-amber-700'
                  )}
                >
                  <Wrench className="h-3.5 w-3.5" />
                  {saving ? 'กำลังบันทึก...' : 'บันทึกโหมดหน้ากิจกรรม'}
                </Button>
              </div>
            </div>
          </div>

          <DialogFooter className="flex-row items-center justify-between gap-2 sm:justify-between">
            {onOpenFullSettings ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setOpen(false);
                  onOpenFullSettings();
                }}
                className="gap-1.5 text-xs text-muted-foreground hover:text-foreground"
              >
                <Settings className="h-3.5 w-3.5" />
                ตั้งค่าละเอียด (IP ข้อยกเว้น / หัวข้อ)
              </Button>
            ) : (
              <span />
            )}
            <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>
              ปิดหน้าต่าง
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
