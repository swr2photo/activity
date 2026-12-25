import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { listAdminLogsServer, recordAdminLogServer } from '@/lib/adminStoreServer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/admin/logs?limit=100 — อ่านบันทึกการใช้งานล่าสุดจาก Postgres */
export async function GET(req: NextRequest) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'view_audit_logs' });
    const rawLimit = Number(req.nextUrl.searchParams.get('limit') || 100);
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(500, Math.floor(rawLimit))) : 100;
    const logs = await listAdminLogsServer(limit);
    return NextResponse.json({ ok: true, logs });
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
    }
    console.error('[api/admin/logs GET]', err);
    return NextResponse.json({ ok: false, error: 'โหลดบันทึกการใช้งานไม่สำเร็จ' }, { status: 500 });
  }
}

/** POST /api/admin/logs — บันทึกเหตุการณ์ของแอดมินลง Postgres พร้อมกระจาย SSE ทันที */
export async function POST(req: NextRequest) {
  try {
    const caller = await verifyAdminToken(req);
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const action = typeof body?.action === 'string' ? body.action.trim().slice(0, 120) : '';
    if (!action) {
      return NextResponse.json({ ok: false, error: 'Missing action' }, { status: 400 });
    }

    const meta =
      body?.meta && typeof body.meta === 'object' && !Array.isArray(body.meta)
        ? (body.meta as Record<string, unknown>)
        : {};
    const ua =
      typeof body?.ua === 'string' && body.ua.trim()
        ? body.ua.trim().slice(0, 500)
        : (req.headers.get('user-agent') || '').slice(0, 500);

    const log = await recordAdminLogServer({
      action,
      meta,
      actorUid: caller.uid,
      actorEmail: caller.email ?? (typeof caller.adminData?.email === 'string' ? caller.adminData.email : null),
      ua,
    });

    return NextResponse.json({ ok: true, log }, { status: 201 });
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
    }
    console.error('[api/admin/logs POST]', err);
    return NextResponse.json({ ok: false, error: 'บันทึกการใช้งานไม่สำเร็จ' }, { status: 500 });
  }
}
