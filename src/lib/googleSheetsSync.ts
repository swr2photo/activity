/**
 * ซิงก์ "ชีตรวม" ไปยัง Google Sheets โดยตรงผ่าน Google Sheets API + Drive API (googleapis)
 *
 * รองรับ 2 โหมดอัตโนมัติ:
 * 1) Domain-Wide Delegation (ผ่าน GOOGLE_WORKSPACE_SA_JSON + GOOGLE_WORKSPACE_SENDER)
 *    → สร้างไฟล์ใหม่บน Google Drive ของ Workspace ได้โดยตรงและแชร์ให้ทีมงานอัตโนมัติ
 * 2) Direct Service Account (ไม่ต้องใช้ DWD)
 *    → เขียนและอัปเดตทุกแท็บลงชีตที่แชร์สิทธิ์ Editor ให้บัญชีบริการ (client_email) ไว้แล้ว
 */
import 'server-only';
import { google, type sheets_v4 } from '@/lib/googleApis';
import { getSql } from '@/lib/db';
import { getWorkspaceSenderIssue } from '@/lib/email';
import { publishRealtime, RealtimeChannel } from '@/lib/realtime';
import {
  ALL_EVENTS_KEY,
  getEventSheetSync,
  getOrCreateEventSheetSync,
  loadEventMasterWorkbook,
  saveEventSheetLink,
  type EventSheetSyncConfig,
} from '@/lib/eventMasterSheet';
import { extractSpreadsheetId, isManagedMasterTabName, type MasterWorkbook } from '@/lib/eventMasterSheetCore';
import { syncSeniorCheckinSpreadsheetIfLinked } from '@/lib/seniorCheckinSheetSync';

const SHEETS_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
];

type ServiceAccountCreds = {
  client_email: string;
  private_key: string;
  project_id?: string;
  client_id?: string;
};

function readServiceAccount(): ServiceAccountCreds | null {
  const raw = (
    process.env.GOOGLE_WORKSPACE_SA_JSON ||
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY_JSON ||
    ''
  ).trim();
  if (!raw) return null;
  try {
    const jsonStr = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    const key = JSON.parse(jsonStr) as ServiceAccountCreds;
    if (!key.client_email || !key.private_key) return null;
    return key;
  } catch {
    return null;
  }
}

