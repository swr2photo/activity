'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  KeyRound,
  Layers,
  Link2,
  Link2Off,
  RefreshCw,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatThai } from '@/lib/datetime';
import { enqueueSnackbar } from '@/lib/toast';
import { useRealtimeSignal } from '@/lib/useRealtimeSignal';
import { useConfirm } from '@/components/providers/ConfirmDialogProvider';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { buildMasterAppsScript } from '@/lib/eventMasterSheetCore';
import { api, Group, ToggleRow } from './shared';

type SyncConfig = {
  eventKey: string;
  exportToken: string;
  spreadsheetId: string | null;
  spreadsheetUrl: string | null;
  sheetTitle: string | null;
  autoSync: boolean;
  lastSyncedAt: string | null;
  lastSyncStatus: string | null;
  lastSyncError: string | null;
};

type Readiness = {
  hasServiceAccount: boolean;
  serviceAccountEmail: string | null;
  projectId: string | null;
  clientId: string | null;
  workspaceSender: string | null;
  scopes: string[];
};

type TabSummary = {
  name: string;
  banner: string;
  accentHex: string;
  headers: string[];
  rowCount: number;
  previewRows: string[][];
};

type MasterResp = {
  config: SyncConfig;
  readiness: Readiness;
  title: string;
  pairKind: 'code' | 'raffle';
  summary: {
    forms: number;
    total: number;
    attending: number;
    declined: number;
    checkedIn: number;
    pairs: number;
    unmatchedJuniors: number;
    cluesFilled: number;
  };
  tabs: TabSummary[];
};

function CopyInline({ value, label }: { value: string; label?: string }) {
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="h-7 shrink-0 gap-1 rounded-lg px-2 text-[11px]"
      onClick={async () => {
        await navigator.clipboard.writeText(value).catch(() => {});
        enqueueSnackbar(label ? `คัดลอก${label}แล้ว` : 'คัดลอกแล้ว', { variant: 'success', autoHideDuration: 1800 });
      }}
    >
      <Copy className="h-3 w-3" />
      คัดลอก
    </Button>
  );
}

/**
 * ระบบ "ชีตรวม Google Sheets" แบบไฟล์เดียวจบทั้งงาน:
 * - สร้างไฟล์ใหม่และซิงก์อัตโนมัติทุกแท็บ (รวมทุกชั้นปี, แยกปี, ไม่เข้าร่วม, สุ่มสายรหัส, รอสุ่ม, คำใบ้)
 * - หรือเชื่อมกับ Google Sheet ที่มีอยู่แล้ว + สคริปต์ชีตรวมตั้งค่าครั้งเดียว + ดาวน์โหลด Excel (.xlsx) รวมทุกแท็บ
 */
