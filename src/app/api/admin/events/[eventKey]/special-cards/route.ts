import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { DbNotConfiguredError } from '@/lib/db';
import { slugifyEventKey } from '@/lib/signup';
import {
  addSpecialCards,
  deleteSpecialArt,
  deleteSpecialCard,
  deleteSpecialCardPhoto,
  deleteSpecialType,
  getEventBaseDesign,
  listSpecialCards,
  listSpecialTypes,
  makeSpecialCardToken,
  saveSpecialArt,
  saveSpecialCardPhoto,
  saveSpecialType,
  specialPhotoUrls,
  updateSpecialCard,
} from '@/lib/specialCards';
import { normalizeSpecialPerson, normalizeSpecialType, type SpecialCard } from '@/lib/specialCardDesign';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ eventKey: string }> };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const fail = (err: unknown) => {
  if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
  if (err instanceof DbNotConfiguredError) return NextResponse.json({ error: 'ยังไม่ได้ตั้งค่าฐานข้อมูล' }, { status: 503 });
  console.error('[api/admin/events/special-cards]', err);
  return NextResponse.json({ error: 'เกิดข้อผิดพลาด' }, { status: 500 });
};

async function snapshot(key: string, origin: string) {
  const [types, cards, baseDesign] = await Promise.all([listSpecialTypes(key), listSpecialCards(key), getEventBaseDesign(key)]);
  const typeMap = new Map(types.map((t) => [t.id, t]));
  const photos = await specialPhotoUrls(cards, typeMap);
  return {
    types,
    baseDesign,
    cards: cards.map((c: SpecialCard) => {
      const photoUrl = photos.get(c.id) ?? null;
      return {
        ...c,
        verifyUrl: `${origin}/card/${makeSpecialCardToken(c.id)}`,
        photoUrl,
        /** รูปนี้แอดมินอัปโหลดเอง (ลบได้) — ไม่ใช่รูปจากบัญชีผู้ใช้ */
        photoUploaded: Boolean(photoUrl && /[?&]v=u\d+/.test(photoUrl)),
      };
    }),
  };
}

