'use client';

/**
 * สร้างหน้าพิมพ์ใบรายชื่อพร้อมบาร์โค้ด Code 128 สำหรับแอดมินสแกนเช็กอิน (กระดาษ A4 แนวตั้ง)
 * - ใช้ร่วมกันได้ทุกหน้า: หน้าสแกนเช็กอิน, แท็บผู้สมัคร, รายชื่อนักศึกษา (Roster), และรายชื่อกิจกรรม
 * - มีแถบควบคุมด้านบน (ซ่อนตอนพิมพ์) สำหรับค้นหา, กรองเฉพาะยังไม่เช็กอิน และสลับขนาดบาร์โค้ด (ปกติ/ใหญ่)
 * - วาดบาร์โค้ดด้วย SVG vector <path fill="#000000"> จึงพิมพ์ดำคมชัดทุกเครื่องพิมพ์โดยไม่ต้องเปิด Background graphics
 */
import { enqueueSnackbar } from '@/lib/toast';
import { formatThai } from '@/lib/datetime';
import { code128SvgString } from '@/lib/scan/code128Encode';

export type BarcodeRosterRow = {
  /** ป้ายเสริมด้านซ้าย เช่น คิว CS01 หรือบทบาท */
  badge?: string | null;
  /** รหัสนักศึกษาที่แสดงให้คนอ่าน */
  studentId?: string | null;
  /** ชื่อ-นามสกุล */
  name: string;
  /** ชื่อเล่น (ถ้ามี) */
  nickname?: string | null;
  /** ข้อมูลเสริมบรรทัดรอง เช่น ชื่อฟอร์ม, สาขาวิชา, บทบาท */
  meta?: string | null;
  /** ข้อความที่จะเข้ารหัสเป็นบาร์โค้ด Code 128 (รหัสนักศึกษา 8–12 หลัก หรือ token บัตร) */
  scanCode: string | null;
  /** ข้อความใต้แท่งบาร์โค้ด (ไม่ระบุ = ใช้ studentId หรือ scanCode) */
  barcodeLabel?: string | null;
  /** เวลาเช็กอิน ISO (ถ้ามี = แสดง ✓ เวลา และเปิดตัวกรอง "ยังไม่เช็กอิน") */
  checkedInAt?: string | null;
  /** หมายเหตุสั้น ๆ เช่น รออนุมัติ / ไม่เข้าร่วม */
  note?: string | null;
};

