import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, invalidateAdminCache, verifyAdminToken } from '@/lib/apiAuth';
import { createAdminUserServer, listAdminUsersServer } from '@/lib/adminStoreServer';
import { normalizeAdminPermissions, normalizeAdminRole } from '@/lib/adminStoreCore';
import { normalizeDepartment, type AdminDepartment } from '@/types/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/admin/admins?department=... */
export async function GET(req: NextRequest) {
  try {
    const caller = await verifyAdminToken(req);
    const requested = req.nextUrl.searchParams.get('department');
    const isSuper = caller.role === 'super_admin' || normalizeDepartment(caller.department) === 'all';

    let dept: AdminDepartment | 'all';
    if (isSuper) {
      dept = requested && requested !== 'all' ? normalizeDepartment(requested) : 'all';
    } else {
      dept = normalizeDepartment(caller.department);
    }

    const admins = await listAdminUsersServer(dept);
    return NextResponse.json({ ok: true, admins });
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
    }
    console.error('[api/admin/admins GET]', err);
    return NextResponse.json({ ok: false, error: 'โหลดรายชื่อผู้ดูแลไม่สำเร็จ' }, { status: 500 });
  }
}

/** POST /api/admin/admins — สร้างผู้ดูแลใหม่ (ต้องมีสิทธิ์ manage_admins) */
export async function POST(req: NextRequest) {
  try {
    const caller = await verifyAdminToken(req, { requiredPermission: 'manage_admins' });
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body.uid !== 'string' || !body.uid.trim()) {
      return NextResponse.json({ ok: false, error: 'ระบุ uid ไม่ถูกต้อง' }, { status: 400 });
    }

    const isSuper = caller.role === 'super_admin';
    const role = normalizeAdminRole(body.role);
    const department = normalizeDepartment(
      typeof body.department === 'string' ? body.department : caller.department
    );
    const permissions = normalizeAdminPermissions(body.permissions, role);

    if (!isSuper) {
      if (role === 'super_admin') {
        return NextResponse.json(
          { ok: false, error: 'คุณไม่มีสิทธิ์ตั้งบทบาทเป็นผู้ดูแลสูงสุด' },
          { status: 403 }
        );
      }
      if (department !== normalizeDepartment(caller.department)) {
        return NextResponse.json(
          { ok: false, error: 'ไม่สามารถเพิ่มผู้ดูแลข้ามสังกัดได้' },
          { status: 403 }
        );
      }
      if (permissions.includes('system_settings')) {
        return NextResponse.json(
          { ok: false, error: 'คุณไม่มีสิทธิ์ให้สิทธิ์ตั้งค่าระบบ' },
          { status: 403 }
        );
      }
    }

    const saved = await createAdminUserServer({
      uid: body.uid.trim(),
      email: typeof body.email === 'string' ? body.email : '',
      displayName: typeof body.displayName === 'string' ? body.displayName : '',
      firstName: typeof body.firstName === 'string' ? body.firstName : '',
      lastName: typeof body.lastName === 'string' ? body.lastName : '',
      role,
      department,
      permissions,
      isActive: body.isActive !== false,
      createdBy: caller.uid,
      profileImage: typeof body.profileImage === 'string' ? body.profileImage : null,
      profileImagePosX: typeof body.profileImagePosX === 'number' ? body.profileImagePosX : null,
      profileImagePosY: typeof body.profileImagePosY === 'number' ? body.profileImagePosY : null,
      lastLoginAt: null,
    });

    invalidateAdminCache(saved.uid);
    return NextResponse.json({ ok: true, admin: saved }, { status: 201 });
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
    }
    console.error('[api/admin/admins POST]', err);
    return NextResponse.json({ ok: false, error: 'เพิ่มผู้ดูแลไม่สำเร็จ' }, { status: 500 });
  }
}
