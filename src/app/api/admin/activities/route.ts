import { NextRequest, NextResponse } from 'next/server';
import { publicBannerUrl } from '@/lib/inlineMediaCore';
import { resolveBannerLinkInput } from '@/lib/inlineMediaServer';
import crypto from 'crypto';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { canAccessDepartment } from '@/types/admin';
import { getSql, isDbConfigured } from '@/lib/db';
import {
  extractActivityExtra,
  mapActivityRow,
  revalidateActivitiesCache,
  toIsoOrNull,
} from '@/lib/activitiesDb';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdminToken(req);
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'Database is not configured' }, { status: 503 });
    }

    const sql = getSql();
    const { searchParams } = new URL(req.url);
    const codeParam = searchParams.get('code')?.trim();
    const deptParam = searchParams.get('department')?.trim();

    const isSuper = admin.role === 'super_admin' || admin.department === 'all';
    const effectiveDept = isSuper
      ? deptParam && deptParam !== 'all'
        ? deptParam
        : null
      : admin.department;

    if (codeParam) {
      const rows = (await sql`
        select * from activities
        where upper(activity_code) = upper(${codeParam})
        limit 1
      `) as Array<Record<string, any>>;

      if (!rows.length) {
        return NextResponse.json({ activity: null, activities: [] });
      }
      const act = mapActivityRow(rows[0]);
      if (effectiveDept && act.department !== effectiveDept && act.department !== 'all') {
        return NextResponse.json({ error: 'Forbidden: activity belongs to another department' }, { status: 403 });
      }
      if (!canAccessDepartment(admin, act.department)) {
        return NextResponse.json({ error: 'Forbidden: activity belongs to another department' }, { status: 403 });
      }
      // ไม่ส่งรูปแบนเนอร์ base64 (~100 kB) — หน้าจอ QR ไม่ใช้ และฟอร์มแก้ไขแปลงลิงก์กลับเป็นรูปจริงตอนบันทึก
      const slim = { ...act, bannerUrl: publicBannerUrl(act.activityCode, act.bannerUrl) };
      return NextResponse.json({ activity: slim, activities: [slim] });
    }

    const rows = effectiveDept
      ? ((await sql`
          select * from activities
          where department = ${effectiveDept} or department = 'all'
          order by created_at desc
        `) as Array<Record<string, any>>)
      : ((await sql`
          select * from activities
          order by created_at desc
        `) as Array<Record<string, any>>);

    // รายการไม่ฝังรูป base64 (เดิม ~100 kB ต่อแบนเนอร์ และหน้าแอดมินโหลดซ้ำทุก 20 วินาที)
    return NextResponse.json({
      activities: rows.map((r) => {
        const a = mapActivityRow(r);
        return { ...a, bannerUrl: publicBannerUrl(a.activityCode, a.bannerUrl) };
      }),
    });
  } catch (err: any) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[GET /api/admin/activities] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถโหลดรายการกิจกรรมได้' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'Database is not configured' }, { status: 503 });
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const activityCode = String(body.activityCode || '').trim();
    const activityName = String(body.activityName || '').trim();

    if (!activityCode || !activityName) {
      return NextResponse.json(
        { error: 'กรุณาระบุชื่อกิจกรรมและรหัสกิจกรรม (activityCode)' },
        { status: 400 }
      );
    }

    const sql = getSql();
    const dup = (await sql`
      select id from activities where upper(activity_code) = upper(${activityCode}) limit 1
    `) as Array<{ id: string }>;
    if (dup.length) {
      return NextResponse.json({ error: `รหัสกิจกรรม "${activityCode}" มีอยู่แล้วในระบบ` }, { status: 409 });
    }

    // คัดลอกกิจกรรม: แบนเนอร์อาจมาเป็นลิงก์ /api/media/... → ใช้รูปจริงของกิจกรรมต้นทาง
    const resolvedBanner = await resolveBannerLinkInput(body.bannerUrl);
    const bannerInput = resolvedBanner !== undefined ? resolvedBanner : body.bannerUrl ? String(body.bannerUrl) : null;

    const customCodeRaw =
      typeof body.customCode === 'string' && body.customCode.trim()
        ? body.customCode.trim().toLowerCase()
        : null;
    if (customCodeRaw) {
      const [dupAct, dupLink] = await Promise.all([
        sql`select id from activities where lower(custom_code) = ${customCodeRaw} limit 1` as Promise<any[]>,
        sql`select id from custom_short_links where lower(custom_code) = ${customCodeRaw} limit 1` as Promise<any[]>,
      ]);
      if (dupAct.length || dupLink.length) {
        return NextResponse.json({ error: `รหัสลิงก์ย่อ "${customCodeRaw}" ถูกใช้งานแล้ว` }, { status: 409 });
      }
    }

    const isSuper = admin.role === 'super_admin' || admin.department === 'all';
    const department =
      isSuper && typeof body.department === 'string' && body.department.trim()
        ? body.department.trim()
        : admin.department === 'all'
          ? 'science_faculty'
          : admin.department;

    const id = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : crypto.randomUUID();
    const files = Array.isArray(body.files)
      ? body.files
      : Array.isArray(body.attachedFiles)
        ? body.attachedFiles
        : [];
    const sessions = Array.isArray(body.sessions) ? body.sessions : [];
    const extra = extractActivityExtra(body, { stateVersion: Number(body.stateVersion ?? 1) });
    const bgUrl = body.dynamicQrBgUrl ?? body.dynamicQRBgUrl ?? null;

    const inserted = (await sql`
      insert into activities (
        id, activity_code, activity_name, description, location, venue_room,
        latitude, longitude, check_in_radius, user_code, qr_url,
        start_date_time, end_date_time, is_active, max_participants, current_participants,
        requires_university_login, single_user_mode, close_reason, department,
        banner_url, banner_color, banner_tint_color, banner_tint_opacity, banner_aspect,
        dynamic_qr_enabled, dynamic_qr_bg_url, dynamic_token, previous_dynamic_token,
        onsite_registration_point, custom_code, link_enabled, link_start_at, link_end_at,
        clicks_count, sessions, survey_config, attached_files, extra,
        created_by, created_at, updated_at
      ) values (
        ${id},
        ${activityCode},
        ${activityName},
        ${String(body.description || '')},
        ${String(body.location || '')},
        ${String(body.venueRoom || '').trim().slice(0, 160) || null},
        ${Number.isFinite(Number(body.latitude)) ? Number(body.latitude) : 7.007373},
        ${Number.isFinite(Number(body.longitude)) ? Number(body.longitude) : 100.4925},
        ${Number.isFinite(Number(body.checkInRadius)) ? Math.round(Number(body.checkInRadius)) : 100},
        ${String(body.userCode || '')},
        ${String(body.qrUrl || body.qrCode || '')},
        ${toIsoOrNull(body.startDateTime)},
        ${toIsoOrNull(body.endDateTime)},
        ${body.isActive !== false},
        ${Number.isFinite(Number(body.maxParticipants)) ? Math.max(0, Math.round(Number(body.maxParticipants))) : 0},
        ${Number.isFinite(Number(body.currentParticipants)) ? Math.max(0, Math.round(Number(body.currentParticipants))) : 0},
        ${Boolean(body.requiresUniversityLogin)},
        ${Boolean(body.singleUserMode)},
        ${String(body.closeReason || '')},
        ${department},
        ${bannerInput},
        ${body.bannerColor ? String(body.bannerColor) : null},
        ${body.bannerTintColor ? String(body.bannerTintColor) : null},
        ${body.bannerTintOpacity != null && Number.isFinite(Number(body.bannerTintOpacity)) ? Number(body.bannerTintOpacity) : null},
        ${body.bannerAspect === 'contain' ? 'contain' : 'cover'},
        ${Boolean(body.dynamicQREnabled)},
        ${bgUrl ? String(bgUrl) : null},
        ${body.dynamicToken ? String(body.dynamicToken) : null},
        ${body.previousDynamicToken ? String(body.previousDynamicToken) : null},
        ${String(body.onsiteRegistrationPoint || '')},
        ${customCodeRaw},
        ${body.linkEnabled !== false},
        ${toIsoOrNull(body.linkStartAt)},
        ${toIsoOrNull(body.linkEndAt)},
        ${Number.isFinite(Number(body.clicksCount)) ? Math.max(0, Math.round(Number(body.clicksCount))) : 0},
        ${JSON.stringify(sessions)}::jsonb,
        ${body.surveyConfig !== undefined ? JSON.stringify(body.surveyConfig) : null}::jsonb,
        ${JSON.stringify(files)}::jsonb,
        ${JSON.stringify(extra)}::jsonb,
        ${admin.email || admin.uid},
        now(),
        now()
      )
      returning *
    `) as Array<Record<string, any>>;

    revalidateActivitiesCache();

    return NextResponse.json({ activity: mapActivityRow(inserted[0]) }, { status: 201 });
  } catch (err: any) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err?.code === '23505') {
      return NextResponse.json({ error: 'รหัสกิจกรรมหรือรหัสลิงก์ย่อซ้ำในระบบ' }, { status: 409 });
    }
    console.error('[POST /api/admin/activities] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถสร้างกิจกรรมได้' }, { status: 500 });
  }
}
