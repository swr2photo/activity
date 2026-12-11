import { NextRequest, NextResponse } from 'next/server';
import { isDbConfigured } from '@/lib/db';
import { dispatchSurveyReminders } from '@/lib/userNotify';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * GET /api/cron/notifications — Vercel Cron (วันละครั้ง ดู vercel.json) ส่งแจ้งเตือนแบบประเมินที่ถึงเวลา
 * ต้องตั้ง CRON_SECRET ใน Vercel — Vercel จะส่ง Authorization: Bearer <CRON_SECRET> มาเอง (ไม่ตั้ง = ตอบ 401 ทุกครั้ง)
 * (ระหว่างวันยังมีการส่งตามจังหวะการใช้งานเว็บผ่าน /api/me/notifications ด้วย)
 */
export async function GET(req: NextRequest) {
  // ต้องมี CRON_SECRET เสมอ — ถ้ายังไม่ได้ตั้ง ปิดทางนี้ไว้ (ระหว่างวันยังส่งตามการใช้งานเว็บได้ตามปกติ)
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  if (!isDbConfigured() || process.env.VERCEL_ENV !== 'production') return NextResponse.json({ sent: 0, skipped: true });
  try {
    const r = await dispatchSurveyReminders({ limit: 300 });
    return NextResponse.json(r, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[api/cron/notifications]', err);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
