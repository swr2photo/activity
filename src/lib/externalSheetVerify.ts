/**
 * ตรวจสถานะการส่งแบบประเมินแบบ 2 ทางผ่าน Google Sheet เก็บคำตอบของฟอร์มภายนอก (2-Way Verification)
 * แค่เจ้าของ Google Form แชร์ชีตเก็บคำตอบให้ Service Account (Viewer/Reader) ระบบจะตรวจเทียบ รหัสนักศึกษา / อีเมล ได้ทันที
 */
import 'server-only';
import { extractSpreadsheetId } from '@/lib/eventMasterSheetCore';
import { getAuthorizedSheetsClient } from '@/lib/googleSheetsSync';

export interface SheetIdentityIndex {
  spreadsheetId: string;
  sheetTitle: string;
  rowCount: number;
  studentIds: Set<string>;
  emails: Set<string>;
}

const STUDENT_ID_RE = /\b(\d{8,12})\b/g;
const EMAIL_RE = /([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/gi;

export async function readExternalResponseSheetIdentities(sheetUrlOrId: string): Promise<SheetIdentityIndex> {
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

    const escaped = `'${firstTab.replace(/'/g, "''")}'!A1:Z2500`;
    const valRes = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: escaped,
    });
    const rows = valRes.data.values ?? [];
    const studentIds = new Set<string>();
    const emails = new Set<string>();

    // ข้ามแถวหัวตาราง (index 0)
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (!Array.isArray(row)) continue;
      for (const cell of row) {
        const s = String(cell ?? '').trim();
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

    return {
      spreadsheetId,
      sheetTitle: meta.data.properties?.title || firstTab,
      rowCount: Math.max(0, rows.length - 1),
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
