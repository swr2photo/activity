import { NextRequest, NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { ApiAuthError, verifyUserToken } from '@/lib/apiAuth';
import { getSql, isDbConfigured } from '@/lib/db';
import {
  buildOtpAuthUri,
  encryptMfaSecret,
  generateBase32Secret,
} from '@/lib/mfaCore';
import { ensureUserMfaRow, getMfaMasterSecret } from '@/lib/mfaServer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST /api/auth/2fa/setup/totp — สร้าง Secret & QR Code สำหรับแอป Authenticator */
export async function POST(req: NextRequest) {
  try {
    const authUser = await verifyUserToken(req);
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'ระบบฐานข้อมูลยังไม่พร้อมใช้งาน' }, { status: 503 });
    }

    const email =
      authUser.email || String(authUser.decodedToken.email || authUser.uid).trim().toLowerCase();
    await ensureUserMfaRow(authUser.uid, email);

    const secret = generateBase32Secret(20);
    const enc = encryptMfaSecret(secret, getMfaMasterSecret());
    const otpauthUri = buildOtpAuthUri({
      issuer: 'PSU SCC Event',
      accountName: email,
      secret,
    });
    const qrDataUrl = await QRCode.toDataURL(otpauthUri, {
      width: 280,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    });

    const sql = getSql();
    await sql`
      update user_mfa
         set pending_secret_enc = ${enc},
             updated_at = now()
       where firebase_uid = ${authUser.uid}
    `;

    return NextResponse.json(
      {
        secret,
        otpauthUri,
        qrDataUrl,
        accountName: email,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[POST /api/auth/2fa/setup/totp] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถสร้าง QR สำหรับ Authenticator ได้' }, { status: 500 });
  }
}
