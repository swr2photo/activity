import { NextRequest, NextResponse } from 'next/server';
import { Readable } from 'stream';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { getSql } from '@/lib/db';
import { getAdminBucket } from '@/lib/firebaseAdmin';
import { canAccessDepartment } from '@/types/admin';
import { SURVEY_FILE_PREFIX, surveyFileName } from '@/lib/surveyModel';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const INLINE = /^(image\/(png|jpe?g|webp|gif)|application\/pdf)$/i;

/**
 * GET /api/admin/surveys/file?path=survey-uploads/<รหัส>/<uid>/<ไฟล์>
 * เปิดไฟล์ที่ผู้ตอบแบบประเมินอัปโหลด — เฉพาะผู้ดูแลที่มีสิทธิ์ในกิจกรรมนั้น
 */
export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdminToken(req);
    const path = (req.nextUrl.searchParams.get('path') || '').replace(/\\/g, '/');
    const m = new RegExp(`^${SURVEY_FILE_PREFIX}([A-Z0-9_-]{1,40})/[^/]+/[^/]+$`).exec(path);
    if (!m || path.includes('..')) return NextResponse.json({ error: 'ไฟล์ไม่ถูกต้อง' }, { status: 400 });
    const [act] = (await getSql()`select department from activities where upper(activity_code) = ${m[1]} limit 1`) as Array<{ department: string }>;
    if (!act) return NextResponse.json({ error: 'ไม่พบกิจกรรม' }, { status: 404 });
    if (!canAccessDepartment(admin, act.department)) return NextResponse.json({ error: 'ไม่มีสิทธิ์เปิดไฟล์นี้' }, { status: 403 });

    const file = getAdminBucket().file(path);
    const [meta] = await file.getMetadata();
    const type = String(meta.contentType || 'application/octet-stream');
    const inline = INLINE.test(type);
    const name = surveyFileName(path);
    return new NextResponse(Readable.toWeb(file.createReadStream()) as ReadableStream, {
      headers: {
        'Content-Type': inline ? type : 'application/octet-stream',
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name)}`,
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'",
        'Cache-Control': 'private, no-store',
        ...(meta.size ? { 'Content-Length': String(meta.size) } : {}),
      },
    });
  } catch (err) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    if ((err as { code?: number })?.code === 404) return NextResponse.json({ error: 'ไม่พบไฟล์' }, { status: 404 });
    console.error('[api/admin/surveys/file]', err);
    return NextResponse.json({ error: 'เปิดไฟล์ไม่สำเร็จ' }, { status: 500 });
  }
}
