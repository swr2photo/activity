import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import {
  analyzeExternalFormWithAi,
  getSurveyAiReadiness,
  type ExternalAnalyzeImageInput,
  type SurveyAiProviderId,
} from '@/lib/externalSurveyAi';
import { validateExternalHttpUrl } from '@/lib/externalSurveyCore';
import { getResponseSheetServiceAccountEmail } from '@/lib/externalSheetVerify';
import type { SurveyQuestion } from '@/lib/surveyModel';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_IMAGES = 4;
const MAX_BASE64_LEN = 4_500_000; // ~3.3 MB ต่อรูป
const ALLOWED_IMAGE_MIME = /^image\/(jpeg|png|webp|gif)$/i;

/** GET /api/admin/surveys/analyze-external — ตรวจความพร้อมของ AI (Gemini / OpenAI / Built-in) */
export async function GET(req: NextRequest) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    return NextResponse.json(
      {
        ...getSurveyAiReadiness(),
        serviceAccountEmail: getResponseSheetServiceAccountEmail(),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[api/admin/surveys/analyze-external] GET error:', err);
    return NextResponse.json({ error: 'เกิดข้อผิดพลาด' }, { status: 500 });
  }
}

/**
 * POST /api/admin/surveys/analyze-external
 * วิเคราะห์คำถามจาก Google Forms / Microsoft Forms / ฟอร์มภายนอกอื่น ๆ ด้วย AI (URL / ข้อความ / ภาพหน้าจอ)
 * และสร้างทั้งชุดนำเข้าคำถาม (importMappings) และชุดจับคู่กับคำถามเดิม (matchMappings)
 */
export async function POST(req: NextRequest) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'ข้อมูลคำขอไม่ถูกต้อง' }, { status: 400 });
    }

    const url = typeof body.url === 'string' ? body.url.trim() : '';
    const responseSheetUrl =
      typeof body.responseSheetUrl === 'string' ? body.responseSheetUrl.trim() : '';
    const rawText = typeof body.rawText === 'string' ? body.rawText.trim() : '';
    const rawImages = Array.isArray(body.images) ? body.images : [];
    const existingQuestions = Array.isArray(body.existingQuestions)
      ? (body.existingQuestions as SurveyQuestion[]).slice(0, 120)
      : [];

    if (!url && !responseSheetUrl && !rawText && rawImages.length === 0) {
      return NextResponse.json(
        {
          error:
            'กรุณาระบุลิงก์แบบประเมิน ลิงก์ Google Sheet เก็บคำตอบ วางข้อความคำถาม หรือแนบภาพหน้าจออย่างน้อย 1 อย่าง',
        },
        { status: 400 }
      );
    }

    if (url) {
      const check = validateExternalHttpUrl(url);
      if (!check.ok) {
        return NextResponse.json({ error: check.error }, { status: 400 });
      }
    }

    const images: ExternalAnalyzeImageInput[] = [];
    for (const item of rawImages.slice(0, MAX_IMAGES)) {
      if (!item || typeof item !== 'object') continue;
      const mimeType = String((item as Record<string, unknown>).mimeType || '').trim();
      const base64 = String((item as Record<string, unknown>).base64 || '').trim();
      if (!ALLOWED_IMAGE_MIME.test(mimeType) || !base64 || base64.length > MAX_BASE64_LEN) continue;
      images.push({ mimeType, base64 });
    }

    const prefRaw = String(body.preferredAi || 'auto');
    const preferredAi: 'auto' | SurveyAiProviderId =
      prefRaw === 'psu_blue' || prefRaw === 'gemini' || prefRaw === 'openai' || prefRaw === 'builtin'
        ? prefRaw
        : 'auto';
    const preferredModel =
      typeof body.preferredModel === 'string' && body.preferredModel.trim()
        ? body.preferredModel.trim().slice(0, 80)
        : undefined;

    const result = await analyzeExternalFormWithAi({
      url: url || undefined,
      responseSheetUrl: responseSheetUrl || undefined,
      rawText: rawText || undefined,
      images,
      existingQuestions,
      preferredAi,
      preferredModel,
    });

    return NextResponse.json(
      {
        ...result,
        readiness: {
          ...getSurveyAiReadiness(),
          serviceAccountEmail: getResponseSheetServiceAccountEmail(),
        },
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[api/admin/surveys/analyze-external] POST error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'ไม่สามารถวิเคราะห์แบบประเมินภายนอกได้' },
      { status: 500 }
    );
  }
}
