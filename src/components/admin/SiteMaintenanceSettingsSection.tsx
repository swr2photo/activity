'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Plus,
  Power,
  PowerOff,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import {
  DEFAULT_ACTIVITIES_MAINTENANCE_MESSAGE,
  DEFAULT_ACTIVITIES_MAINTENANCE_TITLE,
  DEFAULT_SITE_CLOSED_MESSAGE,
  DEFAULT_SITE_CLOSED_TITLE,
  DEFAULT_SITE_MAINTENANCE,
  type ActivitiesMaintenanceConfig,
  type SiteClosedConfig,
  type SiteMaintenanceSettings,
} from '@/lib/siteMaintenance';
import { parseIpEntryList, partitionIpEntries } from '@/lib/psuNetworkAccess';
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
  value: SiteMaintenanceSettings;
  clientIp?: string;
  onChange: (next: SiteMaintenanceSettings) => void;
  /** หากส่งมา ปุ่มปิด/เปิดเว็บชั่วคราวจะสามารถบันทึกและมีผลทันทีหลังยืนยัน */
  onQuickSave?: (next: SiteMaintenanceSettings, summary: string) => Promise<void>;
  saving?: boolean;
};

/** แปลง ISO string เป็นค่าสำหรับ <input type="datetime-local"> ตามเวลาท้องถิ่นของผู้ใช้ */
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

