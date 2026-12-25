import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { listAdminNotificationsServer } from '@/lib/adminStoreServer';
import { deptEquals, normalizeDepartment } from '@/types/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/admin/notifications — คืนการแจ้งเตือนล่าสุด 20 รายการที่ตรงกับสังกัดของแอดมิน */
export async function GET(req: NextRequest) {
  try {
    const caller = await verifyAdminToken(req);
    const all = await listAdminNotificationsServer(40);
    const isAll = caller.role === 'super_admin' || normalizeDepartment(caller.department) === 'all';

    const notifications = (
      isAll
        ? all
        : all.filter((n) => {
            const dep = n.departmentKey || n.department;
            if (!dep || dep === 'all') return true;
            return deptEquals(dep, caller.department);
          })
    ).slice(0, 20);

    return NextResponse.json({ ok: true, notifications });
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
    }
    console.error('[api/admin/notifications GET]', err);
    return NextResponse.json({ ok: false, error: 'โหลดการแจ้งเตือนไม่สำเร็จ' }, { status: 500 });
  }
}
