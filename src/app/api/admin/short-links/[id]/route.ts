import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { canAccessDepartment } from '@/types/admin';
import { getSql, isDbConfigured } from '@/lib/db';
import { mapShortLinkRow, toIsoOrNull } from '@/lib/activitiesDb';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, ctx: Ctx) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_short_links' });
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'Database is not configured' }, { status: 503 });
    }

    const { id } = await ctx.params;
    const sql = getSql();
    const rows = (await sql`
      select * from custom_short_links where id = ${id} limit 1
    `) as Array<Record<string, any>>;
    if (!rows.length) {
      return NextResponse.json({ error: 'ไม่พบลิงก์ย่อนี้' }, { status: 404 });
    }

    const cur = rows[0];
    if (!canAccessDepartment(admin, cur.department)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const nextCode =
      'customCode' in body && typeof body.customCode === 'string' && body.customCode.trim()
        ? body.customCode.trim()
        : String(cur.custom_code);

    if (nextCode.toLowerCase() !== String(cur.custom_code).toLowerCase()) {
      const lower = nextCode.toLowerCase();
      const [dupLink, dupAct] = await Promise.all([
        sql`select id from custom_short_links where lower(custom_code) = ${lower} and id <> ${id} limit 1` as Promise<any[]>,
        sql`select id from activities where lower(custom_code) = ${lower} or lower(activity_code) = ${lower} limit 1` as Promise<any[]>,
      ]);
      if (dupLink.length || dupAct.length) {
        return NextResponse.json({ error: `รหัสลิงก์ย่อ "${nextCode}" ถูกใช้งานแล้ว` }, { status: 409 });
      }
    }

    const nextTargetUrl =
      'targetUrl' in body && typeof body.targetUrl === 'string' && body.targetUrl.trim()
        ? body.targetUrl.trim()
        : String(cur.target_url);

    const updated = (await sql`
      update custom_short_links set
        custom_code = ${nextCode},
        target_url = ${nextTargetUrl},
        title = ${'title' in body ? String(body.title || '') : String(cur.title || '')},
        link_enabled = ${'linkEnabled' in body ? Boolean(body.linkEnabled) : cur.link_enabled !== false},
        link_start_at = ${'linkStartAt' in body ? toIsoOrNull(body.linkStartAt) : toIsoOrNull(cur.link_start_at)},
        link_end_at = ${'linkEndAt' in body ? toIsoOrNull(body.linkEndAt) : toIsoOrNull(cur.link_end_at)},
        ad_enabled = ${'adEnabled' in body ? Boolean(body.adEnabled) : Boolean(cur.ad_enabled)},
        ad_title = ${'adTitle' in body ? String(body.adTitle || '') : String(cur.ad_title || '')},
        ad_message = ${'adMessage' in body ? String(body.adMessage || '') : String(cur.ad_message || '')},
        ad_image_url = ${'adImageUrl' in body ? String(body.adImageUrl || '') : String(cur.ad_image_url || '')},
        ad_countdown_seconds = ${'adCountdownSeconds' in body && Number.isFinite(Number(body.adCountdownSeconds)) ? Math.max(0, Math.min(60, Math.round(Number(body.adCountdownSeconds)))) : Number(cur.ad_countdown_seconds ?? 5)},
        ad_button_text = ${'adButtonText' in body ? String(body.adButtonText || '') : String(cur.ad_button_text || '')},
        updated_at = now()
      where id = ${id}
      returning *
    `) as Array<Record<string, any>>;

    return NextResponse.json({ link: mapShortLinkRow(updated[0]) });
  } catch (err: any) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err?.code === '23505') {
      return NextResponse.json({ error: 'รหัสลิงก์ย่อซ้ำในระบบ' }, { status: 409 });
    }
    console.error('[PATCH /api/admin/short-links/[id]] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถแก้ไขลิงก์ย่อได้' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_short_links' });
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'Database is not configured' }, { status: 503 });
    }

    const { id } = await ctx.params;
    const sql = getSql();
    const rows = (await sql`
      select id, department from custom_short_links where id = ${id} limit 1
    `) as Array<Record<string, any>>;
    if (!rows.length) {
      return NextResponse.json({ error: 'ไม่พบลิงก์ย่อนี้' }, { status: 404 });
    }
    if (!canAccessDepartment(admin, rows[0].department)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    await sql`delete from custom_short_links where id = ${id}`;
    return NextResponse.json({ ok: true, id });
  } catch (err: any) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[DELETE /api/admin/short-links/[id]] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถลบลิงก์ย่อได้' }, { status: 500 });
  }
}
