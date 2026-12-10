import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyUserToken } from '@/lib/apiAuth';
import { getSql, isDbConfigured } from '@/lib/db';
import { generateEmailOtp, hashOtpCode } from '@/lib/mfaCore';
import {
  ensureUserMfaRow,
  getMfaMasterSecret,
  isEmailOtpConfigured,
  sendMfaOtpEmail,
} from '@/lib/mfaServer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return email;
  const shown = local.length <= 3 ? local[0] : local.slice(0, 3);
  return `${shown}${'*'.repeat(Math.max(2, Math.min(6, local.length - shown.length)))}@${domain}`;
}

/** POST /api/auth/2fa/setup/email — ส่งรหัส OTP 6 หลักทางอีเมลเพื่อยืนยันการเปิดใช้งาน 2FA */
export async function POST(req: NextRequest) {
  try {
    const authUser = await verifyUserToken(req);
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'ระบบฐานข้อมูลยังไม่พร้อมใช้งาน' }, { status: 503 });
    }

    const email = authUser.email || String(authUser.decodedToken.email || '').trim().toLowerCase();
    if (!email) {
      return NextResponse.json({ error: 'ไม่พบอีเมลที่ผูกกับบัญชีนี้' }, { status: 400 });
    }
    if (!isEmailOtpConfigured()) {
      return NextResponse.json(
        { error: 'ระบบส่งอีเมลยังไม่ถูกตั้งค่า กรุณาเลือกใช้แอป Authenticator แทน' },
        { status: 503 }
      );
    }

    await ensureUserMfaRow(authUser.uid, email);
    const sql = getSql();

    // จำกัดความถี่ 45 วินาทีต่อครั้ง
    const recent = (await sql`
      select extract(epoch from (now() - created_at))::int as age_sec
      from user_mfa_challenges
      where firebase_uid = ${authUser.uid}
        and channel = 'email_setup'
        and created_at > now() - interval '45 seconds'
      order by created_at desc
      limit 1
    `) as Array<{ age_sec: number }>;

    if (recent.length > 0) {
      const waitSec = Math.max(1, 45 - Number(recent[0].age_sec || 0));
      return NextResponse.json(
        { error: `กรุณารออีก ${waitSec} วินาทีก่อนขอรหัสใหม่`, retryAfterSeconds: waitSec },
        { status: 429 }
      );
    }

    const code = generateEmailOtp();
    const codeHash = hashOtpCode(authUser.uid, code, getMfaMasterSecret());
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    await sql`
      insert into user_mfa_challenges (firebase_uid, channel, code_hash, expires_at)
      values (${authUser.uid}, 'email_setup', ${codeHash}, ${expiresAt}::timestamptz)
    `;

    await sendMfaOtpEmail({ to: email, code, purpose: 'setup' });

    return NextResponse.json({
      ok: true,
      maskedEmail: maskEmail(email),
      expiresInSeconds: 600,
    });
  } catch (err: any) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[POST /api/auth/2fa/setup/email] error:', err);
    return NextResponse.json(
      { error: 'ส่งรหัส OTP ทางอีเมลไม่สำเร็จ กรุณาลองใหม่หรือใช้แอป Authenticator' },
      { status: 500 }
    );
  }
}
