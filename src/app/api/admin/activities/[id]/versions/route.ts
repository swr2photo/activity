import { NextRequest, NextResponse } from 'next/server';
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

function unwrapVersionRow(r: Record<string, any>) {
  const raw = r.snapshot && typeof r.snapshot === 'object' ? r.snapshot : {};
  const meta = raw.__meta && typeof raw.__meta === 'object' ? raw.__meta : {};
  const data = raw.data && typeof raw.data === 'object' ? raw.data : raw;
  return {
    id: String(r.id),
    savedAt: toIsoOrNull(r.edited_at),
    savedBy: String(r.edited_by || ''),
    mode: String(meta.mode || 'edit'),
    label: String(meta.label || data.activityName || ''),
    stateVersion: meta.stateVersion != null ? Number(meta.stateVersion) : undefined,
    snapshot: data as Record<string, any>,
  };
}

export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    const admin = await verifyAdminToken(req);
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'Database is not configured' }, { status: 503 });
    }
    const { id } = await ctx.params;
    const sql = getSql();
    const actRows = (await sql`
      select * from activities where id = ${id} limit 1
    `) as Array<Record<string, any>>;
    if (!actRows.length) {
      return NextResponse.json({ error: 'ไม่พบกิจกรรมนี้' }, { status: 404 });
    }
    if (!canAccessDepartment(admin, actRows[0].department)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const versionId = searchParams.get('versionId')?.trim();

    if (versionId) {
      const vRows = (await sql`
        select * from activity_versions
        where activity_id = ${id} and id = ${Number(versionId)}
        limit 1
      `) as Array<Record<string, any>>;
      if (!vRows.length) {
        return NextResponse.json({ error: 'ไม่พบเวอร์ชันที่เลือก' }, { status: 404 });
      }
      return NextResponse.json({
        version: unwrapVersionRow(vRows[0]),
        current: mapActivityRow(actRows[0]),
      });
    }

    const vRows = (await sql`
      select * from activity_versions
      where activity_id = ${id}
      order by edited_at desc
      limit 20
    `) as Array<Record<string, any>>;

    return NextResponse.json({
      versions: vRows.map((r) => {
        const u = unwrapVersionRow(r);
        return {
          id: u.id,
          savedAt: u.savedAt,
          savedBy: u.savedBy,
          mode: u.mode,
          label: u.label,
          stateVersion: u.stateVersion,
        };
      }),
    });
  } catch (err: any) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[GET /api/admin/activities/[id]/versions] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถโหลดประวัติเวอร์ชันได้' }, { status: 500 });
  }
}

