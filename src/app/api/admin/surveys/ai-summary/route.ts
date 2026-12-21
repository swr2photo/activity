import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { canAccessDepartment } from '@/types/admin';
import { getSql, isDbConfigured } from '@/lib/db';
import { callPsuBlueJson, getPsuBlueConfig } from '@/lib/psuBlueAi';
import {
  formatAnswerForDisplay,
  getLikertConfig,
  isLikertInput,
  isOptionInput,
  normalizeQuestionType,
  type SurveyAnswerValue,
  type SurveyConfig,
  type SurveyQuestion,
} from '@/lib/surveyModel';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/admin/surveys/ai-summary
 * ใช้ PSU dotBlue Flagship AI (qwen/qwen4-max) สรุปผลแบบประเมินของกิจกรรมแบบนิรนาม (ไม่ส่งชื่อ/รหัส นศ./อีเมลให้ AI เพื่อ PDPA)
 */
export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdminToken(req);
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'ระบบฐานข้อมูลยังไม่พร้อมใช้งาน' }, { status: 503 });
    }
    if (!getPsuBlueConfig().configured) {
      return NextResponse.json(
        { error: 'ยังไม่ได้ตั้งค่า PSU_BLUE_API_KEY บนเซิร์ฟเวอร์ (เพิ่มได้ใน Vercel Environment Variables)' },
        { status: 503 }
      );
    }

    const body = (await req.json().catch(() => null)) as { activityCode?: string; preferredModel?: string } | null;
    const activityCode = String(body?.activityCode || '').trim().toUpperCase();
    if (!activityCode) {
      return NextResponse.json({ error: 'กรุณาระบุรหัสกิจกรรม' }, { status: 400 });
    }

    const sql = getSql();
    const actRows = (await sql`
      select id, activity_code, activity_name, department, survey_config
      from activities
      where upper(activity_code) = ${activityCode}
      limit 1
    `) as Array<Record<string, unknown>>;
    if (!actRows.length) {
      return NextResponse.json({ error: 'ไม่พบข้อมูลกิจกรรม' }, { status: 404 });
    }
    const act = actRows[0];
    if (!canAccessDepartment(admin, String(act.department || ''))) {
      return NextResponse.json({ error: 'ไม่มีสิทธิ์เข้าถึงกิจกรรมของสังกัดนี้' }, { status: 403 });
    }

    const respRows = (await sql`
      select answers, other_answers
      from survey_responses
      where upper(activity_code) = ${activityCode}
      order by submitted_at desc
      limit 500
    `) as Array<{ answers: Record<string, SurveyAnswerValue>; other_answers: Record<string, string> | null }>;

    if (respRows.length === 0) {
      return NextResponse.json({ error: 'ยังไม่มีคำตอบแบบประเมินสำหรับสรุปผล' }, { status: 400 });
    }

    const cfg = (act.survey_config && typeof act.survey_config === 'object' ? act.survey_config : {}) as SurveyConfig;
    const questions: SurveyQuestion[] = Array.isArray(cfg.questions) ? cfg.questions : [];

    // สรุปสถิติเชิงปริมาณและรวบรวมความคิดเห็นแบบนิรนาม (ไม่ส่ง PII ใด ๆ ออกไป)
    const quantSummary: Array<Record<string, unknown>> = [];
    const openComments: Array<{ question: string; samples: string[] }> = [];

    for (const q of questions) {
      const qType = normalizeQuestionType(q.type);
      if (isLikertInput(q.type)) {
        const likert = getLikertConfig(q);
        const nums: number[] = [];
        for (const r of respRows) {
          const n = Number(r.answers?.[q.id]);
          if (Number.isFinite(n)) nums.push(n);
        }
        if (nums.length > 0) {
          const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
          const variance = nums.reduce((a, b) => a + (b - avg) ** 2, 0) / nums.length;
          quantSummary.push({
            question: q.question,
            type: 'likert',
            maxScale: (likert.startFrom ?? 1) + likert.levels - 1,
            count: nums.length,
            mean: Number(avg.toFixed(2)),
            sd: Number(Math.sqrt(variance).toFixed(2)),
          });
        }
      } else if (isOptionInput(q.type)) {
        const counts: Record<string, number> = {};
        let answered = 0;
        for (const r of respRows) {
          const raw = r.answers?.[q.id];
          if (raw === undefined || raw === null || raw === '') continue;
          answered++;
          const arr = Array.isArray(raw) ? raw : [raw];
          for (const item of arr) {
            const label =
              item === '__other__'
                ? `อื่น ๆ (${String(r.other_answers?.[q.id] || '').trim() || 'ไม่ระบุ'})`
                : item === '__none__'
                  ? 'ไม่มี'
                  : String(item);
            counts[label] = (counts[label] || 0) + 1;
          }
        }
        const top = Object.entries(counts)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 8)
          .map(([option, count]) => ({ option, count }));
        if (answered > 0) {
          quantSummary.push({ question: q.question, type: qType, answered, topOptions: top });
        }
      } else if (qType === 'text' || qType === 'textarea') {
        const samples: string[] = [];
        for (const r of respRows) {
          const txt = formatAnswerForDisplay(q, r.answers?.[q.id], r.other_answers?.[q.id]).trim();
          if (txt && txt.length >= 2 && !/^(-|ไม่มี|ไม่|n\/a|\.+)$/i.test(txt)) {
            samples.push(txt.slice(0, 240));
          }
          if (samples.length >= 60) break;
        }
        if (samples.length > 0) {
          openComments.push({ question: q.question, samples });
        }
      }
    }

    const systemPrompt = [
      'คุณคือนักวิเคราะห์ประเมินผลโครงการกิจกรรมนักศึกษา มหาวิทยาลัยสงขลานครินทร์ (ม.อ.)',
      'หน้าที่: วิเคราะห์ข้อมูลแบบประเมินนิรนามและเขียนรายงานสรุปผลเป็นภาษาไทยที่สุภาพ กระชับ ใช้ตัวเลขจริงจากข้อมูลเท่านั้น ห้ามแต่งตัวเลขเอง',
      'ตอบกลับเป็น JSON เท่านั้น ตามโครงสร้าง:',
      '{"headline":"สรุปภาพรวม 1 ประโยค","executiveSummary":"ย่อหน้าสรุปผลโครงการ 3-5 ประโยคพร้อมนำไปวางในรายงานปิดโครงการ","strengths":["จุดเด่น 1","จุดเด่น 2","จุดเด่น 3"],"improvements":["จุดควรปรับปรุง 1","จุดควรปรับปรุง 2"],"actionItems":["ข้อเสนอแนะเชิงปฏิบัติสำหรับครั้งถัดไป 1","ข้อเสนอแนะ 2"],"sentiment":{"positive":80,"neutral":15,"negative":5}}',
    ].join('\n');

    const userText = JSON.stringify({
      activityName: String(act.activity_name || activityCode),
      activityCode,
      totalResponses: respRows.length,
      quantitativeStats: quantSummary,
      openEndedComments: openComments,
    });

    const aiRes = await callPsuBlueJson({
      systemPrompt,
      userText,
      preferredModel: typeof body?.preferredModel === 'string' ? body.preferredModel : undefined,
      temperature: 0.2,
      maxTokens: 2200,
    });

    const j = aiRes.json;
    const toStrList = (v: unknown) =>
      Array.isArray(v) ? v.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 6) : [];
    const sentRaw = (j.sentiment && typeof j.sentiment === 'object' ? j.sentiment : {}) as Record<string, unknown>;

    return NextResponse.json(
      {
        activityCode,
        totalResponses: respRows.length,
        model: aiRes.model,
        latencyMs: aiRes.latencyMs,
        headline: String(j.headline || '').trim(),
        executiveSummary: String(j.executiveSummary || '').trim(),
        strengths: toStrList(j.strengths),
        improvements: toStrList(j.improvements),
        actionItems: toStrList(j.actionItems),
        sentiment: {
          positive: Math.max(0, Math.min(100, Math.round(Number(sentRaw.positive) || 0))),
          neutral: Math.max(0, Math.min(100, Math.round(Number(sentRaw.neutral) || 0))),
          negative: Math.max(0, Math.min(100, Math.round(Number(sentRaw.negative) || 0))),
        },
        generatedAt: new Date().toISOString(),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[api/admin/surveys/ai-summary] error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'ไม่สามารถสรุปผลด้วย AI ได้' },
      { status: 500 }
    );
  }
}
