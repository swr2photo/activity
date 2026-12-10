'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Copy, Download, ExternalLink, FileSpreadsheet, KeyRound, Link2Off, RefreshCw, ShieldAlert, Table2 } from 'lucide-react';
import { enqueueSnackbar } from '@/lib/toast';
import { useConfirm } from '@/components/providers/ConfirmDialogProvider';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { api, downloadCsv, Group, Segmented, ToggleRow, type AdminApplication, type AdminForm } from './shared';
import MasterSheetPanel from './MasterSheetPanel';
import { formatAnswerForDisplay } from '@/lib/surveyModel';
import { formatThai } from '@/lib/datetime';

const STATUS_TH: Record<string, string> = { submitted: 'รอตรวจ', approved: 'อนุมัติ', rejected: 'ไม่ผ่าน', cancelled: 'ยกเลิก' };

/** แยก CSV แบบง่าย (รองรับ "..." และ "" ในช่อง) — ใช้แสดงตัวอย่างไม่กี่แถว */
function parseCsv(text: string, maxRows: number) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length && rows.length < maxRows; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch !== '\r') cell += ch;
  }
  if ((cell || row.length) && rows.length < maxRows) rows.push([...row, cell]);
  return rows;
}

/**
 * Apps Script สำหรับ Google Sheets: ดึง CSV จากลิงก์ลับทุก 1 นาที แล้วเขียนลงชีต “ผู้สมัคร”
 * (IMPORTDATA ถูก Google แคชราว 1 ชม. — สคริปต์นี้ทำให้การแก้ไขขึ้นในชีตแทบทันที)
 */
function appsScript(url: string) {
  return `// วางใน ส่วนขยาย › Apps Script แล้วกด Run ที่ฟังก์ชัน setup ครั้งเดียว
const DATA_URL = '${url}';
const SHEET_NAME = 'ผู้สมัคร';

function syncSignups() {
  const res = UrlFetchApp.fetch(DATA_URL, { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('ดึงข้อมูลไม่สำเร็จ (HTTP ' + res.getResponseCode() + ')');
  const rows = Utilities.parseCsv(res.getContentText('UTF-8'));
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);
  sheet.clearContents();
  if (!rows.length) return;
  const width = Math.max.apply(null, rows.map(function (r) { return r.length; }));
  const data = rows.map(function (r) { return r.concat(new Array(width - r.length).fill('')); });
  const range = sheet.getRange(1, 1, data.length, width);
  range.setNumberFormat('@'); // เก็บเป็นข้อความ — เบอร์โทรไม่หาย 0 ข้างหน้า
  range.setValues(data);
  sheet.setFrozenRows(1);
  sheet.getRange(1, width + 2).setValue('อัปเดตล่าสุด ' + new Date().toLocaleString('th-TH'));
}

function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('syncSignups').timeBased().everyMinutes(1).create();
  syncSignups();
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('ผู้สมัคร').addItem('รีเฟรชตอนนี้', 'syncSignups').addToUi();
}
`;
}

function CodeBox({ code }: { code: string }) {
  return (
    <div className="overflow-hidden rounded-xl border border-border">
      <div className="flex items-center justify-between border-b border-border bg-muted/50 px-3 py-2">
        <span className="text-xs font-semibold text-muted-foreground">Apps Script</span>
        <Button
          size="sm"
          className="motion-trigger h-8"
          onClick={async () => {
            await navigator.clipboard.writeText(code).catch(() => {});
            enqueueSnackbar('คัดลอกโค้ดแล้ว', { variant: 'success', autoHideDuration: 1800 });
          }}
        >
          <Copy className="mi mi-pop h-3.5 w-3.5" />
          คัดลอกโค้ด
        </Button>
      </div>
      <pre className="max-h-64 overflow-auto bg-background p-3 text-[11px] leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function CopyBox({ label, value, mono = true, primary = false }: { label: string; value: string; mono?: boolean; primary?: boolean }) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      <div className="flex gap-2">
        <Input readOnly value={value} onFocus={(e) => e.currentTarget.select()} className={mono ? 'font-mono text-xs' : ''} />
        <Button
          variant={primary ? 'default' : 'outline'}
          className="motion-trigger shrink-0"
          onClick={async () => {
            await navigator.clipboard.writeText(value).catch(() => {});
            enqueueSnackbar('คัดลอกแล้ว', { variant: 'success', autoHideDuration: 1800 });
          }}
        >
          <Copy className="mi mi-pop h-4 w-4" />
          คัดลอก
        </Button>
      </div>
    </div>
  );
}

