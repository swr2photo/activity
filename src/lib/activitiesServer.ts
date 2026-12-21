import 'server-only';
import { unstable_cache } from 'next/cache';
import { getSql, isDbConfigured } from '@/lib/db';
import type { ActivityListItem } from '@/lib/activitiesList';
import { mapActivityListRow, toEpochMs } from '@/lib/activitiesDb';
import { publicBannerUrl } from '@/lib/inlineMediaCore';
import type { PublicActivityAccessRules } from '@/lib/activityEligibility';
import { resolvePublicActivityAccess } from '@/lib/activityAccessServer';
import { sanitizeSurveyConfigForPublic } from '@/lib/externalSurveyCore';

const MAX_ITEMS = 200;

/** แบนเนอร์ base64 → ลิงก์รูปแยก (ไม่ฝังรูปซ้ำในทุกหน้า) */
const toPublicItem = (row: Parameters<typeof mapActivityListRow>[0]): ActivityListItem => {
  const item = mapActivityListRow(row);
  return { ...item, bannerUrl: publicBannerUrl(item.activityCode, item.bannerUrl) };
};

async function loadActivitiesFromDb(): Promise<ActivityListItem[]> {
  if (!isDbConfigured()) return [];
  const sql = getSql();
  const rows = (await sql`
    select
      id,
      activity_code,
      activity_name,
      location,
      venue_room,
      start_date_time,
      end_date_time,
      is_active,
      max_participants,
      current_participants,
      banner_url,
      banner_color,
      banner_aspect,
      close_reason,
      department
    from activities
    order by start_date_time desc nulls last, created_at desc
    limit ${MAX_ITEMS}
  `) as Record<string, any>[];
  return rows.map(toPublicItem);
}

export async function loadActivitiesUpdatedSince(sinceMs: number): Promise<ActivityListItem[]> {
  if (!isDbConfigured()) return [];
  const sinceIso = new Date(Math.max(0, sinceMs - 5_000)).toISOString();
  const sql = getSql();
  const rows = (await sql`
    select
      id,
      activity_code,
      activity_name,
      location,
      venue_room,
      start_date_time,
      end_date_time,
      is_active,
      max_participants,
      current_participants,
      banner_url,
      banner_color,
      banner_aspect,
      close_reason,
      department
    from activities
    where updated_at > ${sinceIso}::timestamptz
    order by updated_at desc
    limit ${MAX_ITEMS}
  `) as Record<string, any>[];
  return rows.map(toPublicItem);
}

/** รายการกิจกรรม + เวลาที่อ่านจาก Neon DB (จุดเริ่มของ delta sync ฝั่ง client) */
export type ActivitySnapshot = { items: ActivityListItem[]; syncedAt: number };

export const getCachedActivities = unstable_cache(
  async (): Promise<ActivitySnapshot> => ({
    items: await loadActivitiesFromDb(),
    syncedAt: Date.now(),
  }),
  ['public-activities-neon-v1'],
  { revalidate: 30, tags: ['activities'] }
);

export async function getInitialActivities(): Promise<ActivitySnapshot | null> {
  try {
    return await getCachedActivities();
  } catch (error) {
    console.error('[activities] initial load failed', error);
    return null;
  }
}

export type ServerActivityDetail = {
  id: string;
  activityCode: string;
  /** รหัสลิงก์สั้น (/r/<customCode>) — ใช้เทียบ QR หน้าจอจุดลงทะเบียน */
  customCode?: string;
  /** ค่าระบบกันโกงตอนเช็กอิน (extra.geoGuard) */
  geoGuard?: unknown;
  activityName: string;
  description: string;
  /** ตำแหน่งบนแผนที่ (ใช้ตรวจ GPS) */
  location: string;
  /** ห้อง / จุดจัดกิจกรรมจริง */
  venueRoom?: string;
  latitude: number;
  longitude: number;
  checkInRadius: number;
  userCode: string;
  startDateTime: number | null;
  endDateTime: number | null;
  isActive: boolean;
  maxParticipants: number;
  currentParticipants: number;
  requiresUniversityLogin: boolean;
  bannerUrl?: string;
  bannerColor?: string;
  bannerTintColor?: string;
  bannerTintOpacity?: number;
  bannerAspect?: string;
  singleUserMode?: boolean;
  closeReason?: string;
  dynamicQREnabled?: boolean;
  onsiteRegistrationPoint?: string;
  sessions?: any[];
  surveyConfig?: any;
  attachedFiles?: any[];
  department?: string;
  accessRules?: PublicActivityAccessRules;
  accessSummary?: string;
};

