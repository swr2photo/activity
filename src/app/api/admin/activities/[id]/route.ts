import { NextRequest, NextResponse } from 'next/server';
import { resolveBannerLinkInput } from '@/lib/inlineMediaServer';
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

type Ctx = { params: Promise<{ id: string }> };

const REOPEN_EXTEND_MS = 24 * 60 * 60 * 1000;

function buildReopenSchedulePatch(cur: ReturnType<typeof mapActivityRow>, now = new Date()) {
  const newEnd = new Date(now.getTime() + REOPEN_EXTEND_MS);
  let nextStart = cur.startDateTime;
  let nextEnd = cur.endDateTime;
  let nextSessions = cur.sessions;
  let extended = false;

  const endMs = cur.endDateTime ? Date.parse(cur.endDateTime) : NaN;
  const startMs = cur.startDateTime ? Date.parse(cur.startDateTime) : NaN;
  if (!Number.isFinite(endMs) || endMs < now.getTime()) {
    nextEnd = newEnd.toISOString();
    if (!Number.isFinite(startMs) || startMs > newEnd.getTime()) {
      nextStart = now.toISOString();
    }
    extended = true;
  }

  if (Array.isArray(cur.sessions) && cur.sessions.length > 0) {
    const hasOpenOrUpcoming = cur.sessions.some((s: any) => {
      const sEnd = s?.endDateTime ? Date.parse(String(s.endDateTime)) : NaN;
      return Number.isFinite(sEnd) && sEnd >= now.getTime();
    });
    if (!hasOpenOrUpcoming) {
      let lastIdx = 0;
      let lastEndMs = -Infinity;
      cur.sessions.forEach((s: any, i: number) => {
        const sEnd = s?.endDateTime ? Date.parse(String(s.endDateTime)) : -Infinity;
        if (sEnd >= lastEndMs) {
          lastEndMs = sEnd;
          lastIdx = i;
        }
      });
      nextSessions = cur.sessions.map((s: any, i: number) => {
        if (i !== lastIdx) return s;
        const sStart = s?.startDateTime ? Date.parse(String(s.startDateTime)) : NaN;
        return {
          ...s,
          startDateTime:
            !Number.isFinite(sStart) || sStart > newEnd.getTime()
              ? now.toISOString()
              : s.startDateTime,
          endDateTime: newEnd.toISOString(),
        };
      });
      if (!extended) {
        nextEnd = newEnd.toISOString();
      }
      extended = true;
    }
  }

  return { extended, startDateTime: nextStart, endDateTime: nextEnd, sessions: nextSessions };
}

async function loadActivityByIdOrCode(id: string) {
  const sql = getSql();
  const rows = (await sql`
    select * from activities
    where id = ${id} or upper(activity_code) = upper(${id})
    limit 1
  `) as Array<Record<string, any>>;
  return rows[0] ?? null;
}

