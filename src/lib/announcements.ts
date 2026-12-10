/** ประกาศในระบบสมัคร (ฝั่งเซิร์ฟเวอร์ / Neon) */
import 'server-only';
import { NextResponse } from 'next/server';
import { ApiAuthError } from '@/lib/apiAuth';
import { DbNotConfiguredError, getSql } from '@/lib/db';
import type { Announcement, AnnouncementAudience } from '@/lib/announcementShared';

/** ช่องสัญญาณเรียลไทม์ของประกาศ — หน้าที่แสดงประกาศฟังช่องนี้แล้วดึงใหม่ทันที */
export const ANNOUNCEMENT_CHANNEL = 'signup-announcements';

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

export const mapAnnouncement = (r: any): Announcement => ({
  id: Number(r.id),
  title: r.title,
  body: r.body ?? null,
  audience: r.audience as AnnouncementAudience,
  idPrefixes: r.id_prefixes ?? [],
  eventKey: r.event_key ?? null,
  formId: r.form_id ?? null,
  formSlug: r.form_slug ?? null,
  formTitle: r.form_title ?? null,
  pinned: Boolean(r.pinned),
  published: Boolean(r.published),
  createdAt: iso(r.created_at)!,
  updatedAt: iso(r.updated_at)!,
});

/** รหัสนักศึกษาจากอีเมล PSU (เช่น 6810210123@psu.ac.th) */
export const studentIdFromEmail = (email: string | null | undefined): string | null => {
  const mail = String(email || '').toLowerCase();
  return mail.endsWith('@psu.ac.th') && /^\d{8,12}@/.test(mail) ? mail.split('@')[0] : null;
};

/**
 * ประกาศที่ผู้ชมคนนี้ควรเห็น
 * - all: ทุกคน
 * - years: นักศึกษาที่รหัสขึ้นต้นตามที่กำหนด (ต้องเข้าสู่ระบบด้วยบัญชี PSU)
 * - event / form: เมื่อเปิดหน้าฟอร์มในงาน/ฟอร์มนั้น หรือเมื่อผู้ใช้มีใบสมัครที่ยังไม่ยกเลิกในงาน/ฟอร์มนั้น
 */
export async function listAnnouncementsFor(viewer: {
  uid: string | null;
  studentId: string | null;
  formId?: string | null;
  eventKey?: string | null;
}): Promise<Announcement[]> {
  const { uid, studentId } = viewer;
  const formId = viewer.formId ?? null;
  const eventKey = viewer.eventKey ?? null;
  const rows = await getSql()`
    select a.*, f.slug as form_slug, f.title as form_title
    from signup_announcements a
    left join signup_forms f on f.id = a.form_id
    where a.published and (
      a.audience = 'all'
      or (a.audience = 'years' and ${studentId}::text is not null
          and exists (select 1 from unnest(a.id_prefixes) p where ${studentId}::text like p || '%'))
      or (a.audience = 'event' and (
            a.event_key = ${eventKey}::text
            or exists (
              select 1 from signup_applications x join signup_forms y on y.id = x.form_id
              where y.event_key = a.event_key
                and x.status <> 'cancelled'
                and (
                  (${uid}::text is not null and x.firebase_uid = ${uid}::text)
                  or (${studentId}::text is not null and x.student_id = ${studentId}::text)
                ))))
      or (a.audience = 'form' and (
            a.form_id = ${formId}::uuid
            or exists (
              select 1 from signup_applications x
              where x.form_id = a.form_id
                and x.status <> 'cancelled'
                and (
                  (${uid}::text is not null and x.firebase_uid = ${uid}::text)
                  or (${studentId}::text is not null and x.student_id = ${studentId}::text)
                ))))
    )
    order by a.pinned desc, a.created_at desc
    limit 20
  `;
  return rows.map(mapAnnouncement);
}

/** ทั้งหมด (สำหรับแอดมิน) */
export async function listAllAnnouncements(): Promise<Announcement[]> {
  const rows = await getSql()`
    select a.*, f.slug as form_slug, f.title as form_title
    from signup_announcements a
    left join signup_forms f on f.id = a.form_id
    order by a.pinned desc, a.created_at desc
    limit 200
  `;
  return rows.map(mapAnnouncement);
}

/** ตรวจ/ทำความสะอาดข้อมูลประกาศจากแอดมิน */
export function cleanAnnouncementInput(b: Record<string, unknown>):
  | { ok: true; value: { title: string; body: string | null; audience: AnnouncementAudience; idPrefixes: string[]; eventKey: string | null; formId: string | null; pinned: boolean; published: boolean } }
  | { ok: false; error: string } {
  const title = String(b.title ?? '').trim().slice(0, 150);
  if (!title) return { ok: false, error: 'กรุณาใส่หัวข้อประกาศ' };
  const body = String(b.body ?? '').trim().slice(0, 4000) || null;
  const audience = (['all', 'years', 'event', 'form'] as const).includes(b.audience as AnnouncementAudience)
    ? (b.audience as AnnouncementAudience)
    : 'all';
  const idPrefixes = Array.isArray(b.idPrefixes)
    ? [...new Set(b.idPrefixes.map((p) => String(p).trim()).filter((p) => /^\d{1,6}$/.test(p)))].slice(0, 12)
    : [];
  const eventKey = typeof b.eventKey === 'string' && /^[a-z0-9-]{3,40}$/.test(b.eventKey) ? b.eventKey : null;
  const formId = typeof b.formId === 'string' && /^[0-9a-f-]{36}$/i.test(b.formId) ? b.formId : null;
  if (audience === 'years' && idPrefixes.length === 0) return { ok: false, error: 'กรุณาเลือกชั้นปี (รหัสนักศึกษาขึ้นต้น) อย่างน้อย 1 รุ่น' };
  if (audience === 'event' && !eventKey) return { ok: false, error: 'กรุณาเลือกงาน' };
  if (audience === 'form' && !formId) return { ok: false, error: 'กรุณาเลือกฟอร์ม' };
  return {
    ok: true,
    value: {
      title,
      body,
      audience,
      idPrefixes: audience === 'years' ? idPrefixes : [],
      eventKey: audience === 'event' ? eventKey : null,
      formId: audience === 'form' ? formId : null,
      pinned: b.pinned === true,
      published: b.published !== false,
    },
  };
}

/** แปลง error เป็น response ของ API แอดมิน */
export const failAnnouncement = (err: any) => {
  if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
  if (err instanceof DbNotConfiguredError) return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูล' }, { status: 503 });
  console.error('[api/admin/announcements]', err);
  return NextResponse.json({ error: 'เกิดข้อผิดพลาด' }, { status: 500 });
};
