import 'server-only';
import { NextResponse } from 'next/server';
import { dataUrlVersion, decodeDataUrl } from '@/lib/inlineMediaCore';

/**
 * ส่งรูปจาก data: URL เป็นไฟล์ — เวอร์ชันในลิงก์ตรงกับรูปปัจจุบัน → แคชถาวร (immutable)
 * เวอร์ชันเก่า → ส่งรูปปัจจุบันแต่แคชสั้น
 */
export function dataUrlImageResponse(url: string | null | undefined, version: string): NextResponse {
  const decoded = url ? decodeDataUrl(url) : null;
  if (!url || !decoded) return new NextResponse(null, { status: 404, headers: { 'Cache-Control': 'public, max-age=60' } });
  const current = dataUrlVersion(url) === version;
  const cacheHeader = current
    ? 'public, max-age=31536000, immutable'
    : 'public, max-age=60, s-maxage=60';
  return new NextResponse(new Uint8Array(Buffer.from(decoded.base64, 'base64')), {
    headers: {
      'Content-Type': decoded.mime,
      'Cache-Control': cacheHeader,
      'CDN-Cache-Control': cacheHeader,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

const BANNER_PATH = /^\/api\/media\/activity-banner\/([^/]+)\/[a-z0-9]+$/;

/**
 * รายการกิจกรรมของแอดมินส่งแบนเนอร์เป็นลิงก์ /api/media/... (ไม่ใช่ base64)
 * ถ้าฟอร์มส่งลิงก์นั้นกลับมาตอนบันทึก → แปลงกลับเป็นรูปจริงในฐานข้อมูล ไม่ให้เก็บลิงก์ที่ชี้หาตัวเอง
 * คืน undefined ถ้าค่าไม่ใช่ลิงก์แบบนี้ (ใช้ค่าที่ส่งมาตามปกติ)
 */
export async function resolveBannerLinkInput(value: unknown): Promise<string | null | undefined> {
  if (typeof value !== 'string') return undefined;
  const m = BANNER_PATH.exec(value.trim());
  if (!m) return undefined;
  const code = decodeURIComponent(m[1]).toUpperCase();
  const { getSql } = await import('@/lib/db');
  const [row] = (await getSql()`select banner_url from activities where upper(activity_code) = ${code} limit 1`) as Array<{
    banner_url: string | null;
  }>;
  return row?.banner_url ?? null;
}
