import 'server-only';
import { revalidatePath, revalidateTag } from 'next/cache';
import { getSql, isDbConfigured } from '@/lib/db';
import { publishRealtime, RealtimeChannel } from '@/lib/realtime';
import type { ActivityListItem } from '@/lib/activitiesList';
import {
  DEFAULT_HERO_COVER_SETTINGS,
  normalizeHeroCoverSettings,
  type HeroCoverSettings,
} from '@/lib/heroCover';
import {
  DEFAULT_LOGIN_PROVIDERS,
  normalizeLoginProviders,
  type LoginProvidersSettings,
} from '@/lib/loginProviders';
import {
  DEFAULT_PSU_NETWORK_ACCESS,
  normalizePsuNetworkAccess,
  type PsuNetworkAccessSettings,
} from '@/lib/psuNetworkAccess';
import {
  DEFAULT_SITE_MAINTENANCE,
  normalizeSiteMaintenance,
  type SiteMaintenanceSettings,
} from '@/lib/siteMaintenance';
import { hasCustomActivityAccessRules, normalizeActivityAccessRules } from '@/lib/activityEligibility';

export interface DbGlobalSiteSettings {
  maintenanceEnabled: boolean;
  maintenanceMessage: string;
  maintenanceWhitelist: string[];
  siteMaintenance: SiteMaintenanceSettings;
  bannerStandardWidth: number;
  bannerStandardHeight: number;
  bannerFit: 'cover' | 'contain';
  heroCover: HeroCoverSettings;
  loginProviders: LoginProvidersSettings;
  psuNetworkAccess: PsuNetworkAccessSettings;
  transcriptSystemEnabled: boolean;
  updatedAt?: string;
}

export const DEFAULT_GLOBAL_SITE_SETTINGS: DbGlobalSiteSettings = {
  maintenanceEnabled: false,
  maintenanceMessage: '',
  maintenanceWhitelist: [],
  siteMaintenance: {
    siteClosed: { ...DEFAULT_SITE_MAINTENANCE.siteClosed, allowIps: [] },
    activitiesMaintenance: { ...DEFAULT_SITE_MAINTENANCE.activitiesMaintenance },
  },
  bannerStandardWidth: 1600,
  bannerStandardHeight: 600,
  bannerFit: 'cover',
  heroCover: { ...DEFAULT_HERO_COVER_SETTINGS },
  loginProviders: { ...DEFAULT_LOGIN_PROVIDERS },
  psuNetworkAccess: { ...DEFAULT_PSU_NETWORK_ACCESS },
  transcriptSystemEnabled: true,
};

export function toIsoOrNull(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (typeof value === 'number') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof value === 'string') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const obj = value as { toDate?: () => Date; seconds?: number; _seconds?: number };
  if (typeof obj.toDate === 'function') {
    const d = obj.toDate();
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof obj.seconds === 'number') return new Date(obj.seconds * 1000).toISOString();
  if (typeof obj._seconds === 'number') return new Date(obj._seconds * 1000).toISOString();
  return null;
}

export function toEpochMs(value: unknown): number | undefined {
  const iso = toIsoOrNull(value);
  return iso ? Date.parse(iso) : undefined;
}

export function mapActivityListRow(r: Record<string, any>): ActivityListItem {
  const bannerUrl = typeof r.banner_url === 'string' && r.banner_url ? r.banner_url : undefined;
  return {
    id: String(r.id),
    activityCode: String(r.activity_code),
    activityName: String(r.activity_name || r.activity_code),
    location: r.location ? String(r.location) : undefined,
    venueRoom: r.venue_room ? String(r.venue_room) : undefined,
    startDateTime: toEpochMs(r.start_date_time),
    endDateTime: toEpochMs(r.end_date_time),
    isActive: r.is_active !== false,
    maxParticipants: Number(r.max_participants || 0),
    currentParticipants: Number(r.current_participants || 0),
    bannerUrl:
      bannerUrl && (!bannerUrl.startsWith('data:') || bannerUrl.length < 450_000)
        ? bannerUrl
        : undefined,
    bannerColor: r.banner_color ? String(r.banner_color) : undefined,
    bannerAspect: r.banner_aspect ? String(r.banner_aspect) : 'cover',
    closeReason: r.close_reason ? String(r.close_reason) : undefined,
    department: r.department ? String(r.department) : undefined,
  };
}

