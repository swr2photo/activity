import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { canAccessDepartment } from '@/types/admin';
import { getSql, isDbConfigured } from '@/lib/db';
import { verifyExternalProofScreenshot } from '@/lib/externalProofVerifier';
import type { SurveyConfig } from '@/lib/surveyModel';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/admin/surveys/verify-proof
 * ให้แอดมินสั่ง AI Vision ตรวจภาพหลักฐานซ้ำ หรืออนุมัติ/ติดธงด้วยตนเอง
 */
export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'ระบบฐานข้อมูลยังไม่พร้อมใช้งาน' }, { status: 503 });
    }

    const body = (await req.json().catch(() => null)) as {
      responseId?: string;
      action?: 'ai' | 'approve' | 'flag';
    } | null;

    const responseId = String(body?.responseId || '').trim();
    const action = body?.action === 'approve' || body?.action === 'flag' ? body.action : 'ai';
    if (!responseId) {
      return NextResponse.json({ error: 'กรุณาระบุ responseId' }, { status: 400 });
    }

    const sql = getSql();
    const rows = (await sql`
      select sr.id, sr.activity_code, sr.meta, a.department, a.survey_config
      from survey_responses sr
      join activities a on upper(a.activity_code) = upper(sr.activity_code)
      where sr.id = ${responseId}
      limit 1
    `) as Array<Record<string, unknown>>;
    if (!rows.length) {
      return NextResponse.json({ error: 'ไม่พบคำตอบแบบประเมินนี้' }, { status: 404 });
    }
    const row = rows[0];
    if (!canAccessDepartment(admin, String(row.department || ''))) {
      return NextResponse.json({ error: 'ไม่มีสิทธิ์จัดการกิจกรรมของสังกัดนี้' }, { status: 403 });
    }

    const meta = (row.meta && typeof row.meta === 'object' ? { ...(row.meta as Record<string, unknown>) } : {});
    const proofPath = typeof meta.externalProofPath === 'string' ? meta.externalProofPath : '';
    const cfg = (row.survey_config && typeof row.survey_config === 'object' ? row.survey_config : null) as SurveyConfig | null;

    let verification: Record<string, unknown>;
    if (action === 'ai') {
      if (!proofPath) {
        return NextResponse.json({ error: 'คำตอบนี้ไม่มีภาพหลักฐานให้ตรวจสอบ' }, { status: 400 });
      }
      const res = await verifyExternalProofScreenshot({
        proofPath,
        activityCode: String(row.activity_code),
        expectedProvider: cfg?.externalForm?.provider,
        expectedTitle: cfg?.externalForm?.detectedTitle || cfg?.title,
        excludeResponseId: responseId,
      });
      verification = { ...res };
    } else {
      const prev =
        meta.externalProofVerification && typeof meta.externalProofVerification === 'object'
          ? (meta.externalProofVerification as Record<string, unknown>)
          : {};
      verification = {
        ...prev,
        verdict: action === 'approve' ? 'verified' : 'suspicious',
        confidence: 1,
        reason:
          action === 'approve'
            ? `ยืนยันผ่านโดยแอดมิน (${admin.email})`
            : `ติดธงรอตรวจสอบโดยแอดมิน (${admin.email})`,
        verifiedAt: new Date().toISOString(),
        reviewedBy: admin.email,
      };
    }

    meta.externalProofVerification = verification;
    await sql`update survey_responses set meta = ${JSON.stringify(meta)}::jsonb where id = ${responseId}`;

    return NextResponse.json({ ok: true, verification });
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[api/admin/surveys/verify-proof] error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'ตรวจสอบหลักฐานไม่สำเร็จ' },
      { status: 500 }
    );
  }
}