function readWorkspaceSender(): string | null {
  if (getWorkspaceSenderIssue() !== null) return null;
  const s = (process.env.GOOGLE_WORKSPACE_SENDER || '').trim().replace(/^["']+|["']+$/g, '').trim();
  return s || null;
}

export type GoogleSheetsReadiness = {
  hasServiceAccount: boolean;
  serviceAccountEmail: string | null;
  projectId: string | null;
  clientId: string | null;
  workspaceSender: string | null;
  scopes: string[];
};

export function getGoogleSheetsReadiness(): GoogleSheetsReadiness {
  const sa = readServiceAccount();
  return {
    hasServiceAccount: Boolean(sa),
    serviceAccountEmail: sa?.client_email ?? null,
    projectId: sa?.project_id ?? null,
    clientId: sa?.client_id ?? null,
    workspaceSender: readWorkspaceSender(),
    scopes: SHEETS_SCOPES,
  };
}

function hexToRgbColor(hex: string): sheets_v4.Schema$Color {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return { red: 0.08, green: 0.38, blue: 0.51 };
  return {
    red: parseInt(clean.slice(0, 2), 16) / 255,
    green: parseInt(clean.slice(2, 4), 16) / 255,
    blue: parseInt(clean.slice(4, 6), 16) / 255,
  };
}

function formatGoogleApiError(err: unknown, saEmail: string | null, projectId: string | null): string {
  const msg = err instanceof Error ? err.message : String(err || 'ไม่สามารถเชื่อมต่อ Google Sheets API ได้');
  if (/has not been used in project|is disabled/i.test(msg)) {
    const proj = projectId || 'โปรเจกต์ Google Cloud ของระบบ';
    return `ยังไม่ได้เปิดใช้งาน Google Sheets API / Google Drive API ใน ${proj} (เปิดใช้งานครั้งเดียวใน Google Cloud Console หรือใช้สคริปต์ชีตรวมด้านล่างแทนได้ทันที)`;
  }
  if (/unauthorized_client/i.test(msg)) {
    return 'ยังไม่ได้เพิ่มสิทธิ์ Google Sheets / Drive ใน Domain-Wide Delegation ของ Google Workspace (หรือแชร์ชีตให้บัญชีบริการเป็น Editor แล้วเชื่อมด้วยลิงก์ชีตแทนได้)';
  }
  if (/caller does not have permission|permission/i.test(msg)) {
    return saEmail
      ? `บัญชีบริการยังไม่มีสิทธิ์แก้ไขชีตนี้ — กรุณากดแชร์ชีตให้ ${saEmail} เป็น "เอดิเตอร์ (Editor)" แล้วลองซิงก์อีกครั้ง`
      : 'ยังไม่มีสิทธิ์แก้ไขชีตนี้ กรุณาแชร์สิทธิ์ Editor ให้บัญชีบริการ';
  }
  if (/storageQuotaExceeded|quota/i.test(msg)) {
    return 'บัญชีบริการไม่มีพื้นที่ Drive สำหรับสร้างไฟล์ใหม่ — กรุณาเปิด Domain-Wide Delegation หรือสร้างชีตเปล่าแล้วแชร์สิทธิ์ Editor ให้บัญชีบริการเพื่อเชื่อมแทน';
  }
  return msg;
}

async function getAuthorizedClients(preferImpersonate: boolean) {
  const sa = readServiceAccount();
  if (!sa) {
    throw new Error('ยังไม่ได้ตั้งค่า GOOGLE_WORKSPACE_SA_JSON บนเซิร์ฟเวอร์');
  }
  const sender = preferImpersonate ? readWorkspaceSender() : null;

  const tryAuth = async (subject: string | null) => {
    const auth = new google.auth.JWT({
      email: sa.client_email,
      key: sa.private_key,
      scopes: SHEETS_SCOPES,
      ...(subject ? { subject } : {}),
    });
    await auth.authorize();
    return auth;
  };

  let auth: InstanceType<typeof google.auth.JWT>;
  let impersonated = false;
  if (sender) {
    try {
      auth = await tryAuth(sender);
      impersonated = true;
    } catch {
      // หาก DWD ยังไม่ได้เพิ่ม scope Sheets/Drive ให้ลองใช้ Service Account โดยตรง (ใช้ได้กับชีตที่แชร์ Editor ให้ SA)
      auth = await tryAuth(null);
    }
  } else {
    auth = await tryAuth(null);
  }

  return {
    sa,
    impersonated,
    sheets: google.sheets({ version: 'v4', auth }),
    drive: google.drive({ version: 'v3', auth }),
  };
}

export async function getAuthorizedSheetsClient() {
  const { sheets, sa } = await getAuthorizedClients(true);
  return { sheets, serviceAccountEmail: sa.client_email };
}

/** เขียนทุกแท็บของ MasterWorkbook ลงใน Spreadsheet เป้าหมาย (สร้างแท็บใหม่ให้อัตโนมัติ + จัดรูปแบบครบ) */
async function pushWorkbookToSpreadsheet(
  sheets: sheets_v4.Sheets,
  spreadsheetId: string,
  wb: MasterWorkbook
) {
  const meta = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: 'properties.title,sheets.properties(sheetId,title,gridProperties)',
  });

  const existingSheets = new Map<string, { sheetId: number; rowCount: number; colCount: number }>();
  for (const s of meta.data.sheets ?? []) {
    const p = s.properties;
    if (p?.title != null && p.sheetId != null) {
      existingSheets.set(p.title, {
        sheetId: p.sheetId,
        rowCount: p.gridProperties?.rowCount ?? 1000,
        colCount: p.gridProperties?.columnCount ?? 26,
      });
    }
  }

  // 1) สร้างแท็บที่ยังไม่มี
  const addRequests: sheets_v4.Schema$Request[] = [];
  for (const tab of wb.sheets) {
    if (!existingSheets.has(tab.name)) {
      addRequests.push({
        addSheet: {
          properties: {
            title: tab.name,
            gridProperties: {
              rowCount: Math.max(tab.rows.length + 20, 100),
              columnCount: Math.max(tab.headers.length + 2, 16),
              frozenRowCount: 2,
            },
          },
        },
      });
    }
  }
  if (addRequests.length > 0) {
    const added = await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: { requests: addRequests },
    });
    for (const rep of added.data.replies ?? []) {
      const p = rep.addSheet?.properties;
      if (p?.title && p.sheetId != null) {
        existingSheets.set(p.title, {
          sheetId: p.sheetId,
          rowCount: p.gridProperties?.rowCount ?? 100,
          colCount: p.gridProperties?.columnCount ?? 16,
        });
      }
    }
  }

  // 2) ล้างค่าเก่าและเขียนค่าใหม่ทุกแท็บในรอบเดียว (valueInputOption: RAW เพื่อไม่ให้รหัส/เบอร์โทรเปลี่ยนรูปแบบ)
  const clearRanges = wb.sheets.map((t) => `'${t.name.replace(/'/g, "''")}'!A:ZZ`);
  if (clearRanges.length > 0) {
    await sheets.spreadsheets.values.batchClear({
      spreadsheetId,
      requestBody: { ranges: clearRanges },
    });
  }

  const valueData: sheets_v4.Schema$ValueRange[] = wb.sheets.map((tab) => {
    const width = Math.max(tab.headers.length, 1);
    const bannerRow = [tab.banner, ...new Array(Math.max(0, width - 1)).fill('')];
    const bodyRows = tab.rows.map((r) => {
      const copy = r.slice(0, width);
      while (copy.length < width) copy.push('');
      return copy;
    });
    return {
      range: `'${tab.name.replace(/'/g, "''")}'!A1`,
      values: [bannerRow, tab.headers, ...bodyRows],
    };
  });

  if (valueData.length > 0) {
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: {
        valueInputOption: 'RAW',
        data: valueData,
      },
    });
  }

  // 3) จัดรูปแบบ: แถบหัวเรื่อง, แช่แข็ง 2 แถวบน, เรียงลำดับแท็บ, หัวคอลัมน์ตัวหนา, ฟอร์แมตข้อความ @, และปรับความกว้างอัตโนมัติ
  const formatRequests: sheets_v4.Schema$Request[] = [];
  wb.sheets.forEach((tab, tabIdx) => {
    const info = existingSheets.get(tab.name);
    if (!info) return;
    const width = Math.max(tab.headers.length, 1);
    const totalRows = tab.rows.length + 2;
    const accent = hexToRgbColor(tab.accentHex);

    formatRequests.push(
      // ยกเลิก merge แถว 1 ก่อนแล้ว merge ใหม่ตามความกว้างจริง
      {
        unmergeCells: {
          range: { sheetId: info.sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: Math.max(info.colCount, width) },
        },
      },
      ...(width > 1
        ? [
            {
              mergeCells: {
                range: { sheetId: info.sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: width },
                mergeType: 'MERGE_ALL',
              },
            },
          ]
        : []),
      // สไตล์แถวที่ 1 (Banner)
      {
        repeatCell: {
          range: { sheetId: info.sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: width },
          cell: {
            userEnteredFormat: {
              backgroundColor: accent,
              verticalAlignment: 'MIDDLE',
              textFormat: { bold: true, fontSize: 11, foregroundColor: { red: 1, green: 1, blue: 1 } },
            },
          },
          fields: 'userEnteredFormat(backgroundColor,verticalAlignment,textFormat)',
        },
      },
      // สไตล์แถวที่ 2 (Header)
      {
        repeatCell: {
          range: { sheetId: info.sheetId, startRowIndex: 1, endRowIndex: 2, startColumnIndex: 0, endColumnIndex: width },
          cell: {
            userEnteredFormat: {
              backgroundColor: { red: 0.945, green: 0.961, blue: 0.976 },
              horizontalAlignment: 'CENTER',
              verticalAlignment: 'MIDDLE',
              textFormat: { bold: true, fontSize: 10, foregroundColor: { red: 0.06, green: 0.09, blue: 0.16 } },
            },
          },
          fields: 'userEnteredFormat(backgroundColor,horizontalAlignment,verticalAlignment,textFormat)',
        },
      },
      // ตั้งค่าแถวข้อมูลเป็นข้อความธรรมดา (@) เพื่อไม่ให้รหัสนักศึกษา/เบอร์โทรหายเลข 0
      ...(totalRows > 2
        ? [
            {
              repeatCell: {
                range: { sheetId: info.sheetId, startRowIndex: 2, endRowIndex: totalRows, startColumnIndex: 0, endColumnIndex: width },
                cell: {
                  userEnteredFormat: {
                    numberFormat: { type: 'TEXT' },
                    verticalAlignment: 'MIDDLE',
                  },
                },
                fields: 'userEnteredFormat(numberFormat,verticalAlignment)',
              },
            },
          ]
        : []),
      // แช่แข็ง 2 แถวบน + จัดเรียงลำดับแท็บให้เป็นระเบียบ
      {
        updateSheetProperties: {
          properties: { sheetId: info.sheetId, index: tabIdx, gridProperties: { frozenRowCount: 2 } },
          fields: 'index,gridProperties.frozenRowCount',
        },
      },
      // ความสูงแถวหัวเรื่อง/หัวคอลัมน์
      {
        updateDimensionProperties: {
          range: { sheetId: info.sheetId, dimension: 'ROWS', startIndex: 0, endIndex: 1 },
          properties: { pixelSize: 32 },
          fields: 'pixelSize',
        },
      },
      {
        updateDimensionProperties: {
          range: { sheetId: info.sheetId, dimension: 'ROWS', startIndex: 1, endIndex: 2 },
          properties: { pixelSize: 28 },
          fields: 'pixelSize',
        },
      },
      // ปรับความกว้างคอลัมน์อัตโนมัติ
      {
        autoResizeDimensions: {
          dimensions: { sheetId: info.sheetId, dimension: 'COLUMNS', startIndex: 0, endIndex: width },
        },
      }
    );
  });

  // ลบแท็บเก่าที่ระบบสร้างไว้แต่ไม่มีข้อมูลแล้ว (เช่น รอสุ่มจับคู่ เมื่อจับครบหมดแล้ว หรือแท็บคำตอบเดิมหลังตั้งคำใบ้) และแท็บเปล่าเริ่มต้น Sheet1/ชีต1
  // ไม่ลบแท็บที่ทีมงานสร้างเพิ่มเองนอกเหนือจากแท็บระบบ
  const managedSet = new Set(wb.sheets.map((t) => t.name));
  let remainingSheets = existingSheets.size;
  for (const [name, info] of existingSheets.entries()) {
    if (managedSet.has(name) || remainingSheets <= 1) continue;
    if (name === 'Sheet1' || name === 'ชีต1' || isManagedMasterTabName(name)) {
      formatRequests.push({ deleteSheet: { sheetId: info.sheetId } });
      remainingSheets--;
    }
  }

  if (formatRequests.length > 0) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: { requests: formatRequests },
    });
  }
}

