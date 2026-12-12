import { NextRequest, NextResponse } from 'next/server';
import { getSql, isDbConfigured } from '@/lib/db';
import {
  cleanQrScope,
  getDynamicQrSecret,
  makeDynamicQrClaim,
  verifyDynamicQrClaim,
  verifyDynamicQrToken,
} from '@/lib/dynamicQrToken';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    if (!isDbConfigured()) {
      return NextResponse.json({ valid: false, reason: 'db_unavailable' }, { status: 503 });
    }
    const code = (req.nextUrl.searchParams.get('code') || '').trim();
    const dt = (req.nextUrl.searchParams.get('dt') || '').trim();
    const claimIn = (req.nextUrl.searchParams.get('claim') || '').trim();
    /** QR ของกิจกรรมย่อย (token ผูกกับกิจกรรมย่อยนั้น) */
    const scope = cleanQrScope(req.nextUrl.searchParams.get('s'));

    if (!code || !dt) {
      return NextResponse.json({ valid: false, reason: 'missing_params' }, { status: 400 });
    }

    const normalized = code.toUpperCase();
    const sql = getSql();
    const rows = (await sql`
      select activity_code, dynamic_qr_enabled, dynamic_token, previous_dynamic_token
      from activities
      where upper(activity_code) = ${normalized}
      limit 1
    `) as Array<{
      activity_code: string;
      dynamic_qr_enabled: boolean;
      dynamic_token: string | null;
      previous_dynamic_token: string | null;
    }>;

    if (!rows.length) {
      return NextResponse.json({ valid: false, reason: 'not_found' }, { status: 404 });
    }

    const activity = rows[0];
    if (activity.dynamic_qr_enabled !== true) {
      return NextResponse.json({ valid: true, reason: 'dynamic_disabled' });
    }

    const activityCode = String(activity.activity_code || code).trim().toUpperCase();
    const secret = getDynamicQrSecret();
    const hmacOk = verifyDynamicQrToken(secret, activityCode, dt, Date.now(), scope);
    const legacyOk = !scope && (dt === activity.dynamic_token || dt === activity.previous_dynamic_token);
    const claimOk = claimIn ? verifyDynamicQrClaim(secret, activityCode, dt, claimIn, Date.now(), scope) : false;

    const valid = hmacOk || Boolean(legacyOk) || claimOk;
    if (!valid) {
      return NextResponse.json({ valid: false, reason: 'invalid' });
    }

    const reason = hmacOk ? 'hmac' : legacyOk ? 'legacy' : 'claim';
    if (reason === 'claim') {
      const expSec = Number(claimIn.split('.')[0]);
      return NextResponse.json({
        valid: true,
        reason,
        claim: claimIn,
        claimExpiresAt: Number.isFinite(expSec) ? expSec * 1000 : null,
      });
    }

    const issued = makeDynamicQrClaim(secret, activityCode, dt, Date.now(), undefined, scope);
    return NextResponse.json({
      valid: true,
      reason,
      claim: issued.claim,
      claimExpiresAt: issued.expiresAt,
    });
  } catch (e: any) {
    console.error('[api/dynamic-qr/validate]', e);
    return NextResponse.json({ valid: false, reason: 'error' }, { status: 500 });
  }
}
