import { after, NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError } from '@/lib/db';
import { slugifyEventKey } from '@/lib/signup';
import {
  ALL_EVENTS_KEY,
  getOrCreateEventSheetSync,
  loadEventMasterWorkbook,
  rotateEventSheetToken,
  saveEventSheetLink,
} from '@/lib/eventMasterSheet';
import {
  createAndSyncMasterSpreadsheet,
  getGoogleSheetsReadiness,
  linkMasterSpreadsheet,
  syncMasterSpreadsheet,
  triggerEventSheetAutoSync,
} from '@/lib/googleSheetsSync';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ eventKey: string }> };

const resolveKey = async (params: Ctx['params']) => {
  const raw = (await params).eventKey;
  if (raw === ALL_EVENTS_KEY) return ALL_EVENTS_KEY;
  return slugifyEventKey(raw);
};

const fail = (err: unknown) => {
  if (err instanceof ApiAuthError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  if (err instanceof DbNotConfiguredError) {
    return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูล' }, { status: 503 });
  }
  if (err instanceof Error) {
    return NextResponse.json({ error: err.message }, { status: 422 });
  }
  console.error('[api/admin/events/master-sheet]', err);
  return NextResponse.json({ error: 'เกิดข้อผิดพลาด' }, { status: 500 });
};

/** GET — สถานะชีตรวม Google Sheets + รายการแท็บและจำนวนแถวล่าสุด */
export async function GET(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const key = await resolveKey(params);
    if (!key) return NextResponse.json({ error: 'ไม่พบรหัสงาน' }, { status: 404 });

    const [config, workbook] = await Promise.all([
      getOrCreateEventSheetSync(key),
      loadEventMasterWorkbook(key),
    ]);
    return NextResponse.json({
      config,
      readiness: getGoogleSheetsReadiness(),
      summary: workbook.summary,
      title: workbook.title,
      pairKind: workbook.pairKind,
      tabs: workbook.sheets.map((s) => ({
        name: s.name,
        banner: s.banner,
        accentHex: s.accentHex,
        headers: s.headers,
        rowCount: s.rows.length,
        previewRows: s.rows.slice(0, 5),
      })),
    });
  } catch (err) {
    return fail(err);
  }
}

/** POST { action: 'create' | 'link' | 'sync' | 'toggle-auto-sync' | 'rotate-token' | 'unlink', ... } */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const key = await resolveKey(params);
    if (!key) return NextResponse.json({ error: 'ไม่พบรหัสงาน' }, { status: 404 });

    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(b.action || '');

    if (action === 'create') {
      const title = typeof b.title === 'string' && b.title.trim() ? b.title.trim().slice(0, 120) : undefined;
      const shareWithEmails = admin.email ? [admin.email] : [];
      const { config, workbook } = await createAndSyncMasterSpreadsheet(key, { title, shareWithEmails });
      return NextResponse.json({
        config,
        summary: workbook.summary,
        tabs: workbook.sheets.map((s) => ({ name: s.name, rowCount: s.rows.length })),
      });
    }

    if (action === 'link') {
      const target = String(b.spreadsheetUrl || b.spreadsheetId || '');
      const title = typeof b.title === 'string' ? b.title.trim().slice(0, 120) || null : undefined;
      const trySync = b.trySync !== false;
      const res = await linkMasterSpreadsheet(key, target, { title, trySync });
      return NextResponse.json(res);
    }

    if (action === 'sync') {
      const { config, workbook } = await syncMasterSpreadsheet(key);
      return NextResponse.json({
        config,
        summary: workbook.summary,
        tabs: workbook.sheets.map((s) => ({ name: s.name, rowCount: s.rows.length })),
      });
    }

    if (action === 'toggle-auto-sync') {
      const enabled = b.autoSync !== false;
      const config = await saveEventSheetLink(key, { autoSync: enabled });
      if (enabled && config.spreadsheetId) after(() => triggerEventSheetAutoSync(key));
      return NextResponse.json({ config });
    }

    if (action === 'rotate-token') {
      const config = await rotateEventSheetToken(key);
      return NextResponse.json({ config });
    }

    if (action === 'unlink') {
      const config = await saveEventSheetLink(key, {
        spreadsheetId: null,
        spreadsheetUrl: null,
        lastSyncStatus: null,
        lastSyncError: null,
      });
      return NextResponse.json({ config });
    }

    return NextResponse.json({ error: 'คำสั่งไม่ถูกต้อง' }, { status: 400 });
  } catch (err) {
    return fail(err);
  }
}