export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    const admin = await verifyAdminToken(req);
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'Database is not configured' }, { status: 503 });
    }
    const { id } = await ctx.params;
    const row = await loadActivityByIdOrCode(id);
    if (!row) {
      return NextResponse.json({ error: 'ไม่พบกิจกรรมนี้' }, { status: 404 });
    }
    if (!canAccessDepartment(admin, row.department)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    return NextResponse.json({ activity: mapActivityRow(row) });
  } catch (err: any) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[GET /api/admin/activities/[id]] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถโหลดข้อมูลกิจกรรมได้' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'Database is not configured' }, { status: 503 });
    }

    const { id } = await ctx.params;
    const existingRow = await loadActivityByIdOrCode(id);
    if (!existingRow) {
      return NextResponse.json({ error: 'ไม่พบกิจกรรมนี้' }, { status: 404 });
    }

    const isSuper = admin.role === 'super_admin' || admin.department === 'all';
    if (!canAccessDepartment(admin, existingRow.department)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const sql = getSql();
    const cur = mapActivityRow(existingRow);

    // กรณีปรับจำนวนผู้เข้าร่วมแบบ delta (adjustParticipantsByActivityCode)
    if (typeof body.participantsDelta === 'number' && Number.isFinite(body.participantsDelta)) {
      const delta = Math.round(body.participantsDelta);
      const updated = (await sql`
        update activities
           set current_participants = greatest(0, current_participants + ${delta}),
               extra = jsonb_set(coalesce(extra, '{}'::jsonb), '{stateVersion}', to_jsonb(coalesce((extra->>'stateVersion')::int, 0) + 1)),
               updated_at = now()
         where id = ${existingRow.id}
        returning *
      `) as Array<Record<string, any>>;
      revalidateActivitiesCache();
      return NextResponse.json({ activity: mapActivityRow(updated[0]) });
    }

    // เก็บประวัติเวอร์ชันก่อนบันทึกหากร้องขอ
    if (body._archiveVersion) {
      const meta = typeof body._archiveVersion === 'object' ? body._archiveVersion : {};
      const snapshotPayload = {
        __meta: {
          mode: String(meta.mode || 'edit'),
          label: String(meta.label || cur.activityName || ''),
          stateVersion: Number(cur.stateVersion || 0),
        },
        data: cur,
      };
      await sql`
        insert into activity_versions (activity_id, snapshot, edited_by, edited_at)
        values (${existingRow.id}, ${JSON.stringify(snapshotPayload)}::jsonb, ${admin.email || admin.uid}, now())
      `;
      await sql`
        delete from activity_versions
        where activity_id = ${existingRow.id}
          and id not in (
            select id from activity_versions
            where activity_id = ${existingRow.id}
            order by edited_at desc
            limit 20
          )
      `;
    }

    const patch = { ...body };
    delete patch._archiveVersion;
    // ฟอร์มส่งลิงก์แบนเนอร์ /api/media/... กลับมา (ไม่ได้เปลี่ยนรูป) → ใช้รูปจริงในฐานข้อมูล
    const resolvedBanner = await resolveBannerLinkInput(patch.bannerUrl);
    if (resolvedBanner !== undefined) patch.bannerUrl = resolvedBanner;
    const extendIfEnded = patch._extendIfEnded === true;
    delete patch._extendIfEnded;

    let extendedSchedule = false;
    if (patch.isActive === true && extendIfEnded) {
      const reopen = buildReopenSchedulePatch(cur);
      if (reopen.extended) {
        extendedSchedule = true;
        patch.startDateTime = reopen.startDateTime;
        patch.endDateTime = reopen.endDateTime;
        patch.sessions = reopen.sessions;
      }
    }

    // ตรวจสอบ customCode ซ้ำถ้ามีการเปลี่ยน
    let nextCustomCode: string | null = existingRow.custom_code ?? null;
    if ('customCode' in patch) {
      const cleaned =
        typeof patch.customCode === 'string' && patch.customCode.trim()
          ? patch.customCode.trim().toLowerCase()
          : null;
      if (cleaned && cleaned !== (existingRow.custom_code || '').toLowerCase()) {
        const [dupAct, dupLink] = await Promise.all([
          sql`select id from activities where lower(custom_code) = ${cleaned} and id <> ${existingRow.id} limit 1` as Promise<any[]>,
          sql`select id from custom_short_links where lower(custom_code) = ${cleaned} limit 1` as Promise<any[]>,
        ]);
        if (dupAct.length || dupLink.length) {
          return NextResponse.json({ error: `รหัสลิงก์ย่อ "${cleaned}" ถูกใช้งานแล้ว` }, { status: 409 });
        }
      }
      nextCustomCode = cleaned;
    }

    // ตรวจสอบ activityCode ซ้ำถ้ามีการเปลี่ยน
    const nextActivityCode =
      'activityCode' in patch && typeof patch.activityCode === 'string' && patch.activityCode.trim()
        ? patch.activityCode.trim()
        : String(existingRow.activity_code);
    if (nextActivityCode.toUpperCase() !== String(existingRow.activity_code).toUpperCase()) {
      const dupCode = (await sql`
        select id from activities
        where upper(activity_code) = upper(${nextActivityCode}) and id <> ${existingRow.id}
        limit 1
      `) as Array<{ id: string }>;
      if (dupCode.length) {
        return NextResponse.json({ error: `รหัสกิจกรรม "${nextActivityCode}" มีอยู่แล้ว` }, { status: 409 });
      }
    }

    const baseExtra = existingRow.extra && typeof existingRow.extra === 'object' ? existingRow.extra : {};
    const nextExtra = extractActivityExtra(patch, baseExtra);
    nextExtra.stateVersion = Number(baseExtra.stateVersion || 0) + 1;
    if ('isActive' in patch) {
      nextExtra.lastToggledAt = new Date().toISOString();
      nextExtra.lastToggledBy = admin.email || admin.uid;
    }

    const nextFiles =
      'files' in patch
        ? Array.isArray(patch.files)
          ? patch.files
          : []
        : 'attachedFiles' in patch
          ? Array.isArray(patch.attachedFiles)
            ? patch.attachedFiles
            : []
          : Array.isArray(existingRow.attached_files)
            ? existingRow.attached_files
            : [];

    const nextBgUrl =
      'dynamicQrBgUrl' in patch
        ? patch.dynamicQrBgUrl || null
        : 'dynamicQRBgUrl' in patch
          ? patch.dynamicQRBgUrl || null
          : existingRow.dynamic_qr_bg_url ?? null;

    const nextSurveyConfig =
      'surveyConfig' in patch ? patch.surveyConfig ?? null : existingRow.survey_config ?? null;

    const nextSessions =
      'sessions' in patch
        ? Array.isArray(patch.sessions)
          ? patch.sessions
          : []
        : Array.isArray(existingRow.sessions)
          ? existingRow.sessions
          : [];

    const nextDepartment =
      isSuper && 'department' in patch && typeof patch.department === 'string' && patch.department.trim()
        ? patch.department.trim()
        : String(existingRow.department);

    const updated = (await sql`
      update activities set
        activity_code = ${nextActivityCode},
        activity_name = ${'activityName' in patch ? String(patch.activityName || '') : String(existingRow.activity_name)},
        description = ${'description' in patch ? String(patch.description || '') : String(existingRow.description || '')},
        location = ${'location' in patch ? String(patch.location || '') : String(existingRow.location || '')},
        venue_room = ${'venueRoom' in patch ? String(patch.venueRoom || '').trim().slice(0, 160) || null : existingRow.venue_room ?? null},
        latitude = ${'latitude' in patch && Number.isFinite(Number(patch.latitude)) ? Number(patch.latitude) : Number(existingRow.latitude ?? 7.007373)},
        longitude = ${'longitude' in patch && Number.isFinite(Number(patch.longitude)) ? Number(patch.longitude) : Number(existingRow.longitude ?? 100.4925)},
        check_in_radius = ${'checkInRadius' in patch && Number.isFinite(Number(patch.checkInRadius)) ? Math.round(Number(patch.checkInRadius)) : Number(existingRow.check_in_radius ?? 100)},
        user_code = ${'userCode' in patch ? String(patch.userCode || '') : String(existingRow.user_code || '')},
        qr_url = ${'qrUrl' in patch || 'qrCode' in patch ? String(patch.qrUrl ?? patch.qrCode ?? '') : String(existingRow.qr_url || '')},
        start_date_time = ${'startDateTime' in patch ? toIsoOrNull(patch.startDateTime) : toIsoOrNull(existingRow.start_date_time)},
        end_date_time = ${'endDateTime' in patch ? toIsoOrNull(patch.endDateTime) : toIsoOrNull(existingRow.end_date_time)},
        is_active = ${'isActive' in patch ? Boolean(patch.isActive) : Boolean(existingRow.is_active)},
        max_participants = ${'maxParticipants' in patch && Number.isFinite(Number(patch.maxParticipants)) ? Math.max(0, Math.round(Number(patch.maxParticipants))) : Number(existingRow.max_participants ?? 0)},
        current_participants = ${'currentParticipants' in patch && Number.isFinite(Number(patch.currentParticipants)) ? Math.max(0, Math.round(Number(patch.currentParticipants))) : Number(existingRow.current_participants ?? 0)},
        requires_university_login = ${'requiresUniversityLogin' in patch ? Boolean(patch.requiresUniversityLogin) : Boolean(existingRow.requires_university_login)},
        single_user_mode = ${'singleUserMode' in patch ? Boolean(patch.singleUserMode) : Boolean(existingRow.single_user_mode)},
        close_reason = ${'closeReason' in patch ? String(patch.closeReason || '') : String(existingRow.close_reason || '')},
        department = ${nextDepartment},
        banner_url = ${'bannerUrl' in patch ? (patch.bannerUrl ? String(patch.bannerUrl) : null) : existingRow.banner_url ?? null},
        banner_color = ${'bannerColor' in patch ? (patch.bannerColor ? String(patch.bannerColor) : null) : existingRow.banner_color ?? null},
        banner_tint_color = ${'bannerTintColor' in patch ? (patch.bannerTintColor ? String(patch.bannerTintColor) : null) : existingRow.banner_tint_color ?? null},
        banner_tint_opacity = ${'bannerTintOpacity' in patch ? (patch.bannerTintOpacity != null && Number.isFinite(Number(patch.bannerTintOpacity)) ? Number(patch.bannerTintOpacity) : null) : existingRow.banner_tint_opacity ?? null},
        banner_aspect = ${'bannerAspect' in patch ? (patch.bannerAspect === 'contain' ? 'contain' : 'cover') : String(existingRow.banner_aspect || 'cover')},
        dynamic_qr_enabled = ${'dynamicQREnabled' in patch ? Boolean(patch.dynamicQREnabled) : Boolean(existingRow.dynamic_qr_enabled)},
        dynamic_qr_bg_url = ${nextBgUrl ? String(nextBgUrl) : null},
        dynamic_token = ${'dynamicToken' in patch ? (patch.dynamicToken ? String(patch.dynamicToken) : null) : existingRow.dynamic_token ?? null},
        previous_dynamic_token = ${'previousDynamicToken' in patch ? (patch.previousDynamicToken ? String(patch.previousDynamicToken) : null) : existingRow.previous_dynamic_token ?? null},
        onsite_registration_point = ${'onsiteRegistrationPoint' in patch ? String(patch.onsiteRegistrationPoint || '') : String(existingRow.onsite_registration_point || '')},
        custom_code = ${nextCustomCode},
        link_enabled = ${'linkEnabled' in patch ? Boolean(patch.linkEnabled) : existingRow.link_enabled !== false},
        link_start_at = ${'linkStartAt' in patch ? toIsoOrNull(patch.linkStartAt) : toIsoOrNull(existingRow.link_start_at)},
        link_end_at = ${'linkEndAt' in patch ? toIsoOrNull(patch.linkEndAt) : toIsoOrNull(existingRow.link_end_at)},
        sessions = ${JSON.stringify(nextSessions)}::jsonb,
        survey_config = ${nextSurveyConfig !== null ? JSON.stringify(nextSurveyConfig) : null}::jsonb,
        attached_files = ${JSON.stringify(nextFiles)}::jsonb,
        extra = ${JSON.stringify(nextExtra)}::jsonb,
        updated_at = now()
      where id = ${existingRow.id}
      returning *
    `) as Array<Record<string, any>>;

    revalidateActivitiesCache();

    return NextResponse.json({
      activity: mapActivityRow(updated[0]),
      extendedSchedule,
    });
  } catch (err: any) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err?.code === '23505') {
      return NextResponse.json({ error: 'รหัสกิจกรรมหรือรหัสลิงก์ย่อซ้ำในระบบ' }, { status: 409 });
    }
    console.error('[PATCH /api/admin/activities/[id]] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถอัปเดตกิจกรรมได้' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'Database is not configured' }, { status: 503 });
    }

    const { id } = await ctx.params;
    const existingRow = await loadActivityByIdOrCode(id);
    if (!existingRow) {
      return NextResponse.json({ error: 'ไม่พบกิจกรรมนี้' }, { status: 404 });
    }

    if (!canAccessDepartment(admin, existingRow.department)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const sql = getSql();
    await sql`delete from activity_claims where upper(activity_code) = upper(${existingRow.activity_code})`;
    await sql`delete from activities where id = ${existingRow.id}`;

    revalidateActivitiesCache();
    return NextResponse.json({ ok: true, id: existingRow.id });
  } catch (err: any) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[DELETE /api/admin/activities/[id]] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถลบกิจกรรมได้' }, { status: 500 });
  }
}
