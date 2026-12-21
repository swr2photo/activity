import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { canAccessDepartment } from '@/types/admin';
import { getSql, isDbConfigured } from '@/lib/db';
import {
  getResponseSheetServiceAccountEmail,
  readExternalResponseSheetFull,
} from '@/lib/externalSheetVerify';
import {
  clearSheetAutoSyncCooldown,
  generateSheetWebhookSecret,
  syncExternalResponseSheetForActivity,
} from '@/lib/externalSheetAutoSync';
import type { ExternalFormConfig } from '@/lib/externalSurveyCore';
import type { SurveyConfig } from '@/lib/surveyModel';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/admin/surveys/verify-sheet — คืนค่าอีเมล Service Account เพื่อให้แอดมินคัดลอกไปแชร์ Viewer ใน Google Sheet */
export async function GET(req: NextRequest) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    return NextResponse.json(
      { serviceAccountEmail: getResponseSheetServiceAccountEmail() },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'เกิดข้อผิดพลาด' }, { status: 500 });
  }
}

/**
 * POST /api/admin/surveys/verify-sheet
 * อ่าน/แนบลิงก์/ซิงก์คำตอบจาก Google Sheet เก็บคำตอบของฟอร์มภายนอก
 * - preview (importResponses = false): ตรวจหัวคำถาม จำนวนแถว จำนวนผู้เข้าร่วมที่จับคู่ได้
 * - import (importResponses = true): บันทึกลิงก์ + สร้างคำถาม (ถ้าต้องการ) + นำเข้าคำตอบจริง + เปิดซิงก์อัตโนมัติ
 * - toggleAutoSync = true: เปิด/ปิดการดึงข้อมูลอัตโนมัติทันทีโดยไม่ต้องอ่านชีตใหม่
 * - ensureWebhookSecret / regenerateWebhookSecret: สร้างหรือรีเซ็ตรหัสลับสำหรับ Google Apps Script Webhook
 */
