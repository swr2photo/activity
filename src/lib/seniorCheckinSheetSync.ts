/**
 * ซิงก์ "ชีตสถานะเช็กอินน้องฉลาก (สำหรับพี่ฉลาก)" ไปยัง Google Sheets อัตโนมัติผ่าน Service Account
 *
 * เก็บการผูกชีตในตาราง event_sheet_syncs ด้วยคีย์ `${eventKey}:senior-checkin`
 * ถูกเรียกอัตโนมัติจาก triggerEventSheetAutoSync ทุกครั้งที่มีการเช็กอิน / ยกเลิกเช็กอิน / แก้คู่ / ล็อกเลข CS
 */
import 'server-only';
import type { sheets_v4 } from '@/lib/googleApis';
import { getSql } from '@/lib/db';
import { mapForm } from '@/lib/signup';
import { getEventCsNumbers } from '@/lib/eventMatch';
import { extractPersonExtras } from '@/lib/signupBuddy';
import {
  ALL_EVENTS_KEY,
  getEventSheetSync,
  saveEventSheetLink,
  type EventSheetSyncConfig,
} from '@/lib/eventMasterSheet';
import {
  buildSeniorCheckinWorkbook,
  isSeniorCheckinSyncKey,
  seniorCheckinSyncKey,
  type SeniorCheckinJuniorInput,
  type SeniorCheckinTabKey,
  type SeniorCheckinTabSpec,
  type SeniorCheckinWorkbook,
} from '@/lib/seniorCheckinSheetCore';
import type { SurveyAnswerValue } from '@/lib/surveyModel';

type DbRow = Record<string, unknown>;

const TAB_ORDER: SeniorCheckinTabKey[] = ['summary', 'absent', 'present', 'all'];

const TAB_COLORS: Record<SeniorCheckinTabKey, string> = {
  summary: '#1E3A5F',
  absent: '#BE123C',
  present: '#047857',
  all: '#4338CA',
};

function rgb(hex: string): sheets_v4.Schema$Color {
  const h = hex.replace('#', '');
  return {
    red: parseInt(h.slice(0, 2), 16) / 255,
    green: parseInt(h.slice(2, 4), 16) / 255,
    blue: parseInt(h.slice(4, 6), 16) / 255,
  };
}

function escapeTabRange(title: string, a1: string): string {
  return `'${title.replace(/'/g, "''")}'!${a1}`;
}

/** โหลดข้อมูลน้องฉลากที่จับคู่แล้ว + เลข CS + เวลาเช็กอินล่าสุดจาก Neon */
export async function loadSeniorCheckinWorkbook(eventKey: string): Promise<SeniorCheckinWorkbook> {
  const sql = getSql();
  const [formRows, pairRows, csMap] = await Promise.all([
    sql`select * from signup_forms where event_key = ${eventKey} and role = 'junior'` as Promise<DbRow[]>,
    sql`
      select
        j.id as j_id,
        j.form_id as j_form_id,
        j.student_id as j_sid,
        j.title as j_title,
        j.first_name as j_first,
        j.last_name as j_last,
        j.answers as j_answers,
        j.other_answers as j_other,
        j.checked_in_at as j_checked_in_at
      from event_matches m
      join signup_applications j on j.id = m.junior_app_id
      where m.event_key = ${eventKey}
      order by j.student_id asc nulls last, j.id asc
    ` as Promise<DbRow[]>,
    getEventCsNumbers(eventKey),
  ]);

  const formById = new Map(formRows.map((r) => {
    const f = mapForm(r);
    return [f.id, f] as const;
  }));

  const juniors: SeniorCheckinJuniorInput[] = pairRows.map((r) => {
    const appId = Number(r.j_id);
    const form = formById.get(String(r.j_form_id));
    const answers = (r.j_answers ?? {}) as Record<string, SurveyAnswerValue>;
    const otherAnswers = (r.j_other ?? {}) as Record<string, string>;
    let nickname: string | null = null;
    if (form) {
      nickname = extractPersonExtras(form.form.questions, answers, otherAnswers, form.clueQuestionIds).nickname;
    }
    if (!nickname) {
      const fallback = answers.nickname ?? answers.q_mx3r96c2_1mr;
      if (typeof fallback === 'string' && fallback.trim()) nickname = fallback.trim();
    }
    const checkedRaw = r.j_checked_in_at;
    return {
      csNo: csMap.get(appId) ?? null,
      studentId: r.j_sid ? String(r.j_sid) : null,
      title: r.j_title ? String(r.j_title) : null,
      firstName: r.j_first ? String(r.j_first) : null,
      lastName: r.j_last ? String(r.j_last) : null,
      nickname,
      checkedInAt: checkedRaw ? new Date(String(checkedRaw)).toISOString() : null,
    };
  });

  return buildSeniorCheckinWorkbook({ juniors });
}

