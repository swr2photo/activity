import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { getSql, isDbConfigured } from '@/lib/db';
import { mapShortLinkRow, toIsoOrNull } from '@/lib/activitiesDb';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdminToken(req);
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'Database is not configured' }, { status: 503 });
    }

    const sql = getSql();
    const isSuper = admin.role === 'super_admin' || admin.department === 'all';
    const { searchParams } = new URL(req.url);
    const checkCode = searchParams.get('checkCode')?.trim().toLowerCase();
    const excludeId = searchParams.get('excludeId')?.trim() || '';

    if (checkCode) {
      const [dupLink, dupAct] = await Promise.all([
        sql`select id from custom_short_links where lower(custom_code) = ${checkCode} and id <> ${excludeId} limit 1` as Promise<any[]>,
        sql`select id from activities where (lower(custom_code) = ${checkCode} or lower(activity_code) = ${checkCode}) and id <> ${excludeId} limit 1` as Promise<any[]>,
      ]);
      return NextResponse.json({
        available: dupLink.length === 0 && dupAct.length === 0,
      });
    }

    const rows = isSuper
      ? ((await sql`
          select * from custom_short_links order by created_at desc
        `) as Array<Record<string, any>>)
      : ((await sql`
          select * from custom_short_links
          where department = ${admin.department} or department = 'all'
          order by created_at desc
        `) as Array<Record<string, any>>);

    return NextResponse.json({
      links: rows.map(mapShortLinkRow),
    });
  } catch (err: any) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[GET /api/admin/short-links] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถโหลดรายการลิงก์ย่อได้' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_short_links' });
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'Database is not configured' }, { status: 503 });
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const customCode = String(body.customCode || '').trim();
    const targetUrl = String(body.targetUrl || '').trim();

    if (!customCode || !targetUrl) {
      return NextResponse.json({ error: 'กรุณาระบุรหัสลิงก์ย่อและลิงก์ปลายทาง' }, { status: 400 });
    }
    if (!/^https?:\/\//i.test(targetUrl) && !targetUrl.startsWith('/')) {
      return NextResponse.json({ error: 'ลิงก์ปลายทางต้องขึ้นต้นด้วย http://, https:// หรือ /' }, { status: 400 });
    }

    const sql = getSql();
    const lower = customCode.toLowerCase();
    const [dupLink, dupAct] = await Promise.all([
      sql`select id from custom_short_links where lower(custom_code) = ${lower} limit 1` as Promise<any[]>,
      sql`select id from activities where lower(custom_code) = ${lower} or lower(activity_code) = ${lower} limit 1` as Promise<any[]>,
    ]);
    if (dupLink.length || dupAct.length) {
      return NextResponse.json({ error: `รหัสลิงก์ย่อ "${customCode}" ถูกใช้งานแล้ว` }, { status: 409 });
    }

    const isSuper = admin.role === 'super_admin' || admin.department === 'all';
    const department =
      isSuper && typeof body.department === 'string' && body.department.trim()
        ? body.department.trim()
        : admin.department === 'all'
          ? 'science_faculty'
          : admin.department;

    const id = crypto.randomUUID();
    const inserted = (await sql`
      insert into custom_short_links (
        id, custom_code, target_url, title, department,
        link_enabled, link_start_at, link_end_at,
        ad_enabled, ad_title, ad_message, ad_image_url, ad_countdown_seconds, ad_button_text,
        clicks_count, created_by, created_at, updated_at
      ) values (
        ${id},
        ${customCode},
        ${targetUrl},
        ${String(body.title || '')},
        ${department},
        ${body.linkEnabled !== false},
        ${toIsoOrNull(body.linkStartAt)},
        ${toIsoOrNull(body.linkEndAt)},
        ${Boolean(body.adEnabled)},
        ${String(body.adTitle || '')},
        ${String(body.adMessage || '')},
        ${String(body.adImageUrl || '')},
        ${Number.isFinite(Number(body.adCountdownSeconds)) ? Math.max(0, Math.min(60, Math.round(Number(body.adCountdownSeconds)))) : 5},
        ${String(body.adButtonText || '')},
        0,
        ${admin.email || admin.uid},
        now(),
        now()
      )
      returning *
    `) as Array<Record<string, any>>;

    return NextResponse.json({ link: mapShortLinkRow(inserted[0]) }, { status: 201 });
  } catch (err: any) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err?.code === '23505') {
      return NextResponse.json({ error: 'รหัสลิงก์ย่อซ้ำในระบบ' }, { status: 409 });
    }
    console.error('[POST /api/admin/short-links] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถสร้างลิงก์ย่อได้' }, { status: 500 });
  }
}
