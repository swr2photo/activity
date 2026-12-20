'use client';

/**
 * ลำดับคิว CS ของน้อง (เขียนลงป้ายชื่อก่อนเข้างาน / เรียกขึ้นเฉลยวันงาน)
 * - เรียง CS01 → … พร้อมชื่อเล่น ชื่อ รหัส
 * - พิมพ์ / ดาวน์โหลด CSV
 * - ล็อกเลข: เขียนลงป้ายแล้วเลขไม่เลื่อน แม้จับคู่น้องเพิ่มทีหลัง (คนใหม่ได้เลขต่อท้าย)
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Download, ListOrdered, Lock, Printer, Unlock } from 'lucide-react';
import { enqueueSnackbar } from '@/lib/toast';
import { formatThai } from '@/lib/datetime';
import { formatCsNo } from '@/lib/signupBuddy';
import { code128SvgString } from '@/lib/scan/code128Encode';
import { useConfirm } from '@/components/providers/ConfirmDialogProvider';
import { Button } from '@/components/ui/button';
import { api, downloadCsv, Group } from './shared';

export type CsRow = { csNo: number | null; nickname: string | null; name: string; studentId: string | null; seniorName: string };
type LockStatus = { locked: number; lockedAt: string | null };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** เปิดหน้าพิมพ์ (ตารางตัวใหญ่ อ่านง่าย พร้อมบาร์โค้ด Code 128 เช็กอิน และไม่มีชื่อพี่ — กันเฉลยก่อนเวลา) */
function printList(title: string, rows: CsRow[]) {
  const w = window.open('', '_blank', 'width=980,height=1000');
  if (!w) {
    enqueueSnackbar('เบราว์เซอร์บล็อกหน้าต่างพิมพ์ — อนุญาตป๊อปอัปแล้วลองใหม่', { variant: 'warning' });
    return;
  }
  const body = rows
    .map((r) => {
      const sid = (r.studentId ?? '').trim();
      const bc = sid
        ? code128SvgString(sid, { barHeight: 34, quietModules: 10, padY: 2, label: sid, className: 'bc-svg' })
        : '';
      return `<tr><td class="cs">${esc(formatCsNo(r.csNo) ?? '—')}</td><td class="nick">${esc(r.nickname || '')}</td><td>${esc(r.name)}</td><td class="sid">${esc(sid)}</td><td class="bc">${bc || '—'}</td><td class="chk"></td></tr>`;
    })
    .join('');
  w.document.write(`<!doctype html><html lang="th"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
  @page{size:A4 portrait;margin:10mm 11mm}
  body{font-family:'Sarabun','Noto Sans Thai',Tahoma,sans-serif;margin:20px;color:#0f172a}
  .bar{display:flex;align-items:center;gap:12px;margin-bottom:12px;padding:8px 12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;font-size:13px}
  .bar label{display:inline-flex;align-items:center;gap:6px;font-weight:700;cursor:pointer}
  .bar button{margin-left:auto;border:0;border-radius:8px;background:#2563eb;color:#fff;padding:7px 14px;font-family:inherit;font-size:13px;font-weight:700;cursor:pointer}
  h1{font-size:20px;margin:0 0 4px} p{margin:0 0 12px;color:#475569;font-size:12px}
  table{width:100%;border-collapse:collapse;font-size:14px}
  thead{display:table-header-group}
  th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left;vertical-align:middle}
  th{background:#f1f5f9;font-size:11px;text-transform:uppercase;letter-spacing:.04em}
  td.cs{font-weight:800;font-size:17px;width:62px;font-family:ui-monospace,Consolas,monospace}
  td.nick{font-weight:700;width:100px} td.sid{font-family:ui-monospace,Consolas,monospace;width:104px;font-size:13px}
  td.bc{width:186px;text-align:center;background:#fff;padding:4px 6px}
  .bc-svg{display:block;margin:0 auto;width:172px;max-width:100%;height:46px}
  td.chk{width:46px}
  tr{break-inside:avoid}
  body.hide-bc th.bc-col,body.hide-bc td.bc{display:none}
  @media print{body{margin:0}.no-print{display:none!important}}
</style></head><body>
<div class="bar no-print">
  <label><input type="checkbox" checked onchange="document.body.classList.toggle('hide-bc',!this.checked)"> แสดงบาร์โค้ดเช็กอิน (Code 128)</label>
  <button type="button" onclick="window.print()">พิมพ์ / บันทึก PDF</button>
</div>
<h1>${esc(title)}</h1><p>พิมพ์เมื่อ ${esc(formatThai(new Date(), { dateStyle: 'medium', timeStyle: 'short' }))} · ${rows.length} คน · สแกนบาร์โค้ดเช็กอินได้ทันที · ช่องขวาสุดไว้ติ๊กเมื่อเขียนป้ายแล้ว</p>
<table><thead><tr><th>คิว</th><th>ชื่อเล่น</th><th>ชื่อ-นามสกุล</th><th>รหัส</th><th class="bc-col" style="text-align:center">บาร์โค้ดเช็กอิน</th><th>✓</th></tr></thead><tbody>${body}</tbody></table>
<script>window.onload=function(){window.print()}</script></body></html>`);
  w.document.close();
}