/** แชร์ข้อมูลผู้สมัครไป Google Sheets แบบอัปเดตอัตโนมัติ (=IMPORTDATA) + ดาวน์โหลดไฟล์ */
export default function SheetsShare({ form, onFormChange }: { form: AdminForm; onFormChange: (f: AdminForm) => void }) {
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const [includeCancelled, setIncludeCancelled] = useState(false);
  const [mode, setMode] = useState<'script' | 'formula'>('script');
  const [preview, setPreview] = useState<string[][] | null>(null);
  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const url = useMemo(() => {
    if (!form.exportToken) return '';
    const u = `${origin}/api/signup-export/${form.exportToken}`;
    return includeCancelled ? `${u}?all=1` : u;
  }, [origin, form.exportToken, includeCancelled]);
  const formula = url ? `=IMPORTDATA("${url}")` : '';

  useEffect(() => {
    if (!url) return setPreview(null);
    let alive = true;
    setPreview(null);
    fetch(url, { cache: 'no-store' })
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((t) => alive && setPreview(parseCsv(t, 6)))
      .catch(() => alive && setPreview([]));
    return () => {
      alive = false;
    };
  }, [url]);

  const action = async (kind: 'rotate-export' | 'disable-export') => {
    if (form.exportToken) {
      const ok = await confirm({
        title: kind === 'rotate-export' ? 'สร้างลิงก์ใหม่?' : 'ปิดลิงก์ข้อมูลสด?',
        description:
          kind === 'rotate-export'
            ? 'ลิงก์เดิมจะใช้ไม่ได้ทันที — ชีตที่ใช้ลิงก์เดิมต้องเปลี่ยนสูตรเป็นลิงก์ใหม่'
            : 'ชีตที่ดึงข้อมูลจากลิงก์นี้จะหยุดอัปเดต (ข้อมูลเดิมในชีตยังอยู่จนกว่าจะรีเฟรช)',
        confirmText: kind === 'rotate-export' ? 'สร้างลิงก์ใหม่' : 'ปิดลิงก์',
        cancelText: 'ยกเลิก',
        variant: 'warning',
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const res = await api<{ form: AdminForm }>(`/api/admin/signup-forms/${form.id}`, {
        method: 'POST',
        body: JSON.stringify({ action: kind }),
      });
      onFormChange({ ...form, exportToken: res.form.exportToken });
      enqueueSnackbar(kind === 'rotate-export' ? 'สร้างลิงก์ข้อมูลสดแล้ว' : 'ปิดลิงก์แล้ว', { variant: 'success' });
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'ทำรายการไม่สำเร็จ', { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  /** ดาวน์โหลดไฟล์ทันที (ไม่ต้องเปิดลิงก์สาธารณะ) */
  const downloadNow = async () => {
    setBusy(true);
    try {
      const res = await api<{ applications: AdminApplication[] }>(`/api/admin/signup-forms/${form.id}/applications`);
      const qs = form.form.questions;
      const list = res.applications.filter((a) => includeCancelled || a.status !== 'cancelled');
      downloadCsv(`ผู้สมัคร_${form.slug}.csv`, [
        ['รหัสนักศึกษา', 'คำนำหน้า', 'ชื่อ', 'นามสกุล', 'อีเมล', ...(form.rsvpEnabled ? ['เข้าร่วม'] : []), 'สถานะ', 'สมัครเมื่อ', ...qs.map((x) => x.question)],
        ...list.map((a) => [
          a.studentId,
          a.title,
          a.firstName,
          a.lastName,
          a.email,
          ...(form.rsvpEnabled ? [a.attending ? 'เข้าร่วม' : 'ไม่เข้าร่วม'] : []),
          STATUS_TH[a.status] ?? a.status,
          formatThai(new Date(a.createdAt), { dateStyle: 'short', timeStyle: 'short' }),
          ...qs.map((x) => formatAnswerForDisplay(x, a.answers[x.id], a.otherAnswers[x.id])),
        ]),
      ]);
    } catch (e: any) {
      enqueueSnackbar(e?.message || 'ดาวน์โหลดไม่สำเร็จ', { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="animate-section space-y-5">
      <MasterSheetPanel eventKey={form.eventKey || '_all'} />

      <Group
        icon={<FileSpreadsheet className="h-5 w-5" />}
        title="ส่งออกเฉพาะฟอร์มนี้ (แยกเดี่ยว)"
        description="ใช้เมื่อต้องการดึงข้อมูลเฉพาะฟอร์มนี้เพียงแท็บเดียว — หากต้องการรวมทุกชั้นปี + ผลจับคู่ + คำใบ้ ใช้ “ชีตรวม Google Sheets” ด้านบนได้เลย"
      >
        {!form.exportToken ? (
          <div className="rounded-2xl border border-dashed border-border p-5 text-center">
            <Table2 className="mx-auto mb-2 h-9 w-9 animate-float text-emerald-500" />
            <p className="text-sm text-muted-foreground">สร้างลิงก์ข้อมูลลับ แล้วนำสูตรไปวางใน Google Sheets</p>
            <Button className="motion-trigger shine mt-4" disabled={busy} onClick={() => void action('rotate-export')}>
              <KeyRound className="mi mi-wiggle h-4 w-4" />
              สร้างลิงก์ข้อมูลสด
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <Segmented
              value={mode}
              onChange={setMode}
              options={[
                { value: 'script', label: 'อัปเดตทุก 1 นาที (แนะนำ)' },
                { value: 'formula', label: 'สูตร IMPORTDATA' },
              ]}
            />

            {mode === 'script' ? (
              <>
                <ol className="grid gap-2 text-sm sm:grid-cols-2">
                  {[
                    <>
                      เปิด{' '}
                      <a href="https://sheets.new" target="_blank" rel="noopener noreferrer" className="font-semibold text-primary underline-offset-2 hover:underline">
                        Google Sheets ใหม่
                      </a>{' '}
                      → เมนู <b>ส่วนขยาย › Apps Script</b>
                    </>,
                    <>ลบโค้ดเดิม วางโค้ดด้านล่าง แล้วกดบันทึก</>,
                    <>
                      เลือกฟังก์ชัน <b>setup</b> แล้วกด <b>Run</b> (อนุญาตสิทธิ์ครั้งแรก)
                    </>,
                    <>เสร็จ — ชีต “ผู้สมัคร” อัปเดตเองทุก 1 นาที และมีเมนู “รีเฟรชตอนนี้”</>,
                  ].map((st, i) => (
                    <li key={i} className="flex items-start gap-2 rounded-xl bg-muted/50 p-3">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-xs font-bold text-white">{i + 1}</span>
                      <span className="leading-snug">{st}</span>
                    </li>
                  ))}
                </ol>
                <CodeBox code={appsScript(url)} />
              </>
            ) : (
              <>
                <p className="rounded-xl bg-muted/50 p-3 text-sm">
                  วางสูตรนี้ที่ช่อง A1 ของชีตใหม่ — <b>Google รีเฟรชเองราว 1 ชั่วโมงครั้ง</b> การแก้ไขล่าสุดจึงอาจยังไม่ขึ้นทันที (ถ้าต้องการให้ทันใจ ใช้แบบ “อัปเดตทุก 1 นาที”)
                </p>
                <CopyBox label="สูตรสำหรับ Google Sheets" value={formula} primary />
              </>
            )}
            <CopyBox label="ลิงก์ข้อมูล (CSV)" value={url} />
            <ToggleRow title="รวมผู้ที่ยกเลิกการสมัคร" description="ปิดไว้ = เฉพาะผู้สมัครที่ยังอยู่" checked={includeCancelled} onChange={setIncludeCancelled} />

            <div className="flex flex-wrap gap-2">
              <Button variant="outline" asChild className="motion-trigger">
                <a href="https://sheets.new" target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="mi mi-nudge h-4 w-4" />
                  เปิด Google Sheets
                </a>
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => void action('rotate-export')} className="motion-trigger">
                <RefreshCw className="mi mi-spin h-4 w-4" />
                สร้างลิงก์ใหม่
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => void action('disable-export')} className="motion-trigger text-rose-600 hover:bg-rose-500/10 hover:text-rose-600">
                <Link2Off className="mi mi-shake h-4 w-4" />
                ปิดลิงก์
              </Button>
            </div>

            <p className="flex items-start gap-2 rounded-xl bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              ใครมีลิงก์นี้ก็อ่านข้อมูลผู้สมัครได้ — แชร์เฉพาะทีมงาน หากหลุดให้กด “สร้างลิงก์ใหม่”
            </p>
          </div>
        )}
      </Group>

      {form.exportToken && (
        <Group icon={<Table2 className="h-5 w-5" />} title="ตัวอย่างข้อมูลที่ชีตจะได้รับ" description="แสดง 5 แถวแรก (คอลัมน์ตามคำถามในฟอร์ม)">
          {preview === null ? (
            <Skeleton className="h-36 rounded-xl" />
          ) : preview.length <= 1 ? (
            <p className="text-sm text-muted-foreground">ยังไม่มีผู้สมัคร — ชีตจะมีเฉพาะหัวตาราง</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full min-w-max text-left text-xs">
                <thead className="bg-emerald-500/10 text-emerald-900 dark:text-emerald-200">
                  <tr>
                    {preview[0].map((h, i) => (
                      <th key={i} className="whitespace-nowrap px-3 py-2 font-bold">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {preview.slice(1).map((r, i) => (
                    <tr key={i}>
                      {r.map((c, j) => (
                        <td key={j} className="max-w-[16rem] truncate whitespace-nowrap px-3 py-1.5">
                          {c}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Group>
      )}

      <Group icon={<Download className="h-5 w-5" />} title="ดาวน์โหลดไฟล์" description="ไฟล์ CSV เปิดได้ทั้ง Excel และ Google Sheets (ภาษาไทยไม่เพี้ยน)">
        <Button variant="outline" disabled={busy} onClick={() => void downloadNow()} className="motion-trigger text-emerald-600">
          <Download className="mi mi-bounce h-4 w-4" />
          ดาวน์โหลด CSV ตอนนี้
        </Button>
      </Group>
    </div>
  );
}
