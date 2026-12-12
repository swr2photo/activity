import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminToken } from '@/lib/apiAuth';
import { getSql, isDbConfigured } from '@/lib/db';
import { cleanQrScope, currentDynamicQrToken, getDynamicQrSecret } from '@/lib/dynamicQrToken';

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
      select id, activity_code, custom_code, dynamic_qr_enabled, sessions
      from activities
      where upper(activity_code) = ${normalized}
      limit 1
    `) as Array<{
      id: string;
      activity_code: string;
      custom_code: string | null;
      dynamic_qr_enabled: boolean;
      sessions: unknown;
    }>;

    if (!rows.length) {
      return NextResponse.json({ error: 'activity not found' }, { status: 404 });
    }

    const activity = rows[0];
    if (activity.dynamic_qr_enabled !== true) {
      return NextResponse.json({ error: 'dynamic QR is not enabled' }, { status: 400 });
    }

    const activityCode = String(activity.activity_code || code).trim().toUpperCase();
    // QR ของกิจกรรมย่อย: token ผูกกับกิจกรรมย่อยนั้น (สแกนไปเช็กอินกิจกรรมย่อยอื่นไม่ได้)
    const sessionId = cleanQrScope(req.nextUrl.searchParams.get('session'));
    let sessionName: string | null = null;
    if (sessionId) {
      const list = Array.isArray(activity.sessions) ? (activity.sessions as Array<{ id?: unknown; name?: unknown }>) : [];
      const hit = list.find((x) => String(x?.id ?? '') === sessionId);
      if (!hit) return NextResponse.json({ error: 'ไม่พบกิจกรรมย่อยนี้ในกิจกรรม' }, { status: 404 });
      sessionName = String(hit.name ?? '');
    }
    const secret = getDynamicQrSecret();
    const payload = currentDynamicQrToken(secret, activityCode, Date.now(), sessionId);

    return NextResponse.json(
      {
        activityCode,
        customCode: activity.custom_code || null,
        token: payload.token,
        session: sessionId ? { id: sessionId, name: sessionName } : null,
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
