import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { isDbConfigured } from '@/lib/db';
import {
  DEFAULT_GLOBAL_SITE_SETTINGS,
  getGlobalSiteSettingsDb,
  revalidateSiteSettingsCache,
  upsertGlobalSiteSettingsDb,
  type DbGlobalSiteSettings,
} from '@/lib/activitiesDb';
import { extractClientIpFromHeaders } from '@/lib/psuNetworkAccess';
import { invalidatePsuNetworkCache } from '@/lib/psuNetworkServer';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await verifyAdminToken(req);
    const clientIp = extractClientIpFromHeaders((k) => req.headers.get(k));
    if (!isDbConfigured()) {
      return NextResponse.json({ settings: DEFAULT_GLOBAL_SITE_SETTINGS, clientIp });
    }
    const settings = (await getGlobalSiteSettingsDb()) ?? { ...DEFAULT_GLOBAL_SITE_SETTINGS };
    return NextResponse.json({ settings, clientIp });
  } catch (err: any) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[GET /api/admin/site-settings] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถโหลดการตั้งค่าระบบได้' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'system_settings' });
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'Database is not configured' }, { status: 503 });
    }
    const body = (await req.json().catch(() => ({}))) as Partial<DbGlobalSiteSettings>;
    const clientIp = extractClientIpFromHeaders((k) => req.headers.get(k));
    const updated = await upsertGlobalSiteSettingsDb(body, admin.email || admin.uid);
    revalidateSiteSettingsCache();
    invalidatePsuNetworkCache();
    return NextResponse.json({ settings: updated, clientIp });
  } catch (err: any) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[PUT /api/admin/site-settings] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถบันทึกการตั้งค่าระบบได้' }, { status: 500 });
  }
}
