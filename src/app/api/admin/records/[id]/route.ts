import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { canAccessDepartment } from '@/types/admin';
import { getSql, isDbConfigured } from '@/lib/db';
import {
  mapActivityRecordRow,
  recountActivityParticipants,
  revalidateActivitiesCache,
} from '@/lib/activitiesDb';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, ctx: Ctx) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'Database is not configured' }, { status: 503 });
    }

    const { id } = await ctx.params;
    const sql = getSql();
    const existingRows = (await sql`
      select * from activity_records where id = ${id} limit 1
    `) as Array<Record<string, any>>;
    if (!existingRows.length) {
      return NextResponse.json({ error: 'ไม่พบข้อมูลการลงทะเบียนนี้' }, { status: 404 });
    }
    const existing = existingRows[0];
    if (!canAccessDepartment(admin, existing.activity_department)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const updated = (await sql`
      update activity_records set
        student_id = ${'studentId' in body ? String(body.studentId || '') : String(existing.student_id || '')},
        name_title = ${'nameTitle' in body ? String(body.nameTitle || '') : String(existing.name_title || '')},
        first_name = ${'firstName' in body ? String(body.firstName || '') : String(existing.first_name || '')},
        last_name = ${'lastName' in body ? String(body.lastName || '') : String(existing.last_name || '')},
        email = ${'email' in body ? String(body.email || '') : String(existing.email || '')},
        faculty = ${'faculty' in body ? String(body.faculty || '') : String(existing.faculty || '')},
        department = ${'department' in body ? String(body.department || '') : String(existing.department || '')},
        degree = ${'degree' in body ? String(body.degree || '') : String(existing.degree || '')},
        user_type = ${'userType' in body ? String(body.userType || 'university') : String(existing.user_type || 'university')},
        institution_name = ${'institutionName' in body ? String(body.institutionName || '') : String(existing.institution_name || '')},
        updated_at = now()
      where id = ${id}
      returning *
    `) as Array<Record<string, any>>;

    return NextResponse.json({ record: mapActivityRecordRow(updated[0]) });
  } catch (err: any) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[PATCH /api/admin/records/[id]] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถแก้ไขข้อมูลผู้เข้าร่วมได้' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'Database is not configured' }, { status: 503 });
    }

    const { id } = await ctx.params;
    const sql = getSql();
    const existingRows = (await sql`
      select id, activity_code, activity_department from activity_records where id = ${id} limit 1
    `) as Array<Record<string, any>>;
    if (!existingRows.length) {
      return NextResponse.json({ error: 'ไม่พบข้อมูลการลงทะเบียนนี้' }, { status: 404 });
    }
    const existing = existingRows[0];
    if (!canAccessDepartment(admin, existing.activity_department)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    await sql`delete from activity_records where id = ${id}`;
    const currentParticipants = await recountActivityParticipants(String(existing.activity_code));
    revalidateActivitiesCache();

    return NextResponse.json({ ok: true, id, currentParticipants });
  } catch (err: any) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[DELETE /api/admin/records/[id]] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถลบข้อมูลผู้เข้าร่วมได้' }, { status: 500 });
  }
}