/** GET — ประเภทบัตรพิเศษ + บัตรที่ออกแล้วทั้งหมดของงาน (พร้อมลิงก์ QR ที่ลงลายเซ็นแล้ว) */
export async function GET(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const key = slugifyEventKey((await params).eventKey);
    if (!key) return NextResponse.json({ error: 'ไม่พบงาน' }, { status: 404 });
    return NextResponse.json(await snapshot(key, req.nextUrl.origin), { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return fail(err);
  }
}

/**
 * POST { action, ... }
 *  save_type   { id?, type }            สร้าง/แก้ประเภทบัตร
 *  delete_type { id }                   ลบประเภท (บัตรของประเภทนี้ถูกลบด้วย)
 *  add_cards   { typeId, people: [...] } ออกบัตรหลายใบ
 *  update_card { id, card }             แก้ข้อมูลบัตร / ยกเลิก-คืนสิทธิ์ (revoked)
 *  delete_card { id }
 *  save_art    { typeId, dataUrl }      อัปโหลดรูปลายกำหนดเองของประเภท (WebP/JPEG/PNG ย่อแล้ว)
 *  delete_art  { typeId }
 *  save_photo  { id, dataUrl }          อัปโหลดรูปโปรไฟล์ให้บัตรใบนี้ (ใช้ก่อนรูปจากบัญชี)
 *  delete_photo { id }
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_signup_forms' });
    const key = slugifyEventKey((await params).eventKey);
    if (!key) return NextResponse.json({ error: 'ไม่พบงาน' }, { status: 404 });
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const id = typeof b.id === 'string' && UUID_RE.test(b.id) ? b.id : null;
    const cardId = Number(b.id);

    switch (b.action) {
      case 'save_type': {
        const t = normalizeSpecialType(b.type);
        if (!t) return NextResponse.json({ error: 'กรุณาตั้งป้ายบนบัตร (เช่น STAFF)' }, { status: 422 });
        const saved = await saveSpecialType(key, id, t);
        if (!saved) return NextResponse.json({ error: 'ไม่พบประเภทบัตร' }, { status: 404 });
        break;
      }
      case 'delete_type':
        if (!id || !(await deleteSpecialType(key, id))) return NextResponse.json({ error: 'ไม่พบประเภทบัตร' }, { status: 404 });
        break;
      case 'add_cards': {
        const typeId = typeof b.typeId === 'string' && UUID_RE.test(b.typeId) ? b.typeId : null;
        const people = (Array.isArray(b.people) ? b.people : []).map(normalizeSpecialPerson).filter((p) => p !== null).slice(0, 300);
        if (!typeId) return NextResponse.json({ error: 'เลือกประเภทบัตรก่อน' }, { status: 422 });
        if (!people.length) return NextResponse.json({ error: 'กรอกชื่ออย่างน้อย 1 คน' }, { status: 422 });
        const added = await addSpecialCards(key, typeId, people);
        if (!added.length) return NextResponse.json({ error: 'ไม่พบประเภทบัตร' }, { status: 404 });
        break;
      }
      case 'update_card': {
        if (!Number.isSafeInteger(cardId) || cardId <= 0) return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
        const raw = (b.card && typeof b.card === 'object' ? b.card : {}) as Record<string, unknown>;
        const person = raw.name !== undefined ? normalizeSpecialPerson(raw) : null;
        if (raw.name !== undefined && !person) return NextResponse.json({ error: 'กรุณากรอกชื่อ' }, { status: 422 });
        const updated = await updateSpecialCard(key, cardId, {
          ...(person ?? {}),
          typeId: typeof raw.typeId === 'string' && UUID_RE.test(raw.typeId) ? raw.typeId : undefined,
          revoked: typeof raw.revoked === 'boolean' ? raw.revoked : undefined,
        });
        if (!updated) return NextResponse.json({ error: 'ไม่พบบัตร' }, { status: 404 });
        break;
      }
      case 'save_art': {
        const typeId = typeof b.typeId === 'string' && UUID_RE.test(b.typeId) ? b.typeId : null;
        if (!typeId) return NextResponse.json({ error: 'เลือกประเภทบัตรก่อน' }, { status: 422 });
        try {
          if (!(await saveSpecialArt(key, typeId, String(b.dataUrl || '')))) return NextResponse.json({ error: 'ไม่พบประเภทบัตร' }, { status: 404 });
        } catch (e) {
          return NextResponse.json({ error: e instanceof Error ? e.message : 'อัปโหลดรูปไม่สำเร็จ' }, { status: 422 });
        }
        break;
      }
      case 'delete_art': {
        const typeId = typeof b.typeId === 'string' && UUID_RE.test(b.typeId) ? b.typeId : null;
        if (!typeId || !(await deleteSpecialArt(key, typeId))) return NextResponse.json({ error: 'ไม่พบประเภทบัตร' }, { status: 404 });
        break;
      }
      case 'save_photo': {
        if (!Number.isSafeInteger(cardId) || cardId <= 0) return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
        try {
          if (!(await saveSpecialCardPhoto(key, cardId, String(b.dataUrl || '')))) return NextResponse.json({ error: 'ไม่พบบัตร' }, { status: 404 });
        } catch (e) {
          return NextResponse.json({ error: e instanceof Error ? e.message : 'อัปโหลดรูปไม่สำเร็จ' }, { status: 422 });
        }
        break;
      }
      case 'delete_photo':
        if (!Number.isSafeInteger(cardId) || !(await deleteSpecialCardPhoto(key, cardId))) {
          return NextResponse.json({ error: 'บัตรนี้ไม่มีรูปที่อัปโหลดไว้' }, { status: 404 });
        }
        break;
      case 'delete_card':
        if (!Number.isSafeInteger(cardId) || !(await deleteSpecialCard(key, cardId))) {
          return NextResponse.json({ error: 'ไม่พบบัตร' }, { status: 404 });
        }
        break;
      default:
        return NextResponse.json({ error: 'ไม่รู้จักคำสั่ง' }, { status: 400 });
    }
    return NextResponse.json(await snapshot(key, req.nextUrl.origin));
  } catch (err) {
    return fail(err);
  }
}