export async function POST(req: NextRequest, ctx: Ctx) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'Database is not configured' }, { status: 503 });
    }
    const { id } = await ctx.params;
    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const action = String(body.action || 'archive');
    const sql = getSql();

    const actRows = (await sql`
      select * from activities where id = ${id} limit 1
    `) as Array<Record<string, any>>;
    if (!actRows.length) {
      return NextResponse.json({ error: 'ไม่พบกิจกรรมนี้' }, { status: 404 });
    }
    const existingRow = actRows[0];
    if (!canAccessDepartment(admin, existingRow.department)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const cur = mapActivityRow(existingRow);

    if (action === 'archive') {
      const snapData = body.snapshot && typeof body.snapshot === 'object' ? body.snapshot : cur;
      const snapshotPayload = {
        __meta: {
          mode: String(body.mode || 'edit'),
          label: String(body.label || cur.activityName || ''),
          stateVersion: Number(cur.stateVersion || 0),
        },
        data: snapData,
      };
      const ins = (await sql`
        insert into activity_versions (activity_id, snapshot, edited_by, edited_at)
        values (${id}, ${JSON.stringify(snapshotPayload)}::jsonb, ${String(body.savedBy || admin.email || admin.uid)}, now())
        returning id
      `) as Array<{ id: number }>;

      await sql`
        delete from activity_versions
        where activity_id = ${id}
          and id not in (
            select id from activity_versions
            where activity_id = ${id}
            order by edited_at desc
            limit 20
          )
      `;
      return NextResponse.json({ id: String(ins[0].id) }, { status: 201 });
    }

    if (action === 'restore') {
      const versionId = Number(body.versionId);
      if (!Number.isFinite(versionId)) {
        return NextResponse.json({ error: 'Missing versionId' }, { status: 400 });
      }
      const vRows = (await sql`
        select * from activity_versions
        where activity_id = ${id} and id = ${versionId}
        limit 1
      `) as Array<Record<string, any>>;
      if (!vRows.length) {
        return NextResponse.json({ error: 'ไม่พบเวอร์ชันที่ต้องการย้อนกลับ' }, { status: 404 });
      }
      const ver = unwrapVersionRow(vRows[0]);
      const snap = ver.snapshot || {};

      // บันทึกสถานะปัจจุบันไว้ก่อนย้อนกลับ
      const beforePayload = {
        __meta: {
          mode: 'before_restore',
          label: `ก่อนย้อนกลับ → ${ver.label || ver.id}`,
          stateVersion: Number(cur.stateVersion || 0),
        },
        data: cur,
      };
      await sql`
        insert into activity_versions (activity_id, snapshot, edited_by, edited_at)
        values (${id}, ${JSON.stringify(beforePayload)}::jsonb, ${admin.email || admin.uid}, now())
      `;

      const nextExtra = extractActivityExtra(snap, {});
      nextExtra.stateVersion = Number(cur.stateVersion || 0) + 1;
      nextExtra.lastRestoredAt = new Date().toISOString();
      nextExtra.lastRestoredBy = admin.email || admin.uid;
      nextExtra.lastRestoredFrom = ver.id;
      // Preserve counter fields inside extra
      if (existingRow.extra?.registrationCodeAssigned !== undefined) {
        nextExtra.registrationCodeAssigned = existingRow.extra.registrationCodeAssigned;
      }
      if (existingRow.extra?.registrationCodeNext !== undefined) {
        nextExtra.registrationCodeNext = existingRow.extra.registrationCodeNext;
      }

      const files = Array.isArray(snap.files)
        ? snap.files
        : Array.isArray(snap.attachedFiles)
          ? snap.attachedFiles
          : [];
      const sessions = Array.isArray(snap.sessions) ? snap.sessions : [];
      const bgUrl = snap.dynamicQrBgUrl ?? snap.dynamicQRBgUrl ?? null;

      const updated = (await sql`
        update activities set
          activity_name = ${String(snap.activityName || existingRow.activity_name)},
          description = ${String(snap.description || '')},
          location = ${String(snap.location || '')},
          venue_room = ${'venueRoom' in snap ? String(snap.venueRoom || '').trim().slice(0, 160) || null : existingRow.venue_room ?? null},
          latitude = ${Number.isFinite(Number(snap.latitude)) ? Number(snap.latitude) : Number(existingRow.latitude ?? 7.007373)},
          longitude = ${Number.isFinite(Number(snap.longitude)) ? Number(snap.longitude) : Number(existingRow.longitude ?? 100.4925)},
          check_in_radius = ${Number.isFinite(Number(snap.checkInRadius)) ? Math.round(Number(snap.checkInRadius)) : 100},
          user_code = ${String(snap.userCode || '')},
          qr_url = ${String(snap.qrUrl || snap.qrCode || existingRow.qr_url || '')},
          start_date_time = ${toIsoOrNull(snap.startDateTime)},
          end_date_time = ${toIsoOrNull(snap.endDateTime)},
          is_active = ${snap.isActive !== false},
          max_participants = ${Number.isFinite(Number(snap.maxParticipants)) ? Math.max(0, Math.round(Number(snap.maxParticipants))) : 0},
          requires_university_login = ${Boolean(snap.requiresUniversityLogin)},
          single_user_mode = ${Boolean(snap.singleUserMode)},
          close_reason = ${String(snap.closeReason || '')},
          banner_url = ${snap.bannerUrl ? String(snap.bannerUrl) : null},
          banner_color = ${snap.bannerColor ? String(snap.bannerColor) : null},
          banner_tint_color = ${snap.bannerTintColor ? String(snap.bannerTintColor) : null},
          banner_tint_opacity = ${snap.bannerTintOpacity != null && Number.isFinite(Number(snap.bannerTintOpacity)) ? Number(snap.bannerTintOpacity) : null},
          banner_aspect = ${snap.bannerAspect === 'contain' ? 'contain' : 'cover'},
          dynamic_qr_enabled = ${Boolean(snap.dynamicQREnabled)},
          dynamic_qr_bg_url = ${bgUrl ? String(bgUrl) : null},
          onsite_registration_point = ${String(snap.onsiteRegistrationPoint || '')},
          sessions = ${JSON.stringify(sessions)}::jsonb,
          survey_config = ${snap.surveyConfig !== undefined ? JSON.stringify(snap.surveyConfig) : null}::jsonb,
          attached_files = ${JSON.stringify(files)}::jsonb,
          extra = ${JSON.stringify(nextExtra)}::jsonb,
          updated_at = now()
        where id = ${id}
        returning *
      `) as Array<Record<string, any>>;

      revalidateActivitiesCache();
      return NextResponse.json({ activity: mapActivityRow(updated[0]) });
    }

    return NextResponse.json({ error: 'Unsupported action' }, { status: 400 });
  } catch (err: any) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[POST /api/admin/activities/[id]/versions] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถจัดการเวอร์ชันได้' }, { status: 500 });
  }
}
