import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebaseAdmin';
import {
  getDynamicQrSecret,
  makeDynamicQrClaim,
  verifyDynamicQrClaim,
  verifyDynamicQrToken,
} from '@/lib/dynamicQrToken';

export const runtime = 'nodejs';

type ActivityQrDoc = {
  activityCode?: string;
  dynamicQREnabled?: boolean;
  dynamicToken?: string;
  previousDynamicToken?: string;
};

async function resolveActivity(code: string): Promise<ActivityQrDoc | null> {
  const db = getAdminDb();
  const normalized = code.trim().toUpperCase();

  let snap = await db
    .collection('activityQRCodes')
    .where('activityCode', '==', normalized)
    .limit(1)
    .get();

  if (snap.empty) {
    snap = await db
      .collection('activityQRCodes')
      .where('activityCode', '==', code.trim())
      .limit(1)
      .get();
  }

  if (snap.empty) return null;
  return snap.docs[0].data() as ActivityQrDoc;
}

export async function GET(req: NextRequest) {
  try {
    const code = (req.nextUrl.searchParams.get('code') || '').trim();
    const dt = (req.nextUrl.searchParams.get('dt') || '').trim();
    const claimIn = (req.nextUrl.searchParams.get('claim') || '').trim();

    if (!code || !dt) {
      return NextResponse.json({ valid: false, reason: 'missing_params' }, { status: 400 });
    }

    const activity = await resolveActivity(code);
    if (!activity) {
      return NextResponse.json({ valid: false, reason: 'not_found' }, { status: 404 });
    }

    if (activity.dynamicQREnabled !== true) {
      return NextResponse.json({ valid: true, reason: 'dynamic_disabled' });
    }

    const activityCode = String(activity.activityCode || code).trim().toUpperCase();
    const secret = getDynamicQrSecret();
    const hmacOk = verifyDynamicQrToken(secret, activityCode, dt);

    // รองรับ QR เก่าที่ยังใช้ dynamicToken จาก Firestore (ช่วงเปลี่ยนผ่าน)
    const legacyOk =
      dt === activity.dynamicToken || dt === activity.previousDynamicToken;

    // สิทธิ์หลังสแกนสำเร็จแล้ว — ข้ามช่วง login / เน็ตช้าโดยไม่ต้องสแกนใหม่
    const claimOk = claimIn
      ? verifyDynamicQrClaim(secret, activityCode, dt, claimIn)
      : false;

    const valid = hmacOk || Boolean(legacyOk) || claimOk;
    if (!valid) {
      return NextResponse.json({
        valid: false,
        reason: 'invalid',
      });
    }

    const reason = hmacOk ? 'hmac' : legacyOk ? 'legacy' : 'claim';

    // ออกสิทธิ์ใหม่เฉพาะตอนสแกน QR ที่ยังไม่หมดอายุจริง ๆ
    // ถ้าผ่านด้วยสิทธิ์เดิม (claim) ให้คืนอันเดิม ไม่ต่ออายุ — เดิมต่ออายุได้เรื่อย ๆ
    // ทำให้ถ่ายรูป QR ครั้งเดียวแล้วเช็กอินจากที่ไหนก็ได้ไม่มีวันหมดอายุ
    if (reason === 'claim') {
      const expSec = Number(claimIn.split('.')[0]);
      return NextResponse.json({
        valid: true,
        reason,
        claim: claimIn,
        claimExpiresAt: Number.isFinite(expSec) ? expSec * 1000 : null,
      });
    }

    const issued = makeDynamicQrClaim(secret, activityCode, dt);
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
