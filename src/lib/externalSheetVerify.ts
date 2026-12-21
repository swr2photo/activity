/**
 * อ่านและตรวจสถานะ/นำเข้าคำตอบจาก Google Sheet เก็บคำตอบของฟอร์มภายนอก
 * แค่เจ้าของ Google Form / ชีต แชร์สิทธิ์อ่าน (Viewer) ให้ Service Account ระบบจะอ่านหัวคำถาม + คำตอบของทุกคนได้ทันที
 * ใช้ได้ทั้งกรณี 2-Way Verification และกรณีย้อนหลังเมื่อแบบฟอร์มปิดรับคำตอบไปแล้ว
 */
import 'server-only';
import { extractSpreadsheetId } from '@/lib/eventMasterSheetCore';
import { getAuthorizedSheetsClient, getGoogleSheetsReadiness } from '@/lib/googleSheetsSync';
import {
  parseExternalResponseSheetRows,
  type ParsedResponseSheet,
} from '@/lib/externalSurveyCore';

export interface SheetIdentityIndex {
  spreadsheetId: string;
  sheetTitle: string;
  serviceAccountEmail: string;
  rowCount: number;
  studentIds: Set<string>;
  emails: Set<string>;
}

export interface SheetFullData extends SheetIdentityIndex {
  firstTabTitle: string;
  headers: string[];
  rows: string[][];
  parsed: ParsedResponseSheet;
}

const STUDENT_ID_RE = /\b(\d{8,12})\b/g;
const EMAIL_RE = /([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/gi;

export function getResponseSheetServiceAccountEmail(): string | null {
  return getGoogleSheetsReadiness().serviceAccountEmail;
}

export async function readExternalResponseSheetFull(sheetUrlOrId: string): Promise<SheetFullData> {
  const spreadsheetId = extractSpreadsheetId(sheetUrlOrId);
  if (!spreadsheetId) {
    throw new Error('ลิงก์ Google Sheet เก็บคำตอบไม่ถูกต้อง');
  }

  const { sheets, serviceAccountEmail } = await getAuthorizedSheetsClient();
  try {
    const meta = await sheets.spreadsheets.get({
      spreadsheetId,
      fields: 'properties.title,sheets.properties.title',
    });
    const firstTab = meta.data.sheets?.[0]?.properties?.title;
    if (!firstTab) {
      throw new Error('ไม่พบแท็บข้อมูลใน Google Sheet ที่ระบุ');
    }

    const escaped = `'${firstTab.replace(/'/g, "''")}'!A1:AZ2500`;
    const valRes = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: escaped,
    });
    const rawRows = valRes.data.values ?? [];
    const headers = Array.isArray(rawRows[0])
      ? rawRows[0].map((cell) => String(cell ?? '').trim())
      : [];

    const dataRows: string[][] = [];
    const studentIds = new Set<string>();
    const emails = new Set<string>();

    // ข้ามแถวหัวตาราง (index 0) และข้ามแถวว่างล้วน
    for (let i = 1; i < rawRows.length; i++) {
      const raw = rawRows[i];
      if (!Array.isArray(raw)) continue;
      const row = headers.map((_, ci) => String(raw[ci] ?? '').trim());
      if (!row.some((c) => c.length > 0)) continue;
      dataRows.push(row);

      for (const s of row) {
        if (!s) continue;
        const lower = s.toLowerCase();
        for (const em of lower.matchAll(EMAIL_RE)) {
          const email = em[1];
          emails.add(email);
          const psu = email.match(/^(\d{8,12})@psu\.ac\.th$/);
          if (psu) studentIds.add(psu[1]);
        }
        for (const sid of s.matchAll(STUDENT_ID_RE)) {
          studentIds.add(sid[1]);
        }
      }
    }

    const parsed = parseExternalResponseSheetRows(headers, dataRows);

    return {
      spreadsheetId,
      sheetTitle: meta.data.properties?.title || firstTab,
      firstTabTitle: firstTab,
      serviceAccountEmail,
      headers,
      rows: dataRows,
      parsed,
      rowCount: dataRows.length,
      studentIds,
      emails,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/permission|forbidden|403|not found/i.test(msg)) {
      throw new Error(
        `ไม่สามารถอ่าน Google Sheet ปลายทางได้ — กรุณาแชร์สิทธิ์อ่าน (Viewer) ให้บัญชีบริการ ${serviceAccountEmail}`,
        { cause: err }
      );
    }
    throw err;
  }
}

export async function readExternalResponseSheetIdentities(sheetUrlOrId: string): Promise<SheetIdentityIndex> {
  const full = await readExternalResponseSheetFull(sheetUrlOrId);
  return {
    spreadsheetId: full.spreadsheetId,
    sheetTitle: full.sheetTitle,
    serviceAccountEmail: full.serviceAccountEmail,
    rowCount: full.rowCount,
    studentIds: full.studentIds,
    emails: full.emails,
  };
}

export async function verifyStudentInExternalResponseSheet(
  sheetUrlOrId: string,
  identity: { studentId?: string | null; email?: string | null }
): Promise<{ found: boolean; matchedBy?: 'studentId' | 'email'; rowCount: number; error?: string }> {
  try {
    const idx = await readExternalResponseSheetIdentities(sheetUrlOrId);
    const sid = (identity.studentId || '').trim();
    const email = (identity.email || '').trim().toLowerCase();
    if (sid && idx.studentIds.has(sid)) {
      return { found: true, matchedBy: 'studentId', rowCount: idx.rowCount };
    }
    if (email && idx.emails.has(email)) {
      return { found: true, matchedBy: 'email', rowCount: idx.rowCount };
    }
    return { found: false, rowCount: idx.rowCount };
  } catch (err) {
    return {
      found: false,
      rowCount: 0,
      error: err instanceof Error ? err.message : 'ไม่สามารถตรวจสอบชีตปลายทางได้',
    };
  }
}
