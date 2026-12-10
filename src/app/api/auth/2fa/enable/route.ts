import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyUserToken } from '@/lib/apiAuth';
import { getSql, isDbConfigured } from '@/lib/db';
import {
  decryptMfaSecret,
  generateRecoveryCodes,
  hashRecoveryCode,
  verifyOtpHash,
  verifyTotp,
} from '@/lib/mfaCore';
import {
  attachMfaSessionCookie,
  getMfaMasterSecret,
  getUserMfaRow,
  type MfaMethod,
} from '@/lib/mfaServer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/auth/2fa/enable — ยืนยันรหัส OTP/TOTP และเปิดใช้งาน 2FA */
export async function POST(req: NextRequest) {
  try {
    const authUser = await verifyUserToken(req);
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'ระบบฐานข้อมูลยังไม่พร้อมใช้งาน' }, { status: 503 });
    }

    const body = (await req.json().catch(() => ({}))) as {
      channel?: 'totp' | 'email';
      code?: string;
    };
    const channel = body.channel === 'email' ? 'email' : 'totp';
    const code = String(body.code || '').replace(/\s|-/g, '');
    if (!/^\d{6}$/.test(code)) {
      return NextResponse.json({ error: 'กรุณากรอกรหัสยืนยันตัวเลข 6 หลัก' }, { status: 400 });
    }

    const row = await getUserMfaRow(authUser.uid);
    if (!row) {
      return NextResponse.json({ error: 'กรุณาเริ่มขั้นตอนตั้งค่า 2FA ก่อน' }, { status: 400 });
    }

    const sql = getSql();
    const master = getMfaMasterSecret();
    const curMethod: MfaMethod = row.enabled ? row.method : 'none';
    let nextMethod: MfaMethod = curMethod;

    if (channel === 'totp') {
      if (!row.pending_secret_enc) {
        return NextResponse.json(
          { error: 'ไม่พบรหัสตั้งค่า Authenticator กรุณาสร้าง QR ใหม่อีกครั้ง' },
          { status: 400 }
        );
      }
      const secret = decryptMfaSecret(row.pending_secret_enc, master);
      if (!verifyTotp(secret, code)) {
        return NextResponse.json(
          { error: 'รหัส 6 หลักไม่ถูกต้องหรือหมดอายุ กรุณาลองใหม่อีกครั้ง' },
          { status: 400 }
        );
      }
      nextMethod = curMethod === 'email' || curMethod === 'both' ? 'both' : 'totp';
    } else {
      const challenges = (await sql`
        select id, code_hash, attempts, expires_at
        from user_mfa_challenges
        where firebase_uid = ${authUser.uid}
          and channel = 'email_setup'
          and consumed_at is null
        order by created_at desc
        limit 1
      `) as Array<{ id: number; code_hash: string; attempts: number; expires_at: string | Date }>;

      if (!challenges.length) {
        return NextResponse.json({ error: 'กรุณากดส่งรหัส OTP ไปที่อีเมลก่อน' }, { status: 400 });
      }
      const ch = challenges[0];
      if (new Date(ch.expires_at).getTime() <= Date.now()) {
        return NextResponse.json({ error: 'รหัส OTP หมดอายุแล้ว กรุณาขอรหัสใหม่' }, { status: 400 });
      }
      if (Number(ch.attempts || 0) >= 5) {
        return NextResponse.json(
          { error: 'กรอกรหัสผิดเกินจำนวนครั้งที่กำหนด กรุณาขอรหัส OTP ใหม่' },
          { status: 429 }
        );
      }
      if (!verifyOtpHash(authUser.uid, code, ch.code_hash, master)) {
        await sql`
          update user_mfa_challenges set attempts = attempts + 1 where id = ${ch.id}
        `;
        return NextResponse.json({ error: 'รหัส OTP ไม่ถูกต้อง กรุณาลองใหม่' }, { status: 400 });
      }
      await sql`
        update user_mfa_challenges set consumed_at = now() where id = ${ch.id}
      `;
      nextMethod = curMethod === 'totp' || curMethod === 'both' ? 'both' : 'email';
    }

    // สร้างรหัสกู้คืน 8 ชุด (ครั้งแรกที่เปิดใช้งาน หรือเมื่อรหัสเดิมหมดแล้ว)
    let recoveryCodes: string[] | undefined;
    let nextRecoveryHashes = Array.isArray(row.recovery_hashes) ? row.recovery_hashes : [];
    if (nextRecoveryHashes.length === 0) {
      recoveryCodes = generateRecoveryCodes(8);
      nextRecoveryHashes = recoveryCodes.map((c) => hashRecoveryCode(authUser.uid, c, master));
    }

    if (channel === 'totp') {
      await sql`
        update user_mfa
           set enabled = true,
               method = ${nextMethod},
               totp_secret_enc = pending_secret_enc,
               pending_secret_enc = null,
               recovery_hashes = ${nextRecoveryHashes}::text[],
               prompt_dismissed = false,
               prompt_snoozed_until = null,
               enabled_at = coalesce(enabled_at, now()),
               last_verified_at = now(),
               updated_at = now()
         where firebase_uid = ${authUser.uid}
      `;
    } else {
      await sql`
        update user_mfa
           set enabled = true,
               method = ${nextMethod},
               recovery_hashes = ${nextRecoveryHashes}::text[],
               prompt_dismissed = false,
               prompt_snoozed_until = null,
               enabled_at = coalesce(enabled_at, now()),
               last_verified_at = now(),
               updated_at = now()
         where firebase_uid = ${authUser.uid}
      `;
    }

    const authTime = Number(authUser.decodedToken.auth_time || 0);
    const res = NextResponse.json({
      ok: true,
      enabled: true,
      method: nextMethod,
      recoveryCodes,
      recoveryCodesRemaining: nextRecoveryHashes.length,
    });
    attachMfaSessionCookie(res, authUser.uid, authTime);
    return res;
  } catch (err: any) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[POST /api/auth/2fa/enable] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถเปิดใช้งาน 2FA ได้' }, { status: 500 });
  }
}