type ExistingSheetInfo = {
  sheetId: number;
  title: string;
  rowCount: number;
  colCount: number;
  conditionalFormatCount: number;
};

function findTabByPrefix(sheets: ExistingSheetInfo[], prefix: string): ExistingSheetInfo | undefined {
  return sheets.find((s) => s.title === prefix || s.title.startsWith(`${prefix} (`));
}

function makeBorders(
  sheetId: number,
  startRowIndex: number,
  endRowIndex: number,
  startColumnIndex: number,
  endColumnIndex: number,
  style: 'SOLID' | 'NONE'
): sheets_v4.Schema$Request {
  const b: sheets_v4.Schema$Border =
    style === 'NONE'
      ? { style: 'NONE' }
      : { style: 'SOLID', colorStyle: { rgbColor: rgb('#CBD5E1') } };
  return {
    updateBorders: {
      range: { sheetId, startRowIndex, endRowIndex, startColumnIndex, endColumnIndex },
      top: b,
      bottom: b,
      left: b,
      right: b,
      innerHorizontal: b,
      innerVertical: b,
    },
  };
}

function colWidthRequests(sheetId: number, widths: number[]): sheets_v4.Schema$Request[] {
  return widths.map((px, i) => ({
    updateDimensionProperties: {
      range: { sheetId, dimension: 'COLUMNS', startIndex: i, endIndex: i + 1 },
      properties: { pixelSize: px },
      fields: 'pixelSize',
    },
  }));
}

