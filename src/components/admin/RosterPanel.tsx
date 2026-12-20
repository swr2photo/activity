'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Database, Download, GraduationCap, Pencil, Printer, RefreshCw, Search, Trash2, UserCheck, UserPlus, UserX, Users } from 'lucide-react';
import { adminAuth } from '@/lib/firebaseAdminClient';
import { cn } from '@/lib/utils';
import { formatThai } from '@/lib/datetime';
import { enqueueSnackbar } from '@/lib/toast';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import CountUp from '@/components/graphics/CountUp';
import EmptyIllustration from '@/components/graphics/EmptyIllustration';
import { useConfirm } from '@/components/providers/ConfirmDialogProvider';
import { logAdminEvent } from '@/lib/adminFirebase';
import RosterEditDialog, { type RosterRowLite } from './RosterEditDialog';
import { useRealtimeSignal } from '@/lib/useRealtimeSignal';
import { openBarcodeRosterPrint } from '@/lib/printBarcodeRoster';

type Row = {
  student_id: string;
  title: string | null;
  first_name: string;
  last_name: string;
  cohort: number | null;
  faculty?: string | null;
  department?: string | null;
  linked: boolean;
  linked_at: string | null;
  last_login_at: string | null;
};
type Resp = {
  configured: boolean;
  rows: Row[];
  summary: { total: number; linked: number } | null;
  cohorts?: { cohort: number; total: number }[];
  error?: string;
};

const LIVE_REFRESH_MS = 20_000;