export default function CsNameTagList({ eventKey, rows, juniorLabel, onChanged }: { eventKey: string; rows: CsRow[]; juniorLabel: string; onChanged: () => void }) {
  const confirm = useConfirm();
  const base = `/api/admin/events/${encodeURIComponent(eventKey)}/cs-lock`;
  const [lock, setLock] = useState<LockStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const sorted = useMemo(() => [...rows].sort((a, b) => (a.csNo ?? Infinity) - (b.csNo ?? Infinity)), [rows]);

  useEffect(() => {
    let alive = true;
    api<LockStatus>(base).then(
      (s) => alive && setLock(s),
      () => undefined
    );
    return () => {
      alive = false;
    };
  }, [base]);

  const setLocked = async (on: boolean) => {
    if (!on) {
      const ok = await confirm({
        title: 'ปลดล็อกเลข CS?',
        description: 'เลขจะเรียงใหม่ตามรหัสนักศึกษา — ถ้าเขียนลงป้ายชื่อไปแล้ว เลขบนป้ายอาจไม่ตรงกับระบบ',
        confirmText: 'ปลดล็อก',
        cancelText: 'ยกเลิก',
        variant: 'destructive',
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      setLock(await api<LockStatus>(base, { method: 'POST', body: JSON.stringify({ lock: on }) }));
      enqueueSnackbar(on ? 'ล็อกเลข CS แล้ว — เลขบนป้ายจะไม่เลื่อน' : 'ปลดล็อกแล้ว', { variant: 'success' });
      onChanged();
    } catch (e: unknown) {
      enqueueSnackbar(e instanceof Error && e.message ? e.message : 'ทำรายการไม่สำเร็จ', { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const title = `ลำดับคิว CS ${juniorLabel} — ${eventKey}`;
  const locked = (lock?.locked ?? 0) > 0;

  return (
    <Group
      icon={<ListOrdered className="h-5 w-5" />}
      title={`ลำดับคิว CS สำหรับป้ายชื่อ${juniorLabel} (${sorted.length} คน)`}
      description={`เลข CS เรียงตามรหัสนักศึกษาของ${juniorLabel}ที่จับคู่แล้วทั้งงาน — ใช้เขียนป้ายชื่อก่อนเข้างาน และเป็นลำดับเรียกขึ้นเฉลยวันงาน (ตรงกับที่พี่เห็นในการ์ดและบนบัตรน้อง)`}
    >
      <div
        className={
          locked
            ? 'mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300'
            : 'mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-300'
        }
      >
        {locked ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
        <span className="min-w-0 flex-1">
          {locked
            ? `ล็อกเลขแล้ว${lock?.lockedAt ? ` เมื่อ ${formatThai(new Date(lock.lockedAt), { dateStyle: 'medium', timeStyle: 'short' })}` : ''} — จับคู่น้องเพิ่ม/สุ่มใหม่ เลขเดิมไม่เปลี่ยน คนใหม่ได้เลขต่อท้าย`
            : 'ยังไม่ล็อก — ถ้าจับคู่เพิ่มหรือสุ่มใหม่ เลขอาจเลื่อน ควรล็อกก่อนเขียนลงป้ายชื่อ'}
        </span>
        <Button size="sm" variant={locked ? 'ghost' : 'default'} className="h-8" disabled={busy || !sorted.length} onClick={() => void setLocked(!locked)}>
          {locked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
          {locked ? 'ปลดล็อก' : 'ล็อกเลขตอนนี้'}
        </Button>
      </div>

      <div className="mb-3 flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => printList(title, sorted)} disabled={!sorted.length}>
          <Printer className="h-4 w-4" /> พิมพ์รายชื่อ (พร้อมบาร์โค้ด)
        </Button>
        <Button
          variant="outline"
          className="text-emerald-600"
          disabled={!sorted.length}
          onClick={() =>
            downloadCsv(`คิวCS_${eventKey}.csv`, [
              ['คิว', 'ชื่อเล่น', 'ชื่อ-นามสกุล', 'รหัสนักศึกษา'],
              ...sorted.map((r) => [formatCsNo(r.csNo) ?? '', r.nickname ?? '', r.name, r.studentId ?? '']),
            ])
          }
        >
          <Download className="h-4 w-4" /> CSV
        </Button>
      </div>

      <div className="max-h-80 overflow-y-auto rounded-xl border border-border">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-muted/90 text-left text-xs text-muted-foreground backdrop-blur">
            <tr>
              <th className="px-3 py-2">คิว</th>
              <th className="px-3 py-2">ชื่อเล่น</th>
              <th className="px-3 py-2">ชื่อ-นามสกุล</th>
              <th className="px-3 py-2">รหัส</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {sorted.map((r, i) => (
              <tr key={`${r.studentId}-${i}`}>
                <td className="px-3 py-1.5 font-mono font-extrabold text-violet-700 dark:text-violet-300">{formatCsNo(r.csNo) ?? '—'}</td>
                <td className="px-3 py-1.5 font-semibold">{r.nickname || '—'}</td>
                <td className="px-3 py-1.5">{r.name}</td>
                <td className="px-3 py-1.5 font-mono text-xs text-muted-foreground">{r.studentId ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">รายการพิมพ์ไม่มีชื่อพี่ เพื่อไม่ให้เผลอเฉลยก่อนเวลา</p>
    </Group>
  );
}
