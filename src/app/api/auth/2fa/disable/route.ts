import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyUserToken } from '@/lib/apiAuth';
import { getSql, isDbConfigured } from '@/lib/db';
import {
  consumeRecoveryCode,
  decryptMfaSecret,
  verifyTotp,
} from '@/lib/mfaCore';
import {
  clearMfaCookies,
  getMfaMasterSecret,
  getUserMfaRow,
  isMfaRequestVerified,
  type MfaMethod,
} from '@/lib/mfaServer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/2fa/disable
 * ปิดการใช้งาน 2FA (ทั้งหมด หรือเฉพาะ totp / email หากเปิดไว้ทั้งสองวิธี)
 * ต้องเป็นเซสชันที่ยืนยัน 2FA แล้ว หรือยืนยันด้วยรหัส TOTP / Recovery Code
 */
export async function POST(req: NextRequest) {
  try {
    const authUser = await verifyUserToken(req);
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'ระบบฐานข้อมูลยังไม่พร้อมใช้งาน' }, { status: 503 });
    }

    const row = await getUserMfaRow(authUser.uid);
    if (!row?.enabled || row.method === 'none') {
      const res = NextResponse.json({ ok: true, enabled: false, method: 'none' });
      clearMfaCookies(res);
      return res;
    }

    const body = (await req.json().catch(() => ({}))) as {
      scope?: 'all' | 'totp' | 'email';
      code?: string;
    };
    const scope = body.scope === 'totp' ? 'totp' : body.scope === 'email' ? 'email' : 'all';
    const authTime = Number(authUser.decodedToken.auth_time || 0);
    const alreadyVerified = await isMfaRequestVerified(req, authUser.uid, authTime);

    if (!alreadyVerified) {
      const rawCode = String(body.code || '').trim();
      const master = getMfaMasterSecret();
      let passed = false;
      if (rawCode && row.totp_secret_enc) {
        try {
          passed = verifyTotp(decryptMfaSecret(row.totp_secret_enc, master), rawCode);
        } catch {
          passed = false;
        }
      }
      if (!passed && rawCode) {
        const rec = consumeRecoveryCode(authUser.uid, rawCode, row.recovery_hashes || [], master);
        passed = rec.matched;
      }
      if (!passed) {
        return NextResponse.json(
          { error: 'กรุณายืนยันตัวตนสองชั้นก่อนปิดการใช้งาน' },
          { status: 403 }
        );
      }
    }

    const sql = getSql();
    let nextMethod: MfaMethod = 'none';
    if (scope === 'totp' && row.method === 'both') nextMethod = 'email';
    else if (scope === 'email' && row.method === 'both') nextMethod = 'totp';
    else nextMethod = 'none';

    if (nextMethod === 'none') {
      await sql`
        update user_mfa
           set enabled = false,
               method = 'none',
               totp_secret_enc = null,
               pending_secret_enc = null,
               recovery_hashes = '{}'::text[],
               prompt_dismissed = true,
               prompt_snoozed_until = null,
               updated_at = now()
         where firebase_uid = ${authUser.uid}
      `;
      await sql`delete from user_mfa_trusted_devices where firebase_uid = ${authUser.uid}`;
      const res = NextResponse.json({ ok: true, enabled: false, method: 'none' });
      clearMfaCookies(res);
      return res;
    }

    if (scope === 'totp') {
      await sql`
        update user_mfa
           set method = ${nextMethod},
               totp_secret_enc = null,
               pending_secret_enc = null,
               updated_at = now()
         where firebase_uid = ${authUser.uid}
      `;
    } else {
      await sql`
        update user_mfa
           set method = ${nextMethod},
               updated_at = now()
         where firebase_uid = ${authUser.uid}
      `;
    }

    return NextResponse.json({ ok: true, enabled: true, method: nextMethod });
  } catch (err: any) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[POST /api/auth/2fa/disable] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถปิดการใช้งาน 2FA ได้' }, { status: 500 });
  }
}