/** รายชื่อนักศึกษา (Neon) + สถานะการเข้าระบบ อัปเดตอัตโนมัติขณะเปิดหน้าอยู่ */
export default function RosterPanel() {
  const [cohort, setCohort] = useState<string>('69');
  const [status, setStatus] = useState<'all' | 'linked' | 'unlinked'>('all');
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [data, setData] = useState<Resp | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [dialog, setDialog] = useState<{ kind: 'add' } | { kind: 'edit'; row: RosterRowLite } | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [syncingProfiles, setSyncingProfiles] = useState(false);
  const confirm = useConfirm();

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQ(q), 300);
    return () => window.clearTimeout(t);
  }, [q]);

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setRefreshing(true);
      try {
        const token = await adminAuth.currentUser?.getIdToken();
        const params = new URLSearchParams({ status });
        if (cohort) params.set('cohort', cohort);
        if (debouncedQ) params.set('q', debouncedQ);
        const res = await fetch(`/api/admin/roster?${params}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: 'no-store',
        });
        const json = (await res.json()) as Resp;
        if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
        setData(json);
        setUpdatedAt(Date.now());
      } catch (e: any) {
        if (!silent) enqueueSnackbar(e?.message || 'โหลดรายชื่อไม่สำเร็จ', { variant: 'error' });
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [cohort, status, debouncedQ]
  );

  useEffect(() => {
    void load();
  }, [load]);

  // อัปเดตสด: นักศึกษาเข้าระบบ / แอดมินเพิ่ม-แก้-ลบรายชื่อ → เซิร์ฟเวอร์ส่งสัญญาณ แล้วดึงใหม่ทันที
  const liveStatus = useRealtimeSignal(['roster'], () => void load(true), {
    fallbackMs: LIVE_REFRESH_MS * 3,
    offlinePollMs: LIVE_REFRESH_MS,
  });

  const removeRow = async (r: Row) => {
    const ok = await confirm({
      title: 'ลบออกจากรายชื่อ?',
      description: `${r.title ?? ''}${r.first_name} ${r.last_name} (${r.student_id}) จะถูกลบออกจากรายชื่อนักศึกษา${
        r.linked ? ' — บัญชีผู้ใช้ที่เข้าระบบแล้วยังอยู่ แต่จะไม่ถูกนับในรายชื่อนี้' : ''
      } ใบสมัครที่ส่งไปแล้วไม่ถูกลบ`,
      confirmText: 'ลบออก',
      cancelText: 'ยกเลิก',
      variant: 'destructive',
    });
    if (!ok) return;
    setDeleting(r.student_id);
    try {
      const token = await adminAuth.currentUser?.getIdToken();
      const res = await fetch(`/api/admin/roster/${r.student_id}`, {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      const u = adminAuth.currentUser;
      if (u) void logAdminEvent('ROSTER_DELETE', { studentId: r.student_id }, { uid: u.uid, email: u.email || '' }).catch(() => {});
      enqueueSnackbar(`ลบ ${r.first_name} ${r.last_name} ออกจากรายชื่อแล้ว`, { variant: 'success' });
      await load(true);
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'ลบไม่สำเร็จ', { variant: 'error' });
    } finally {
      setDeleting(null);
    }
  };

  const summary = data?.summary;
  const pct = summary && summary.total > 0 ? Math.round((summary.linked / summary.total) * 100) : 0;

  const syncProfiles = async () => {
    setSyncingProfiles(true);
    try {
      const token = await adminAuth.currentUser?.getIdToken();
      const res = await fetch('/api/admin/roster/sync-profiles', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ cohort: cohort || null }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        matchedProfiles?: number;
        updatedProfiles?: number;
        updatedRecords?: number;
      };
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      enqueueSnackbar(
        `ซิงก์โปรไฟล์สำเร็จ (อัปเดต ${json.updatedProfiles ?? 0} จาก ${json.matchedProfiles ?? 0} บัญชีที่พบบนระบบ)`,
        { variant: 'success' }
      );
      await load(true);
    } catch (e: unknown) {
      enqueueSnackbar(e instanceof Error ? e.message : 'ซิงก์โปรไฟล์ไม่สำเร็จ', { variant: 'error' });
    } finally {
      setSyncingProfiles(false);
    }
  };

  const exportCsv = () => {
    if (!data?.rows.length) return;
    const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [
      ['รหัสนักศึกษา', 'คำนำหน้า', 'ชื่อ', 'นามสกุล', 'สาขาวิชา', 'เข้าระบบแล้ว', 'เข้าระบบล่าสุด'],
      ...data.rows.map((r) => [
        r.student_id,
        r.title,
        r.first_name,
        r.last_name,
        r.department || '',
        r.linked ? 'ใช่' : 'ยังไม่เข้า',
        r.last_login_at ? formatThai(new Date(r.last_login_at), { dateStyle: 'medium', timeStyle: 'short' }) : '',
      ]),
    ].map((l) => l.map(cell).join(','));
    const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `roster_${cohort || 'all'}_${status}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const printBarcodeRoster = () => {
    if (!data?.rows.length) return;
    const statusLabel = status === 'linked' ? 'เข้าระบบแล้ว' : status === 'unlinked' ? 'ยังไม่เข้าระบบ' : 'ทั้งหมด';
    openBarcodeRosterPrint(
      data.rows.map((r) => ({
        studentId: r.student_id,
        name: `${r.title ?? ''}${r.first_name} ${r.last_name}`.trim(),
        meta: r.department || (r.cohort ? `รุ่น ${r.cohort}` : null),
        scanCode: r.student_id,
        barcodeLabel: r.student_id,
      })),
      {
        title: `ใบรายชื่อนักศึกษาพร้อมบาร์โค้ด${cohort ? ` — รหัส ${cohort}` : ' (ทุกรุ่น)'}`,
        subtitle: `ตัวกรอง: ${statusLabel}${debouncedQ ? ` · ค้นหา “${debouncedQ}”` : ''}`,
      }
    );
  };

  if (!loading && data && !data.configured) {
    return (
      <Card className="overflow-hidden rounded-3xl">
        <CardContent className="space-y-3 p-6 text-sm">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl text-primary">
              <Database className="h-5 w-5" />
            </span>
            <div>
              <p className="font-bold">ยังไม่ได้เชื่อมฐานข้อมูล Neon</p>
              <p className="text-muted-foreground">รายชื่อนักศึกษาเก็บใน Neon (Postgres) — ต้องตั้งค่าครั้งแรกก่อน</p>
            </div>
          </div>
          <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
            <li>Vercel → โปรเจกต์ activity → Storage → Create Database → Neon แล้วเชื่อมกับโปรเจกต์ (จะได้ DATABASE_URL)</li>
            <li>ในเครื่อง: <code className="rounded bg-muted px-1">vercel env pull .env.local</code></li>
            <li><code className="rounded bg-muted px-1">node scripts/db-setup.mjs</code> แล้ว <code className="rounded bg-muted px-1">node scripts/import-roster.mjs &quot;ไฟล์.xlsx&quot;</code></li>
            <li>Redeploy เพื่อให้เว็บจริงอ่าน DATABASE_URL ได้</li>
          </ol>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      {/* สรุป */}
      <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'นักศึกษาในรายชื่อ', value: summary?.total ?? 0, icon: Users, tone: 'from-indigo-500 to-blue-600' },
          { label: 'เข้าระบบแล้ว', value: summary?.linked ?? 0, icon: UserCheck, tone: 'from-emerald-500 to-teal-600' },
          { label: 'ยังไม่เข้าระบบ', value: (summary?.total ?? 0) - (summary?.linked ?? 0), icon: UserX, tone: 'from-amber-500 to-orange-600' },
          { label: 'ความครอบคลุม', value: pct, suffix: '%', icon: GraduationCap, tone: 'from-violet-500 to-fuchsia-600' },
        ].map((s, i) => (
          <div
            key={s.label}
            style={{ '--i': i } as React.CSSProperties}
            className="motion-trigger card-lift relative overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-sm"
          >
            <span aria-hidden className={cn('absolute inset-x-0 top-0 h-1 bg-gradient-to-r', s.tone)} />
            <div className="flex items-center gap-3">
              <span className={cn('flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow', s.tone)}>
                <s.icon className="mi mi-pop h-5 w-5" />
              </span>
              <div>
                <p className="text-2xl font-extrabold tabular-nums">
                  {loading ? '–' : <CountUp value={s.value} />}
                  {s.suffix}
                </p>
                <p className="text-xs font-semibold text-muted-foreground">{s.label}</p>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* ตัวกรอง */}
      <Card className="rounded-2xl">
        <CardContent className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหารหัส ชื่อ หรือนามสกุล…" className="pl-9" />
          </div>
          <select
            value={cohort}
            onChange={(e) => setCohort(e.target.value)}
            className="h-10 rounded-xl border border-input bg-background px-3 text-sm"
            aria-label="รุ่น"
          >
            <option value="">ทุกรุ่น</option>
            {(data?.cohorts?.length ? data.cohorts : [{ cohort: 69, total: 0 }]).map((c) => (
              <option key={c.cohort} value={String(c.cohort)}>
                รหัส {c.cohort} {c.total ? `(${c.total})` : ''}
              </option>
            ))}
          </select>
          <div className="inline-flex rounded-xl border border-border bg-muted/60 p-1">
            {(
              [
                { k: 'all', label: 'ทั้งหมด' },
                { k: 'linked', label: 'เข้าระบบแล้ว' },
                { k: 'unlinked', label: 'ยังไม่เข้า' },
              ] as const
            ).map((s) => (
              <button
                key={s.k}
                type="button"
                onClick={() => setStatus(s.k)}
                className={cn(
                  'rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
                  status === s.k ? 'bg-background text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {s.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setDialog({ kind: 'add' })} className="motion-trigger shine">
              <UserPlus className="mi mi-pop h-4 w-4" />
              เพิ่มรายชื่อ
            </Button>
            <Button
              variant="outline"
              onClick={() => void syncProfiles()}
              disabled={syncingProfiles}
              className="motion-trigger"
              title="อัปเดตสาขาวิชาจากรายชื่อนี้ลงโปรไฟล์ผู้ใช้ที่เคยเข้าสู่ระบบแล้ว"
            >
              <GraduationCap className="h-4 w-4 text-primary" />
              {syncingProfiles ? 'กำลังซิงก์…' : 'ซิงก์สาขาลงโปรไฟล์'}
            </Button>
            <Button variant="outline" onClick={() => void load()} disabled={refreshing} className="motion-trigger">
              <RefreshCw className={cn('mi mi-spin h-4 w-4', refreshing && 'animate-spin')} />
              รีเฟรช
            </Button>
            <Button variant="outline" onClick={printBarcodeRoster} disabled={!data?.rows.length} className="motion-trigger">
              <Printer className="h-4 w-4 text-primary" />
              พิมพ์บาร์โค้ด
            </Button>
            <Button variant="outline" onClick={exportCsv} disabled={!data?.rows.length} className="motion-trigger text-emerald-600">
              <Download className="mi mi-bounce h-4 w-4" />
              CSV
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span className="relative flex h-2 w-2">
          <span className="absolute inset-0 animate-ping rounded-full bg-emerald-500 opacity-50" />
          <span className="relative h-2 w-2 rounded-full bg-emerald-500" />
        </span>
        {liveStatus === 'live' ? 'อัปเดตสดทันที' : 'อัปเดตอัตโนมัติทุก 20 วินาที'}
        {updatedAt && <span>· ล่าสุด {formatThai(new Date(updatedAt), { timeStyle: 'medium' })}</span>}
      </div>

      {/* รายชื่อ */}
      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-14 rounded-xl" />
          ))}
        </div>
      ) : !data?.rows.length ? (
        <div className="rounded-3xl border border-dashed border-border py-12 text-center text-sm text-muted-foreground">
          <EmptyIllustration kind="search" className="mx-auto mb-2 h-28 w-40 text-foreground" />
          ไม่พบนักศึกษาตามเงื่อนไข
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
          <div className="max-h-[65vh] divide-y divide-border overflow-y-auto">
            {data.rows.map((r) => (
              <div key={r.student_id} className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-primary/[0.03]">
                <span
                  className={cn(
                    'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-bold',
                    r.linked ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400' : 'bg-muted text-muted-foreground'
                  )}
                  title={r.linked ? 'เข้าระบบแล้ว' : 'ยังไม่เข้าระบบ'}
                >
                  {r.linked ? <UserCheck className="h-4 w-4" /> : <UserX className="h-4 w-4" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">
                    {r.title ?? ''}
                    {r.first_name} {r.last_name}
                  </p>
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                    <span className="font-mono">{r.student_id}</span>
                    {r.department && (
                      <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary">
                        {r.department}
                      </span>
                    )}
                  </p>
                </div>
                <span className="hidden w-40 shrink-0 text-right text-xs text-muted-foreground sm:block">
                  {r.last_login_at
                    ? `เข้าล่าสุด ${formatThai(new Date(r.last_login_at), { dateStyle: 'short', timeStyle: 'short' })}`
                    : 'ยังไม่เคยเข้าระบบ'}
                </span>
                <div className="flex shrink-0 items-center gap-0.5">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="motion-trigger h-8 w-8 rounded-lg"
                    aria-label={`แก้ไข ${r.first_name}`}
                    title="แก้ไข"
                    onClick={() => setDialog({ kind: 'edit', row: r })}
                  >
                    <Pencil className="mi mi-wiggle h-4 w-4 text-amber-500" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="motion-trigger h-8 w-8 rounded-lg hover:bg-rose-500/10"
                    aria-label={`ลบ ${r.first_name}`}
                    title="ลบออกจากรายชื่อ"
                    disabled={deleting === r.student_id}
                    onClick={() => void removeRow(r)}
                  >
                    <Trash2 className="mi mi-shake h-4 w-4 text-rose-500" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <RosterEditDialog mode={dialog} onClose={() => setDialog(null)} onSaved={() => void load(true)} />
    </div>
  );
}