/** Prefetch ข้อมูลกิจกรรมฝั่ง Server จาก Neon สำหรับหน้า /register */
export async function getPublicActivityByCode(
  codeRaw: string
): Promise<ServerActivityDetail | null> {
  const code = (codeRaw || '').trim().toUpperCase();
  if (!code || !isDbConfigured()) return null;

  try {
    const sql = getSql();
    const rows = (await sql`
      select *
      from activities
      where upper(activity_code) = ${code}
      limit 1
    `) as Record<string, any>[];

    if (!rows.length) return null;
    const r = rows[0];
    const bannerUrl = typeof r.banner_url === 'string' ? r.banner_url : undefined;
    const extraObj = r.extra && typeof r.extra === 'object' ? (r.extra as Record<string, unknown>) : {};
    const publicAccess = await resolvePublicActivityAccess({
      activityCode: String(r.activity_code || code),
      requiresUniversityLogin: Boolean(r.requires_university_login),
      accessRules: extraObj.accessRules,
    });

    return {
      id: String(r.id),
      activityCode: String(r.activity_code || code),
      activityName: String(r.activity_name || code),
      description: String(r.description || ''),
      location: String(r.location || ''),
      venueRoom: r.venue_room ? String(r.venue_room) : undefined,
      latitude: Number(r.latitude ?? 7.007373),
      longitude: Number(r.longitude ?? 100.4925),
      checkInRadius: Number(r.check_in_radius ?? 100),
      userCode: String(r.user_code || ''),
      startDateTime: toEpochMs(r.start_date_time) ?? null,
      endDateTime: toEpochMs(r.end_date_time) ?? null,
      isActive: r.is_active !== false,
      maxParticipants: Number(r.max_participants || 0),
      currentParticipants: Number(r.current_participants || 0),
      requiresUniversityLogin: Boolean(r.requires_university_login),
      bannerUrl: publicBannerUrl(
        String(r.activity_code),
        bannerUrl && (!bannerUrl.startsWith('data:') || bannerUrl.length < 450_000) ? bannerUrl : undefined
      ),
      bannerColor: r.banner_color ? String(r.banner_color) : undefined,
      bannerTintColor: r.banner_tint_color ? String(r.banner_tint_color) : undefined,
      bannerTintOpacity:
        r.banner_tint_opacity != null ? Number(r.banner_tint_opacity) : undefined,
      bannerAspect: r.banner_aspect ? String(r.banner_aspect) : 'cover',
      singleUserMode: Boolean(r.single_user_mode),
      closeReason: String(r.close_reason || ''),
      dynamicQREnabled: Boolean(r.dynamic_qr_enabled),
      onsiteRegistrationPoint: String(r.onsite_registration_point || ''),
      customCode: r.custom_code ? String(r.custom_code) : undefined,
      geoGuard: extraObj.geoGuard,
      sessions: Array.isArray(r.sessions) ? r.sessions : undefined,
      surveyConfig: r.survey_config ? sanitizeSurveyConfigForPublic(r.survey_config) : undefined,
      attachedFiles: Array.isArray(r.attached_files) ? r.attached_files : undefined,
      department: r.department ? String(r.department) : undefined,
      accessRules: publicAccess.accessRules,
      accessSummary: publicAccess.accessSummary,
    };
  } catch (err) {
    console.error('[activitiesServer] getPublicActivityByCode failed:', err);
    return null;
  }
}