function addMinutesIso(minutes: number): string {
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

const RESUME_PRESETS = [
  { label: '+30 นาที', minutes: 30 },
  { label: '+1 ชม.', minutes: 60 },
  { label: '+2 ชม.', minutes: 120 },
  { label: '+6 ชม.', minutes: 360 },
];

export default function SiteMaintenanceSettingsSection({
  value,
  clientIp,
  onChange,
  onQuickSave,
  saving = false,
}: Props) {
  const cfg = value ?? DEFAULT_SITE_MAINTENANCE;
  const [ipDraft, setIpDraft] = useState<string | null>(null);
  const [confirmSiteCloseOpen, setConfirmSiteCloseOpen] = useState(false);
  const [quickBusy, setQuickBusy] = useState(false);

  const ipText = ipDraft ?? cfg.siteClosed.allowIps.join('\n');
  const ipParsed = useMemo(() => partitionIpEntries(parseIpEntryList(ipText)), [ipText]);

  const liveSettings: SiteMaintenanceSettings = useMemo(
    () => ({
      siteClosed: {
        ...cfg.siteClosed,
        allowIps: ipParsed.valid,
      },
      activitiesMaintenance: {
        ...cfg.activitiesMaintenance,
      },
    }),
    [cfg, ipParsed.valid]
  );

  const updateSite = (patch: Partial<SiteClosedConfig>) => {
    onChange({
      ...liveSettings,
      siteClosed: { ...liveSettings.siteClosed, ...patch },
    });
  };

  const updateActivities = (patch: Partial<ActivitiesMaintenanceConfig>) => {
    onChange({
      ...liveSettings,
      activitiesMaintenance: { ...liveSettings.activitiesMaintenance, ...patch },
    });
  };

  const syncIps = (raw: string) => {
    setIpDraft(raw);
    const { valid } = partitionIpEntries(parseIpEntryList(raw));
    onChange({
      ...liveSettings,
      siteClosed: { ...liveSettings.siteClosed, allowIps: valid },
    });
  };

  const addMyIp = () => {
    if (!clientIp) return;
    const nextList = Array.from(new Set([...ipParsed.valid, clientIp]));
    setIpDraft(nextList.join('\n'));
    onChange({
      ...liveSettings,
      siteClosed: { ...liveSettings.siteClosed, allowIps: nextList },
    });
  };

  const runQuickToggle = async (next: SiteMaintenanceSettings, summary: string) => {
    onChange(next);
    if (!onQuickSave) return;
    try {
      setQuickBusy(true);
      await onQuickSave(next, summary);
    } finally {
      setQuickBusy(false);
    }
  };

  const handleSitePowerClick = async () => {
    if (liveSettings.siteClosed.enabled) {
      // เปิดเว็บกลับทันที
      const next: SiteMaintenanceSettings = {
        ...liveSettings,
        siteClosed: { ...liveSettings.siteClosed, enabled: false },
      };
      await runQuickToggle(next, 'เปิดเว็บไซต์กลับมาให้บริการตามปกติแล้ว');
      return;
    }
    // ปิดเว็บชั่วคราว -> ขอการยืนยันก่อนเสมอ
    setConfirmSiteCloseOpen(true);
  };

  const confirmSiteShutdown = async () => {
    const next: SiteMaintenanceSettings = {
      ...liveSettings,
      siteClosed: {
        ...liveSettings.siteClosed,
        enabled: true,
        title: liveSettings.siteClosed.title.trim() || DEFAULT_SITE_CLOSED_TITLE,
        message: liveSettings.siteClosed.message.trim() || DEFAULT_SITE_CLOSED_MESSAGE,
      },
    };
    setConfirmSiteCloseOpen(false);
    await runQuickToggle(next, 'ปิดเว็บไซต์ชั่วคราวเรียบร้อยแล้ว (หน้า /admin ยังเข้าได้ตามปกติ)');
  };

  const handleActivitiesQuickToggle = async (enabled: boolean) => {
    const next: SiteMaintenanceSettings = {
      ...liveSettings,
      activitiesMaintenance: {
        ...liveSettings.activitiesMaintenance,
        enabled,
        title: liveSettings.activitiesMaintenance.title.trim() || DEFAULT_ACTIVITIES_MAINTENANCE_TITLE,
        message: liveSettings.activitiesMaintenance.message.trim() || DEFAULT_ACTIVITIES_MAINTENANCE_MESSAGE,
      },
    };
    await runQuickToggle(
      next,
      enabled
        ? 'เปิดโหมดปิดปรับปรุงหน้ากิจกรรมเรียบร้อยแล้ว'
        : 'ปิดโหมดปรับปรุงหน้ากิจกรรม — หน้ากิจกรรมเปิดใช้งานตามปกติแล้ว'
    );
  };

  const busy = saving || quickBusy;

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <Wrench className="h-5 w-5 text-amber-600 dark:text-amber-400" />
          <h3 className="font-semibold">โหมดปิดปรับปรุงหน้ากิจกรรม & ปุ่มปิดเว็บไซต์ชั่วคราว</h3>
        </div>
        <p className="text-sm text-muted-foreground">
          เลือกปิดปรับปรุงเฉพาะส่วนกิจกรรม (ให้ระบบรับสมัครงานยังเปิดอยู่) หรือกดปิดเว็บไซต์ชั่วคราวทั้งเว็บได้เองตลอดเวลา
          โดยหน้า <code className="rounded bg-muted px-1 py-0.5 text-xs">/admin</code> ยังเข้าใช้งานได้เสมอ
        </p>
      </div>

      {/* ═══════════════════════════════════════════════════════════════
          การ์ดที่ 1: ปุ่มปิดเว็บไซต์ชั่วคราว (ทั้งเว็บ)
         ═══════════════════════════════════════════════════════════════ */}
      <div
        className={cn(
          'space-y-5 rounded-2xl border p-5 transition-colors',
          liveSettings.siteClosed.enabled
            ? 'border-rose-500/40 bg-rose-500/5'
            : 'border-border bg-card'
        )}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold',
                  liveSettings.siteClosed.enabled
                    ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                    : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                )}
              >
                <span
                  className={cn(
                    'h-2 w-2 rounded-full',
                    liveSettings.siteClosed.enabled ? 'animate-pulse bg-rose-500' : 'bg-emerald-500'
                  )}
                />
                {liveSettings.siteClosed.enabled ? 'กำลังปิดเว็บไซต์ชั่วคราว' : 'เว็บไซต์เปิดให้บริการปกติ'}
              </span>
              <h4 className="text-sm font-bold text-foreground">ปิดเว็บไซต์ชั่วคราว (ทั้งเว็บไซต์)</h4>
            </div>
            <p className="text-xs text-muted-foreground">
              ปิดหน้าสาธารณะทุกหน้า (<code className="rounded bg-muted px-1">/</code>,{' '}
              <code className="rounded bg-muted px-1">/activities</code>,{' '}
              <code className="rounded bg-muted px-1">/register</code>,{' '}
              <code className="rounded bg-muted px-1">/signup</code> ฯลฯ) และแสดงหน้าแจ้งเตือน HTTP 503 แทน
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button asChild type="button" size="sm" variant="outline" className="h-9 gap-1.5 text-xs">
              <a href="/maintenance?preview=site" target="_blank" rel="noopener noreferrer">
                ดูตัวอย่างหน้าปิดเว็บ
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={busy}
              variant={liveSettings.siteClosed.enabled ? 'default' : 'destructive'}
              onClick={() => void handleSitePowerClick()}
              className={cn(
                'h-9 gap-1.5 text-xs font-bold shadow-xs',
                liveSettings.siteClosed.enabled && 'bg-emerald-600 text-white hover:bg-emerald-700'
              )}
            >
              {liveSettings.siteClosed.enabled ? (
                <>
                  <Power className="h-4 w-4" />
                  เปิดเว็บไซต์กลับมาใช้งาน
                </>
              ) : (
                <>
                  <PowerOff className="h-4 w-4" />
                  ปิดเว็บไซต์ชั่วคราว
                </>
              )}
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="site-closed-title" className="text-xs font-semibold">
              หัวข้อหน้าปิดเว็บไซต์
            </Label>
            <Input
              id="site-closed-title"
              value={liveSettings.siteClosed.title}
              onChange={(e) => updateSite({ title: e.target.value })}
              placeholder={DEFAULT_SITE_CLOSED_TITLE}
              maxLength={140}
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="site-closed-resume" className="inline-flex items-center gap-1 text-xs font-semibold">
                <CalendarClock className="h-3.5 w-3.5 text-muted-foreground" />
                เวลาที่คาดว่าจะกลับมาเปิด (แสดงตัวนับถอยหลัง)
              </Label>
              {liveSettings.siteClosed.resumeAt && (
                <button
                  type="button"
                  onClick={() => updateSite({ resumeAt: null })}
                  className="inline-flex cursor-pointer items-center gap-0.5 text-[11px] font-semibold text-muted-foreground hover:text-destructive"
                >
                  <X className="h-3 w-3" />
                  ล้างเวลา
                </button>
              )}
            </div>
            <Input
              id="site-closed-resume"
              type="datetime-local"
              value={toDatetimeLocalValue(liveSettings.siteClosed.resumeAt)}
              onChange={(e) => updateSite({ resumeAt: fromDatetimeLocalValue(e.target.value) })}
            />
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {RESUME_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => updateSite({ resumeAt: addMinutesIso(p.minutes) })}
                  className="cursor-pointer rounded-full border border-border bg-background px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="site-closed-msg" className="text-xs font-semibold">
            ข้อความแจ้งเตือนผู้ใช้
          </Label>
          <Textarea
            id="site-closed-msg"
            rows={2}
            maxLength={600}
            value={liveSettings.siteClosed.message}
            onChange={(e) => updateSite({ message: e.target.value })}
            placeholder={DEFAULT_SITE_CLOSED_MESSAGE}
          />
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="site-closed-contact" className="text-xs font-semibold">
              ช่องทางติดต่อเพิ่มเติม (ไม่บังคับ)
            </Label>
            <Textarea
              id="site-closed-contact"
              rows={2}
              maxLength={300}
              value={liveSettings.siteClosed.contactNote}
              onChange={(e) => updateSite({ contactNote: e.target.value })}
              placeholder="เช่น หากมีเหตุเร่งด่วน ติดต่อได้ที่เพจ Facebook: PSU SCC"
              className="text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="site-closed-ips" className="text-xs font-semibold">
                IP / CIDR ข้อยกเว้นของแอดมิน (ดูหน้าเว็บปกติได้)
              </Label>
              {clientIp && !ipParsed.valid.includes(clientIp) && (
                <button
                  type="button"
                  onClick={addMyIp}
                  className="inline-flex cursor-pointer items-center gap-0.5 text-[11px] font-semibold text-primary hover:underline"
                >
                  <Plus className="h-3 w-3" />
                  ใส่ IP ฉัน ({clientIp})
                </button>
              )}
            </div>
            <Textarea
              id="site-closed-ips"
              rows={2}
              value={ipText}
              onChange={(e) => syncIps(e.target.value)}
              placeholder={'ใส่บรรทัดละ 1 IP หรือคั่นด้วยจุลภาค (,)\nเช่น 49.228.xxx.xxx'}
              className="font-mono text-xs"
            />
            {ipParsed.invalid.length > 0 ? (
              <p className="text-[11px] font-semibold text-rose-600">
                รูปแบบ IP/CIDR ไม่ถูกต้อง (จะไม่ถูกบันทึก): {ipParsed.invalid.join(', ')}
              </p>
            ) : (
              <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                หน้า <code>/admin</code> เข้าได้เสมอทุก IP ไม่ต้องกลัวล็อกตัวเอง ({ipParsed.valid.length} รายการ)
              </p>
            )}
          </div>
        </div>
      </div>

      {/* ═══════════════════════════════════════════════════════════════
          การ์ดที่ 2: ปิดปรับปรุงเฉพาะหน้ากิจกรรม
         ═══════════════════════════════════════════════════════════════ */}
      <div
        className={cn(
          'space-y-5 rounded-2xl border p-5 transition-colors',
          liveSettings.activitiesMaintenance.enabled
            ? 'border-amber-500/45 bg-amber-500/5'
            : 'border-border bg-card'
        )}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold',
                  liveSettings.activitiesMaintenance.enabled
                    ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                    : 'bg-muted text-muted-foreground'
                )}
              >
                <span
                  className={cn(
                    'h-2 w-2 rounded-full',
                    liveSettings.activitiesMaintenance.enabled ? 'animate-pulse bg-amber-500' : 'bg-muted-foreground/50'
                  )}
                />
                {liveSettings.activitiesMaintenance.enabled ? 'กำลังปิดปรับปรุงหน้ากิจกรรม' : 'หน้ากิจกรรมเปิดใช้งานปกติ'}
              </span>
              <h4 className="text-sm font-bold text-foreground">ปิดปรับปรุงเฉพาะหน้ากิจกรรม</h4>
            </div>
            <p className="text-xs text-muted-foreground">
              แสดงหน้าปิดปรับปรุงที่ <code className="rounded bg-muted px-1">/</code> และ{' '}
              <code className="rounded bg-muted px-1">/activities</code> (เลือกปิด{' '}
              <code className="rounded bg-muted px-1">/register</code> ด้วยได้) โดยส่วน{' '}
              <code className="rounded bg-muted px-1">/signup</code> (สมัครเข้าร่วมงาน),{' '}
              <code className="rounded bg-muted px-1">/card/*</code> และ{' '}
              <code className="rounded bg-muted px-1">/my-history</code> ยังเข้าใช้งานได้ตามปกติ
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button asChild type="button" size="sm" variant="outline" className="h-9 gap-1.5 text-xs">
              <a href="/maintenance?preview=activities" target="_blank" rel="noopener noreferrer">
                ดูตัวอย่างหน้ากิจกรรม
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </Button>
            <div className="flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-1.5">
              <Label htmlFor="activities-maint-switch" className="cursor-pointer text-xs font-bold">
                {liveSettings.activitiesMaintenance.enabled ? 'เปิดโหมดปิดปรับปรุง' : 'ปิดอยู่'}
              </Label>
              <Switch
                id="activities-maint-switch"
                checked={liveSettings.activitiesMaintenance.enabled}
                disabled={busy}
                onCheckedChange={(checked) => {
                  if (onQuickSave) {
                    void handleActivitiesQuickToggle(checked);
                  } else {
                    updateActivities({ enabled: checked });
                  }
                }}
                className={liveSettings.activitiesMaintenance.enabled ? 'data-[state=checked]:bg-amber-500' : ''}
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="act-maint-title" className="text-xs font-semibold">
              หัวข้อหน้าปิดปรับปรุงกิจกรรม
            </Label>
            <Input
              id="act-maint-title"
              value={liveSettings.activitiesMaintenance.title}
              onChange={(e) => updateActivities({ title: e.target.value })}
              placeholder={DEFAULT_ACTIVITIES_MAINTENANCE_TITLE}
              maxLength={140}
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="act-maint-resume" className="inline-flex items-center gap-1 text-xs font-semibold">
                <CalendarClock className="h-3.5 w-3.5 text-muted-foreground" />
                เวลาที่คาดว่าจะเสร็จ (แสดงตัวนับถอยหลัง)
              </Label>
              {liveSettings.activitiesMaintenance.resumeAt && (
                <button
                  type="button"
                  onClick={() => updateActivities({ resumeAt: null })}
                  className="inline-flex cursor-pointer items-center gap-0.5 text-[11px] font-semibold text-muted-foreground hover:text-destructive"
                >
                  <X className="h-3 w-3" />
                  ล้างเวลา
                </button>
              )}
            </div>
            <Input
              id="act-maint-resume"
              type="datetime-local"
              value={toDatetimeLocalValue(liveSettings.activitiesMaintenance.resumeAt)}
              onChange={(e) => updateActivities({ resumeAt: fromDatetimeLocalValue(e.target.value) })}
            />
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {RESUME_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => updateActivities({ resumeAt: addMinutesIso(p.minutes) })}
                  className="cursor-pointer rounded-full border border-border bg-background px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="act-maint-msg" className="text-xs font-semibold">
              ข้อความแจ้งเตือนผู้ใช้
            </Label>
            <Textarea
              id="act-maint-msg"
              rows={2}
              maxLength={600}
              value={liveSettings.activitiesMaintenance.message}
              onChange={(e) => updateActivities({ message: e.target.value })}
              placeholder={DEFAULT_ACTIVITIES_MAINTENANCE_MESSAGE}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="act-maint-contact" className="text-xs font-semibold">
              หมายเหตุ / ช่องทางติดต่อเพิ่มเติม (ไม่บังคับ)
            </Label>
            <Textarea
              id="act-maint-contact"
              rows={2}
              maxLength={300}
              value={liveSettings.activitiesMaintenance.contactNote}
              onChange={(e) => updateActivities({ contactNote: e.target.value })}
              placeholder="เช่น ระหว่างนี้สามารถสมัครงานรับน้องได้ที่เมนู สมัครเข้าร่วมงาน"
            />
          </div>
        </div>

        {/* ตัวเลือกขอบเขตของหน้ากิจกรรม */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background/80 p-3.5">
            <div>
              <Label htmlFor="act-block-reg-switch" className="cursor-pointer text-xs font-bold">
                ปิดหน้าลงทะเบียนกิจกรรม (/register) ด้วย
              </Label>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                หากปิดไว้ ผู้ที่มีลิงก์ QR โดยตรงยังสามารถเข้าลงทะเบียนหน้างานได้
              </p>
            </div>
            <Switch
              id="act-block-reg-switch"
              checked={liveSettings.activitiesMaintenance.blockRegistration}
              onCheckedChange={(checked) => updateActivities({ blockRegistration: checked })}
            />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background/80 p-3.5">
            <div>
              <Label htmlFor="act-alt-links-switch" className="cursor-pointer text-xs font-bold">
                แสดงปุ่มลัดไปยังส่วนที่ยังเปิดอยู่
              </Label>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                แสดงการ์ดลัดไปหน้า “สมัครเข้าร่วมงาน” และ “ประวัติของฉัน” บนหน้าปิดปรับปรุง
              </p>
            </div>
            <Switch
              id="act-alt-links-switch"
              checked={liveSettings.activitiesMaintenance.showAlternativeLinks}
              onCheckedChange={(checked) => updateActivities({ showAlternativeLinks: checked })}
            />
          </div>
        </div>

        <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-primary" />
          เมื่อแก้ไขข้อความหรือเวลาด้านบนแล้ว อย่าลืมกดปุ่ม “บันทึกการตั้งค่า” ด้านล่างเพื่อให้ข้อความอัปเดตบนหน้าเว็บ
        </p>
      </div>

      {/* ยืนยันก่อนปิดเว็บไซต์ชั่วคราวทั้งเว็บ */}
      <Dialog open={confirmSiteCloseOpen} onOpenChange={setConfirmSiteCloseOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/12 text-rose-600 dark:text-rose-400">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <DialogTitle className="text-center">ยืนยันการปิดเว็บไซต์ชั่วคราว?</DialogTitle>
            <DialogDescription className="text-center">
              ผู้ใช้งานทั่วไปทุกคนจะเห็นหน้าปิดปรับปรุงชั่วคราวทันทีทุกหน้าสาธารณะ (ยกเว้นหน้า{' '}
              <code>/admin</code> และ IP ข้อยกเว้นที่คุณกำหนด)
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-xl border border-border bg-muted/40 p-3.5 text-xs space-y-1">
            <div className="font-bold text-foreground">
              {liveSettings.siteClosed.title.trim() || DEFAULT_SITE_CLOSED_TITLE}
            </div>
            <div className="text-muted-foreground line-clamp-3">
              {liveSettings.siteClosed.message.trim() || DEFAULT_SITE_CLOSED_MESSAGE}
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmSiteCloseOpen(false)}
              disabled={busy}
              className="flex-1"
            >
              ยกเลิก
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void confirmSiteShutdown()}
              disabled={busy}
              className="flex-1 gap-1.5"
            >
              <PowerOff className="h-4 w-4" />
              ยืนยันปิดเว็บไซต์ชั่วคราว
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
