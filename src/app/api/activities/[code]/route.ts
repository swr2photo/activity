import { NextRequest, NextResponse } from 'next/server';
import { getSql, isDbConfigured } from '@/lib/db';
import { verifyUserToken } from '@/lib/apiAuth';
import { mapActivityRecordRow, mapActivityRow } from '@/lib/activitiesDb';
import { sanitizeSurveyConfigForPublic } from '@/lib/externalSurveyCore';
import { findCheckedInLinkedSignupForActivity } from '@/lib/eventActivityLink';
import {
  checkActivityEligibilityForUser,
  resolvePublicActivityAccess,
  type ActivityEligibilityCheckResult,
} from '@/lib/activityAccessServer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ code: string }> };

/**
 * GET /api/activities/:code
 * - คืนรายละเอียดกิจกรรมจาก Neon PostgreSQL
 * - หากแนบ Authorization Bearer token มาด้วย จะคืนสถานะการลงทะเบียน (myRecord) และแบบประเมิน (hasSubmittedSurvey) ของผู้ใช้นั้นในคำขอเดียว
 */
export async function GET(req: NextRequest, { params }: Ctx) {
  try {
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'ระบบฐานข้อมูลยังไม่พร้อมใช้งาน' }, { status: 503 });
    }
    const { code } = await params;
    const normalized = decodeURIComponent(code || '').trim().toUpperCase();
    if (!normalized) {
      return NextResponse.json({ error: 'ไม่พบรหัสกิจกรรม' }, { status: 400 });
    }

    const sql = getSql();
    const actRows = (await sql`
      select * from activities where upper(activity_code) = ${normalized} limit 1
    `) as Record<string, any>[];

    if (!actRows.length) {
      return NextResponse.json({ error: 'ไม่พบกิจกรรมนี้ในระบบ' }, { status: 404 });
    }

    const rawAct = actRows[0];
    const rawAccessRules =
      rawAct.extra && typeof rawAct.extra === 'object'
        ? (rawAct.extra as Record<string, unknown>).accessRules
        : undefined;
    const mapped = mapActivityRow(rawAct);
    const publicAccess = await resolvePublicActivityAccess({
      activityCode: mapped.activityCode,
      requiresUniversityLogin: mapped.requiresUniversityLogin,
      accessRules: rawAccessRules,
    });
    const activity = {
      ...mapped,
      surveyConfig: sanitizeSurveyConfigForPublic(mapped.surveyConfig),
      accessRules: publicAccess.accessRules,
      accessSummary: publicAccess.accessSummary,
    };
    let myRecord: ReturnType<typeof mapActivityRecordRow> | null = null;
    let hasSubmittedSurvey = false;
    let eligibility: ActivityEligibilityCheckResult | null = null;

    if (req.headers.get('authorization')) {
      try {
        const authUser = await verifyUserToken(req);
        const emailLc = String(authUser.email || '').trim().toLowerCase();
        const psuId = /^\d{8,12}@psu\.ac\.th$/.test(emailLc) ? emailLc.split('@')[0] : '';
        const recId = `${activity.activityCode.toUpperCase()}_${authUser.uid}`;
        const [recRows, surveyRows, eligResult] = await Promise.all([
          psuId
            ? sql`
                select * from activity_records
                where id = ${recId}
                   or (upper(activity_code) = ${normalized} and (user_id = ${authUser.uid} or student_id = ${psuId}))
                order by registered_at desc
                limit 1
              `
            : sql`
                select * from activity_records
                where id = ${recId}
                   or (upper(activity_code) = ${normalized} and user_id = ${authUser.uid})
                order by registered_at desc
                limit 1
              `,
          psuId
            ? sql`
                select id from survey_responses
                where upper(activity_code) = ${normalized} and (user_id = ${authUser.uid} or student_id = ${psuId})
                limit 1
              `
            : sql`
                select id from survey_responses
                where upper(activity_code) = ${normalized} and user_id = ${authUser.uid}
                limit 1
              `,
          checkActivityEligibilityForUser(
            {
              activityCode: activity.activityCode,
              requiresUniversityLogin: activity.requiresUniversityLogin,
              accessRules: rawAccessRules,
            },
            { uid: authUser.uid, email: emailLc, studentId: psuId }
          ),
        ]);
        eligibility = eligResult;
        if ((recRows as any[]).length > 0) {
          myRecord = mapActivityRecordRow((recRows as any[])[0]);
        } else {
          // หากเช็กอินผ่านบัตรเข้างานในระบบสมัครที่เชื่อมกับกิจกรรมนี้แล้ว ถือว่าเข้าร่วมแล้วเพื่อเปิดแบบประเมินให้ได้ทันที
          const linkedCheckin = await findCheckedInLinkedSignupForActivity(activity.activityCode, {
            uid: authUser.uid,
            email: emailLc,
            studentId: psuId,
          });
          if (linkedCheckin) {
            myRecord = mapActivityRecordRow({
              id: recId,
              activity_id: activity.id,
              activity_code: activity.activityCode,
              activity_name: activity.activityName,
              activity_department: activity.department,
              user_id: authUser.uid,
              email: emailLc,
              microsoft_id: authUser.uid,
              student_id: psuId,
              name_title: '',
              first_name: '',
              last_name: '',
              faculty: '',
              department: '',
              degree: '',
              user_type: 'university',
              institution_name: '',
              checked_in_sessions: [],
              sessions_details: [],
              registered_at: linkedCheckin.checkedInAt,
              updated_at: linkedCheckin.checkedInAt,
            });
          }
        }
        hasSubmittedSurvey = (surveyRows as any[]).length > 0;
      } catch {
        // token หมดอายุหรือไม่ถูกต้อง → คืนเฉพาะข้อมูลกิจกรรมสาธารณะ
      }
    }

    return NextResponse.json(
      { activity, myRecord, hasSubmittedSurvey, eligibility },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('[api/activities/:code] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถโหลดข้อมูลกิจกรรมได้' }, { status: 500 });
  }
}