/**
 * สร้าง Google Sheet ชีตรวมไฟล์ใหม่โดยอัตโนมัติ + แชร์ลิงก์อ่านได้ + ซิงก์ข้อมูลทุกแท็บทันที
 */
export async function createAndSyncMasterSpreadsheet(
  eventKey: string,
  opts: { title?: string; shareWithEmails?: string[] } = {}
): Promise<{ config: EventSheetSyncConfig; workbook: MasterWorkbook }> {
  const cur = await getOrCreateEventSheetSync(eventKey);
  const workbook = await loadEventMasterWorkbook(eventKey, { titleOverride: opts.title || cur.sheetTitle });
  const readiness = getGoogleSheetsReadiness();

  try {
    const { sheets, drive } = await getAuthorizedClients(true);
    const created = await sheets.spreadsheets.create({
      requestBody: {
        properties: {
          title: workbook.title,
          locale: 'th_TH',
          timeZone: 'Asia/Bangkok',
        },
        sheets: workbook.sheets.map((tab, idx) => ({
          properties: {
            title: tab.name,
            index: idx,
            gridProperties: {
              rowCount: Math.max(tab.rows.length + 20, 100),
              columnCount: Math.max(tab.headers.length + 2, 16),
              frozenRowCount: 2,
            },
          },
        })),
      },
    });

    const spreadsheetId = created.data.spreadsheetId;
    const spreadsheetUrl =
      created.data.spreadsheetUrl ||
      (spreadsheetId ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit` : null);
    if (!spreadsheetId || !spreadsheetUrl) {
      throw new Error('Google Sheets ไม่ได้ส่งรหัสสเปรดชีตกลับมา');
    }

    await pushWorkbookToSpreadsheet(sheets, spreadsheetId, workbook);

    // แชร์ให้ทีมงานรายอีเมลเท่านั้น — ห้ามตั้ง anyoneWithLink เพราะชีตมีชื่อ-รหัสคู่จับคู่ที่ยังไม่ประกาศ
    try {
      for (const email of opts.shareWithEmails ?? []) {
        const clean = email.trim().toLowerCase();
        if (!clean || !clean.includes('@')) continue;
        await drive.permissions
          .create({
            fileId: spreadsheetId,
            sendNotificationEmail: false,
            requestBody: { type: 'user', role: 'writer', emailAddress: clean },
          })
          .catch(() => {});
      }
    } catch {
      // ไม่ให้การแชร์ล้มเหลวทำให้การสร้างชีตพัง
    }

    const config = await saveEventSheetLink(eventKey, {
      spreadsheetId,
      spreadsheetUrl,
      sheetTitle: workbook.title,
      autoSync: true,
      lastSyncedAt: new Date().toISOString(),
      lastSyncStatus: 'ok',
      lastSyncError: null,
    });
    return { config, workbook };
  } catch (err) {
    const message = formatGoogleApiError(err, readiness.serviceAccountEmail, readiness.projectId);
    await saveEventSheetLink(eventKey, {
      lastSyncStatus: 'error',
      lastSyncError: message,
    }).catch(() => {});
    throw new Error(message, { cause: err });
  }
}

/** ซิงก์ข้อมูลล่าสุดทุกแท็บไปยัง Google Sheet ที่ผูกไว้แล้ว (ไม่สร้างไฟล์ใหม่) */
export async function syncMasterSpreadsheet(
  eventKey: string,
  opts: { skipCompanion?: boolean } = {}
): Promise<{ config: EventSheetSyncConfig; workbook: MasterWorkbook }> {
  const cur = await getOrCreateEventSheetSync(eventKey);
  if (!cur.spreadsheetId) {
    throw new Error('ยังไม่ได้เชื่อมต่อ Google Sheets สำหรับงานนี้');
  }
  const workbook = await loadEventMasterWorkbook(eventKey, { titleOverride: cur.sheetTitle });
  const readiness = getGoogleSheetsReadiness();

  try {
    const { sheets } = await getAuthorizedClients(true);
    try {
      await pushWorkbookToSpreadsheet(sheets, cur.spreadsheetId, workbook);
    } catch (firstErr) {
      // กันกรณีมี 2 request ซิงก์ชนกันตอนสร้าง/ลบแท็บพร้อมกัน — ลองใหม่อัตโนมัติ 1 ครั้ง
      const m = firstErr instanceof Error ? firstErr.message : String(firstErr);
      if (/already exists|No grid with id|not found/i.test(m)) {
        await pushWorkbookToSpreadsheet(sheets, cur.spreadsheetId, workbook);
      } else {
        throw firstErr;
      }
    }
    const config = await saveEventSheetLink(eventKey, {
      lastSyncedAt: new Date().toISOString(),
      lastSyncStatus: 'ok',
      lastSyncError: null,
    });
    publishRealtime(RealtimeChannel.signupForms);
    // ซิงก์ชีตเช็กอินพี่ฉลากควบคู่ไปด้วยเมื่อกดซิงก์ชีตรวมด้วยตนเอง (triggerEventSheetAutoSync รันคู่ขนานอยู่แล้ว)
    if (!opts.skipCompanion) {
      await syncSeniorCheckinSpreadsheet(eventKey).catch(() => {});
    }
    return { config, workbook };
  } catch (err) {
    const message = formatGoogleApiError(err, readiness.serviceAccountEmail, readiness.projectId);
    await saveEventSheetLink(eventKey, {
      lastSyncStatus: 'error',
      lastSyncError: message,
    }).catch(() => {});
    throw new Error(message, { cause: err });
  }
}

/** ผูก Google Sheet ที่มีอยู่แล้ว (URL หรือ ID) — ลองซิงก์ผ่าน API ทันที ถ้า API ยังไม่เปิดจะยังบันทึก URL ไว้ให้เปิด/ใช้กับสคริปต์ได้ */
export async function linkMasterSpreadsheet(
  eventKey: string,
  spreadsheetInput: string,
  opts: { title?: string | null; trySync?: boolean } = {}
): Promise<{ config: EventSheetSyncConfig; synced: boolean; warning: string | null }> {
  const spreadsheetId = extractSpreadsheetId(spreadsheetInput);
  if (!spreadsheetId) {
    throw new Error('ลิงก์หรือรหัส Google Sheets ไม่ถูกต้อง (ตัวอย่าง: https://docs.google.com/spreadsheets/d/...)');
  }
  const spreadsheetUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
  let config = await saveEventSheetLink(eventKey, {
    spreadsheetId,
    spreadsheetUrl,
    ...(opts.title !== undefined ? { sheetTitle: opts.title } : {}),
    lastSyncError: null,
  });

  if (opts.trySync === false) {
    return { config, synced: false, warning: null };
  }

  try {
    const res = await syncMasterSpreadsheet(eventKey);
    return { config: res.config, synced: true, warning: null };
  } catch (err) {
    const warning = err instanceof Error ? err.message : String(err);
    config = (await getEventSheetSync(eventKey)) ?? config;
    return { config, synced: false, warning };
  }
}

/** ซิงก์ชีตสถานะเช็กอินสำหรับพี่ฉลาก (ถ้างานนี้ผูกไว้ใน event_sheet_syncs ด้วยคีย์ `${eventKey}:senior-checkin`) */
export async function syncSeniorCheckinSpreadsheet(eventKey: string) {
  const readiness = getGoogleSheetsReadiness();
  return syncSeniorCheckinSpreadsheetIfLinked(
    eventKey,
    async () => (await getAuthorizedClients(true)).sheets,
    (err) => formatGoogleApiError(err, readiness.serviceAccountEmail, readiness.projectId)
  );
}

/**
 * เรียกซิงก์อัตโนมัติแบบเบื้องหลัง (ใช้ร่วมกับ next/server `after()`)
 * รองรับส่งได้หลาย eventKey (เช่น ตอนย้ายฟอร์มข้ามงาน) และซิงก์ชีตรวม `_all` + ชีตเช็กอินพี่ฉลากด้วยเสมอ
 * ไม่โยน error ออกไปรบกวนผู้ใช้หาก API ยังไม่พร้อม
 */
export async function triggerEventSheetAutoSync(...eventKeys: Array<string | null | undefined>): Promise<void> {
  const eventOnly = Array.from(
    new Set(eventKeys.filter((k): k is string => Boolean(k && k.trim() && k.trim() !== ALL_EVENTS_KEY)))
  );
  const keys = Array.from(new Set([...eventOnly, ALL_EVENTS_KEY]));

  const syncMasterKey = async (key: string) => {
    try {
      const cfg = await getEventSheetSync(key);
      if (!cfg || !cfg.spreadsheetId || !cfg.autoSync) return;
      // หากเพิ่งติด error ว่า API ถูกปิดอยู่ เว้นช่วงสั้น ๆ 60 วินาทีแล้วค่อยลองใหม่ (เมื่อเปิด API แล้วจะกลับมาซิงก์เองทันที)
      if (
        cfg.lastSyncStatus === 'error' &&
        cfg.lastSyncError &&
        /ยังไม่ได้เปิดใช้งาน Google Sheets API/i.test(cfg.lastSyncError) &&
        Date.now() - Date.parse(cfg.updatedAt) < 60_000
      ) {
        return;
      }
      await syncMasterSpreadsheet(key, { skipCompanion: true });
    } catch {
      // บันทึกสถานะ error ไว้ใน event_sheet_syncs แล้ว ไม่ต้องโยนต่อ
    }
  };

  // ซิงก์ชีตเช็กอินพี่ฉลากแยกคู่ขนานด้วย เผื่อกรณีชีตรวมหลักยังไม่ผูกหรือปิด autoSync แต่ชีตพี่ฉลากเปิดไว้
  await Promise.allSettled([
    ...keys.map((key) => syncMasterKey(key)),
    ...eventOnly.map((key) => syncSeniorCheckinSpreadsheet(key)),
  ]);
}

export async function triggerEventSheetAutoSyncByFormId(formId: string): Promise<void> {
  await triggerEventSheetAutoSyncByFormIds([formId]);
}

export async function triggerEventSheetAutoSyncByFormIds(formIds: string[]): Promise<void> {
  const uniqueIds = Array.from(new Set(formIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;
  try {
    const rows = (await getSql()`
      select distinct event_key from signup_forms where id = any(${uniqueIds}::uuid[])
    `) as Array<{ event_key: string | null }>;
    await triggerEventSheetAutoSync(...rows.map((r) => r.event_key));
  } catch {
    // ignore
  }
}

export async function triggerEventSheetAutoSyncByAppId(appId: number): Promise<void> {
  try {
    const [row] = (await getSql()`
      select f.event_key from signup_applications a
      join signup_forms f on f.id = a.form_id
      where a.id = ${appId} limit 1
    `) as Array<{ event_key: string | null }>;
    await triggerEventSheetAutoSync(row?.event_key ?? null);
  } catch {
    // ignore
  }
}