function buildDataTabFormatRequests(
  sheetId: number,
  tab: SeniorCheckinTabSpec,
  gridRowCount: number,
  headerHex: string,
  widths: number[],
  centerCols: number[]
): sheets_v4.Schema$Request[] {
  const colCount = tab.colCount;
  const rowCount = tab.rows.length;
  const reqs: sheets_v4.Schema$Request[] = [
    { unmergeCells: { range: { sheetId, startRowIndex: 0, endRowIndex: 2, startColumnIndex: 0, endColumnIndex: colCount } } },
    { mergeCells: { range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: colCount }, mergeType: 'MERGE_ALL' } },
    { mergeCells: { range: { sheetId, startRowIndex: 1, endRowIndex: 2, startColumnIndex: 0, endColumnIndex: colCount }, mergeType: 'MERGE_ALL' } },
    {
      repeatCell: {
        range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: colCount },
        cell: {
          userEnteredFormat: {
            backgroundColorStyle: { rgbColor: rgb(headerHex) },
            textFormat: { foregroundColorStyle: { rgbColor: rgb('#FFFFFF') }, bold: true, fontSize: 13, fontFamily: 'Sarabun' },
            verticalAlignment: 'MIDDLE',
          },
        },
        fields: 'userEnteredFormat(backgroundColorStyle,textFormat,verticalAlignment)',
      },
    },
    {
      repeatCell: {
        range: { sheetId, startRowIndex: 1, endRowIndex: 2, startColumnIndex: 0, endColumnIndex: colCount },
        cell: {
          userEnteredFormat: {
            backgroundColorStyle: { rgbColor: rgb('#F8FAFC') },
            textFormat: { foregroundColorStyle: { rgbColor: rgb('#475569') }, italic: true, fontSize: 10, fontFamily: 'Sarabun' },
            verticalAlignment: 'MIDDLE',
          },
        },
        fields: 'userEnteredFormat(backgroundColorStyle,textFormat,verticalAlignment)',
      },
    },
    {
      repeatCell: {
        range: { sheetId, startRowIndex: 2, endRowIndex: 3, startColumnIndex: 0, endColumnIndex: colCount },
        cell: {
          userEnteredFormat: {
            backgroundColorStyle: { rgbColor: rgb('#1E293B') },
            textFormat: { foregroundColorStyle: { rgbColor: rgb('#FFFFFF') }, bold: true, fontSize: 11, fontFamily: 'Sarabun' },
            horizontalAlignment: 'CENTER',
            verticalAlignment: 'MIDDLE',
          },
        },
        fields: 'userEnteredFormat(backgroundColorStyle,textFormat,horizontalAlignment,verticalAlignment)',
      },
    },
    {
      repeatCell: {
        range: { sheetId, startRowIndex: 3, endRowIndex: rowCount, startColumnIndex: 0, endColumnIndex: colCount },
        cell: {
          userEnteredFormat: {
            backgroundColorStyle: { rgbColor: rgb('#FFFFFF') },
            textFormat: { fontSize: 11, fontFamily: 'Sarabun', bold: false, foregroundColorStyle: { rgbColor: rgb('#0F172A') } },
            horizontalAlignment: 'LEFT',
            verticalAlignment: 'MIDDLE',
            numberFormat: { type: 'TEXT' },
          },
        },
        fields: 'userEnteredFormat(backgroundColorStyle,textFormat,horizontalAlignment,verticalAlignment,numberFormat)',
      },
    },
    { updateDimensionProperties: { range: { sheetId, dimension: 'ROWS', startIndex: 0, endIndex: 1 }, properties: { pixelSize: 36 }, fields: 'pixelSize' } },
    { updateDimensionProperties: { range: { sheetId, dimension: 'ROWS', startIndex: 1, endIndex: 2 }, properties: { pixelSize: 26 }, fields: 'pixelSize' } },
    { updateDimensionProperties: { range: { sheetId, dimension: 'ROWS', startIndex: 2, endIndex: 3 }, properties: { pixelSize: 32 }, fields: 'pixelSize' } },
    { updateDimensionProperties: { range: { sheetId, dimension: 'ROWS', startIndex: 3, endIndex: rowCount }, properties: { pixelSize: 28 }, fields: 'pixelSize' } },
    makeBorders(sheetId, 2, rowCount, 0, colCount, 'SOLID'),
    ...colWidthRequests(sheetId, widths),
  ];

  // ล้างพื้นหลังและเส้นขอบแถวว่างด้านล่าง (กรณีจำนวนคนยังไม่เช็กอินลดลง)
  if (gridRowCount > rowCount) {
    reqs.push(
      {
        repeatCell: {
          range: { sheetId, startRowIndex: rowCount, endRowIndex: gridRowCount, startColumnIndex: 0, endColumnIndex: colCount },
          cell: {
            userEnteredFormat: {
              backgroundColorStyle: { rgbColor: rgb('#FFFFFF') },
            },
          },
          fields: 'userEnteredFormat.backgroundColorStyle',
        },
      },
      makeBorders(sheetId, rowCount, gridRowCount, 0, colCount, 'NONE')
    );
  }

  for (const c of centerCols) {
    reqs.push({
      repeatCell: {
        range: { sheetId, startRowIndex: 3, endRowIndex: rowCount, startColumnIndex: c, endColumnIndex: c + 1 },
        cell: { userEnteredFormat: { horizontalAlignment: 'CENTER' } },
        fields: 'userEnteredFormat.horizontalAlignment',
      },
    });
  }
  return reqs;
}

