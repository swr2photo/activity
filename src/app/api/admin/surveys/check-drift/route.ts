import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { analyzeExternalFormWithAi } from '@/lib/externalSurveyAi';
import {
  compareExternalFormSchemas,
  validateExternalHttpUrl,
  type ExternalFieldMapping,
  type ExternalFormField,
} from '@/lib/externalSurveyCore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/admin/surveys/check-drift
 * ดึงโครงสร้างฟอร์มภายนอกล่าสุดมาเทียบกับฟิลด์และ mapping ที่บันทึกไว้ เพื่อเตือนก่อนเปิดงานจริง
 */
export async function POST(req: NextRequest) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    const body = (await req.json().catch(() => null)) as {
      url?: string;
      savedFields?: ExternalFormField[];
      savedMappings?: ExternalFieldMapping[];
    } | null;

    const url = String(body?.url || '').trim();
    const check = validateExternalHttpUrl(url);
    if (!check.ok) {
      return NextResponse.json({ error: check.error }, { status: 400 });
    }

    const savedFields = Array.isArray(body?.savedFields) ? body.savedFields : [];
    const savedMappings = Array.isArray(body?.savedMappings) ? body.savedMappings : [];

    // ใช้ตัวแยกโครงสร้างตรงจากลิงก์ (builtin) เพื่อความเร็วและแม่นยำกับ entry.<id> จริง
    const live = await analyzeExternalFormWithAi({
      url,
      preferredAi: 'builtin',
    });

    if (live.fields.length === 0) {
      return NextResponse.json({
        checkedAt: new Date().toISOString(),
        reachable: false,
        requiresSignIn: live.requiresSignIn,
        warnings: live.warnings.length
          ? live.warnings
          : ['ไม่สามารถดึงรายการคำถามจากลิงก์นี้ได้โดยตรง (อาจเป็นฟอร์มที่ต้องล็อกอินหรือโหลดผ่าน JavaScript)'],
        drift: null,
        liveFields: [],
      });
    }

    const drift = compareExternalFormSchemas(savedFields, savedMappings, live.fields);

    return NextResponse.json(
      {
        checkedAt: new Date().toISOString(),
        reachable: true,
        requiresSignIn: live.requiresSignIn,
        detectedTitle: live.detectedTitle,
        warnings: live.warnings,
        drift,
        liveFields: live.fields,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[api/admin/surveys/check-drift] error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'ตรวจเทียบฟอร์มปลายทางไม่สำเร็จ' },
      { status: 500 }
    );
  }
}
