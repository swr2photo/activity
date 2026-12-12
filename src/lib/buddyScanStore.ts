/** ตาราง/ค่าตั้งของระบบสแกนตามหาพี่ (ฝั่งเซิร์ฟเวอร์) — สร้างคอลัมน์/ตารางอัตโนมัติครั้งแรกที่ใช้ */
import 'server-only';
import { getSql } from '@/lib/db';
import { normalizeBuddyScanSettings, type BuddyScanSettings } from '@/lib/buddyScanCore';
import { normalizeBuddyGameSettings, normalizeSeniorTracks, type BuddyGameSettings, type SeniorTracks } from '@/lib/buddyGameCore';

let ensured: Promise<void> | null = null;

export function ensureBuddyTables(): Promise<void> {
  ensured ??= (async () => {
    const sql = getSql();
    // ตรวจจาก catalog ก่อน (ไม่ล็อกตาราง) — ALTER TABLE แม้มีคอลัมน์แล้วก็ยังล็อกตารางชั่วครู่ ไม่ควรรันทุก cold start
    const [chk] = (await sql`
      select exists(select 1 from information_schema.columns where table_name = 'event_matches' and column_name = 'found_at')
         and exists(select 1 from information_schema.tables where table_name = 'event_buddy_settings')
         and exists(select 1 from information_schema.tables where table_name = 'buddy_scan_attempts') as ok
    `) as Array<{ ok: boolean }>;
    if (chk?.ok) return;
    // HTTP driver รันได้ทีละคำสั่ง
    await sql`alter table event_matches add column if not exists found_at timestamptz`;
    await sql`
      create table if not exists event_buddy_settings (
        event_key   text primary key,
        settings    jsonb not null default '{}'::jsonb,
        updated_at  timestamptz not null default now()
      )
    `;
    await sql`
      create table if not exists buddy_scan_attempts (
        id              bigserial primary key,
        event_key       text not null,
        junior_app_id   bigint not null,
        scanned_app_id  bigint,
        ok              boolean not null,
        created_at      timestamptz not null default now()
      )
    `;
    await sql`create index if not exists buddy_scan_attempts_junior_idx on buddy_scan_attempts (junior_app_id, created_at desc)`;
  })().catch((err) => {
    ensured = null;
    throw err;
  });
  return ensured;
}

export async function getBuddyScanSettings(eventKey: string): Promise<BuddyScanSettings> {
  await ensureBuddyTables();
  const [row] = (await getSql()`select settings from event_buddy_settings where event_key = ${eventKey}`) as Array<{ settings: unknown }>;
  return normalizeBuddyScanSettings(row?.settings);
}

export async function saveBuddyScanSettings(eventKey: string, raw: unknown): Promise<BuddyScanSettings> {
  await ensureBuddyTables();
  const settings = normalizeBuddyScanSettings(raw);
  // รวมกับค่าเดิม (ไม่ทับค่าตั้งเกมพี่ฉลากที่เก็บในคีย์ game)
  await getSql()`
    insert into event_buddy_settings (event_key, settings, updated_at)
    values (${eventKey}, ${JSON.stringify(settings)}::jsonb, now())
    on conflict (event_key) do update set settings = event_buddy_settings.settings || excluded.settings, updated_at = now()
  `;
  return settings;
}

/** ค่าตั้งเกมพี่ฉลาก (เลข CS บนบัตร, พี่ดูน้องก่อน, เฉลยพี่ที่ไม่มา, พี่ที่ไม่ร่วมเล่น) */
export async function getBuddyGameSettings(eventKey: string): Promise<BuddyGameSettings> {
  await ensureBuddyTables();
  const [row] = (await getSql()`select settings->'game' as game from event_buddy_settings where event_key = ${eventKey}`) as Array<{ game: unknown }>;
  return normalizeBuddyGameSettings(row?.game);
}

export async function saveBuddyGameSettings(eventKey: string, raw: unknown): Promise<BuddyGameSettings> {
  await ensureBuddyTables();
  const game = normalizeBuddyGameSettings(raw);
  await getSql()`
    insert into event_buddy_settings (event_key, settings, updated_at)
    values (${eventKey}, jsonb_build_object('game', ${JSON.stringify(game)}::jsonb), now())
    on conflict (event_key) do update
      set settings = event_buddy_settings.settings || jsonb_build_object('game', ${JSON.stringify(game)}::jsonb), updated_at = now()
  `;
  return game;
}

/** สาขาของพี่ (รหัสนักศึกษา → สาขา) — เก็บในคีย์ seniorTracks แยกจากค่าตั้งเกมและการสแกน */
export async function getSeniorTracks(eventKey: string): Promise<SeniorTracks> {
  await ensureBuddyTables();
  const [row] = (await getSql()`select settings->'seniorTracks' as t from event_buddy_settings where event_key = ${eventKey}`) as Array<{ t: unknown }>;
  return normalizeSeniorTracks(row?.t);
}

export async function saveSeniorTracks(eventKey: string, raw: unknown): Promise<SeniorTracks> {
  await ensureBuddyTables();
  const tracks = normalizeSeniorTracks(raw);
  // แทนทั้งคีย์ seniorTracks (ค่าอื่นในแถวเดิมคงไว้)
  await getSql()`
    insert into event_buddy_settings (event_key, settings, updated_at)
    values (${eventKey}, jsonb_build_object('seniorTracks', ${JSON.stringify(tracks)}::jsonb), now())
    on conflict (event_key) do update
      set settings = event_buddy_settings.settings || jsonb_build_object('seniorTracks', ${JSON.stringify(tracks)}::jsonb), updated_at = now()
  `;
  return tracks;
}

/** สถิติ: จับคู่ทั้งหมด / เจอกันแล้ว / สแกนผิดวันนี้ */
export async function getBuddyScanStats(eventKey: string) {
  await ensureBuddyTables();
  const sql = getSql();
  const [[m], [a]] = await Promise.all([
    sql`select count(*)::int as pairs, count(found_at)::int as found from event_matches where event_key = ${eventKey}`,
    sql`
      select count(*) filter (where not ok)::int as wrong, count(distinct junior_app_id) filter (where not ok)::int as wrong_people
      from buddy_scan_attempts where event_key = ${eventKey} and created_at > now() - interval '24 hours'
    `,
  ]);
  return { pairs: m?.pairs ?? 0, found: m?.found ?? 0, wrongToday: a?.wrong ?? 0, wrongPeopleToday: a?.wrong_people ?? 0 };
}
