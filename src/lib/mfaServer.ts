import 'server-only';
import crypto from 'node:crypto';
import type { NextRequest, NextResponse } from 'next/server';
import { getSql, isDbConfigured } from '@/lib/db';
import { getWorkspaceSenderIssue, sendMail } from '@/lib/email';
import {
  generateTrustedDeviceToken,
  hashTrustedDeviceToken,
  signMfaSessionToken,
  verifyMfaSessionToken,
} from '@/lib/mfaCore';

export const MFA_SESSION_COOKIE = 'scc_mfa_verified';
export const MFA_DEVICE_COOKIE = 'scc_mfa_device';
export const MFA_SESSION_TTL_SEC = 12 * 60 * 60; // 12 ชั่วโมง
export const MFA_TRUSTED_DEVICE_DAYS = 30;
export const MFA_SNOOZE_DAYS = 7;

export type MfaMethod = 'none' | 'totp' | 'email' | 'both';

export interface UserMfaRow {
  firebase_uid: string;
  email: string;
  enabled: boolean;
  method: MfaMethod;
  totp_secret_enc: string | null;
  pending_secret_enc: string | null;
  recovery_hashes: string[];
  prompt_snoozed_until: string | Date | null;
  prompt_dismissed: boolean;
  enabled_at: string | Date | null;
  last_verified_at: string | Date | null;
  updated_at: string | Date;
}

export function getMfaMasterSecret(): string {
  const s =
    process.env.MFA_SECRET_KEY ||
    process.env.DYNAMIC_QR_SECRET ||
    process.env.DATABASE_URL ||
    '';
  if (!s) {
    return 'dev-local-mfa-fallback-key-change-in-prod';
  }
  return s;
}

export function isEmailOtpConfigured(): boolean {
  const hasSender = getWorkspaceSenderIssue() === null;
  const hasSa = Boolean(
    process.env.GOOGLE_WORKSPACE_SA_JSON?.trim() ||
      process.env.FIREBASE_SERVICE_ACCOUNT_KEY_JSON?.trim()
  );
  return hasSender && hasSa;
}

export async function getUserMfaRow(uid: string): Promise<UserMfaRow | null> {
  if (!isDbConfigured()) return null;
  const sql = getSql();
  const rows = (await sql`
    select * from user_mfa where firebase_uid = ${uid} limit 1
  `) as UserMfaRow[];
  return rows[0] ?? null;
}

export async function ensureUserMfaRow(uid: string, email: string): Promise<UserMfaRow> {
  const sql = getSql();
  const rows = (await sql`
    insert into user_mfa (firebase_uid, email, updated_at)
    values (${uid}, ${email}, now())
    on conflict (firebase_uid) do update set
      email = case when excluded.email <> '' then excluded.email else user_mfa.email end
    returning *
  `) as UserMfaRow[];
  return rows[0];
}

export async function isMfaRequestVerified(
  req: NextRequest,
  uid: string,
  authTime: number
): Promise<boolean> {
  const master = getMfaMasterSecret();
  const sessionCookie = req.cookies.get(MFA_SESSION_COOKIE)?.value;
  if (verifyMfaSessionToken(sessionCookie, { uid, authTime }, master)) {
    return true;
  }

  const deviceCookie = req.cookies.get(MFA_DEVICE_COOKIE)?.value;
  if (deviceCookie && isDbConfigured()) {
    const tokenHash = hashTrustedDeviceToken(deviceCookie, master);
    const sql = getSql();
    const rows = (await sql`
      select id from user_mfa_trusted_devices
      where firebase_uid = ${uid}
        and token_hash = ${tokenHash}
        and expires_at > now()
      limit 1
    `) as Array<{ id: string }>;
    if (rows.length > 0) return true;
  }
  return false;
}

export function attachMfaSessionCookie(
  res: NextResponse,
  uid: string,
  authTime: number
): void {
  const token = signMfaSessionToken(
    { uid, authTime, ttlSec: MFA_SESSION_TTL_SEC },
    getMfaMasterSecret()
  );
  res.cookies.set(MFA_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: MFA_SESSION_TTL_SEC,
  });
}

export async function registerTrustedDeviceCookie(
  res: NextResponse,
  uid: string,
  userAgent: string
): Promise<void> {
  const rawToken = generateTrustedDeviceToken();
  const tokenHash = hashTrustedDeviceToken(rawToken, getMfaMasterSecret());
  const id = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + MFA_TRUSTED_DEVICE_DAYS * 24 * 60 * 60 * 1000);
  const label = String(userAgent || 'Browser').slice(0, 120);

  const sql = getSql();
  await sql`
    insert into user_mfa_trusted_devices (id, firebase_uid, token_hash, label, expires_at)
    values (${id}, ${uid}, ${tokenHash}, ${label}, ${expiresAt.toISOString()})
  `;
  // ล้างรายการที่หมดอายุแล้ว
  await sql`
    delete from user_mfa_trusted_devices where firebase_uid = ${uid} and expires_at <= now()
  `;

  res.cookies.set(MFA_DEVICE_COOKIE, rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: MFA_TRUSTED_DEVICE_DAYS * 24 * 60 * 60,
  });
}

export function clearMfaCookies(res: NextResponse): void {
  res.cookies.set(MFA_SESSION_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 });
  res.cookies.set(MFA_DEVICE_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 });
}

export async function sendMfaOtpEmail(params: {
  to: string;
  code: string;
  purpose: 'setup' | 'login';
}) {
  const title =
    params.purpose === 'setup'
      ? 'รหัสยืนยันเปิดใช้งาน 2FA — PSU SCC Event'
      : 'รหัสยืนยันเข้าสู่ระบบ 2FA — PSU SCC Event';
  const subtitle =
    params.purpose === 'setup'
      ? 'คุณกำลังเปิดใช้งานการยืนยันตัวตนสองชั้น (2FA) ทางอีเมลสำหรับบัญชี PSU SCC Event'
      : 'กรอกรหัส 6 หลักด้านล่างเพื่อยืนยันตัวตนในการเข้าสู่ระบบ PSU SCC Event';

  const html = `
    <div style="font-family:'IBM Plex Sans Thai',-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;max-width:520px;margin:0 auto;padding:24px;background:#f8fafc;border-radius:16px;">
      <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;padding:28px;">
        <div style="font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#0b63ce;margin-bottom:8px;">
          PSU SCIENCE COMPUTER CLUB · 2FA
        </div>
        <h2 style="margin:0 0 8px;font-size:20px;color:#0f172a;">${title}</h2>
        <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#475569;">${subtitle}</p>
        <div style="text-align:center;background:#eff6ff;border:1px dashed #93c5fd;border-radius:12px;padding:18px;margin-bottom:20px;">
          <div style="font-size:34px;font-weight:800;letter-spacing:0.28em;color:#0b63ce;font-family:monospace;">
            ${params.code}
          </div>
          <div style="font-size:12px;color:#64748b;margin-top:6px;">รหัสนี้มีอายุ 10 นาที และใช้ได้เพียงครั้งเดียว</div>
        </div>
        <p style="margin:0;font-size:12px;color:#64748b;line-height:1.6;">
          หากคุณไม่ได้เป็นผู้ดำเนินการ กรุณาเพิกเฉยอีเมลฉบับนี้และตรวจสอบความปลอดภัยของบัญชีของคุณ
        </p>
      </div>
    </div>
  `;

  await sendMail({
    to: params.to,
    subject: `[${params.code}] ${title}`,
    html,
  });
}
