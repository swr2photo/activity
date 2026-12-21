import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { callPsuBlueJson, getPsuBlueConfig } from '@/lib/psuBlueAi';
import {
  DEFAULT_RATING_5_LABELS,
  DEFAULT_SECTION_ID,
  type CanonicalSurveyInput,
  type SurveyQuestion,
  type SurveySection,
} from '@/lib/surveyModel';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_TYPES = new Set<CanonicalSurveyInput>([
  'likert',
  'single_select',
  'dropdown',
  'multiple_select',
  'text',
  'textarea',
  'number',
  'email',
  'tel',
  'date',
  'time',
]);

/**
 * POST /api/admin/surveys/generate
 * ใช้ PSU dotBlue AI (qwen/qwen4-max) ช่วยออกแบบคำถามแบบประเมินกิจกรรมให้ตรงบริบท ม.อ.
 */
export async function POST(req: NextRequest) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    if (!getPsuBlueConfig().configured) {
      return NextResponse.json(
        { error: 'ยังไม่ได้ตั้งค่า PSU_BLUE_API_KEY บนเซิร์ฟเวอร์ (เพิ่มได้ใน Vercel Environment Variables)' },
        { status: 503 }
      );
    }

    const body = (await req.json().catch(() => null)) as {
      topic?: string;
      mode?: 'survey' | 'signup';
      questionCount?: number;
      preferredModel?: string;
    } | null;

    const topic = String(body?.topic || '').trim();
    if (!topic) {
      return NextResponse.json({ error: 'กรุณาระบุชื่อหรือรายละเอียดกิจกรรมที่ต้องการให้ AI ออกแบบ' }, { status: 400 });
    }
    const mode = body?.mode === 'signup' ? 'signup' : 'survey';
    const count = Math.max(3, Math.min(20, Math.round(Number(body?.questionCount) || 8)));

    const systemPrompt = [
      `คุณคือผู้เชี่ยวชาญออกแบบ${mode === 'signup' ? 'ฟอร์มลงทะเบียนกิจกรรม' : 'แบบประเมินความพึงพอใจกิจกรรม'}สำหรับนักศึกษามหาวิทยาลัยสงขลานครินทร์ (ม.อ.)`,
      'ออกแบบคำถามภาษาไทยที่สุภาพ ชัดเจน ไม่ซ้ำซ้อน และไม่ต้องถามรหัสนักศึกษา/ชื่อ/อีเมล (เพราะระบบเก็บจากบัญชี ม.อ. อัตโนมัติแล้ว)',
      `จำนวนคำถามประมาณ ${count} ข้อ แบ่งส่วน (sections) ตามความเหมาะสม (1-3 ส่วน)`,
      'type ที่ใช้ได้: likert, single_select, dropdown, multiple_select, text, textarea, number, date, time',
      'ตอบกลับเป็น JSON เท่านั้น ตามโครงสร้าง:',
      '{"title":"ชื่อฟอร์ม","description":"คำชี้แจงสั้น ๆ","sections":[{"id":"sec_1","label":"ชื่อส่วน","description":"คำอธิบายส่วน?"}],"questions":[{"sectionId":"sec_1","type":"likert|single_select|multiple_select|dropdown|text|textarea","question":"คำถาม","description":"คำอธิบายเพิ่มเติม?","required":true,"options":["ตัวเลือก 1"],"allowOther":false,"levels":5,"scaleLabels":["น้อยที่สุด","น้อย","ปานกลาง","มาก","มากที่สุด"]}]}',
    ].join('\n');

    const aiRes = await callPsuBlueJson({
      systemPrompt,
      userText: JSON.stringify({ topic, mode, targetQuestionCount: count }),
      preferredModel: typeof body?.preferredModel === 'string' ? body.preferredModel : undefined,
      temperature: 0.3,
      maxTokens: 3200,
    });

    const j = aiRes.json;
    const rawSections = Array.isArray(j.sections) ? (j.sections as Array<Record<string, unknown>>) : [];
    const sections: SurveySection[] = rawSections
      .map((s, idx) => ({
        id: String(s?.id || `sec_ai_${idx + 1}`).trim() || `sec_ai_${idx + 1}`,
        label: String(s?.label || `ส่วนที่ ${idx + 1}`).trim(),
        ...(typeof s?.description === 'string' && s.description.trim() ? { description: s.description.trim() } : {}),
        order: idx,
      }))
      .filter((s) => s.label);

    const validSectionIds = new Set(sections.map((s) => s.id));
    const fallbackSecId = sections[0]?.id || DEFAULT_SECTION_ID;

    const rawQuestions = Array.isArray(j.questions) ? (j.questions as Array<Record<string, unknown>>) : [];
    const questions: SurveyQuestion[] = [];
    rawQuestions.forEach((q, idx) => {
      const text = String(q?.question || '').trim();
      if (!text) return;
      const rawType = String(q?.type || 'likert') as CanonicalSurveyInput;
      const type: CanonicalSurveyInput = VALID_TYPES.has(rawType) ? rawType : 'text';
      const secRaw = String(q?.sectionId || '').trim();
      const sectionId = validSectionIds.has(secRaw) ? secRaw : fallbackSecId;
      const options = Array.isArray(q?.options)
        ? q.options.map((o) => String(o || '').trim()).filter(Boolean)
        : undefined;
      const levels = Math.max(2, Math.min(10, Number(q?.levels) || 5));
      const scaleLabels = Array.isArray(q?.scaleLabels) && q.scaleLabels.length === levels
        ? q.scaleLabels.map((s) => String(s || ''))
        : levels === 5
          ? DEFAULT_RATING_5_LABELS
          : undefined;

      questions.push({
        id: `q_ai_${Date.now().toString(36)}_${idx + 1}`,
        type,
        question: text,
        ...(typeof q?.description === 'string' && q.description.trim() ? { description: q.description.trim() } : {}),
        sectionId,
        required: q?.required !== false,
        ...(options && options.length > 0 && type !== 'likert' ? { options } : {}),
        ...(q?.allowOther ? { allowOther: true } : {}),
        ...(type === 'likert'
          ? {
              presentation: {
                shape: 'circle',
                levels,
                startFrom: 1,
                connect: true,
                ...(scaleLabels ? { scaleLabels } : {}),
              },
            }
          : {}),
      });
    });

    if (questions.length === 0) {
      return NextResponse.json({ error: 'AI ไม่ได้สร้างคำถามกลับมา กรุณาลองใหม่อีกครั้ง' }, { status: 502 });
    }

    return NextResponse.json(
      {
        title: typeof j.title === 'string' ? j.title.trim() : '',
        description: typeof j.description === 'string' ? j.description.trim() : '',
        sections: sections.length > 1 ? sections : [],
        questions,
        model: aiRes.model,
        latencyMs: aiRes.latencyMs,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[api/admin/surveys/generate] error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'ไม่สามารถสร้างแบบประเมินด้วย AI ได้' },
      { status: 500 }
    );
  }
}