export type BarcodeRosterOptions = {
  title: string;
  subtitle?: string;
  /** หัวคอลัมน์ป้ายเสริม (เมื่อมีอย่างน้อย 1 แถวที่มี badge) */
  badgeHeader?: string;
  /** แสดงคอลัมน์เช็กอิน / ช่องติ๊ก (ค่าเริ่มต้น true) */
  showCheckColumn?: boolean;
  /** ข้อความแนะนำสั้น ๆ ใต้หัวเอกสาร */
  hint?: string;
  /** สั่งเปิดหน้าต่างพิมพ์อัตโนมัติทันทีหรือไม่ (ค่าเริ่มต้น false เพื่อให้กรอง/ปรับขนาดก่อนได้) */
  autoPrint?: boolean;
};

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const hhmm = (iso: string) => {
  try {
    return formatThai(new Date(iso), { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
};

/** เปิดหน้าต่างใหม่พร้อมใบรายชื่อบาร์โค้ด Code 128 ที่พร้อมพิมพ์หรือสแกนจากจอได้ทันที */
export function openBarcodeRosterPrint(rows: BarcodeRosterRow[], opts: BarcodeRosterOptions): boolean {
  if (!rows.length) {
    enqueueSnackbar('ไม่มีรายชื่อสำหรับพิมพ์', { variant: 'warning' });
    return false;
  }

  const w = window.open('', '_blank', 'width=1020,height=960');
  if (!w) {
    enqueueSnackbar('เบราว์เซอร์บล็อกหน้าต่างพิมพ์ — กรุณาอนุญาตป๊อปอัปแล้วลองใหม่', { variant: 'warning' });
    return false;
  }

  const hasBadge = rows.some((r) => Boolean(r.badge));
  const hasCheckedIn = rows.some((r) => Boolean(r.checkedInAt));
  const showCheck = opts.showCheckColumn !== false;
  const checkedInCount = rows.filter((r) => Boolean(r.checkedInAt)).length;
  const withBarcodeCount = rows.filter((r) => Boolean(r.scanCode && r.scanCode.trim())).length;
  const printedAt = formatThai(new Date(), { dateStyle: 'medium', timeStyle: 'short' });

  const bodyHtml = rows
    .map((r, idx) => {
      const code = (r.scanCode ?? '').trim();
      const label = (r.barcodeLabel ?? r.studentId ?? code).trim();
      const svg = code
        ? code128SvgString(code, {
            barHeight: 38,
            quietModules: 10,
            padY: 3,
            label: label || false,
            className: 'bc-svg',
          })
        : '';
      const searchText = [r.badge, r.studentId, r.name, r.nickname, r.meta, r.note].filter(Boolean).join(' ').toLowerCase();
      const isChecked = Boolean(r.checkedInAt);
      const checkedTime = r.checkedInAt ? hhmm(r.checkedInAt) : '';

      return `<tr data-checked="${isChecked ? '1' : '0'}" data-q="${esc(searchText)}"${isChecked ? ' class="row-done"' : ''}>
        <td class="c-no">${idx + 1}</td>
        ${hasBadge ? `<td class="c-badge">${esc(r.badge || '—')}</td>` : ''}
        <td class="c-person">
          <div class="p-name">${esc(r.name)}${r.nickname ? ` <span class="p-nick">(${esc(r.nickname)})</span>` : ''}</div>
          <div class="p-sub">
            ${r.studentId ? `<span class="p-sid">${esc(r.studentId)}</span>` : ''}
            ${r.meta ? `<span class="p-meta">${esc(r.meta)}</span>` : ''}
            ${r.note ? `<span class="p-note">${esc(r.note)}</span>` : ''}
          </div>
        </td>
        <td class="c-bc">${svg || '<span class="no-bc">ไม่มีรหัสสแกน</span>'}</td>
        ${
          showCheck
            ? `<td class="c-chk">${isChecked ? `<span class="chk-done">✓ ${esc(checkedTime)}</span>` : '<span class="chk-box"></span>'}</td>`
            : ''
        }
      </tr>`;
    })
    .join('');

  const html = `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(opts.title)}</title>
<style>
  @page { size: A4 portrait; margin: 10mm 11mm; }
  * { box-sizing: border-box; }
  body {
    font-family: 'Sarabun', 'Noto Sans Thai', 'Leelawadee UI', Tahoma, Arial, sans-serif;
    margin: 0;
    padding: 0;
    color: #0f172a;
    background: #f8fafc;
  }
  .toolbar {
    position: sticky;
    top: 0;
    z-index: 20;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 10px 16px;
    background: #ffffff;
    border-bottom: 1px solid #e2e8f0;
    box-shadow: 0 1px 4px rgba(15, 23, 42, .06);
  }
  .toolbar input[type="search"] {
    height: 34px;
    min-width: 190px;
    flex: 1;
    max-width: 280px;
    padding: 0 10px;
    border: 1px solid #cbd5e1;
    border-radius: 8px;
    font-family: inherit;
    font-size: 13px;
  }
  .seg {
    display: inline-flex;
    border: 1px solid #cbd5e1;
    border-radius: 8px;
    overflow: hidden;
    background: #f1f5f9;
  }
  .seg button {
    border: 0;
    background: transparent;
    padding: 6px 11px;
    font-family: inherit;
    font-size: 12px;
    font-weight: 700;
    color: #475569;
    cursor: pointer;
  }
  .seg button.active {
    background: #0f172a;
    color: #ffffff;
  }
  .btn-print {
    margin-left: auto;
    border: 0;
    border-radius: 9px;
    background: #2563eb;
    color: #ffffff;
    padding: 8px 16px;
    font-family: inherit;
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
  }
  .btn-print:hover { background: #1d4ed8; }
  .sheet {
    max-width: 210mm;
    margin: 14px auto 28px;
    background: #ffffff;
    padding: 16px 20px;
    border: 1px solid #e2e8f0;
    border-radius: 12px;
  }
  .doc-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 8px;
    padding-bottom: 10px;
    margin-bottom: 10px;
    border-bottom: 2px solid #0f172a;
  }
  h1 { margin: 0; font-size: 18px; line-height: 1.3; font-weight: 800; }
  .sub { margin: 3px 0 0; font-size: 12px; color: #475569; }
  .meta-right { text-align: right; font-size: 11px; color: #475569; line-height: 1.5; }
  .hint {
    margin: 0 0 10px;
    padding: 6px 10px;
    background: #f1f5f9;
    border-radius: 6px;
    font-size: 11px;
    color: #334155;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
  }
  thead { display: table-header-group; }
  th, td {
    border: 1px solid #cbd5e1;
    padding: 6px 8px;
    vertical-align: middle;
  }
  th {
    background: #f1f5f9;
    font-size: 11px;
    font-weight: 800;
    color: #334155;
    text-align: left;
  }
  tr { break-inside: avoid; page-break-inside: avoid; }
  tr.hidden { display: none !important; }
  tr.row-done td.c-person { color: #475569; }
  td.c-no { width: 34px; text-align: center; font-weight: 700; color: #475569; font-variant-numeric: tabular-nums; }
  td.c-badge {
    width: 66px;
    text-align: center;
    font-family: ui-monospace, Consolas, monospace;
    font-size: 14px;
    font-weight: 800;
    white-space: nowrap;
  }
  td.c-person { min-width: 170px; }
  .p-name { font-size: 14px; font-weight: 700; line-height: 1.25; }
  .p-nick { font-weight: 800; color: #1d4ed8; }
  .p-sub { margin-top: 2px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; font-size: 11px; color: #475569; }
  .p-sid { font-family: ui-monospace, Consolas, monospace; font-weight: 700; color: #0f172a; }
  .p-note { padding: 1px 5px; border-radius: 4px; background: #fef3c7; color: #92400e; font-weight: 700; }
  td.c-bc {
    width: 215px;
    padding: 5px 8px;
    background: #ffffff;
    text-align: center;
  }
  .bc-svg {
    display: block;
    margin: 0 auto;
    width: 196px;
    max-width: 100%;
    height: 52px;
  }
  body.bc-lg td.c-bc { width: 265px; padding: 7px 10px; }
  body.bc-lg .bc-svg { width: 245px; height: 64px; }
  .no-bc { font-size: 11px; color: #94a3b8; font-style: italic; }
  td.c-chk { width: 58px; text-align: center; }
  .chk-box {
    display: inline-block;
    width: 18px;
    height: 18px;
    border: 1.5px solid #64748b;
    border-radius: 4px;
  }
  .chk-done {
    display: inline-block;
    font-size: 11px;
    font-weight: 800;
    color: #047857;
    white-space: nowrap;
  }
  @media print {
    body { background: #ffffff; }
    .no-print { display: none !important; }
    .sheet { max-width: none; margin: 0; padding: 0; border: 0; border-radius: 0; }
    .p-nick { color: #0f172a; }
  }
</style>
</head>
<body>
  <div class="toolbar no-print">
    <input id="q" type="search" placeholder="ค้นหารหัส / ชื่อ / ชื่อเล่น เพื่อสแกนจากจอ…" autocomplete="off" />
    ${
      hasCheckedIn
        ? `<div class="seg" role="group" aria-label="กรองสถานะเช็กอิน">
            <button type="button" data-filter="all" class="active">ทั้งหมด (${rows.length})</button>
            <button type="button" data-filter="pending">ยังไม่เช็กอิน (${rows.length - checkedInCount})</button>
          </div>`
        : ''
    }
    <div class="seg" role="group" aria-label="ขนาดบาร์โค้ด">
      <button type="button" data-size="normal" class="active">บาร์โค้ดปกติ</button>
      <button type="button" data-size="lg">บาร์โค้ดใหญ่</button>
    </div>
    <button type="button" class="btn-print" onclick="window.print()">พิมพ์ใบรายชื่อ / บันทึก PDF</button>
  </div>

  <div class="sheet">
    <header class="doc-head">
      <div>
        <h1>${esc(opts.title)}</h1>
        ${opts.subtitle ? `<p class="sub">${esc(opts.subtitle)}</p>` : ''}
      </div>
      <div class="meta-right">
        <div>พิมพ์เมื่อ ${esc(printedAt)}</div>
        <div>แสดง <b id="vis-count">${rows.length}</b> / ${rows.length} คน · มีบาร์โค้ด ${withBarcodeCount} คน${hasCheckedIn ? ` · เช็กอินแล้ว ${checkedInCount}` : ''}</div>
      </div>
    </header>
    <p class="hint">${esc(opts.hint || 'สแกนบาร์โค้ด Code 128 ในช่องขวาด้วยหน้า “สแกนเช็กอินเข้างาน”, ตู้เช็กอิน หรือเครื่องสแกนบาร์โค้ด USB เพื่อเช็กอินได้ทันที')}</p>
    <table>
      <thead>
        <tr>
          <th style="text-align:center">#</th>
          ${hasBadge ? `<th style="text-align:center">${esc(opts.badgeHeader || 'คิว')}</th>` : ''}
          <th>ชื่อ-นามสกุล / รหัสนักศึกษา</th>
          <th style="text-align:center">บาร์โค้ดเช็กอิน (Code 128)</th>
          ${showCheck ? '<th style="text-align:center">เช็กอิน</th>' : ''}
        </tr>
      </thead>
      <tbody id="rows">${bodyHtml}</tbody>
    </table>
  </div>

<script>
(function () {
  var rows = Array.prototype.slice.call(document.querySelectorAll('#rows tr'));
  var qInput = document.getElementById('q');
  var visCount = document.getElementById('vis-count');
  var filter = 'all';

  function apply() {
    var q = (qInput && qInput.value || '').trim().toLowerCase();
    var shown = 0;
    for (var i = 0; i < rows.length; i++) {
      var tr = rows[i];
      var okFilter = filter === 'all' || tr.getAttribute('data-checked') !== '1';
      var okQ = !q || (tr.getAttribute('data-q') || '').indexOf(q) !== -1;
      var show = okFilter && okQ;
      tr.classList.toggle('hidden', !show);
      if (show) {
        shown++;
        var noCell = tr.querySelector('.c-no');
        if (noCell) noCell.textContent = String(shown);
      }
    }
    if (visCount) visCount.textContent = String(shown);
  }

  if (qInput) qInput.addEventListener('input', apply);

  document.querySelectorAll('[data-filter]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      filter = btn.getAttribute('data-filter') || 'all';
      document.querySelectorAll('[data-filter]').forEach(function (b) { b.classList.toggle('active', b === btn); });
      apply();
    });
  });

  document.querySelectorAll('[data-size]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var lg = btn.getAttribute('data-size') === 'lg';
      document.body.classList.toggle('bc-lg', lg);
      document.querySelectorAll('[data-size]').forEach(function (b) { b.classList.toggle('active', b === btn); });
    });
  });

  ${opts.autoPrint ? 'window.onload = function () { window.print(); };' : ''}
})();
</script>
</body>
</html>`;

  w.document.open();
  w.document.write(html);
  w.document.close();
  return true;
}
