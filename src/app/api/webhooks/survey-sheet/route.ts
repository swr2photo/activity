import { NextRequest, NextResponse } from 'next/server';
import { getSql, isDbConfigured } from '@/lib/db';
import {
  clearSheetAutoSyncCooldown,
  isActivitySheetAutoSyncEnabled,
  syncExternalResponseSheetForActivity,
  verifySheetWebhookToken,
} from '@/lib/externalSheetAutoSync';
import type { SurveyConfig } from '@/lib/surveyModel';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * POST /api/webhooks/survey-sheet
 * รับสัญญาณ Real-time จาก Google Apps Script (onFormSubmit / onChange)
 * เมื่อ Google Sheet คำตอบมีการเพิ่มหรือแก้ไขข้อมูล แล้วดึงเฉพาะส่วนที่เปลี่ยนเข้าฐานข้อมูลทันที
 * ยืนยันตัวตนด้วยรหัสลับเฉพาะกิจกรรม (sheetWebhookSecret) แบบ timingSafeEqual
 */
export async function POST(req: NextRequest) {
  try {
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'ระบบฐานข้อมูลยังไม่พร้อมใช้งาน' }, { status: 503 });
    }

    const body = (await req.json().catch(() => null)) as {
      code?: string;
      activityCode?: string;
      token?: string;
      secret?: string;
      source?: string;
    } | null;

    const activityCode = String(
      body?.code ||
        body?.activityCode ||
        req.nextUrl.searchParams.get('code') ||
        req.nextUrl.searchParams.get('activityCode') ||
        ''
    )
      .trim()
      .toUpperCase();

    const providedToken = String(
      body?.token ||
        body?.secret ||
        req.nextUrl.searchParams.get('token') ||
        req.headers.get('x-survey-webhook-token') ||
        ''
    ).trim();

    if (!activityCode || !providedToken) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const sql = getSql();
    const rows = (await sql`
      select survey_config
      from activities
      where upper(activity_code) = ${activityCode}
      limit 1
    `) as Array<{ survey_config?: SurveyConfig | null }>;

    if (!rows.length) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const cfg = rows[0].survey_config;
    const expectedSecret = cfg?.externalForm?.sheetWebhookSecret;
    if (!verifySheetWebhookToken(expectedSecret, providedToken)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!isActivitySheetAutoSyncEnabled(cfg)) {
      return NextResponse.json(
        {
          ok: true,
          skippedDisabled: true,
          message: 'การดึงข้อมูลอัตโนมัติของกิจกรรมนี้ถูกปิดไว้ชั่วคราว',
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    clearSheetAutoSyncCooldown(activityCode);
    const result = await syncExternalResponseSheetForActivity({
      activityCode,
      importResponses: true,
      saveSheetLink: true,
      onlyIfChanged: true,
      actorEmail: body?.source ? `webhook:${String(body.source).slice(0, 40)}` : 'sheet-webhook',
    });

    return NextResponse.json(
      {
        ok: true,
        activityCode: result.activityCode,
        changed: result.changed,
        skippedUnchanged: result.skippedUnchanged,
        rowCount: result.rowCount,
        imported: result.imported,
        updated: result.updated,
        skippedExistingNative: result.skippedExistingNative,
        syncedAt: result.lastSheetSyncedAt,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('[POST /api/webhooks/survey-sheet] error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'ไม่สามารถซิงก์ข้อมูลจากชีตได้' },
      { status: 500 }
    );
  }
}
