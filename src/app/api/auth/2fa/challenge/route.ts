import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyUserToken } from '@/lib/apiAuth';
import { getSql, isDbConfigured } from '@/lib/db';
import { generateEmailOtp, hashOtpCode } from '@/lib/mfaCore';
import {
  getMfaMasterSecret,
  getUserMfaRow,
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

/** POST /api/auth/2fa/challenge — ส่งรหัส OTP 6 หลักทางอีเมลสำหรับการยืนยันตัวตนตอนเข้าสู่ระบบ */
export async function POST(req: NextRequest) {
  try {
    const authUser = await verifyUserToken(req);
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'ระบบฐานข้อมูลยังไม่พร้อมใช้งาน' }, { status: 503 });
    }

    const row = await getUserMfaRow(authUser.uid);
    if (!row?.enabled || (row.method !== 'email' && row.method !== 'both')) {
      return NextResponse.json(
        { error: 'บัญชีนี้ไม่ได้เปิดใช้งานการรับรหัส OTP ทางอีเมล' },
        { status: 400 }
      );
    }

    const email =
      authUser.email ||
      row.email ||
      String(authUser.decodedToken.email || '').trim().toLowerCase();
    if (!email || !isEmailOtpConfigured()) {
      return NextResponse.json(
        { error: 'ไม่สามารถส่งรหัส OTP ทางอีเมลได้ในขณะนี้' },
        { status: 503 }
      );
    }

    const sql = getSql();
    const recent = (await sql`
      select extract(epoch from (now() - created_at))::int as age_sec
      from user_mfa_challenges
      where firebase_uid = ${authUser.uid}
        and channel = 'email_login'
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
      values (${authUser.uid}, 'email_login', ${codeHash}, ${expiresAt}::timestamptz)
    `;

    await sendMfaOtpEmail({ to: email, code, purpose: 'login' });

    return NextResponse.json({
      ok: true,
      maskedEmail: maskEmail(email),
      expiresInSeconds: 600,
    });
  } catch (err: any) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[POST /api/auth/2fa/challenge] error:', err);
    return NextResponse.json({ error: 'ส่งรหัส OTP ไม่สำเร็จ กรุณาลองใหม่' }, { status: 500 });
  }
}
