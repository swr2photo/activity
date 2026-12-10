import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyUserToken } from '@/lib/apiAuth';
import { getSql, isDbConfigured } from '@/lib/db';
import { ensureUserMfaRow, MFA_SNOOZE_DAYS } from '@/lib/mfaServer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/2fa/prompt-preference
 * action:
 *  - 'later'   → ข้ามไปก่อน (เตือนอีกทีใน 7 วัน)
 *  - 'dismiss' → ไม่ต้องถามอัตโนมัติอีก (ผู้ใช้ยังเปิดเองในโปรไฟล์ได้ตลอดเวลา)
 *  - 'reset'   → รีเซ็ตการเตือน
 */
export async function POST(req: NextRequest) {
  try {
    const authUser = await verifyUserToken(req);
    if (!isDbConfigured()) {
      return NextResponse.json({ ok: true });
    }

    const body = (await req.json().catch(() => ({}))) as { action?: string };
    const action = String(body.action || 'later');
    const email = authUser.email || String(authUser.decodedToken.email || '').trim().toLowerCase();

    await ensureUserMfaRow(authUser.uid, email);
    const sql = getSql();

    if (action === 'dismiss') {
      await sql`
        update user_mfa
           set prompt_dismissed = true,
               prompt_snoozed_until = null,
               updated_at = now()
         where firebase_uid = ${authUser.uid}
      `;
      return NextResponse.json({ ok: true, action: 'dismiss' });
    }

    if (action === 'reset') {
      await sql`
        update user_mfa
           set prompt_dismissed = false,
               prompt_snoozed_until = null,
               updated_at = now()
         where firebase_uid = ${authUser.uid}
      `;
      return NextResponse.json({ ok: true, action: 'reset' });
    }

    const snoozeUntil = new Date(Date.now() + MFA_SNOOZE_DAYS * 24 * 60 * 60 * 1000).toISOString();
    await sql`
      update user_mfa
         set prompt_snoozed_until = ${snoozeUntil}::timestamptz,
             prompt_dismissed = false,
             updated_at = now()
       where firebase_uid = ${authUser.uid}
    `;
    return NextResponse.json({ ok: true, action: 'later', snoozedUntil: snoozeUntil });
  } catch (err: any) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[POST /api/auth/2fa/prompt-preference] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถบันทึกการตั้งค่าการแจ้งเตือน 2FA ได้' }, { status: 500 });
  }
}
