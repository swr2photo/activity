/**
 * โหลดข้อมูล "ชีตรวม" จาก Neon และจัดการคอนฟิกการซิงก์ในตาราง event_sheet_syncs
 */
import 'server-only';
import { randomBytes } from 'crypto';
import { getSql } from '@/lib/db';
import { mapApplication, mapForm } from '@/lib/signup';
import { resolveEventPairKind } from '@/lib/eventMatch';
import { getSeniorTracks } from '@/lib/buddyScanStore';
import {
  buildMasterWorkbook,
  type MasterAppInput,
  type MasterFormInput,
  type MasterPairInput,
  type MasterWorkbook,
} from '@/lib/eventMasterSheetCore';

export type EventSheetSyncConfig = {
  eventKey: string;
  exportToken: string;
  spreadsheetId: string | null;
  spreadsheetUrl: string | null;
  sheetTitle: string | null;
  autoSync: boolean;
  lastSyncedAt: string | null;
  lastSyncStatus: string | null;
  lastSyncError: string | null;
  createdAt: string;
  updatedAt: string;
};

export const ALL_EVENTS_KEY = '_all';

const newToken = () => randomBytes(24).toString('base64url');

type DbRow = Record<string, unknown>;

function mapSyncRow(r: DbRow): EventSheetSyncConfig {
  return {
    eventKey: String(r.event_key),
    exportToken: String(r.export_token),
    spreadsheetId: r.spreadsheet_id ? String(r.spreadsheet_id) : null,
    spreadsheetUrl: r.spreadsheet_url ? String(r.spreadsheet_url) : null,
    sheetTitle: r.sheet_title ? String(r.sheet_title) : null,
    autoSync: r.auto_sync !== false,
    lastSyncedAt: r.last_synced_at ? new Date(String(r.last_synced_at)).toISOString() : null,
    lastSyncStatus: r.last_sync_status ? String(r.last_sync_status) : null,
    lastSyncError: r.last_sync_error ? String(r.last_sync_error) : null,
    createdAt: new Date(String(r.created_at)).toISOString(),
    updatedAt: new Date(String(r.updated_at)).toISOString(),
  };
}

let tableEnsured = false;
async function ensureTable() {
  if (tableEnsured) return;
  const sql = getSql();
  await sql`
    create table if not exists event_sheet_syncs (
      event_key         text primary key,
      export_token      text not null unique,
      spreadsheet_id    text,
      spreadsheet_url   text,
      sheet_title       text,
      auto_sync         boolean not null default true,
      last_synced_at    timestamptz,
      last_sync_status  text,
      last_sync_error   text,
      created_at        timestamptz not null default now(),
      updated_at        timestamptz not null default now()
    )
  `;
  tableEnsured = true;
}

/** ดึงคอนฟิกชีตรวมของงาน (สร้างแถวและ export_token อัตโนมัติครั้งแรก เพื่อให้พร้อมใช้ทันที) */
export async function getOrCreateEventSheetSync(eventKey: string): Promise<EventSheetSyncConfig> {
  await ensureTable();
  const sql = getSql();
  const [existing] = (await sql`
    select * from event_sheet_syncs where event_key = ${eventKey}
  `) as DbRow[];
  if (existing) return mapSyncRow(existing);

  const token = newToken();
  const [inserted] = (await sql`
    insert into event_sheet_syncs (event_key, export_token)
    values (${eventKey}, ${token})
    on conflict (event_key) do update set updated_at = event_sheet_syncs.updated_at
    returning *
  `) as DbRow[];
  return mapSyncRow(inserted);
}

/** ดึงคอนฟิกชีตรวมแบบไม่สร้างแถวใหม่ (ใช้ใน auto-sync hook เพื่อลดการเขียนที่ไม่จำเป็น) */
export async function getEventSheetSync(eventKey: string): Promise<EventSheetSyncConfig | null> {
  await ensureTable();
  const sql = getSql();
  const [row] = (await sql`
    select * from event_sheet_syncs where event_key = ${eventKey}
  `) as DbRow[];
  return row ? mapSyncRow(row) : null;
}

export async function findEventSheetSyncByToken(token: string): Promise<EventSheetSyncConfig | null> {
  await ensureTable();
  const sql = getSql();
  const [row] = (await sql`
    select * from event_sheet_syncs where export_token = ${token}
  `) as DbRow[];
  return row ? mapSyncRow(row) : null;
}

export async function rotateEventSheetToken(eventKey: string): Promise<EventSheetSyncConfig> {
  await getOrCreateEventSheetSync(eventKey);
  const sql = getSql();
  const [row] = (await sql`
    update event_sheet_syncs
    set export_token = ${newToken()}, updated_at = now()
    where event_key = ${eventKey}
    returning *
  `) as DbRow[];
  return mapSyncRow(row);
}

