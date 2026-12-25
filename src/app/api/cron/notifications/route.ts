import { NextRequest, NextResponse } from 'next/server';
import { isDbConfigured } from '@/lib/db';
import { autoSyncAllLinkedResponseSheets } from '@/lib/externalSheetAutoSync';
import { dispatchSurveyReminders } from '@/lib/userNotify';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * GET /api/cron/notifications — เรียกตามกำหนดเวลา (เช่น Cron/Automation บนฐาน วันละครั้ง)
 * 1) ส่งแจ้งเตือนแบบประเมินที่ถึงเวลา
 * 2) ซิงก์คำตอบอัตโนมัติจาก Google Sheet ของทุกกิจกรรมที่เปิด autoSyncSheet ไว้
 * ต้องตั้ง CRON_SECRET ใน env — ผู้เรียกต้องส่ง Authorization: Bearer <CRON_SECRET> (ไม่ตั้ง = ตอบ 401 ทุกครั้ง)
 */
export async function GET(req: NextRequest) {
  // ต้องมี CRON_SECRET เสมอ — ถ้ายังไม่ได้ตั้ง ปิดทางนี้ไว้ (ระหว่างวันยังส่งตามการใช้งานเว็บได้ตามปกติ)
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const isProd = process.env.NODE_ENV === 'production' && (!process.env.VERCEL_ENV || process.env.VERCEL_ENV === 'production');
  if (!isDbConfigured() || !isProd) return NextResponse.json({ sent: 0, skipped: true });
  try {
    const [reminders, sheetSync] = await Promise.all([
      dispatchSurveyReminders({ limit: 300 }),
      autoSyncAllLinkedResponseSheets({ limit: 30, actorEmail: 'cron-auto-sync' }),
    ]);
    return NextResponse.json(
      { ...reminders, sheetSync },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('[api/cron/notifications]', err);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
