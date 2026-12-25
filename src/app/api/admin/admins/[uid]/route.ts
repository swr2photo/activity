import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, invalidateAdminCache, verifyAdminToken } from '@/lib/apiAuth';
import {
  deleteAdminUserServer,
  getAdminUserFast,
  updateAdminUserServer,
  type AdminUserPatchInput,
} from '@/lib/adminStoreServer';
import { normalizeAdminPermissions, normalizeAdminRole } from '@/lib/adminStoreCore';
import { can, normalizeDepartment } from '@/types/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PRIVILEGED_KEYS = new Set([
  'role',
  'permissions',
  'department',
  'isActive',
  'uid',
  'email',
  'createdBy',
  'createdAt',
]);

type RouteCtx = { params: Promise<{ uid: string }> };

/** GET /api/admin/admins/[uid] — ตรวจสอบว่าผู้ใช้เป็นแอดมินอยู่แล้วหรือไม่ */
export async function GET(req: NextRequest, ctx: RouteCtx) {
  try {
    const caller = await verifyAdminToken(req);
    const { uid } = await ctx.params;
    const cleanUid = decodeURIComponent(uid || '').trim();
    if (!cleanUid) {
      return NextResponse.json({ ok: false, error: 'Invalid uid' }, { status: 400 });
    }

    const admin = await getAdminUserFast(cleanUid);
    if (!admin) {
      return NextResponse.json({ ok: true, exists: false, admin: null });
    }

    const isSuper = caller.role === 'super_admin' || normalizeDepartment(caller.department) === 'all';
    const sameDept = normalizeDepartment(admin.department) === normalizeDepartment(caller.department);
    const canSeeProfile = isSuper || caller.uid === cleanUid || sameDept;

    return NextResponse.json({
      ok: true,
      exists: true,
      admin: canSeeProfile ? admin : null,
    });
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
    }
    console.error('[api/admin/admins/[uid] GET]', err);
    return NextResponse.json({ ok: false, error: 'ตรวจสอบข้อมูลผู้ดูแลไม่สำเร็จ' }, { status: 500 });
  }
}