export async function saveEventSheetLink(
  eventKey: string,
  patch: {
    spreadsheetId?: string | null;
    spreadsheetUrl?: string | null;
    sheetTitle?: string | null;
    autoSync?: boolean;
    lastSyncedAt?: string | null;
    lastSyncStatus?: string | null;
    lastSyncError?: string | null;
  }
): Promise<EventSheetSyncConfig> {
  const cur = await getOrCreateEventSheetSync(eventKey);
  const sql = getSql();
  const nextId = patch.spreadsheetId !== undefined ? patch.spreadsheetId : cur.spreadsheetId;
  const nextUrl = patch.spreadsheetUrl !== undefined ? patch.spreadsheetUrl : cur.spreadsheetUrl;
  const nextTitle = patch.sheetTitle !== undefined ? patch.sheetTitle : cur.sheetTitle;
  const nextAuto = patch.autoSync !== undefined ? patch.autoSync : cur.autoSync;
  const nextAt = patch.lastSyncedAt !== undefined ? patch.lastSyncedAt : cur.lastSyncedAt;
  const nextStatus = patch.lastSyncStatus !== undefined ? patch.lastSyncStatus : cur.lastSyncStatus;
  const nextError = patch.lastSyncError !== undefined ? patch.lastSyncError : cur.lastSyncError;

  const [row] = (await sql`
    update event_sheet_syncs
    set spreadsheet_id = ${nextId},
        spreadsheet_url = ${nextUrl},
        sheet_title = ${nextTitle},
        auto_sync = ${nextAuto},
        last_synced_at = ${nextAt},
        last_sync_status = ${nextStatus},
        last_sync_error = ${nextError},
        updated_at = now()
    where event_key = ${eventKey}
    returning *
  `) as DbRow[];
  return mapSyncRow(row);
}

/** โหลดข้อมูลจริงจาก Neon แล้วประกอบเป็นโครงสร้างชีตรวมทุกแท็บของงาน */
export async function loadEventMasterWorkbook(
  eventKey: string,
  opts: { includeCancelled?: boolean; titleOverride?: string | null } = {}
): Promise<MasterWorkbook> {
  const sql = getSql();
  const isAll = eventKey === ALL_EVENTS_KEY;

  const formRows = (isAll
    ? await sql`select * from signup_forms order by created_at asc`
    : await sql`select * from signup_forms where event_key = ${eventKey} order by created_at asc`) as DbRow[];

  const mappedForms = formRows.map((r) => mapForm(r));
  const formIds = mappedForms.map((f) => f.id);

  const [appRows, pairRows, pairKind] = await Promise.all([
    formIds.length > 0
      ? (sql`
          select * from signup_applications
          where form_id = any(${formIds}::uuid[])
          order by created_at asc
        ` as Promise<DbRow[]>)
      : Promise.resolve([] as DbRow[]),
    isAll
      ? (sql`
          select junior_app_id, senior_app_id, published, strategy
          from event_matches
          order by id asc
        ` as Promise<DbRow[]>)
      : (sql`
          select junior_app_id, senior_app_id, published, strategy
          from event_matches
          where event_key = ${eventKey}
          order by id asc
        ` as Promise<DbRow[]>),
    isAll ? Promise.resolve<'code' | 'raffle'>('code') : resolveEventPairKind(eventKey),
  ]);

  const forms: MasterFormInput[] = mappedForms.map((f) => ({
    id: f.id,
    slug: f.slug,
    title: f.title,
    role: f.role,
    rsvpEnabled: f.rsvpEnabled,
    clueQuestionIds: f.clueQuestionIds,
    clueWindow: f.clueWindow,
    questions: f.form.questions,
  }));

  const applications: MasterAppInput[] = appRows.map((r) => {
    const a = mapApplication(r);
    return {
      id: a.id,
      formId: a.formId,
      studentId: a.studentId,
      email: a.email,
      title: a.title,
      firstName: a.firstName,
      lastName: a.lastName,
      answers: a.answers,
      otherAnswers: a.otherAnswers,
      status: a.status,
      attending: a.attending,
      checkedInAt: a.checkedInAt,
      createdAt: a.createdAt,
      updatedAt: a.updatedAt,
    };
  });

  const pairs: MasterPairInput[] = pairRows.map((p) => ({
    juniorAppId: Number(p.junior_app_id),
    seniorAppId: Number(p.senior_app_id),
    published: Boolean(p.published),
    strategy: String(p.strategy || 'random'),
  }));

  const defaultTitle = isAll
    ? 'ชีตรวมผู้สมัครทั้งหมด (SCC Event)'
    : `ชีตรวมงาน ${eventKey} (SCC Event)`;

  // สาขาของพี่ (ถ้าแอดมินตั้งไว้) → คอลัมน์ "สาขา" ท้ายแท็บผลจับคู่และคำใบ้ · อ่านไม่ได้ = ไม่แสดงคอลัมน์
  const seniorTracks = await getSeniorTracks(eventKey).catch(() => ({}));

  return buildMasterWorkbook({
    eventKey,
    title: opts.titleOverride?.trim() || defaultTitle,
    pairKind,
    forms,
    applications,
    pairs,
    seniorTracks,
    includeCancelled: opts.includeCancelled,
  });
}
