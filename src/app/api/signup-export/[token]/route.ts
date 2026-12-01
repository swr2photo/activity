import { NextRequest, NextResponse } from 'next/server';
import { getSql, isDbConfigured } from '@/lib/db';
import { mapApplication, mapForm } from '@/lib/signup';
import { formatAnswerForDisplay } from '@/lib/surveyModel';
import { formatThai } from '@/lib/datetime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ token: string }> };

const STATUS_TH: Record<string, string> = { submitted: 'รอตรวจ', approved: 'อนุมัติ', rejected: 'ไม่ผ่าน', cancelled: 'ยกเลิก' };

const cell = (v: unknown) => {
  let s = String(v ?? '');
  // กันสูตรอันตรายใน Sheets/Excel (CSV injection)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};
const when = (iso: string | null) => (iso ? formatThai(new Date(iso), { dateStyle: 'short', timeStyle: 'short' }) : '');

/**
 * GET /api/signup-export/:token — ข้อมูลผู้สมัครแบบ CSV สำหรับ Google Sheets
 *   ใน Google Sheets: =IMPORTDATA("<ลิงก์นี้>")  (Sheets ดึงข้อมูลใหม่อัตโนมัติเป็นระยะ)
 *   ?all=1 รวมผู้ที่ยกเลิก / ?bom=1 สำหรับเปิดด้วย Excel
 * ลิงก์นี้เป็นความลับ — แอดมินสร้างใหม่/ปิดได้ในหน้าตั้งค่าฟอร์ม
 */
export async function GET(req: NextRequest, { params }: Ctx) {
  const { token } = await params;
  if (!isDbConfigured() || !/^[A-Za-z0-9_-]{24,64}$/.test(token)) {
    return new NextResponse('not found', { status: 404 });
  }
  try {
    const sql = getSql();
    const [row] = await sql`select * from signup_forms where export_token = ${token}`;
    if (!row) return new NextResponse('not found', { status: 404 });
    const form = mapForm(row);
    const includeCancelled = req.nextUrl.searchParams.get('all') === '1';

    const [apps, pairs] = await Promise.all([
      sql`select * from signup_applications where form_id = ${form.id} order by created_at`,
      form.eventKey && (form.role === 'junior' || form.role === 'senior')
        ? sql`
            select m.junior_app_id, m.senior_app_id,
                   coalesce(j.first_name, '') || ' ' || coalesce(j.last_name, '') as junior_name,
                   coalesce(s.first_name, '') || ' ' || coalesce(s.last_name, '') as senior_name
            from event_matches m
            join signup_applications j on j.id = m.junior_app_id
            join signup_applications s on s.id = m.senior_app_id
            where m.event_key = ${form.eventKey}
          `
        : Promise.resolve([]),
    ]);

    const pairOf = new Map<number, string[]>();
    for (const p of pairs as any[]) {
      if (form.role === 'junior') pairOf.set(Number(p.junior_app_id), [p.senior_name.trim()]);
      else {
        const k = Number(p.senior_app_id);
        pairOf.set(k, [...(pairOf.get(k) ?? []), p.junior_name.trim()]);
      }
    }

    const qs = form.form.questions;
    const header = [
      'ลำดับ',
      'รหัสนักศึกษา',
      'คำนำหน้า',
      'ชื่อ',
      'นามสกุล',
      'อีเมล',
      ...(form.rsvpEnabled ? ['เข้าร่วม'] : []),
      'สถานะ',
      'สมัครเมื่อ',
      'แก้ไขล่าสุด',
      'เช็กอินหน้างาน',
      ...(form.role === 'junior' ? ['พี่รหัส'] : form.role === 'senior' ? ['น้องรหัส'] : []),
      ...qs.map((q) => q.question),
    ];

    const lines = [header.map(cell).join(',')];
    let n = 0;
    for (const r of apps as any[]) {
      const a = mapApplication(r);
      if (a.status === 'cancelled' && !includeCancelled) continue;
      n++;
      lines.push(
        [
          n,
          a.studentId,
          a.title,
          a.firstName,
          a.lastName,
          a.email,
          ...(form.rsvpEnabled ? [a.attending ? 'เข้าร่วม' : 'ไม่เข้าร่วม'] : []),
          STATUS_TH[a.status] ?? a.status,
          when(a.createdAt),
          when(a.updatedAt),
          when(a.checkedInAt),
          ...(form.role === 'junior' || form.role === 'senior' ? [(pairOf.get(a.id) ?? []).join(', ')] : []),
          ...qs.map((q) => formatAnswerForDisplay(q, a.answers[q.id], a.otherAnswers[q.id])),
        ]
          .map(cell)
          .join(',')
      );
    }

    const bom = req.nextUrl.searchParams.get('bom') === '1' ? '﻿' : '';
    return new NextResponse(bom + lines.join('\n'), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `inline; filename="${form.slug}.csv"`,
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex',
      },
    });
  } catch (err) {
    console.error('[api/signup-export]', err);
    return new NextResponse('error', { status: 500 });
  }
}