/** PATCH /api/admin/admins/[uid] — แก้ไขโปรไฟล์ตัวเอง หรือแก้ไขสิทธิ์แอดมิน (ตามกฎเดียวกับ firestore.rules) */
export async function PATCH(req: NextRequest, ctx: RouteCtx) {
  try {
    const caller = await verifyAdminToken(req);
    const { uid } = await ctx.params;
    const targetUid = decodeURIComponent(uid || '').trim();
    if (!targetUid) {
      return NextResponse.json({ ok: false, error: 'Invalid uid' }, { status: 400 });
    }

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 });
    }

    const target = await getAdminUserFast(targetUid);
    if (!target) {
      return NextResponse.json({ ok: false, error: 'ไม่พบบัญชีผู้ดูแล' }, { status: 404 });
    }

    const touchedPrivileged = Object.keys(body).some(
      (k) => PRIVILEGED_KEYS.has(k) && body[k] !== undefined
    );
    const isSelf = caller.uid === targetUid;
    const isSuper = caller.role === 'super_admin';

    if (!isSelf || touchedPrivileged) {
      if (!can(caller, 'manage_admins')) {
        return NextResponse.json({ ok: false, error: 'ไม่มีสิทธิ์จัดการผู้ดูแล' }, { status: 403 });
      }
      if (!isSuper) {
        if (isSelf) {
          return NextResponse.json(
            { ok: false, error: 'ไม่สามารถแก้ไขสิทธิ์ของตัวเองได้' },
            { status: 403 }
          );
        }
        const callerDept = normalizeDepartment(caller.department);
        const existingTargetOk =
          target.role !== 'super_admin' &&
          normalizeDepartment(target.department) === callerDept &&
          !target.permissions.includes('system_settings');
        if (!existingTargetOk) {
          return NextResponse.json(
            { ok: false, error: 'คุณไม่มีสิทธิ์แก้ไขผู้ดูแลรายนี้' },
            { status: 403 }
          );
        }
      }
    }

    const patch: AdminUserPatchInput = {};
    if (typeof body.displayName === 'string') patch.displayName = body.displayName;
    if (typeof body.firstName === 'string') patch.firstName = body.firstName;
    if (typeof body.lastName === 'string') patch.lastName = body.lastName;
    if ('profileImage' in body) {
      patch.profileImage =
        typeof body.profileImage === 'string' && body.profileImage.trim()
          ? body.profileImage.trim()
          : null;
    }
    if ('profileImagePosX' in body) {
      patch.profileImagePosX =
        typeof body.profileImagePosX === 'number' ? body.profileImagePosX : null;
    }
    if ('profileImagePosY' in body) {
      patch.profileImagePosY =
        typeof body.profileImagePosY === 'number' ? body.profileImagePosY : null;
    }

    if (touchedPrivileged) {
      const nextRole = body.role !== undefined ? normalizeAdminRole(body.role) : target.role;
      const nextDept =
        body.department !== undefined
          ? normalizeDepartment(String(body.department))
          : target.department;
      const nextPerms =
        body.permissions !== undefined
          ? normalizeAdminPermissions(body.permissions, nextRole)
          : target.permissions;

      if (!isSuper) {
        if (nextRole === 'super_admin') {
          return NextResponse.json(
            { ok: false, error: 'คุณไม่มีสิทธิ์ตั้งบทบาทเป็นผู้ดูแลสูงสุด' },
            { status: 403 }
          );
        }
        if (nextDept !== normalizeDepartment(caller.department)) {
          return NextResponse.json(
            { ok: false, error: 'ไม่สามารถเปลี่ยนสังกัดข้ามหน่วยได้' },
            { status: 403 }
          );
        }
        if (nextPerms.includes('system_settings')) {
          return NextResponse.json(
            { ok: false, error: 'คุณไม่มีสิทธิ์ให้สิทธิ์ตั้งค่าระบบ' },
            { status: 403 }
          );
        }
      }

      if (body.role !== undefined) patch.role = nextRole;
      if (body.department !== undefined) patch.department = nextDept;
      if (body.permissions !== undefined) patch.permissions = nextPerms;
      if (typeof body.isActive === 'boolean') patch.isActive = body.isActive;
      if (typeof body.email === 'string') patch.email = body.email;
    }

    const updated = await updateAdminUserServer(targetUid, patch);
    if (!updated) {
      return NextResponse.json({ ok: false, error: 'ไม่พบบัญชีผู้ดูแล' }, { status: 404 });
    }
    invalidateAdminCache(targetUid);
    return NextResponse.json({ ok: true, admin: updated });
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
    }
    console.error('[api/admin/admins/[uid] PATCH]', err);
    return NextResponse.json({ ok: false, error: 'อัปเดตข้อมูลผู้ดูแลไม่สำเร็จ' }, { status: 500 });
  }
}

/** DELETE /api/admin/admins/[uid] — ลบสิทธิ์ผู้ดูแล */
export async function DELETE(req: NextRequest, ctx: RouteCtx) {
  try {
    const caller = await verifyAdminToken(req, { requiredPermission: 'manage_admins' });
    const { uid } = await ctx.params;
    const targetUid = decodeURIComponent(uid || '').trim();
    if (!targetUid) {
      return NextResponse.json({ ok: false, error: 'Invalid uid' }, { status: 400 });
    }
    if (targetUid === caller.uid) {
      return NextResponse.json(
        { ok: false, error: 'ไม่สามารถลบบัญชีผู้ดูแลของตัวเองได้' },
        { status: 400 }
      );
    }

    const target = await getAdminUserFast(targetUid);
    if (target && caller.role !== 'super_admin') {
      const targetOk =
        target.role !== 'super_admin' &&
        normalizeDepartment(target.department) === normalizeDepartment(caller.department) &&
        !target.permissions.includes('system_settings');
      if (!targetOk) {
        return NextResponse.json(
          { ok: false, error: 'คุณไม่มีสิทธิ์ลบผู้ดูแลรายนี้' },
          { status: 403 }
        );
      }
    }

    await deleteAdminUserServer(targetUid);
    invalidateAdminCache(targetUid);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
    }
    console.error('[api/admin/admins/[uid] DELETE]', err);
    return NextResponse.json({ ok: false, error: 'ลบผู้ดูแลไม่สำเร็จ' }, { status: 500 });
  }
}