/** แปลงแถวจากตาราง activities → โครงสร้างเต็มที่ใช้ร่วมกันทั้ง public และ admin */
export function mapActivityRow(r: Record<string, any>) {
  const extra = r.extra && typeof r.extra === 'object' ? r.extra : {};
  const files = Array.isArray(r.attached_files) ? r.attached_files : [];
  const bgUrl = r.dynamic_qr_bg_url ?? undefined;
  return {
    ...extra,
    id: String(r.id),
    activityCode: String(r.activity_code),
    activityName: String(r.activity_name || r.activity_code),
    description: String(r.description || ''),
    location: String(r.location || ''),
    /** ห้อง / จุดจัดกิจกรรมจริง (แยกจากตำแหน่งบนแผนที่ที่ใช้ตรวจ GPS) */
    venueRoom: String(r.venue_room || ''),
    latitude: Number(r.latitude ?? 7.007373),
    longitude: Number(r.longitude ?? 100.4925),
    checkInRadius: Number(r.check_in_radius ?? 100),
    userCode: String(r.user_code || ''),
    qrUrl: String(r.qr_url || ''),
    startDateTime: toIsoOrNull(r.start_date_time),
    endDateTime: toIsoOrNull(r.end_date_time),
    isActive: r.is_active !== false,
    maxParticipants: Number(r.max_participants || 0),
    currentParticipants: Number(r.current_participants || 0),
    requiresUniversityLogin: Boolean(r.requires_university_login),
    singleUserMode: Boolean(r.single_user_mode),
    closeReason: String(r.close_reason || ''),
    department: String(r.department || 'science_faculty'),
    bannerUrl: r.banner_url ?? undefined,
    bannerColor: r.banner_color ?? undefined,
    bannerTintColor: r.banner_tint_color ?? undefined,
    bannerTintOpacity: r.banner_tint_opacity != null ? Number(r.banner_tint_opacity) : undefined,
    bannerAspect: String(r.banner_aspect || 'cover'),
    dynamicQREnabled: Boolean(r.dynamic_qr_enabled),
    dynamicQRBgUrl: bgUrl,
    dynamicQrBgUrl: bgUrl,
    dynamicToken: r.dynamic_token ?? undefined,
    previousDynamicToken: r.previous_dynamic_token ?? undefined,
    onsiteRegistrationPoint: String(r.onsite_registration_point || ''),
    customCode: r.custom_code ?? undefined,
    linkEnabled: r.link_enabled !== false,
    linkStartAt: toIsoOrNull(r.link_start_at),
    linkEndAt: toIsoOrNull(r.link_end_at),
    clicksCount: Number(r.clicks_count || 0),
    sessions: Array.isArray(r.sessions) ? r.sessions : [],
    surveyConfig: r.survey_config ?? undefined,
    files,
    attachedFiles: files,
    createdBy: r.created_by ?? undefined,
    createdAt: toIsoOrNull(r.created_at),
    updatedAt: toIsoOrNull(r.updated_at),
  };
}

/** คีย์ที่จัดเก็บเป็นคอลัมน์หลักในตาราง activities — นอกเหนือจากนี้เก็บใน extra jsonb */
export const ACTIVITY_COLUMN_KEYS = new Set([
  'id',
  'activityCode',
  'activityName',
  'description',
  'location',
  'venueRoom',
  'latitude',
  'longitude',
  'checkInRadius',
  'userCode',
  'qrUrl',
  'qrCode',
  'startDateTime',
  'endDateTime',
  'isActive',
  'maxParticipants',
  'currentParticipants',
  'requiresUniversityLogin',
  'singleUserMode',
  'closeReason',
  'department',
  'bannerUrl',
  'bannerColor',
  'bannerTintColor',
  'bannerTintOpacity',
  'bannerAspect',
  'dynamicQREnabled',
  'dynamicQRBgUrl',
  'dynamicQrBgUrl',
  'dynamicToken',
  'previousDynamicToken',
  'onsiteRegistrationPoint',
  'customCode',
  'linkEnabled',
  'linkStartAt',
  'linkEndAt',
  'clicksCount',
  'sessions',
  'surveyConfig',
  'files',
  'attachedFiles',
  'createdBy',
  'createdAt',
  'updatedAt',
]);

