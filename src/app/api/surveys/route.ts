import { after, NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { ApiAuthError, verifyUserToken } from '@/lib/apiAuth';
import { getSql, isDbConfigured } from '@/lib/db';
import { getSurveyWindowStatus } from '@/lib/surveyWindow';
import { notifyLinkedSignupsOnSurveySubmit } from '@/lib/eventActivityLink';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type SurveySubmitBody = {
  activityId?: string;
  activityCode: string;
  activityName?: string;
  studentId?: string;
  userName?: string;
  answers: Record<string, unknown>;
  otherAnswers?: Record<string, string>;
  meta?: Record<string, unknown>;
};

/** POST /api/surveys — บันทึกแบบประเมินหลังจบกิจกรรมลง Neon PostgreSQL */
export async function POST(req: NextRequest) {
  try {
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'ระบบฐานข้อมูลยังไม่พร้อมใช้งาน' }, { status: 503 });
    }
    const authUser = await verifyUserToken(req);
    const body = (await req.json()) as SurveySubmitBody;

    const activityCode = String(body?.activityCode || '').trim().toUpperCase();
    if (!activityCode) {
      return NextResponse.json({ error: 'กรุณาระบุรหัสกิจกรรม' }, { status: 400 });
    }
    if (!body?.answers || typeof body.answers !== 'object') {
      return NextResponse.json({ error: 'ข้อมูลคำตอบไม่ถูกต้อง' }, { status: 400 });
    }

    const sql = getSql();
    const actRows = (await sql`
      select id, activity_code, activity_name, end_date_time, sessions, survey_config
      from activities
      where upper(activity_code) = ${activityCode}
      limit 1
    `) as Record<string, any>[];

    if (!actRows.length) {
      return NextResponse.json({ error: 'ไม่พบข้อมูลกิจกรรม' }, { status: 404 });
    }
    const act = actRows[0];

    // ตรวจช่วงเวลาเปิดแบบประเมิน (ถ้ากิจกรรมมี surveyConfig)
    if (act.survey_config) {
      const cfg = act.survey_config as Record<string, any>;
      const win = getSurveyWindowStatus({
        enabled: cfg.enabled,
        questionsLength: Array.isArray(cfg.questions) ? cfg.questions.length : 0,
        openAt: cfg.openAt,
        closeAt: cfg.closeAt,
        surveyOpenMinutes: cfg.surveyOpenMinutes,
        forceOpenUntil: cfg.forceOpenUntil,
        userForceOpenUntil: cfg.userForceOpenUntil,
        userId: authUser.uid,
        endDateTime: act.end_date_time,
        sessions: Array.isArray(act.sessions) ? act.sessions : [],
      });
      if (!win.open) {
        return NextResponse.json(
          { error: 'ขณะนี้ยังไม่เปิดให้ทำแบบประเมิน หรือหมดเวลาทำแบบประเมินแล้ว' },
          { status: 403 }
        );
      }
    }

    const email = String(authUser.email || '').trim().toLowerCase();
    const psuId = /^\d{8,12}@psu\.ac\.th$/.test(email) ? email.split('@')[0] : '';
    const studentId = psuId || String(body.studentId || '').trim();
    const id = randomUUID();

    try {
      await sql`
        insert into survey_responses (
          id, activity_id, activity_code, activity_name,
          user_id, email, student_id, user_name,
          answers, other_answers, meta, submitted_at
        ) values (
          ${id}, ${act.id}, ${String(act.activity_code)}, ${String(body.activityName || act.activity_name || activityCode)},
          ${authUser.uid}, ${email}, ${studentId}, ${String(body.userName || '').trim()},
          ${JSON.stringify(body.answers)}::jsonb,
          ${JSON.stringify(body.otherAnswers || {})}::jsonb,
          ${JSON.stringify(body.meta || {})}::jsonb,
          now()
        )
      `;
    } catch (insertErr: any) {
      if (String(insertErr?.code || '') === '23505') {
        return NextResponse.json({ error: 'คุณได้ส่งแบบประเมินสำหรับกิจกรรมนี้ไปแล้ว' }, { status: 409 });
      }
      throw insertErr;
    }

    after(() => notifyLinkedSignupsOnSurveySubmit(activityCode));
    return NextResponse.json({ ok: true, id });
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[api/surveys] error:', err);
    return NextResponse.json({ error: 'ไม่สามารถบันทึกแบบประเมินได้ กรุณาลองใหม่' }, { status: 500 });
  }
}
