import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminToken } from '@/lib/apiAuth';
import { getSql, isDbConfigured } from '@/lib/db';
import { currentDynamicQrToken, getDynamicQrSecret } from '@/lib/dynamicQrToken';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await verifyAdminToken(req);
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'database not configured' }, { status: 503 });
    }

    const code = (req.nextUrl.searchParams.get('code') || '').trim();
    if (!code) {
      return NextResponse.json({ error: 'missing code' }, { status: 400 });
    }

    const normalized = code.toUpperCase();
    const sql = getSql();
    const rows = (await sql`
      select id, activity_code, custom_code, dynamic_qr_enabled
      from activities
      where upper(activity_code) = ${normalized}
      limit 1
    `) as Array<{
      id: string;
      activity_code: string;
      custom_code: string | null;
      dynamic_qr_enabled: boolean;
    }>;

    if (!rows.length) {
      return NextResponse.json({ error: 'activity not found' }, { status: 404 });
    }

    const activity = rows[0];
    if (activity.dynamic_qr_enabled !== true) {
      return NextResponse.json({ error: 'dynamic QR is not enabled' }, { status: 400 });
    }

    const activityCode = String(activity.activity_code || code).trim().toUpperCase();
    const secret = getDynamicQrSecret();
    const payload = currentDynamicQrToken(secret, activityCode);

    return NextResponse.json(
      {
        activityCode,
        customCode: activity.custom_code || null,
        token: payload.token,
        windowSeconds: payload.windowSeconds,
        expiresIn: payload.expiresIn,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (e: any) {
    const msg = e?.message || 'failed';
    const status = e?.status || (String(msg).includes('Authentication') ? 401 : 500);
    return NextResponse.json({ error: msg }, { status });
  }
}
