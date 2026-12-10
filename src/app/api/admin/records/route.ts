import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { canAccessDepartment } from '@/types/admin';
import { getSql, isDbConfigured } from '@/lib/db';
import {
  mapActivityRecordRow,
  recountActivityParticipants,
  revalidateActivitiesCache,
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
    const activityCode = searchParams.get('activityCode')?.trim() || '';
    const deptParam = searchParams.get('department')?.trim() || '';
    const search = searchParams.get('search')?.trim() || '';
    const from = searchParams.get('from')?.trim() || '';
    const to = searchParams.get('to')?.trim() || '';
    const all = searchParams.get('all') === '1' || searchParams.get('all') === 'true';
    const limit = all ? 10_000 : Math.min(500, Math.max(1, Number(searchParams.get('limit') || 200)));
    const offset = Math.max(0, Number(searchParams.get('offset') || 0));

    const isSuper = admin.role === 'super_admin' || admin.department === 'all';
    const effectiveDept = isSuper
      ? deptParam && deptParam !== 'all'
        ? deptParam
        : null
      : admin.department;

    const whereParts: string[] = [];
    const params: any[] = [];
    let p = 1;

    if (effectiveDept) {
      whereParts.push(`(activity_department = $${p++} or activity_department = 'all')`);
      params.push(effectiveDept);
    }
    if (activityCode) {
      whereParts.push(`upper(activity_code) = upper($${p++})`);
      params.push(activityCode);
    }
    if (from) {
      whereParts.push(`registered_at >= $${p++}::timestamptz`);
      params.push(from);
    }
    if (to) {
      whereParts.push(`registered_at <= $${p++}::timestamptz`);
      params.push(to);
    }
    if (search) {
      const like = `%${search}%`;
      whereParts.push(
        `(student_id ilike $${p} or first_name ilike $${p} or last_name ilike $${p} or email ilike $${p} or activity_code ilike $${p} or activity_name ilike $${p})`
      );
      params.push(like);
      p++;
    }

    const whereSql = whereParts.length ? `where ${whereParts.join(' and ')}` : '';

    const countRows = (await sql.query(
      `select count(*)::int as total from activity_records ${whereSql}`,
      params
    )) as Array<{ total: number }>;
    const total = Number(countRows[0]?.total ?? 0);

    const rows = (await sql.query(
      `select * from activity_records ${whereSql} order by registered_at desc limit $${p++} offset $${p++}`,
      [...params, limit, offset]
    )) as Array<Record<string, any>>;

    return NextResponse.json({
      records: rows.map(mapActivityRecordRow),
      total,
      hasMore: offset + rows.length < total,
    });
  } catch (err: any) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[GET /api/admin/records] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถโหลดรายชื่อผู้เข้าร่วมได้' }, { status: 500 });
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
    if (!activityCode) {
      return NextResponse.json({ error: 'กรุณาระบุรหัสกิจกรรม' }, { status: 400 });
    }

    const sql = getSql();
    const actRows = (await sql`
      select id, activity_code, activity_name, department
      from activities
      where upper(activity_code) = upper(${activityCode})
      limit 1
    `) as Array<Record<string, any>>;
    if (!actRows.length) {
      return NextResponse.json({ error: 'ไม่พบกิจกรรมนี้ในระบบ' }, { status: 404 });
    }
    const act = actRows[0];
    if (!canAccessDepartment(admin, act.department)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const studentId = String(body.studentId || '').trim();
    const firstName = String(body.firstName || '').trim();
    const lastName = String(body.lastName || '').trim();
    if (!firstName && !studentId) {
      return NextResponse.json({ error: 'กรุณาระบุรหัสนักศึกษาหรือชื่อผู้เข้าร่วม' }, { status: 400 });
    }

    const userId = String(body.userId || (studentId ? `manual:${studentId}` : `manual:${crypto.randomUUID()}`));
    const id = `${userId}_${act.activity_code}_${Date.now().toString(36)}`;
    const sessionId = body.sessionId ? String(body.sessionId) : null;
    const sessionName = body.sessionName ? String(body.sessionName) : null;
    const checkedInSessions = sessionId ? [sessionId] : [];
    const sessionsDetails = sessionId
      ? [{ sessionId, sessionName: sessionName || '', checkedInAt: new Date().toISOString() }]
      : [];

    const inserted = (await sql`
      insert into activity_records (
        id, activity_id, activity_code, activity_name, activity_department,
        user_id, email, microsoft_id, student_id, name_title, first_name, last_name,
        faculty, department, degree, user_type, institution_name,
        user_code, transcript_saved, session_id, session_name,
        checked_in_sessions, sessions_details, registered_at, updated_at
      ) values (
        ${id},
        ${String(act.id)},
        ${String(act.activity_code)},
        ${String(act.activity_name || act.activity_code)},
        ${String(act.department || 'science_faculty')},
        ${userId},
        ${String(body.email || '')},
        ${userId},
        ${studentId},
        ${String(body.nameTitle || '')},
        ${firstName},
        ${lastName},
        ${String(body.faculty || '')},
        ${String(body.department || '')},
        ${String(body.degree || '')},
        ${String(body.userType || 'university')},
        ${String(body.institutionName || '')},
        ${String(body.userCode || '')},
        true,
        ${sessionId},
        ${sessionName},
        ${checkedInSessions}::text[],
        ${JSON.stringify(sessionsDetails)}::jsonb,
        now(),
        now()
      )
      returning *
    `) as Array<Record<string, any>>;

    const currentParticipants = await recountActivityParticipants(String(act.activity_code));
    revalidateActivitiesCache();

    return NextResponse.json(
      { record: mapActivityRecordRow(inserted[0]), currentParticipants },
      { status: 201 }
    );
  } catch (err: any) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[POST /api/admin/records] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถเพิ่มผู้เข้าร่วมได้' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'Database is not configured' }, { status: 503 });
    }

    const body = (await req.json().catch(() => ({}))) as { ids?: string[] };
    const ids = Array.isArray(body.ids) ? body.ids.map((s) => String(s).trim()).filter(Boolean) : [];
    if (!ids.length) {
      return NextResponse.json({ error: 'Missing ids' }, { status: 400 });
    }

    const sql = getSql();
    const isSuper = admin.role === 'super_admin' || admin.department === 'all';

    const deletedRows = isSuper
      ? ((await sql`
          delete from activity_records
          where id = any(${ids}::text[])
          returning id, activity_code
        `) as Array<{ id: string; activity_code: string }>)
      : ((await sql`
          delete from activity_records
          where id = any(${ids}::text[]) and (activity_department = ${admin.department} or activity_department = 'all')
          returning id, activity_code
        `) as Array<{ id: string; activity_code: string }>);

    const affectedCodes = Array.from(new Set(deletedRows.map((r) => r.activity_code).filter(Boolean)));
    await Promise.all(affectedCodes.map((code) => recountActivityParticipants(code)));
    if (affectedCodes.length) revalidateActivitiesCache();

    return NextResponse.json({ ok: true, deletedCount: deletedRows.length });
  } catch (err: any) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[DELETE /api/admin/records] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถลบรายการที่เลือกได้' }, { status: 500 });
  }
}
