import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, invalidateAdminCache, verifyAdminToken, verifyUserToken } from '@/lib/apiAuth';
import {
  getAdminUserFast,
  updateAdminUserServer,
  type AdminUserPatchInput,
} from '@/lib/adminStoreServer';
import {
  getAdminAuth,
  isFirebaseAdminConfigured,
} from '@/lib/firebaseAdmin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/me — คืนโปรไฟล์แอดมินของบัญชีที่ล็อกอินอยู่ (อ่านจาก Postgres < 1 ms แทนการรอ Firestore)
 */
export async function GET(req: NextRequest) {
  try {
    const user = await verifyUserToken(req);

    const admin = await getAdminUserFast(user.uid, { idToken: user.rawToken });

    if (!admin) {
      return NextResponse.json({ ok: false, code: 'NOT_ADMIN', error: 'NOT_ADMIN' }, { status: 403 });
    }
    if (!admin.isActive) {
      invalidateAdminCache(user.uid);
      if (isFirebaseAdminConfigured() && user.decodedToken.isActive === true) {
        try {
          void getAdminAuth()
            .setCustomUserClaims(user.uid, { role: null, department: null, isActive: false })
            .catch(() => {});
        } catch {
          /* ignore Admin SDK init failure */
        }
      }
      return NextResponse.json(
        { ok: false, code: 'ADMIN_DISABLED', error: 'ADMIN_DISABLED' },
        { status: 403 }
      );
    }

    if (
      isFirebaseAdminConfigured() &&
      (user.decodedToken.role !== admin.role ||
        user.decodedToken.department !== admin.department ||
        user.decodedToken.isActive !== true)
    ) {
      try {
        void getAdminAuth()
          .setCustomUserClaims(user.uid, {
            role: admin.role,
            department: admin.department,
            isActive: true,
          })
          .catch(() => {});
      } catch {
        /* ignore Admin SDK init failure */
      }
    }

    return NextResponse.json({ ok: true, admin });
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
    }
    console.error('[api/admin/me GET]', err);
    return NextResponse.json({ ok: false, error: 'โหลดข้อมูลผู้ดูแลไม่สำเร็จ' }, { status: 500 });
  }
}

/**
 * PATCH /api/admin/me — อัปเดตโปรไฟล์ส่วนตัวหรือบันทึกเวลาเข้าสู่ระบบล่าสุด (ไม่แตะสิทธิ์/บทบาท)
 */
export async function PATCH(req: NextRequest) {
  try {
    const caller = await verifyAdminToken(req);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    const patch: AdminUserPatchInput = {};
    let hasProfileChange = false;

    if (typeof body.displayName === 'string') {
      patch.displayName = body.displayName.trim().slice(0, 160);
      hasProfileChange = true;
    }
    if (typeof body.firstName === 'string') {
      patch.firstName = body.firstName.trim().slice(0, 120);
      hasProfileChange = true;
    }
    if (typeof body.lastName === 'string') {
      patch.lastName = body.lastName.trim().slice(0, 120);
      hasProfileChange = true;
    }
    if ('profileImage' in body) {
      patch.profileImage =
        typeof body.profileImage === 'string' && body.profileImage.trim()
          ? body.profileImage.trim()
          : null;
      hasProfileChange = true;
    }
    if ('profileImagePosX' in body) {
      patch.profileImagePosX =
        typeof body.profileImagePosX === 'number' ? body.profileImagePosX : null;
      hasProfileChange = true;
    }
    if ('profileImagePosY' in body) {
      patch.profileImagePosY =
        typeof body.profileImagePosY === 'number' ? body.profileImagePosY : null;
      hasProfileChange = true;
    }
    if (body.touchLastLogin === true) {
      patch.lastLoginAt = new Date().toISOString();
      if (caller.email) patch.email = caller.email;
    }

    const updated = await updateAdminUserServer(caller.uid, patch, {
      broadcast: hasProfileChange,
      mirrorFirestore: hasProfileChange,
    });
    if (!updated) {
      return NextResponse.json({ ok: false, error: 'ไม่พบบัญชีผู้ดูแล' }, { status: 404 });
    }
    if (hasProfileChange) {
      invalidateAdminCache(caller.uid);
    }
    return NextResponse.json({ ok: true, admin: updated });
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
    }
    console.error('[api/admin/me PATCH]', err);
    return NextResponse.json({ ok: false, error: 'บันทึกโปรไฟล์ไม่สำเร็จ' }, { status: 500 });
  }
}
