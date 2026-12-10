import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyUserToken } from '@/lib/apiAuth';
import { isDbConfigured } from '@/lib/db';
import { computeShouldPrompt2FA } from '@/lib/mfaCore';
import {
  attachMfaSessionCookie,
  getUserMfaRow,
  isEmailOtpConfigured,
  isMfaRequestVerified,
} from '@/lib/mfaServer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const authUser = await verifyUserToken(req);
    const email = authUser.email || String(authUser.decodedToken.email || '').trim().toLowerCase();
    const authTime = Number(authUser.decodedToken.auth_time || 0);
    const emailAvailable = isEmailOtpConfigured() && Boolean(email);

    if (!isDbConfigured()) {
      return NextResponse.json({
        enabled: false,
        method: 'none',
        verified: true,
        shouldPromptSetup: false,
        email,
        recoveryCodesRemaining: 0,
        emailAvailable,
        promptDismissed: false,
        promptSnoozedUntil: null,
        enabledAt: null,
      });
    }

    const row = await getUserMfaRow(authUser.uid);
    const enabled = Boolean(row?.enabled && row?.method && row.method !== 'none');
    const method = enabled ? row!.method : 'none';
    const verified = enabled ? await isMfaRequestVerified(req, authUser.uid, authTime) : true;
    const shouldPromptSetup = computeShouldPrompt2FA({
      enabled,
      promptDismissed: Boolean(row?.prompt_dismissed),
      promptSnoozedUntil: row?.prompt_snoozed_until ?? null,
    });

    const res = NextResponse.json(
      {
        enabled,
        method,
        verified,
        shouldPromptSetup,
        email,
        recoveryCodesRemaining: Array.isArray(row?.recovery_hashes) ? row!.recovery_hashes.length : 0,
        emailAvailable,
        promptDismissed: Boolean(row?.prompt_dismissed),
        promptSnoozedUntil: row?.prompt_snoozed_until
          ? new Date(row.prompt_snoozed_until).toISOString()
          : null,
        enabledAt: row?.enabled_at ? new Date(row.enabled_at).toISOString() : null,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );

    if (enabled && verified) {
      attachMfaSessionCookie(res, authUser.uid, authTime);
    }

    return res;
  } catch (err: any) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[GET /api/auth/2fa/status] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถตรวจสอบสถานะ 2FA ได้' }, { status: 500 });
  }
}