export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'ระบบฐานข้อมูลยังไม่พร้อมใช้งาน' }, { status: 503 });
    }

    const body = (await req.json().catch(() => null)) as {
      activityCode?: string;
      sheetUrl?: string;
      importResponses?: boolean;
      saveSheetLink?: boolean;
      createQuestionsFromSheet?: boolean;
      importAllRespondents?: boolean;
      autoSyncSheet?: boolean;
      toggleAutoSync?: boolean;
      ensureWebhookSecret?: boolean;
      regenerateWebhookSecret?: boolean;
    } | null;

    const activityCode = String(body?.activityCode || '').trim().toUpperCase();
    const overrideSheetUrl = String(body?.sheetUrl || '').trim();

    // กรณีทดสอบอ่านชีตจากหน้า Builder ก่อนบันทึกกิจกรรม (ส่งมาเฉพาะ sheetUrl)
    if (!activityCode && overrideSheetUrl) {
      const full = await readExternalResponseSheetFull(overrideSheetUrl);
      return NextResponse.json(
        {
          ok: true,
          sheetTitle: full.sheetTitle,
          firstTabTitle: full.firstTabTitle,
          selectedTabGid: full.selectedTabGid,
          serviceAccountEmail: full.serviceAccountEmail,
          rowCount: full.rowCount,
          questionColumnsCount: full.parsed.fields.length,
          uniqueStudentIds: full.studentIds.size,
          uniqueEmails: full.emails.size,
          detectedQuestions: full.parsed.fields.slice(0, 20).map((f) => ({
            fieldId: f.fieldId,
            label: f.label,
            type: f.inferredType,
          })),
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (!activityCode) {
      return NextResponse.json({ error: 'กรุณาระบุรหัสกิจกรรมหรือลิงก์ชีต' }, { status: 400 });
    }

    const sql = getSql();
    const actRows = (await sql`
      select id, activity_code, department, survey_config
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

    // Fast-path: อัปเดตเฉพาะการเปิด-ปิด Auto-Sync หรือสร้าง/รีเซ็ต Webhook Secret โดยไม่ต้องเรียก Google Sheets API
    const isConfigOnlyAction =
      body?.importResponses !== true &&
      body?.saveSheetLink !== true &&
      (body?.toggleAutoSync === true ||
        body?.ensureWebhookSecret === true ||
        body?.regenerateWebhookSecret === true);

    if (isConfigOnlyAction) {
      const cfg = (
        act.survey_config && typeof act.survey_config === 'object' ? act.survey_config : null
      ) as SurveyConfig | null;
      const prevExt = cfg?.externalForm;
      const existingSheetUrl = (overrideSheetUrl || prevExt?.responseSheetUrl || '').trim();
      if (!existingSheetUrl) {
        return NextResponse.json(
          { error: 'กรุณาบันทึกลิงก์ Google Sheet ให้กิจกรรมนี้ก่อนตั้งค่าการซิงก์อัตโนมัติ' },
          { status: 400 }
        );
      }

      const prevSecret =
        typeof prevExt?.sheetWebhookSecret === 'string' && prevExt.sheetWebhookSecret.trim()
          ? prevExt.sheetWebhookSecret.trim()
          : '';
      const nextSecret = body?.regenerateWebhookSecret
        ? generateSheetWebhookSecret()
        : prevSecret || generateSheetWebhookSecret();
      const nextAutoSync =
        typeof body?.autoSyncSheet === 'boolean'
          ? body.autoSyncSheet
          : prevExt?.autoSyncSheet !== false;

      const nextExt: ExternalFormConfig = {
        enabled: Boolean(prevExt?.enabled),
        provider: prevExt?.provider || 'google_forms',
        mode: prevExt?.mode || 'direct_gate',
        formUrl: prevExt?.formUrl || '',
        ...prevExt,
        responseSheetUrl: existingSheetUrl,
        autoSyncSheet: nextAutoSync,
        sheetWebhookSecret: nextSecret,
      };
      const nextCfg: SurveyConfig = {
        ...(cfg || { enabled: false, questions: [] }),
        externalForm: nextExt,
      };

      await sql`
        update activities
        set survey_config = ${JSON.stringify(nextCfg)}::jsonb,
            updated_at = now()
        where id = ${String(act.id)}
      `;
      clearSheetAutoSyncCooldown(activityCode);

      return NextResponse.json(
        {
          ok: true,
          autoSyncSheet: nextAutoSync,
          sheetWebhookSecret: nextSecret,
          updatedSurveyConfig: nextCfg,
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const result = await syncExternalResponseSheetForActivity({
      activityCode,
      sheetUrlOverride: overrideSheetUrl || undefined,
      importResponses: body?.importResponses === true,
      saveSheetLink: body?.saveSheetLink === true,
      createQuestionsFromSheet: body?.createQuestionsFromSheet,
      importAllRespondents: body?.importAllRespondents,
      autoSyncSheet: typeof body?.autoSyncSheet === 'boolean' ? body.autoSyncSheet : undefined,
      regenerateWebhookSecret: body?.regenerateWebhookSecret === true,
      onlyIfChanged: false,
      actorEmail: admin.email || admin.uid,
    });

    if (body?.importResponses === true || body?.saveSheetLink === true) {
      clearSheetAutoSyncCooldown(activityCode);
    }

    return NextResponse.json(
      {
        ok: true,
        sheetTitle: result.sheetTitle,
        firstTabTitle: result.firstTabTitle,
        selectedTabGid: result.selectedTabGid,
        serviceAccountEmail: result.serviceAccountEmail,
        rowCount: result.rowCount,
        uniqueRespondentCount: result.uniqueRespondentCount,
        questionColumnsCount: result.questionColumnsCount,
        mappedQuestionsCount: result.mappedQuestionsCount,
        existingQuestionsCount: result.existingQuestionsCount,
        willCreateQuestions: result.willCreateQuestions,
        questionsCreated: result.questionsCreated,
        matchedRegisteredCount: result.matchedRegisteredCount,
        additionalSheetOnlyCount: result.additionalSheetOnlyCount,
        existingNativeProtected: result.existingNativeProtected,
        matchedCount: result.matchedCount,
        imported: result.imported,
        updated: result.updated,
        skippedExistingNative: result.skippedExistingNative,
        autoSyncSheet: result.autoSyncSheet,
        lastSheetSyncedAt: result.lastSheetSyncedAt,
        sheetWebhookSecret: result.sheetWebhookSecret,
        matchedPending: result.matchedPending,
        detectedQuestions: result.detectedQuestions,
        ...(result.updatedSurveyConfig ? { updatedSurveyConfig: result.updatedSurveyConfig } : {}),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[api/admin/surveys/verify-sheet] error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'ตรวจสอบชีตปลายทางไม่สำเร็จ' },
      { status: 500 }
    );
  }
}