export function extractActivityExtra(
  payload: Record<string, any>,
  baseExtra: Record<string, any> = {}
): Record<string, any> {
  const out: Record<string, any> = { ...(baseExtra && typeof baseExtra === 'object' ? baseExtra : {}) };
  for (const [k, v] of Object.entries(payload || {})) {
    if (ACTIVITY_COLUMN_KEYS.has(k)) continue;
    if (v === undefined) continue;
    if (k === 'accessRules') {
      const clean = normalizeActivityAccessRules(v);
      if (hasCustomActivityAccessRules(clean)) out[k] = clean;
      else delete out[k];
      continue;
    }
    if (v === null) {
      delete out[k];
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function revalidateActivitiesCache() {
  // แจ้งหน้าที่เปิดอยู่ (รายการกิจกรรม / หน้าลงทะเบียน) ให้โหลดข้อมูลใหม่ทันที
  publishRealtime(RealtimeChannel.activities);
  try {
    revalidateTag('activities', 'max');
    revalidatePath('/');
  } catch {
    /* ignore outside Next request context */
  }
}

export function revalidateSiteSettingsCache() {
  try {
    revalidateTag('hero-cover', 'max');
    revalidateTag('site-config', 'max');
    revalidatePath('/');
    revalidatePath('/activities');
    revalidatePath('/register');
    revalidatePath('/maintenance');
    revalidatePath('/api/site-config');
  } catch {
    /* ignore outside Next request context */
  }
}

export async function recountActivityParticipants(activityCode: string): Promise<number> {
  const sql = getSql();
  const code = activityCode.trim();
  if (!code) return 0;
  const rows = (await sql`
    with cnt as (
      select count(*)::int as n from activity_records where upper(activity_code) = upper(${code})
    )
    update activities a
       set current_participants = (select n from cnt),
           updated_at = now()
     where upper(a.activity_code) = upper(${code})
    returning a.current_participants
  `) as Array<{ current_participants: number }>;
  return Number(rows[0]?.current_participants ?? 0);
}

export function mapActivityRecordRow(r: Record<string, any>) {
  return {
    id: String(r.id),
    activityDocId: r.activity_id ? String(r.activity_id) : undefined,
    activityCode: String(r.activity_code),
    activityName: String(r.activity_name || r.activity_code),
    activityDepartment: String(r.activity_department || 'science_faculty'),
    userId: String(r.user_id),
    email: String(r.email || ''),
    microsoftId: r.microsoft_id ? String(r.microsoft_id) : String(r.user_id),
    studentId: String(r.student_id || ''),
    nameTitle: String(r.name_title || ''),
    firstName: String(r.first_name || ''),
    lastName: String(r.last_name || ''),
    faculty: String(r.faculty || ''),
    department: String(r.department || ''),
    degree: String(r.degree || ''),
    userType: String(r.user_type || 'university'),
    institutionName: String(r.institution_name || ''),
    location: {
      latitude: Number(r.location_lat || 0),
      longitude: Number(r.location_lng || 0),
    },
    ipAddress: String(r.ip_address || ''),
    userAgent: String(r.user_agent || ''),
    userCode: String(r.user_code || ''),
    transcriptSaved: r.transcript_saved !== false,
    sessionId: r.session_id ? String(r.session_id) : undefined,
    sessionName: r.session_name ? String(r.session_name) : undefined,
    checkedInSessions: Array.isArray(r.checked_in_sessions) ? r.checked_in_sessions : [],
    sessionsDetails: Array.isArray(r.sessions_details) ? r.sessions_details : [],
    timestamp: toIsoOrNull(r.registered_at),
    updatedAt: toIsoOrNull(r.updated_at),
  };
}

export function mapSurveyResponseRow(r: Record<string, any>) {
  const meta = r.meta && typeof r.meta === 'object' ? r.meta : {};
  return {
    ...meta,
    id: String(r.id),
    activityId: r.activity_id ? String(r.activity_id) : undefined,
    activityCode: String(r.activity_code),
    activityName: String(r.activity_name || ''),
    userId: String(r.user_id),
    email: String(r.email || ''),
    studentId: String(r.student_id || ''),
    userName: String(r.user_name || ''),
    answers: r.answers && typeof r.answers === 'object' ? r.answers : {},
    otherAnswers: r.other_answers && typeof r.other_answers === 'object' ? r.other_answers : {},
    submittedAt: toIsoOrNull(r.submitted_at),
  };
}

export function mapShortLinkRow(r: Record<string, any>) {
  return {
    id: String(r.id),
    customCode: String(r.custom_code),
    targetUrl: String(r.target_url),
    title: String(r.title || ''),
    department: String(r.department || 'science_faculty'),
    linkEnabled: r.link_enabled !== false,
    linkStartAt: toIsoOrNull(r.link_start_at),
    linkEndAt: toIsoOrNull(r.link_end_at),
    adEnabled: Boolean(r.ad_enabled),
    adTitle: String(r.ad_title || ''),
    adMessage: String(r.ad_message || ''),
    adImageUrl: String(r.ad_image_url || ''),
    adCountdownSeconds: Number(r.ad_countdown_seconds ?? 5),
    adButtonText: String(r.ad_button_text || ''),
    clicksCount: Number(r.clicks_count || 0),
    createdBy: r.created_by ?? undefined,
    createdAt: toIsoOrNull(r.created_at),
    updatedAt: toIsoOrNull(r.updated_at),
  };
}

export function mapShortLinkVisitRow(r: Record<string, any>) {
  return {
    id: String(r.id),
    linkId: String(r.link_id),
    code: String(r.code),
    type: r.type === 'general' ? 'general' : 'activity',
    ip: String(r.ip || ''),
    userAgent: String(r.user_agent || ''),
    browser: String(r.browser || 'Unknown'),
    os: String(r.os || 'Unknown'),
    device: String(r.device || 'Desktop'),
    country: String(r.country || 'Unknown'),
    province: String(r.province || 'Unknown'),
    city: String(r.city || 'Unknown'),
    timestamp: toIsoOrNull(r.visited_at),
  };
}

export function normalizeGlobalSiteSettings(raw: unknown, updatedAt?: string): DbGlobalSiteSettings {
  const d = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const siteMaintenance = normalizeSiteMaintenance(d.siteMaintenance, {
    maintenanceEnabled: d.maintenanceEnabled,
    maintenanceMessage: d.maintenanceMessage,
  });
  return {
    maintenanceEnabled: siteMaintenance.siteClosed.enabled,
    maintenanceMessage: siteMaintenance.siteClosed.message,
    maintenanceWhitelist: Array.isArray(d.maintenanceWhitelist)
      ? d.maintenanceWhitelist.map((v) => String(v).trim()).filter(Boolean)
      : [],
    siteMaintenance,
    bannerStandardWidth:
      typeof d.bannerStandardWidth === 'number' && Number.isFinite(d.bannerStandardWidth)
        ? d.bannerStandardWidth
        : 1600,
    bannerStandardHeight:
      typeof d.bannerStandardHeight === 'number' && Number.isFinite(d.bannerStandardHeight)
        ? d.bannerStandardHeight
        : 600,
    bannerFit: d.bannerFit === 'contain' ? 'contain' : 'cover',
    heroCover: normalizeHeroCoverSettings(d.heroCover),
    loginProviders: normalizeLoginProviders(d.loginProviders),
    psuNetworkAccess: normalizePsuNetworkAccess(d.psuNetworkAccess),
    transcriptSystemEnabled: d.transcriptSystemEnabled !== false,
    updatedAt,
  };
}

export async function getGlobalSiteSettingsDb(): Promise<DbGlobalSiteSettings | null> {
  if (!isDbConfigured()) return null;
  try {
    const sql = getSql();
    const rows = (await sql`
      select value, updated_at from site_settings where key = 'global' limit 1
    `) as Array<{ value: unknown; updated_at: string | Date }>;
    if (!rows.length) return null;
    return normalizeGlobalSiteSettings(rows[0].value, toIsoOrNull(rows[0].updated_at) ?? undefined);
  } catch (err) {
    console.error('[activitiesDb] getGlobalSiteSettingsDb failed:', err);
    return null;
  }
}

export async function upsertGlobalSiteSettingsDb(
  patch: Partial<DbGlobalSiteSettings>,
  updatedBy?: string
): Promise<DbGlobalSiteSettings> {
  const sql = getSql();
  const current = (await getGlobalSiteSettingsDb()) ?? { ...DEFAULT_GLOBAL_SITE_SETTINGS };
  // กรณี caller ส่งเฉพาะฟิลด์เก่า (maintenanceEnabled/maintenanceMessage) โดยไม่ได้ส่ง siteMaintenance ให้ซิงก์เข้า siteMaintenance ด้วย
  const nextRaw: Record<string, unknown> = { ...current, ...patch };
  if (patch.siteMaintenance === undefined && (patch.maintenanceEnabled !== undefined || patch.maintenanceMessage !== undefined)) {
    nextRaw.siteMaintenance = {
      ...current.siteMaintenance,
      siteClosed: {
        ...current.siteMaintenance.siteClosed,
        ...(patch.maintenanceEnabled !== undefined ? { enabled: Boolean(patch.maintenanceEnabled) } : {}),
        ...(patch.maintenanceMessage !== undefined ? { message: String(patch.maintenanceMessage || '') } : {}),
      },
    };
  }
  const merged = normalizeGlobalSiteSettings(nextRaw);
  const rows = (await sql`
    insert into site_settings (key, value, updated_by, updated_at)
    values ('global', ${JSON.stringify(merged)}::jsonb, ${updatedBy ?? null}, now())
    on conflict (key) do update set
      value = excluded.value,
      updated_by = excluded.updated_by,
      updated_at = now()
    returning value, updated_at
  `) as Array<{ value: unknown; updated_at: string | Date }>;
  return normalizeGlobalSiteSettings(rows[0]?.value ?? merged, toIsoOrNull(rows[0]?.updated_at) ?? undefined);
}