/** เขียนข้อมูลและจัดรูปแบบทั้ง 4 แท็บลงใน Spreadsheet ของพี่ฉลาก */
export async function pushSeniorCheckinWorkbookToSpreadsheet(
  sheets: sheets_v4.Sheets,
  spreadsheetId: string,
  wb: SeniorCheckinWorkbook
): Promise<void> {
  const meta = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: 'sheets(properties(sheetId,title,gridProperties),conditionalFormats)',
  });

  const existing: ExistingSheetInfo[] = (meta.data.sheets ?? [])
    .filter((s) => s.properties?.sheetId != null && s.properties?.title != null)
    .map((s) => ({
      sheetId: s.properties!.sheetId!,
      title: s.properties!.title!,
      rowCount: s.properties!.gridProperties?.rowCount ?? 100,
      colCount: s.properties!.gridProperties?.columnCount ?? 10,
      conditionalFormatCount: s.conditionalFormats?.length ?? 0,
    }));

  // 1) สร้างแท็บที่ยังไม่มี และปรับชื่อ/ขนาดแท็บเดิมให้ตรงจำนวนล่าสุด
  const resolved = new Map<SeniorCheckinTabKey, ExistingSheetInfo>();
  const prepRequests: sheets_v4.Schema$Request[] = [];
  const toCreate: SeniorCheckinTabKey[] = [];

  TAB_ORDER.forEach((key, idx) => {
    const spec = wb.tabs[key];
    const neededRows = Math.max(spec.rows.length + 5, key === 'summary' ? 25 : 20);
    const neededCols = Math.max(spec.colCount, 7);
    const found = findTabByPrefix(existing, spec.prefix);
    if (found) {
      resolved.set(key, {
        ...found,
        title: spec.title,
        rowCount: Math.max(found.rowCount, neededRows),
        colCount: Math.max(found.colCount, neededCols),
      });
      prepRequests.push({
        updateSheetProperties: {
          properties: {
            sheetId: found.sheetId,
            title: spec.title,
            index: idx,
            tabColorStyle: { rgbColor: rgb(TAB_COLORS[key]) },
            gridProperties: {
              rowCount: Math.max(found.rowCount, neededRows),
              columnCount: Math.max(found.colCount, neededCols),
              frozenRowCount: spec.frozenRowCount,
            },
          },
          fields: 'title,index,tabColorStyle,gridProperties(rowCount,columnCount,frozenRowCount)',
        },
      });
    } else {
      toCreate.push(key);
      prepRequests.push({
        addSheet: {
          properties: {
            title: spec.title,
            index: idx,
            tabColorStyle: { rgbColor: rgb(TAB_COLORS[key]) },
            gridProperties: {
              rowCount: neededRows,
              columnCount: neededCols,
              frozenRowCount: spec.frozenRowCount,
            },
          },
        },
      });
    }
  });

  if (prepRequests.length > 0) {
    const prepRes = await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: { requests: prepRequests },
    });
    let createdIdx = 0;
    for (const rep of prepRes.data.replies ?? []) {
      const p = rep.addSheet?.properties;
      if (p?.sheetId != null && createdIdx < toCreate.length) {
        const key = toCreate[createdIdx++];
        resolved.set(key, {
          sheetId: p.sheetId,
          title: p.title ?? wb.tabs[key].title,
          rowCount: p.gridProperties?.rowCount ?? 100,
          colCount: p.gridProperties?.columnCount ?? 8,
          conditionalFormatCount: 0,
        });
      }
    }
  }

  // 2) ล้างค่าเก่าและเขียนค่าใหม่ทั้ง 4 แท็บในรอบเดียว
  const clearRanges = TAB_ORDER.map((k) => escapeTabRange(wb.tabs[k].title, 'A:H'));
  await sheets.spreadsheets.values.batchClear({
    spreadsheetId,
    requestBody: { ranges: clearRanges },
  });

  const valueData: sheets_v4.Schema$ValueRange[] = TAB_ORDER.map((k) => ({
    range: escapeTabRange(wb.tabs[k].title, 'A1'),
    values: wb.tabs[k].rows,
  }));
  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: { valueInputOption: 'RAW', data: valueData },
  });

  // 3) จัดรูปแบบครบทั้ง 4 แท็บ (และล้าง conditional format เก่าก่อนใส่ใหม่ไม่ให้ซ้ำ)
  const formatRequests: sheets_v4.Schema$Request[] = [];

  const sumInfo = resolved.get('summary');
  if (sumInfo) {
    const sId = sumInfo.sheetId;
    formatRequests.push(
      { unmergeCells: { range: { sheetId: sId, startRowIndex: 0, endRowIndex: 18, startColumnIndex: 0, endColumnIndex: 6 } } },
      { mergeCells: { range: { sheetId: sId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 6 }, mergeType: 'MERGE_ALL' } },
      { mergeCells: { range: { sheetId: sId, startRowIndex: 1, endRowIndex: 2, startColumnIndex: 0, endColumnIndex: 6 }, mergeType: 'MERGE_ALL' } },
      { mergeCells: { range: { sheetId: sId, startRowIndex: 3, endRowIndex: 4, startColumnIndex: 3, endColumnIndex: 6 }, mergeType: 'MERGE_ALL' } },
      { mergeCells: { range: { sheetId: sId, startRowIndex: 4, endRowIndex: 5, startColumnIndex: 3, endColumnIndex: 6 }, mergeType: 'MERGE_ALL' } },
      { mergeCells: { range: { sheetId: sId, startRowIndex: 5, endRowIndex: 6, startColumnIndex: 3, endColumnIndex: 6 }, mergeType: 'MERGE_ALL' } },
      { mergeCells: { range: { sheetId: sId, startRowIndex: 6, endRowIndex: 7, startColumnIndex: 3, endColumnIndex: 6 }, mergeType: 'MERGE_ALL' } },
      { mergeCells: { range: { sheetId: sId, startRowIndex: 17, endRowIndex: 18, startColumnIndex: 0, endColumnIndex: 6 }, mergeType: 'MERGE_ALL' } },
      {
        repeatCell: {
          range: { sheetId: sId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 6 },
          cell: { userEnteredFormat: { backgroundColorStyle: { rgbColor: rgb('#1E3A5F') }, textFormat: { foregroundColorStyle: { rgbColor: rgb('#FFFFFF') }, bold: true, fontSize: 14, fontFamily: 'Sarabun' }, verticalAlignment: 'MIDDLE' } },
          fields: 'userEnteredFormat(backgroundColorStyle,textFormat,verticalAlignment)',
        },
      },
      {
        repeatCell: {
          range: { sheetId: sId, startRowIndex: 1, endRowIndex: 2, startColumnIndex: 0, endColumnIndex: 6 },
          cell: { userEnteredFormat: { backgroundColorStyle: { rgbColor: rgb('#F1F5F9') }, textFormat: { foregroundColorStyle: { rgbColor: rgb('#475569') }, italic: true, fontSize: 10, fontFamily: 'Sarabun' }, verticalAlignment: 'MIDDLE' } },
          fields: 'userEnteredFormat(backgroundColorStyle,textFormat,verticalAlignment)',
        },
      },
      {
        repeatCell: {
          range: { sheetId: sId, startRowIndex: 3, endRowIndex: 18, startColumnIndex: 0, endColumnIndex: 6 },
          cell: { userEnteredFormat: { backgroundColorStyle: { rgbColor: rgb('#FFFFFF') }, textFormat: { fontSize: 11, fontFamily: 'Sarabun', bold: false, foregroundColorStyle: { rgbColor: rgb('#0F172A') } }, verticalAlignment: 'MIDDLE' } },
          fields: 'userEnteredFormat(backgroundColorStyle,textFormat,verticalAlignment)',
        },
      },
      {
        repeatCell: {
          range: { sheetId: sId, startRowIndex: 3, endRowIndex: 4, startColumnIndex: 0, endColumnIndex: 6 },
          cell: { userEnteredFormat: { backgroundColorStyle: { rgbColor: rgb('#1E293B') }, textFormat: { foregroundColorStyle: { rgbColor: rgb('#FFFFFF') }, bold: true, fontSize: 11, fontFamily: 'Sarabun' }, horizontalAlignment: 'CENTER' } },
          fields: 'userEnteredFormat(backgroundColorStyle,textFormat,horizontalAlignment)',
        },
      },
      {
        repeatCell: {
          range: { sheetId: sId, startRowIndex: 5, endRowIndex: 6, startColumnIndex: 0, endColumnIndex: 6 },
          cell: { userEnteredFormat: { backgroundColorStyle: { rgbColor: rgb('#ECFDF5') }, textFormat: { foregroundColorStyle: { rgbColor: rgb('#065F46') }, bold: true, fontSize: 11, fontFamily: 'Sarabun' } } },
          fields: 'userEnteredFormat(backgroundColorStyle,textFormat)',
        },
      },
      {
        repeatCell: {
          range: { sheetId: sId, startRowIndex: 6, endRowIndex: 7, startColumnIndex: 0, endColumnIndex: 6 },
          cell: { userEnteredFormat: { backgroundColorStyle: { rgbColor: rgb('#FFF1F2') }, textFormat: { foregroundColorStyle: { rgbColor: rgb('#9F1239') }, bold: true, fontSize: 11, fontFamily: 'Sarabun' } } },
          fields: 'userEnteredFormat(backgroundColorStyle,textFormat)',
        },
      },
      {
        repeatCell: {
          range: { sheetId: sId, startRowIndex: 8, endRowIndex: 9, startColumnIndex: 0, endColumnIndex: 6 },
          cell: { userEnteredFormat: { backgroundColorStyle: { rgbColor: rgb('#1E293B') }, textFormat: { foregroundColorStyle: { rgbColor: rgb('#FFFFFF') }, bold: true, fontSize: 11, fontFamily: 'Sarabun' }, horizontalAlignment: 'CENTER' } },
          fields: 'userEnteredFormat(backgroundColorStyle,textFormat,horizontalAlignment)',
        },
      },
      {
        repeatCell: {
          range: { sheetId: sId, startRowIndex: 15, endRowIndex: 16, startColumnIndex: 0, endColumnIndex: 6 },
          cell: { userEnteredFormat: { backgroundColorStyle: { rgbColor: rgb('#E2E8F0') }, textFormat: { bold: true, fontSize: 11, fontFamily: 'Sarabun' } } },
          fields: 'userEnteredFormat(backgroundColorStyle,textFormat)',
        },
      },
      { repeatCell: { range: { sheetId: sId, startRowIndex: 4, endRowIndex: 7, startColumnIndex: 1, endColumnIndex: 3 }, cell: { userEnteredFormat: { horizontalAlignment: 'CENTER' } }, fields: 'userEnteredFormat.horizontalAlignment' } },
      { repeatCell: { range: { sheetId: sId, startRowIndex: 9, endRowIndex: 16, startColumnIndex: 1, endColumnIndex: 6 }, cell: { userEnteredFormat: { horizontalAlignment: 'CENTER' } }, fields: 'userEnteredFormat.horizontalAlignment' } },
      {
        repeatCell: {
          range: { sheetId: sId, startRowIndex: 17, endRowIndex: 18, startColumnIndex: 0, endColumnIndex: 6 },
          cell: { userEnteredFormat: { backgroundColorStyle: { rgbColor: rgb('#FEF3C7') }, textFormat: { foregroundColorStyle: { rgbColor: rgb('#92400E') }, bold: true, fontSize: 10, fontFamily: 'Sarabun' }, wrapStrategy: 'WRAP' } },
          fields: 'userEnteredFormat(backgroundColorStyle,textFormat,wrapStrategy)',
        },
      },
      makeBorders(sId, 3, 7, 0, 6, 'SOLID'),
      makeBorders(sId, 8, 16, 0, 6, 'SOLID'),
      { updateDimensionProperties: { range: { sheetId: sId, dimension: 'ROWS', startIndex: 0, endIndex: 1 }, properties: { pixelSize: 38 }, fields: 'pixelSize' } },
      { updateDimensionProperties: { range: { sheetId: sId, dimension: 'ROWS', startIndex: 1, endIndex: 2 }, properties: { pixelSize: 26 }, fields: 'pixelSize' } },
      { updateDimensionProperties: { range: { sheetId: sId, dimension: 'ROWS', startIndex: 3, endIndex: 16 }, properties: { pixelSize: 30 }, fields: 'pixelSize' } },
      { updateDimensionProperties: { range: { sheetId: sId, dimension: 'ROWS', startIndex: 17, endIndex: 18 }, properties: { pixelSize: 42 }, fields: 'pixelSize' } },
      ...colWidthRequests(sId, [220, 120, 100, 110, 115, 110])
    );
  }

  const absInfo = resolved.get('absent');
  if (absInfo) {
    const spec = wb.tabs.absent;
    const isAllCheckedIn = wb.absentCount === 0;
    formatRequests.push(
      ...buildDataTabFormatRequests(absInfo.sheetId, spec, absInfo.rowCount, '#BE123C', [60, 85, 130, 125, 250, 105, 140], [0, 1, 2, 3, 5, 6]),
      {
        repeatCell: {
          range: { sheetId: absInfo.sheetId, startRowIndex: 3, endRowIndex: spec.rows.length, startColumnIndex: 0, endColumnIndex: 7 },
          cell: { userEnteredFormat: { backgroundColorStyle: { rgbColor: rgb(isAllCheckedIn ? '#ECFDF5' : '#FFF1F2') } } },
          fields: 'userEnteredFormat.backgroundColorStyle',
        },
      },
      {
        repeatCell: {
          range: { sheetId: absInfo.sheetId, startRowIndex: 3, endRowIndex: spec.rows.length, startColumnIndex: 1, endColumnIndex: 2 },
          cell: { userEnteredFormat: { textFormat: { bold: true, foregroundColorStyle: { rgbColor: rgb(isAllCheckedIn ? '#065F46' : '#9F1239') }, fontSize: 11, fontFamily: 'Sarabun' } } },
          fields: 'userEnteredFormat.textFormat',
        },
      },
      {
        repeatCell: {
          range: { sheetId: absInfo.sheetId, startRowIndex: 3, endRowIndex: spec.rows.length, startColumnIndex: 6, endColumnIndex: 7 },
          cell: { userEnteredFormat: { textFormat: { bold: true, foregroundColorStyle: { rgbColor: rgb(isAllCheckedIn ? '#047857' : '#BE123C') }, fontSize: 11, fontFamily: 'Sarabun' } } },
          fields: 'userEnteredFormat.textFormat',
        },
      }
    );
  }

  const presInfo = resolved.get('present');
  if (presInfo) {
    const spec = wb.tabs.present;
    formatRequests.push(
      ...buildDataTabFormatRequests(presInfo.sheetId, spec, presInfo.rowCount, '#047857', [60, 85, 130, 125, 250, 105, 130, 110], [0, 1, 2, 3, 5, 6, 7]),
      ...(spec.rows.length > 3
        ? [
            {
              repeatCell: {
                range: { sheetId: presInfo.sheetId, startRowIndex: 3, endRowIndex: spec.rows.length, startColumnIndex: 1, endColumnIndex: 2 },
                cell: { userEnteredFormat: { textFormat: { bold: true, foregroundColorStyle: { rgbColor: rgb('#065F46') }, fontSize: 11, fontFamily: 'Sarabun' } } },
                fields: 'userEnteredFormat.textFormat',
              },
            },
            {
              repeatCell: {
                range: { sheetId: presInfo.sheetId, startRowIndex: 3, endRowIndex: spec.rows.length, startColumnIndex: 6, endColumnIndex: 7 },
                cell: { userEnteredFormat: { textFormat: { bold: true, foregroundColorStyle: { rgbColor: rgb('#047857') }, fontSize: 11, fontFamily: 'Sarabun' } } },
                fields: 'userEnteredFormat.textFormat',
              },
            },
          ]
        : [])
    );
  }

  const allInfo = resolved.get('all');
  if (allInfo) {
    const spec = wb.tabs.all;
    // ลบ conditional formatting rules เก่าทั้งหมดก่อนสร้างใหม่เพื่อไม่ให้สะสม
    for (let i = 0; i < allInfo.conditionalFormatCount; i++) {
      formatRequests.push({
        deleteConditionalFormatRule: { sheetId: allInfo.sheetId, index: 0 },
      });
    }
    formatRequests.push(
      ...buildDataTabFormatRequests(allInfo.sheetId, spec, allInfo.rowCount, '#1E3A5F', [85, 130, 140, 125, 250, 105, 110], [0, 1, 2, 3, 5, 6]),
      ...(spec.rows.length > 3
        ? [
            {
              repeatCell: {
                range: { sheetId: allInfo.sheetId, startRowIndex: 3, endRowIndex: spec.rows.length, startColumnIndex: 0, endColumnIndex: 1 },
                cell: { userEnteredFormat: { textFormat: { bold: true, fontSize: 11, fontFamily: 'Sarabun' } } },
                fields: 'userEnteredFormat.textFormat',
              },
            },
            {
              addConditionalFormatRule: {
                rule: {
                  ranges: [{ sheetId: allInfo.sheetId, startRowIndex: 3, endRowIndex: spec.rows.length, startColumnIndex: 0, endColumnIndex: 7 }],
                  booleanRule: {
                    condition: { type: 'CUSTOM_FORMULA', values: [{ userEnteredValue: '=ISNUMBER(SEARCH("ยังไม่เช็กอิน",$C4))' }] },
                    format: {
                      backgroundColorStyle: { rgbColor: rgb('#FEE2E2') },
                      textFormat: { foregroundColorStyle: { rgbColor: rgb('#991B1B') }, bold: true },
                    },
                  },
                },
                index: 0,
              },
            },
            {
              addConditionalFormatRule: {
                rule: {
                  ranges: [{ sheetId: allInfo.sheetId, startRowIndex: 3, endRowIndex: spec.rows.length, startColumnIndex: 2, endColumnIndex: 3 }],
                  booleanRule: {
                    condition: { type: 'TEXT_CONTAINS', values: [{ userEnteredValue: 'เช็กอินแล้ว' }] },
                    format: {
                      backgroundColorStyle: { rgbColor: rgb('#DCFCE7') },
                      textFormat: { foregroundColorStyle: { rgbColor: rgb('#166534') }, bold: true },
                    },
                  },
                },
                index: 1,
              },
            },
          ]
        : [])
    );
  }

  if (formatRequests.length > 0) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: { requests: formatRequests },
    });
  }
}

