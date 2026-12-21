import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { canAccessDepartment } from '@/types/admin';
import { getSql, isDbConfigured } from '@/lib/db';
import {
  mapActivityRecordRow,
  mapActivityRow,
  mapSurveyResponseRow,
} from '@/lib/activitiesDb';
import {
  isActivitySheetAutoSyncEnabled,
  maybeAutoSyncActivitySheet,
  type AutoSyncOutcome,
} from '@/lib/externalSheetAutoSync';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdminToken(req);
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'Database is not configured' }, { status: 503 });
    }

    const sql = getSql();
    const { searchParams } = new URL(req.url);
    const activityCode = searchParams.get('activityCode')?.trim() || '';
    const isSuper = admin.role === 'super_admin' || admin.department === 'all';

    if (activityCode) {
      const actRows = (await sql`
        select * from activities where upper(activity_code) = upper(${activityCode}) limit 1
      `) as Array<Record<string, unknown>>;

      if (actRows.length && !canAccessDepartment(admin, String(actRows[0].department || ''))) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }

      const skipAutoSync = searchParams.get('skipAutoSync') === '1';
      const forceSync = searchParams.get('forceSync') === '1';
      let autoSync: AutoSyncOutcome | null = null;
      if (
        !skipAutoSync &&
        actRows.length &&
        isActivitySheetAutoSyncEnabled(actRows[0].survey_config as Record<string, unknown> | null)
      ) {
        autoSync = await maybeAutoSyncActivitySheet(activityCode, {
          force: forceSync,
          actorEmail: admin.email || admin.uid,
        });
      }

      const [freshActRows, respRows, recRows] = await Promise.all([
        autoSync?.attempted
          ? (sql`
              select * from activities where upper(activity_code) = upper(${activityCode}) limit 1
            ` as Promise<Array<Record<string, unknown>>>)
          : Promise.resolve(actRows),
        sql`
          select * from survey_responses
          where upper(activity_code) = upper(${activityCode})
          order by submitted_at desc
        ` as Promise<Array<Record<string, unknown>>>,
        sql`
          select * from activity_records
          where upper(activity_code) = upper(${activityCode})
          order by registered_at desc
        ` as Promise<Array<Record<string, unknown>>>,
      ]);

      return NextResponse.json({
        activity: freshActRows.length ? mapActivityRow(freshActRows[0]) : null,
        responses: respRows.map(mapSurveyResponseRow),
        records: recRows.map(mapActivityRecordRow),
        ...(autoSync ? { autoSync } : {}),
      });
    }

    // ถ้าไม่ระบุ activityCode → สรุปจำนวนคำตอบแยกตามกิจกรรม (scoped ตามสังกัด)
    const rows = isSuper
      ? ((await sql`
          select upper(activity_code) as code, count(*)::int as response_count
          from survey_responses
          group by upper(activity_code)
        `) as Array<{ code: string; response_count: number }>)
      : ((await sql`
          select upper(sr.activity_code) as code, count(*)::int as response_count
          from survey_responses sr
          join activities a on upper(a.activity_code) = upper(sr.activity_code)
          where a.department = ${admin.department} or a.department = 'all'
          group by upper(sr.activity_code)
        `) as Array<{ code: string; response_count: number }>);

    const counts: Record<string, number> = {};
    for (const r of rows) counts[r.code] = Number(r.response_count || 0);
    return NextResponse.json({ counts });
  } catch (err: unknown) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[GET /api/admin/surveys] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถโหลดผลแบบประเมินได้' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'Database is not configured' }, { status: 503 });
    }

    const body = (await req.json().catch(() => ({}))) as { id?: string; ids?: string[] };
    const ids = Array.isArray(body.ids)
      ? body.ids.map((s) => String(s).trim()).filter(Boolean)
      : body.id
        ? [String(body.id).trim()]
        : [];
    if (!ids.length) {
      return NextResponse.json({ error: 'Missing id or ids' }, { status: 400 });
    }

    const sql = getSql();
    const isSuper = admin.role === 'super_admin' || admin.department === 'all';
    const deleted = isSuper
      ? ((await sql`
          delete from survey_responses
          where id = any(${ids}::text[])
          returning id
        `) as Array<{ id: string }>)
      : ((await sql`
          delete from survey_responses sr
          using activities a
          where sr.id = any(${ids}::text[])
            and upper(a.activity_code) = upper(sr.activity_code)
            and (a.department = ${admin.department} or a.department = 'all')
          returning sr.id
        `) as Array<{ id: string }>);

    return NextResponse.json({ ok: true, deletedCount: deleted.length });
  } catch (err: unknown) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[DELETE /api/admin/surveys] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถลบคำตอบแบบประเมินได้' }, { status: 500 });
  }
}
