import { NextRequest, NextResponse } from 'next/server';
import { verifyUserToken } from '../../../lib/apiAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    await verifyUserToken(request);
  } catch {
    return NextResponse.json(
      { error: 'กรุณาเข้าสู่ระบบก่อนดาวน์โหลดไฟล์' },
      { status: 401 }
    );
  }

  const { searchParams } = new URL(request.url);
  const encodedUrl = searchParams.get('file');

  if (!encodedUrl) {
    return NextResponse.json({ error: 'Missing file parameter' }, { status: 400 });
  }

  try {
    const fileUrl = Buffer.from(encodedUrl, 'base64').toString('utf-8');
    const parsedUrl = new URL(fileUrl);

    // ตรวจ hostname แบบตรงตัวและต้องเป็น HTTPS เท่านั้น ป้องกัน SSRF
    if (
      parsedUrl.protocol !== 'https:' ||
      parsedUrl.hostname.toLowerCase() !== 'firebasestorage.googleapis.com'
    ) {
      return NextResponse.json({ error: 'Unauthorized download source' }, { status: 403 });
    }
    // เฉพาะ bucket ของโปรเจกต์นี้ — ไม่เป็นตัวกลางดึงไฟล์จาก Firebase โปรเจกต์อื่น
    const bucket = (process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || '').trim();
    if (bucket && !parsedUrl.pathname.startsWith(`/v0/b/${bucket}/o/`)) {
      return NextResponse.json({ error: 'Unauthorized download source' }, { status: 403 });
    }

    // ไม่ตาม redirect (กัน SSRF ผ่าน 3xx ไปยังโฮสต์อื่น)
    const response = await fetch(parsedUrl, { redirect: 'error' });
    if (!response.ok || !response.body) {
      return NextResponse.json({ error: 'Failed to fetch file from storage' }, { status: response.status || 502 });
    }

    const contentType = (response.headers.get('Content-Type') || 'application/octet-stream').toLowerCase();
    // เปิดในเบราว์เซอร์ได้เฉพาะชนิดที่ไม่รันสคริปต์ — ชนิดอื่น (HTML, SVG, XML ฯลฯ) บังคับดาวน์โหลด
    // เดิมส่งผ่าน Content-Type เดิมแบบ inline → ไฟล์ HTML/SVG ที่อัปโหลดไว้ทำงานบนโดเมนเราได้ (stored XSS)
    const inlineSafe = /^(image\/(png|jpe?g|gif|webp|avif)|application\/pdf|text\/plain|video\/mp4|audio\/mpeg)\b/.test(
      contentType
    );
    const rawName = parsedUrl.pathname.split('/o/')[1] || 'download';
    const fileName = decodeURIComponent(rawName).split('/').pop() || 'download';
    const asciiName = fileName.replace(/[^\w.-]+/g, '_').slice(0, 150) || 'download';

    // Stream ตรงไม่โหลดทั้งไฟล์เข้า RAM 512MB และใช้ private cache สำหรับ endpoint ที่ต้อง auth
    return new NextResponse(response.body, {
      status: 200,
      headers: {
        'Content-Type': inlineSafe ? contentType : 'application/octet-stream',
        'Content-Disposition': `${inlineSafe ? 'inline' : 'attachment'}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "sandbox; default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'",
        'Cache-Control': 'private, max-age=3600',
      },
    });
  } catch (err: any) {
    console.error('[api/download]', err);
    return NextResponse.json({ error: 'Download failed' }, { status: 500 });
  }
}
