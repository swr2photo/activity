import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyUserToken } from '@/lib/apiAuth';
import { getSql, isDbConfigured } from '@/lib/db';
import {
  consumeRecoveryCode,
  decryptMfaSecret,
  verifyOtpHash,
  verifyTotp,
} from '@/lib/mfaCore';
import {
  attachMfaSessionCookie,
  getMfaMasterSecret,
  getUserMfaRow,
  registerTrustedDeviceCookie,
} from '@/lib/mfaServer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/auth/2fa/verify — ตรวจรหัส 2FA (TOTP / Email OTP / Recovery Code) หลังล็อกอิน */
export async function POST(req: NextRequest) {
  try {
    const authUser = await verifyUserToken(req);
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'ระบบฐานข้อมูลยังไม่พร้อมใช้งาน' }, { status: 503 });
    }

    const body = (await req.json().catch(() => ({}))) as {
      mode?: 'totp' | 'email' | 'recovery';
      code?: string;
      rememberDevice?: boolean;
    };
    const mode =
      body.mode === 'email' ? 'email' : body.mode === 'recovery' ? 'recovery' : 'totp';
    const rawCode = String(body.code || '').trim();
    if (!rawCode) {
      return NextResponse.json({ error: 'กรุณากรอกรหัสยืนยัน' }, { status: 400 });
    }

    const row = await getUserMfaRow(authUser.uid);
    if (!row?.enabled || row.method === 'none') {
      return NextResponse.json({ ok: true, verified: true });
    }

    const sql = getSql();
    const master = getMfaMasterSecret();
    let remainingRecoveryHashes = row.recovery_hashes;

    if (mode === 'totp') {
      if ((row.method !== 'totp' && row.method !== 'both') || !row.totp_secret_enc) {
        return NextResponse.json(
          { error: 'บัญชีนี้ไม่ได้ผูกแอป Authenticator ไว้' },
          { status: 400 }
        );
      }
      const secret = decryptMfaSecret(row.totp_secret_enc, master);
      if (!verifyTotp(secret, rawCode)) {
        return NextResponse.json(
          { error: 'รหัสจากแอป Authenticator ไม่ถูกต้องหรือหมดอายุ' },
          { status: 400 }
        );
      }
    } else if (mode === 'email') {
      if (row.method !== 'email' && row.method !== 'both') {
        return NextResponse.json(
          { error: 'บัญชีนี้ไม่ได้เปิดใช้งานการรับ OTP ทางอีเมล' },
          { status: 400 }
        );
      }
      const challenges = (await sql`
        select id, code_hash, attempts, expires_at
        from user_mfa_challenges
        where firebase_uid = ${authUser.uid}
          and channel = 'email_login'
          and consumed_at is null
        order by created_at desc
        limit 1
      `) as Array<{ id: number; code_hash: string; attempts: number; expires_at: string | Date }>;

      if (!challenges.length) {
        return NextResponse.json({ error: 'กรุณากดส่งรหัส OTP ไปยังอีเมลก่อน' }, { status: 400 });
      }
      const ch = challenges[0];
      if (new Date(ch.expires_at).getTime() <= Date.now()) {
        return NextResponse.json({ error: 'รหัส OTP หมดอายุแล้ว กรุณาขอรหัสใหม่' }, { status: 400 });
      }
      if (Number(ch.attempts || 0) >= 5) {
        return NextResponse.json(
          { error: 'กรอกรหัสผิดเกินกำหนด กรุณาขอรหัส OTP ใหม่' },
          { status: 429 }
        );
      }
      if (!verifyOtpHash(authUser.uid, rawCode, ch.code_hash, master)) {
        await sql`update user_mfa_challenges set attempts = attempts + 1 where id = ${ch.id}`;
        return NextResponse.json({ error: 'รหัส OTP ทางอีเมลไม่ถูกต้อง' }, { status: 400 });
      }
      await sql`update user_mfa_challenges set consumed_at = now() where id = ${ch.id}`;
    } else {
      const resRec = consumeRecoveryCode(
        authUser.uid,
        rawCode,
        Array.isArray(row.recovery_hashes) ? row.recovery_hashes : [],
        master
      );
      if (!resRec.matched) {
        return NextResponse.json({ error: 'รหัสกู้คืน (Recovery Code) ไม่ถูกต้องหรือถูกใช้ไปแล้ว' }, { status: 400 });
      }
      remainingRecoveryHashes = resRec.remainingHashes;
    }

    await sql`
      update user_mfa
         set recovery_hashes = ${remainingRecoveryHashes}::text[],
             last_verified_at = now(),
             updated_at = now()
       where firebase_uid = ${authUser.uid}
    `;

    const authTime = Number(authUser.decodedToken.auth_time || 0);
    const res = NextResponse.json({
      ok: true,
      verified: true,
      recoveryCodesRemaining: remainingRecoveryHashes.length,
    });
    attachMfaSessionCookie(res, authUser.uid, authTime);
    if (body.rememberDevice) {
      await registerTrustedDeviceCookie(res, authUser.uid, req.headers.get('user-agent') || '');
    }
    return res;
  } catch (err: any) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[POST /api/auth/2fa/verify] error:', err);
    return NextResponse.json({ error: 'ยืนยันตัวตนสองชั้นไม่สำเร็จ' }, { status: 500 });
  }
}
