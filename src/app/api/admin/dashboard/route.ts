import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { getSql, isDbConfigured } from '@/lib/db';
import { mapActivityRecordRow, mapActivityRow } from '@/lib/activitiesDb';
import { publicBannerUrl } from '@/lib/inlineMediaCore';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdminToken(req);
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'Database is not configured' }, { status: 503 });
    }

    const sql = getSql();
    const { searchParams } = new URL(req.url);
    const deptParam = searchParams.get('department')?.trim();
    const isSuper = admin.role === 'super_admin' || admin.department === 'all';
    const effectiveDept = isSuper ? (deptParam && deptParam !== 'all' ? deptParam : null) : admin.department;

    // ไม่พึ่งกัน → ยิงพร้อมกัน (เดิมรอทีละ query)
    const [actRows, recSummary, recentRows, trendRows] = await Promise.all([
      effectiveDept
        ? (sql`select * from activities where department = ${effectiveDept} or department = 'all' order by created_at desc` as unknown as Promise<
            Array<Record<string, any>>
          >)
        : (sql`select * from activities order by created_at desc` as unknown as Promise<Array<Record<string, any>>>),
      effectiveDept
        ? (sql`
          select
            count(*)::int as total_records,
            count(*) filter (where registered_at >= date_trunc('day', now() at time zone 'Asia/Bangkok') at time zone 'Asia/Bangkok')::int as today_records,
            count(*) filter (where registered_at >= now() - interval '7 days')::int as week_records
          from activity_records
          where activity_department = ${effectiveDept} or activity_department = 'all'
        ` as unknown as Promise<Array<Record<string, any>>>)
        : (sql`
          select
            count(*)::int as total_records,
            count(*) filter (where registered_at >= date_trunc('day', now() at time zone 'Asia/Bangkok') at time zone 'Asia/Bangkok')::int as today_records,
            count(*) filter (where registered_at >= now() - interval '7 days')::int as week_records
          from activity_records
        ` as unknown as Promise<Array<Record<string, any>>>),
      effectiveDept
        ? (sql`
          select * from activity_records
          where activity_department = ${effectiveDept} or activity_department = 'all'
          order by registered_at desc
          limit 200
        ` as unknown as Promise<Array<Record<string, any>>>)
        : (sql`
          select * from activity_records
          order by registered_at desc
          limit 200
        ` as unknown as Promise<Array<Record<string, any>>>),
      effectiveDept
        ? (sql`
          select
            to_char((registered_at at time zone 'Asia/Bangkok')::date, 'YYYY-MM-DD') as day,
            count(*)::int as count
          from activity_records
          where (activity_department = ${effectiveDept} or activity_department = 'all')
            and registered_at >= now() - interval '14 days'
          group by 1
          order by 1 asc
        ` as unknown as Promise<Array<{ day: string; count: number }>>)
        : (sql`
          select
            to_char((registered_at at time zone 'Asia/Bangkok')::date, 'YYYY-MM-DD') as day,
            count(*)::int as count
          from activity_records
          where registered_at >= now() - interval '14 days'
          group by 1
          order by 1 asc
        ` as unknown as Promise<Array<{ day: string; count: number }>>),
    ]);

    const summary = recSummary[0] || {
      total_records: 0,
      today_records: 0,
      week_records: 0,
    };

    return NextResponse.json({
      // แดชบอร์ดไม่ใช้รูป — ไม่ส่ง base64 ของแบนเนอร์/QR (ลดขนาดข้อมูล)
      activities: actRows.map((r) => {
        const a = mapActivityRow(r);
        return {
          ...a,
          bannerUrl: publicBannerUrl(a.activityCode, a.bannerUrl),
          qrUrl: '',
        };
      }),
      recentRecords: recentRows.map(mapActivityRecordRow),
      summary: {
        totalActivities: actRows.length,
        activeActivities: actRows.filter((a) => a.is_active !== false).length,
        totalRecords: Number(summary.total_records || 0),
        todayRecords: Number(summary.today_records || 0),
        weekRecords: Number(summary.week_records || 0),
      },
      trend: trendRows.map((r) => ({
        day: r.day,
        count: Number(r.count || 0),
      })),
    });
  } catch (err: any) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[GET /api/admin/dashboard] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถโหลดข้อมูลแดชบอร์ดได้' }, { status: 500 });
  }
}
