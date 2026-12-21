import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { getSql, isDbConfigured } from '@/lib/db';
import type { ExternalFormConfig } from '@/lib/externalSurveyCore';
import type { SurveyQuestion, SurveySection } from '@/lib/surveyModel';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SETTINGS_KEY = 'survey_presets';
const MAX_PRESETS = 30;

export interface SurveyPresetItem {
  id: string;
  name: string;
  description?: string;
  department?: string;
  title?: string;
  surveyDescription?: string;
  privacyNote?: string;
  sections?: SurveySection[];
  questions: SurveyQuestion[];
  externalForm?: ExternalFormConfig;
  createdBy: string;
  createdAt: string;
}

async function readPresets(): Promise<SurveyPresetItem[]> {
  const sql = getSql();
  const rows = (await sql`
    select value from site_settings where key = ${SETTINGS_KEY} limit 1
  `) as Array<{ value: unknown }>;
  const raw = rows[0]?.value as { items?: SurveyPresetItem[] } | SurveyPresetItem[] | undefined;
  if (Array.isArray(raw)) return raw;
  if (raw && Array.isArray(raw.items)) return raw.items;
  return [];
}

async function savePresets(items: SurveyPresetItem[], updatedBy: string): Promise<void> {
  const sql = getSql();
  await sql`
    insert into site_settings (key, value, updated_by, updated_at)
    values (${SETTINGS_KEY}, ${JSON.stringify({ items })}::jsonb, ${updatedBy}, now())
    on conflict (key) do update set
      value = excluded.value,
      updated_by = excluded.updated_by,
      updated_at = now()
  `;
}

/** GET /api/admin/surveys/presets — รายการคลังแม่แบบแบบประเมิน & Mapping ที่บันทึกไว้ */
export async function GET(req: NextRequest) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    if (!isDbConfigured()) return NextResponse.json({ presets: [] });
    const presets = await readPresets();
    return NextResponse.json({ presets }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[api/admin/surveys/presets] GET error:', err);
    return NextResponse.json({ error: 'โหลดคลังแม่แบบไม่สำเร็จ' }, { status: 500 });
  }
}

/** POST /api/admin/surveys/presets — บันทึกชุดแบบประเมินและ External Mapping ปัจจุบันลงคลังแม่แบบ */
export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'ระบบฐานข้อมูลยังไม่พร้อมใช้งาน' }, { status: 503 });
    }

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const name = String(body?.name || '').trim().slice(0, 120);
    if (!name) {
      return NextResponse.json({ error: 'กรุณาตั้งชื่อแม่แบบ' }, { status: 400 });
    }

    const questions = Array.isArray(body?.questions) ? (body.questions as SurveyQuestion[]) : [];
    const externalForm =
      body?.externalForm && typeof body.externalForm === 'object'
        ? (body.externalForm as ExternalFormConfig)
        : undefined;

    if (questions.length === 0 && !externalForm?.enabled) {
      return NextResponse.json({ error: 'ต้องมีคำถามอย่างน้อย 1 ข้อ หรือเปิดเชื่อมฟอร์มภายนอกไว้' }, { status: 400 });
    }

    const actorEmail = admin.email || admin.uid || 'admin';
    const existing = await readPresets();
    const item: SurveyPresetItem = {
      id: randomUUID(),
      name,
      ...(typeof body?.description === 'string' && body.description.trim()
        ? { description: body.description.trim().slice(0, 240) }
        : {}),
      department: admin.department || 'all',
      ...(typeof body?.title === 'string' && body.title.trim() ? { title: body.title.trim() } : {}),
      ...(typeof body?.surveyDescription === 'string' && body.surveyDescription.trim()
        ? { surveyDescription: body.surveyDescription.trim() }
        : {}),
      ...(typeof body?.privacyNote === 'string' && body.privacyNote.trim()
        ? { privacyNote: body.privacyNote.trim() }
        : {}),
      ...(Array.isArray(body?.sections) && body.sections.length > 0
        ? { sections: body.sections as SurveySection[] }
        : {}),
      questions,
      ...(externalForm ? { externalForm } : {}),
      createdBy: actorEmail,
      createdAt: new Date().toISOString(),
    };

    const next = [item, ...existing].slice(0, MAX_PRESETS);
    await savePresets(next, actorEmail);
    return NextResponse.json({ ok: true, preset: item, presets: next });
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[api/admin/surveys/presets] POST error:', err);
    return NextResponse.json({ error: 'บันทึกแม่แบบไม่สำเร็จ' }, { status: 500 });
  }
}

/** DELETE /api/admin/surveys/presets?id=... — ลบแม่แบบออกจากคลัง */
export async function DELETE(req: NextRequest) {
  try {
    const admin = await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    if (!isDbConfigured()) {
      return NextResponse.json({ error: 'ระบบฐานข้อมูลยังไม่พร้อมใช้งาน' }, { status: 503 });
    }
    const id = req.nextUrl.searchParams.get('id')?.trim() || '';
    if (!id) return NextResponse.json({ error: 'กรุณาระบุ id' }, { status: 400 });
    const existing = await readPresets();
    const next = existing.filter((p) => p.id !== id);
    await savePresets(next, admin.email || admin.uid || 'admin');
    return NextResponse.json({ ok: true, presets: next });
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[api/admin/surveys/presets] DELETE error:', err);
    return NextResponse.json({ error: 'ลบแม่แบบไม่สำเร็จ' }, { status: 500 });
  }
}
