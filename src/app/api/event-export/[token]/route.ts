import { NextRequest, NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import { isDbConfigured } from '@/lib/db';
import { findEventSheetSyncByToken, loadEventMasterWorkbook } from '@/lib/eventMasterSheet';
import { sheetToCsv } from '@/lib/eventMasterSheetCore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ token: string }> };

/**
 * GET /api/event-export/:token — จุดดึงข้อมูล "ชีตรวม" ทั้งงานจากลิงก์ลับเดียว
 *   ?format=json (ค่าเริ่มต้น) → โครงสร้างทุกแท็บสำหรับ Google Apps Script ชีตรวม
 *   ?format=xlsx → ดาวน์โหลดไฟล์ Excel (.xlsx) รวมทุกแท็บทันที
 *   ?tab=<ชื่อแท็บ> → CSV ของแท็บที่ระบุสำหรับ =IMPORTDATA("...")
 *   ?all=1 → รวมผู้สมัครที่ยกเลิกด้วย
 */
export async function GET(req: NextRequest, { params }: Ctx) {
  const { token } = await params;
  if (!isDbConfigured() || !/^[A-Za-z0-9_-]{24,64}$/.test(token)) {
    return new NextResponse('not found', { status: 404 });
  }
  try {
    const syncCfg = await findEventSheetSyncByToken(token);
    if (!syncCfg) return new NextResponse('not found', { status: 404 });

    const sp = req.nextUrl.searchParams;
    const includeCancelled = sp.get('all') === '1';
    const format = (sp.get('format') || 'json').toLowerCase();
    const tabParam = sp.get('tab');

    const wb = await loadEventMasterWorkbook(syncCfg.eventKey, {
      includeCancelled,
      titleOverride: syncCfg.sheetTitle,
    });

    if (tabParam) {
      const tab = wb.sheets.find((s) => s.name === tabParam) ?? wb.sheets[0];
      if (!tab) return new NextResponse('tab not found', { status: 404 });
      const bom = sp.get('bom') === '1' ? '\uFEFF' : '';
      return new NextResponse(bom + sheetToCsv(tab), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `inline; filename="${syncCfg.eventKey}.csv"`,
          'Cache-Control': 'no-store',
          'X-Robots-Tag': 'noindex',
        },
      });
    }

    if (format === 'xlsx') {
      const book = XLSX.utils.book_new();
      for (const tab of wb.sheets) {
        const aoa = [[tab.banner], tab.headers, ...tab.rows];
        const ws = XLSX.utils.aoa_to_sheet(aoa);
        // ปรับความกว้างคอลัมน์ให้อ่านง่าย
        const colWidths = tab.headers.map((h, ci) => {
          let maxLen = h.length;
          for (let ri = 0; ri < Math.min(tab.rows.length, 60); ri++) {
            const v = String(tab.rows[ri]?.[ci] ?? '');
            if (v.length > maxLen) maxLen = v.length;
          }
          return { wch: Math.min(Math.max(maxLen + 3, 10), 42) };
        });
        ws['!cols'] = colWidths;
        if (tab.headers.length > 1) {
          ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: tab.headers.length - 1 } }];
        }
        XLSX.utils.book_append_sheet(book, ws, tab.name.slice(0, 31));
      }
      const buf = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
      const safeName = `master_${syncCfg.eventKey.replace(/[^a-zA-Z0-9_-]/g, '') || 'event'}.xlsx`;
      return new NextResponse(new Uint8Array(buf), {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="${safeName}"`,
          'Cache-Control': 'no-store',
          'X-Robots-Tag': 'noindex',
        },
      });
    }

    return NextResponse.json(wb, {
      headers: {
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex',
      },
    });
  } catch (err) {
    console.error('[api/event-export]', err);
    return NextResponse.json({ error: 'error' }, { status: 500 });
  }
}