/**
 * ซิงก์ชีตเช็กอินพี่ฉลากถ้ามีการผูกไว้ใน event_sheet_syncs (`${eventKey}:senior-checkin`) และเปิด autoSync
 */
export async function syncSeniorCheckinSpreadsheetIfLinked(
  eventKey: string,
  getSheetsClient: () => Promise<sheets_v4.Sheets>,
  formatError: (err: unknown) => string
): Promise<{ config: EventSheetSyncConfig; workbook: SeniorCheckinWorkbook } | null> {
  const cleanKey = eventKey.trim();
  if (!cleanKey || cleanKey === ALL_EVENTS_KEY || isSeniorCheckinSyncKey(cleanKey)) return null;

  const syncKey = seniorCheckinSyncKey(cleanKey);
  const cfg = await getEventSheetSync(syncKey);
  if (!cfg || !cfg.spreadsheetId || !cfg.autoSync) return null;

  if (
    cfg.lastSyncStatus === 'error' &&
    cfg.lastSyncError &&
    /ยังไม่ได้เปิดใช้งาน Google Sheets API/i.test(cfg.lastSyncError) &&
    Date.now() - Date.parse(cfg.updatedAt) < 60_000
  ) {
    return null;
  }

  try {
    const [sheets, workbook] = await Promise.all([getSheetsClient(), loadSeniorCheckinWorkbook(cleanKey)]);
    try {
      await pushSeniorCheckinWorkbookToSpreadsheet(sheets, cfg.spreadsheetId, workbook);
    } catch (firstErr) {
      const m = firstErr instanceof Error ? firstErr.message : String(firstErr);
      if (/already exists|No grid with id|not found/i.test(m)) {
        await pushSeniorCheckinWorkbookToSpreadsheet(sheets, cfg.spreadsheetId, workbook);
      } else {
        throw firstErr;
      }
    }
    const updated = await saveEventSheetLink(syncKey, {
      lastSyncedAt: new Date().toISOString(),
      lastSyncStatus: 'ok',
      lastSyncError: null,
    });
    return { config: updated, workbook };
  } catch (err) {
    const message = formatError(err);
    await saveEventSheetLink(syncKey, {
      lastSyncStatus: 'error',
      lastSyncError: message,
    }).catch(() => {});
    console.error(`[senior-checkin-sheet-sync:${cleanKey}]`, message);
    return null;
  }
}