export default function MasterSheetPanel({
  eventKey,
  eventKeys = [],
  onSelectEventKey,
}: {
  eventKey: string;
  eventKeys?: string[];
  onSelectEventKey?: (next: string) => void;
}) {
  const confirm = useConfirm();
  const [data, setData] = useState<MasterResp | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [titleInput, setTitleInput] = useState('');
  const [linkInput, setLinkInput] = useState('');
  const [showLinkBox, setShowLinkBox] = useState(false);
  const [showScriptBox, setShowScriptBox] = useState(false);
  const [activeTab, setActiveTab] = useState<string>('');
  const [includeCancelled, setIncludeCancelled] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const endpoint = `/api/admin/events/${encodeURIComponent(eventKey)}/master-sheet`;

const errMsg = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

  const load = useCallback(async () => {
    try {
      const res = await api<MasterResp>(endpoint);
      setData(res);
      setTitleInput(res.config.sheetTitle || res.title);
      setActiveTab((prev) => (res.tabs.some((t) => t.name === prev) ? prev : res.tabs[0]?.name || ''));
    } catch (e: unknown) {
      enqueueSnackbar(errMsg(e, 'โหลดข้อมูลชีตรวมไม่สำเร็จ'), { variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [endpoint]);

  useEffect(() => {
    let alive = true;
    api<MasterResp>(endpoint)
      .then((res) => {
        if (!alive) return;
        setData(res);
        setTitleInput(res.config.sheetTitle || res.title);
        setActiveTab((prev) => (res.tabs.some((t) => t.name === prev) ? prev : res.tabs[0]?.name || ''));
      })
      .catch((e: unknown) => {
        if (alive) enqueueSnackbar(errMsg(e, 'โหลดข้อมูลชีตรวมไม่สำเร็จ'), { variant: 'error' });
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [endpoint]);

  // อัปเดตสถานะซิงก์และจำนวนแถวสดทันทีเมื่อมีการสมัคร/แก้ไข/จับคู่/ซิงก์เสร็จ
  useRealtimeSignal(['signup-forms'], () => void load());

  const exportBaseUrl = useMemo(() => {
    if (!data?.config.exportToken) return '';
    return `${origin}/api/event-export/${data.config.exportToken}`;
  }, [origin, data?.config.exportToken]);

  const exportJsonUrl = useMemo(() => {
    if (!exportBaseUrl) return '';
    return includeCancelled ? `${exportBaseUrl}?all=1` : exportBaseUrl;
  }, [exportBaseUrl, includeCancelled]);

  const exportXlsxUrl = useMemo(() => {
    if (!exportBaseUrl) return '';
    return includeCancelled ? `${exportBaseUrl}?format=xlsx&all=1` : `${exportBaseUrl}?format=xlsx`;
  }, [exportBaseUrl, includeCancelled]);

  const appsScriptCode = useMemo(() => {
    if (!exportJsonUrl || !data) return '';
    return buildMasterAppsScript(exportJsonUrl, data.config.sheetTitle || data.title);
  }, [exportJsonUrl, data]);

  const createAuto = async () => {
    if (data?.config.spreadsheetId) {
      const ok = await confirm({
        title: 'สร้างชีตรวมไฟล์ใหม่แทนไฟล์เดิม?',
        description: 'ระบบจะสร้าง Google Sheets ไฟล์ใหม่และย้ายการซิงก์อัตโนมัติไปยังไฟล์ใหม่ (ไฟล์เดิมไม่ถูกลบ)',
        confirmText: 'สร้างไฟล์ใหม่',
        cancelText: 'ยกเลิก',
        variant: 'warning',
      });
      if (!ok) return;
    }
    setBusy('create');
    try {
      await api(endpoint, {
        method: 'POST',
        body: JSON.stringify({ action: 'create', title: titleInput.trim() || undefined }),
      });
      enqueueSnackbar('สร้างและซิงก์ชีตรวม Google Sheets เรียบร้อยแล้ว', { variant: 'success' });
      await load();
    } catch (e: unknown) {
      enqueueSnackbar(errMsg(e, 'สร้างชีตอัตโนมัติไม่สำเร็จ'), { variant: 'error', autoHideDuration: 6000 });
      setShowScriptBox(true);
      await load();
    } finally {
      setBusy(null);
    }
  };

  const linkSheet = async () => {
    if (!linkInput.trim()) {
      enqueueSnackbar('กรุณาวางลิงก์หรือรหัส Google Sheets ก่อน', { variant: 'warning' });
      return;
    }
    setBusy('link');
    try {
      const res = await api<{ synced: boolean; warning: string | null }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          action: 'link',
          spreadsheetUrl: linkInput.trim(),
          title: titleInput.trim() || undefined,
        }),
      });
      if (res.synced) {
        enqueueSnackbar('เชื่อมต่อและซิงก์ข้อมูลลงชีตเรียบร้อยแล้ว', { variant: 'success' });
      } else {
        enqueueSnackbar('บันทึกลิงก์ชีตแล้ว — ดูวิธีซิงก์อัตโนมัติด้านล่าง', { variant: 'info', autoHideDuration: 5000 });
        setShowScriptBox(true);
      }
      setLinkInput('');
      setShowLinkBox(false);
      await load();
    } catch (e: unknown) {
      enqueueSnackbar(errMsg(e, 'เชื่อมลิงก์ชีตไม่สำเร็จ'), { variant: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const syncNow = async () => {
    setBusy('sync');
    try {
      await api(endpoint, { method: 'POST', body: JSON.stringify({ action: 'sync' }) });
      enqueueSnackbar('ซิงก์ข้อมูลล่าสุดเข้า Google Sheets เรียบร้อยแล้ว', { variant: 'success' });
      await load();
    } catch (e: unknown) {
      enqueueSnackbar(errMsg(e, 'ซิงก์ไม่สำเร็จ'), { variant: 'error', autoHideDuration: 6000 });
      setShowScriptBox(true);
      await load();
    } finally {
      setBusy(null);
    }
  };

  const toggleAutoSync = async (next: boolean) => {
    setBusy('toggle');
    try {
      const res = await api<{ config: SyncConfig }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ action: 'toggle-auto-sync', autoSync: next }),
      });
      setData((d) => (d ? { ...d, config: res.config } : d));
      enqueueSnackbar(next ? 'เปิดซิงก์อัตโนมัติแล้ว' : 'ปิดซิงก์อัตโนมัติแล้ว', { variant: 'success' });
    } catch (e: unknown) {
      enqueueSnackbar(errMsg(e, 'เปลี่ยนการตั้งค่าไม่สำเร็จ'), { variant: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const rotateToken = async () => {
    const ok = await confirm({
      title: 'สร้างลิงก์ลับชีตรวมใหม่?',
      description: 'ลิงก์เดิมจะใช้งานไม่ได้ทันที ชีตที่ใช้สคริปต์หรือสูตรจากลิงก์เดิมต้องเปลี่ยนมาใช้ลิงก์ใหม่',
      confirmText: 'สร้างลิงก์ใหม่',
      cancelText: 'ยกเลิก',
      variant: 'warning',
    });
    if (!ok) return;
    setBusy('rotate');
    try {
      const res = await api<{ config: SyncConfig }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ action: 'rotate-token' }),
      });
      setData((d) => (d ? { ...d, config: res.config } : d));
      enqueueSnackbar('สร้างลิงก์ลับใหม่แล้ว', { variant: 'success' });
    } catch (e: unknown) {
      enqueueSnackbar(errMsg(e, 'สร้างลิงก์ใหม่ไม่สำเร็จ'), { variant: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const unlinkSheet = async () => {
    const ok = await confirm({
      title: 'ยกเลิกการเชื่อม Google Sheet นี้?',
      description: 'ไฟล์บน Google Drive ของคุณจะไม่ถูกลบ แต่ระบบจะหยุดซิงก์อัตโนมัติไปยังไฟล์นี้',
      confirmText: 'ยกเลิกการเชื่อม',
      cancelText: 'ยกเลิก',
      variant: 'warning',
    });
    if (!ok) return;
    setBusy('unlink');
    try {
      const res = await api<{ config: SyncConfig }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ action: 'unlink' }),
      });
      setData((d) => (d ? { ...d, config: res.config } : d));
      enqueueSnackbar('ยกเลิกการเชื่อมแล้ว', { variant: 'success' });
    } catch (e: unknown) {
      enqueueSnackbar(errMsg(e, 'ทำรายการไม่สำเร็จ'), { variant: 'error' });
    } finally {
      setBusy(null);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 rounded-2xl" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  }

  if (!data) return null;

  const { config, readiness, summary, tabs } = data;
  const selectedTab = tabs.find((t) => t.name === activeTab) ?? tabs[0] ?? null;
  const apiDisabledError = Boolean(config.lastSyncError && /ยังไม่ได้เปิดใช้งาน Google Sheets API/i.test(config.lastSyncError));

  return (
    <div className="animate-section space-y-4">
      {onSelectEventKey && eventKeys.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-3">
          <span className="flex items-center gap-1.5 text-xs font-bold text-muted-foreground">
            <Layers className="h-4 w-4 text-primary" />
            เลือกขอบเขตชีตรวม:
          </span>
          {eventKeys.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => onSelectEventKey(k)}
              className={cn(
                'rounded-full border px-3 py-1 text-xs font-semibold transition-colors',
                eventKey === k
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-background text-muted-foreground hover:text-foreground'
              )}
            >
              งาน {k}
            </button>
          ))}
          <button
            type="button"
            onClick={() => onSelectEventKey('_all')}
            className={cn(
              'rounded-full border px-3 py-1 text-xs font-semibold transition-colors',
              eventKey === '_all'
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-background text-muted-foreground hover:text-foreground'
            )}
          >
            รวมทุกฟอร์มทั้งระบบ
          </button>
        </div>
      )}

      {/* แถบสถิติสดของชีตรวม */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: 'ผู้ลงทะเบียนรวม', value: summary.total, tone: 'text-foreground' },
          { label: 'เข้าร่วม', value: summary.attending, tone: 'text-emerald-600 dark:text-emerald-400' },
          { label: 'เช็กอินหน้างาน', value: summary.checkedIn, tone: 'text-sky-600 dark:text-sky-400' },
          { label: 'จับคู่แล้ว', value: summary.pairs, tone: 'text-violet-600 dark:text-violet-400' },
          { label: 'รอสุ่มจับคู่', value: summary.unmatchedJuniors, tone: summary.unmatchedJuniors > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground' },
          { label: 'แท็บในชีตรวม', value: tabs.length, tone: 'text-primary' },
        ].map((stat) => (
          <div key={stat.label} className="rounded-2xl border border-border bg-card p-3">
            <p className={cn('text-xl font-extrabold tabular-nums', stat.tone)}>{stat.value}</p>
            <p className="text-[11px] font-semibold text-muted-foreground">{stat.label}</p>
          </div>
        ))}
      </div>

      {/* กล่องหลัก: ชีตรวม Google Sheets ไฟล์เดียวจบ */}
      <Group
        icon={<FileSpreadsheet className="h-5 w-5 text-emerald-600" />}
        title="ชีตรวม Google Sheets (อัปเดตในไฟล์เดียว ไม่ต้องสร้างใหม่ทุกครั้ง)"
        description="รวมทุกฟอร์ม ทุกชั้นปี ผลจับคู่สายรหัส รายชื่อรอสุ่ม และคำใบ้รุ่นพี่ไว้ในไฟล์เดียวครบทุกแท็บ"
      >
        {config.spreadsheetUrl ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.06] p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    <span className="truncate text-sm font-bold">{config.sheetTitle || data.title}</span>
                    {config.lastSyncStatus === 'ok' && (
                      <Badge variant="success" className="text-[10px]">
                        {config.autoSync ? 'ซิงก์อัตโนมัติทำงานอยู่' : 'ซิงก์ล่าสุดสำเร็จ'}
                      </Badge>
                    )}
                    {config.lastSyncStatus === 'error' && (
                      <Badge variant="warning" className="text-[10px]">รอซิงก์ / ใช้สคริปต์</Badge>
                    )}
                  </div>
                  <p className="truncate font-mono text-[11px] text-muted-foreground">{config.spreadsheetUrl}</p>
                  {config.lastSyncedAt && (
                    <p className="text-xs text-muted-foreground">
                      ซิงก์ผ่านเซิร์ฟเวอร์ล่าสุด: {formatThai(new Date(config.lastSyncedAt), { dateStyle: 'medium', timeStyle: 'short' })}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button asChild className="motion-trigger shine bg-emerald-600 text-white hover:bg-emerald-700">
                    <a href={config.spreadsheetUrl} target="_blank" rel="noopener noreferrer">
                      <ExternalLink className="h-4 w-4" />
                      เปิดชีตรวม Google Sheets
                    </a>
                  </Button>
                  <Button variant="outline" disabled={busy !== null} onClick={() => void syncNow()} className="motion-trigger">
                    <RefreshCw className={cn('h-4 w-4', busy === 'sync' && 'animate-spin')} />
                    {busy === 'sync' ? 'กำลังซิงก์…' : 'ซิงก์ทันที'}
                  </Button>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-emerald-500/20 pt-3">
                <Button size="sm" variant="outline" asChild className="h-8 rounded-xl text-xs">
                  <a href={exportXlsxUrl} download>
                    <Download className="h-3.5 w-3.5" />
                    ดาวน์โหลด Excel ชีตรวม (.xlsx)
                  </a>
                </Button>
                <CopyInline value={config.spreadsheetUrl} label="ลิงก์ชีต" />
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8 rounded-xl text-xs"
                  onClick={() => setShowLinkBox((v) => !v)}
                >
                  <Link2 className="h-3.5 w-3.5" />
                  เปลี่ยนลิงก์ชีต
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy !== null}
                  onClick={() => void createAuto()}
                  className="h-8 rounded-xl text-xs"
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  สร้างชีตใหม่
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy !== null}
                  onClick={() => void unlinkSheet()}
                  className="ml-auto h-8 rounded-xl text-xs text-rose-600 hover:bg-rose-500/10 hover:text-rose-600"
                >
                  <Link2Off className="h-3.5 w-3.5" />
                  ยกเลิกเชื่อม
                </Button>
              </div>
            </div>

            <ToggleRow
              title="ซิงก์อัตโนมัติเมื่อมีการเปลี่ยนแปลงข้อมูล"
              description="อัปเดตชีตรวมบน Google Sheets ให้เองทันทีทุกครั้งที่มีการสมัครใหม่ แก้ไขฟอร์ม/ใบสมัคร กรอกคำใบ้ เช็กอิน หรือสุ่ม/ประกาศสายรหัส (รวมถึงลบแท็บเก่าที่ไม่มีข้อมูลแล้วโดยอัตโนมัติ)"
              checked={config.autoSync}
              onChange={(v) => void toggleAutoSync(v)}
            />
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-2xl border border-dashed border-emerald-500/40 bg-emerald-500/[0.03] p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1 space-y-1.5">
                  <label className="text-xs font-semibold text-muted-foreground">ชื่อไฟล์ชีตรวม Google Sheets</label>
                  <Input
                    value={titleInput}
                    onChange={(e) => setTitleInput(e.target.value)}
                    placeholder={`ชีตรวมงาน ${eventKey}`}
                  />
                </div>
                <Button
                  disabled={busy !== null}
                  onClick={() => void createAuto()}
                  className="motion-trigger shine bg-emerald-600 text-white hover:bg-emerald-700"
                >
                  <Sparkles className="h-4 w-4" />
                  {busy === 'create' ? 'กำลังสร้างชีตรวม…' : 'ให้ระบบสร้างชีตรวมอัตโนมัติ'}
                </Button>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setShowLinkBox((v) => !v)}
                  className="h-8 rounded-xl text-xs"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  เชื่อมกับ Google Sheet ที่มีอยู่แล้ว
                </Button>
                <Button size="sm" variant="outline" asChild className="h-8 rounded-xl text-xs">
                  <a href={exportXlsxUrl} download>
                    <Download className="h-3.5 w-3.5" />
                    ดาวน์โหลด Excel ชีตรวม (.xlsx)
                  </a>
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* ฟอร์มวางลิงก์ชีตที่มีอยู่แล้ว */}
        {showLinkBox && (
          <div className="mt-3 space-y-2 rounded-2xl border border-border bg-muted/40 p-3.5">
            <p className="text-xs font-semibold">วางลิงก์หรือรหัส Google Sheets ที่ต้องการใช้เป็นชีตรวม</p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                value={linkInput}
                onChange={(e) => setLinkInput(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/..."
                className="font-mono text-xs"
              />
              <Button disabled={busy !== null} onClick={() => void linkSheet()} className="shrink-0">
                {busy === 'link' ? 'กำลังเชื่อม…' : 'เชื่อมและซิงก์เลย'}
              </Button>
            </div>
            {readiness.serviceAccountEmail && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                <span>หากต้องการให้เซิร์ฟเวอร์เขียนลงชีตนี้โดยตรง ให้กดแชร์สิทธิ์ Editor ให้:</span>
                <code className="rounded bg-background px-1.5 py-0.5 font-mono text-foreground">{readiness.serviceAccountEmail}</code>
                <CopyInline value={readiness.serviceAccountEmail} label="อีเมลบัญชีบริการ" />
              </div>
            )}
          </div>
        )}

        {/* แจ้งเตือนพร้อมวิธีเปิด API ครั้งเดียว ถ้า GCP ยังไม่เปิด Google Sheets API */}
        {config.lastSyncError && (
          <div className="mt-3 space-y-2 rounded-2xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs text-amber-900 dark:text-amber-200">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="space-y-1">
                <p className="font-bold">สถานะการซิงก์ตรงผ่าน Google API</p>
                <p className="leading-relaxed">{config.lastSyncError}</p>
              </div>
            </div>
            {apiDisabledError && readiness.projectId && (
              <div className="flex flex-wrap gap-2 pl-6 pt-1">
                <Button size="sm" variant="outline" asChild className="h-7 rounded-lg bg-background text-[11px]">
                  <a
                    href={`https://console.cloud.google.com/apis/library/sheets.googleapis.com?project=${encodeURIComponent(readiness.projectId)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink className="h-3 w-3" />
                    1. เปิด Google Sheets API
                  </a>
                </Button>
                <Button size="sm" variant="outline" asChild className="h-7 rounded-lg bg-background text-[11px]">
                  <a
                    href={`https://console.cloud.google.com/apis/library/drive.googleapis.com?project=${encodeURIComponent(readiness.projectId)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink className="h-3 w-3" />
                    2. เปิด Google Drive API
                  </a>
                </Button>
              </div>
            )}
          </div>
        )}
      </Group>

      {/* ตัวอย่างแท็บทั้งหมดที่จะถูกสร้างและอัปเดตในชีตรวม */}
      <Group
        icon={<Layers className="h-5 w-5" />}
        title={`โครงสร้างแท็บในชีตรวม (${tabs.length} แท็บ)`}
        description="ระบบสร้างแท็บใหม่ให้อัตโนมัติเมื่อมีชั้นปีใหม่ ผลจับคู่ หรือคำใบ้ — คลิกแต่ละแท็บเพื่อดูตัวอย่างข้อมูลสด"
      >
        <div className="flex flex-wrap gap-1.5">
          {tabs.map((t) => {
            const active = selectedTab?.name === t.name;
            return (
              <button
                key={t.name}
                type="button"
                onClick={() => setActiveTab(t.name)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors',
                  active
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-background text-foreground hover:bg-muted'
                )}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: active ? '#ffffff' : t.accentHex }}
                />
                <span>{t.name}</span>
                <span className="tabular-nums opacity-75">({t.rowCount})</span>
              </button>
            );
          })}
        </div>

        {selectedTab && (
          <div className="mt-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-muted-foreground">{selectedTab.banner}</span>
              <div className="flex flex-wrap gap-1.5">
                <Button size="sm" variant="outline" asChild className="h-7 rounded-lg text-[11px]">
                  <a
                    href={`${exportBaseUrl}?tab=${encodeURIComponent(selectedTab.name)}&bom=1${includeCancelled ? '&all=1' : ''}`}
                    download={`${selectedTab.name}.csv`}
                  >
                    <Download className="h-3 w-3" />
                    CSV แท็บนี้
                  </a>
                </Button>
                <CopyInline
                  value={`=IMPORTDATA("${exportBaseUrl}?tab=${encodeURIComponent(selectedTab.name)}${includeCancelled ? '&all=1' : ''}")`}
                  label="สูตร IMPORTDATA"
                />
              </div>
            </div>

            {selectedTab.previewRows.length > 0 ? (
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="bg-muted/60 text-muted-foreground">
                    <tr>
                      {selectedTab.headers.slice(0, 8).map((h, i) => (
                        <th key={i} className="whitespace-nowrap px-2.5 py-2 font-semibold">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {selectedTab.previewRows.map((row, ri) => (
                      <tr key={ri} className="border-t border-border">
                        {selectedTab.headers.slice(0, 8).map((_, ci) => (
                          <td key={ci} className="max-w-[14rem] truncate whitespace-nowrap px-2.5 py-1.5">
                            {row[ci] ?? ''}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                ยังไม่มีข้อมูลในแท็บนี้
              </p>
            )}
          </div>
        )}
      </Group>

      {/* สคริปต์ชีตรวมแบบตั้งค่าครั้งเดียว (ใช้งานได้ทันทีไม่ต้องรอเปิด GCP API) */}
      <div className="overflow-hidden rounded-2xl border border-border bg-card">
        <button
          type="button"
          onClick={() => setShowScriptBox((v) => !v)}
          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/40"
        >
          <div className="flex items-center gap-2.5">
            <Code2 className="h-4 w-4 text-primary" />
            <div>
              <p className="text-sm font-bold">สคริปต์ซิงก์ชีตรวมอัตโนมัติ (ตั้งค่าครั้งเดียว · ใช้ได้ทันทีไม่ต้องตั้งค่า GCP)</p>
              <p className="text-xs text-muted-foreground">
                วางครั้งเดียวใน Apps Script ของชีตรวม → ระบบสร้างและอัปเดตครบทุกแท็บให้เองทุก 1 นาทีตลอดงาน
              </p>
            </div>
          </div>
          {showScriptBox ? <ChevronUp className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
        </button>

        {showScriptBox && (
          <div className="space-y-3 border-t border-border p-4">
            <ol className="grid gap-2 text-xs sm:grid-cols-2">
              {[
                <>
                  เปิดชีตรวม Google Sheets (หรือ{' '}
                  <a href="https://sheets.new" target="_blank" rel="noopener noreferrer" className="font-semibold text-primary underline">
                    สร้างชีตใหม่ 1 ครั้ง
                  </a>
                  ) → เมนู <b>ส่วนขยาย › Apps Script</b>
                </>,
                <>ลบโค้ดเดิม วางโค้ดด้านล่างทั้งหมด แล้วกดบันทึก (Ctrl+S)</>,
                <>
                  เลือกฟังก์ชัน <b>setup</b> แล้วกด <b>Run</b> (อนุญาตสิทธิ์ครั้งแรกครั้งเดียว)
                </>,
                <>เสร็จ — ระบบจะสร้างทุกแท็บและอัปเดตให้เองทุก 1 นาที พร้อมเมนู “ชีตรวม SCC › ซิงก์ข้อมูลตอนนี้”</>,
              ].map((step, i) => (
                <li key={i} className="flex items-start gap-2 rounded-xl bg-muted/50 p-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-[11px] font-bold text-white">
                    {i + 1}
                  </span>
                  <span className="leading-snug">{step}</span>
                </li>
              ))}
            </ol>

            <div className="overflow-hidden rounded-xl border border-border">
              <div className="flex items-center justify-between border-b border-border bg-muted/50 px-3 py-2">
                <span className="text-xs font-semibold text-muted-foreground">Master Apps Script (ทุกแท็บในชีตเดียว)</span>
                <CopyInline value={appsScriptCode} label="โค้ดชีตรวม" />
              </div>
              <pre className="max-h-60 overflow-auto bg-background p-3 text-[11px] leading-relaxed">
                <code>{appsScriptCode}</code>
              </pre>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-muted-foreground">ลิงก์ข้อมูลสดของชีตรวม (JSON)</p>
              <div className="flex gap-2">
                <Input readOnly value={exportJsonUrl} onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" />
                <CopyInline value={exportJsonUrl} label="ลิงก์ข้อมูลชีตรวม" />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <ToggleRow
                title="รวมผู้ที่ยกเลิกการสมัครในชีตรวม"
                description="ปิดไว้ = แสดงเฉพาะผู้สมัครที่ยังอยู่"
                checked={includeCancelled}
                onChange={setIncludeCancelled}
              />
              <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void rotateToken()} className="h-8 rounded-xl text-xs">
                <KeyRound className="h-3.5 w-3.5" />
                รีเซ็ตลิงก์ลับ
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
