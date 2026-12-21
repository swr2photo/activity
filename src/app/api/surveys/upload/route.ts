import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { ApiAuthError, verifyUserToken } from '@/lib/apiAuth';
import { getSql, isDbConfigured } from '@/lib/db';
import { getAdminBucket } from '@/lib/firebaseAdmin';
import { getSurveyWindowStatus } from '@/lib/surveyWindow';
import { hasExternalSurveyEnabled, type ExternalFormConfig } from '@/lib/externalSurveyCore';
import {
  getFileAccept,
  isOwnSurveyFile,
  normalizeQuestionType,
  SURVEY_FILE_ACCEPT,
  SURVEY_FILE_MAX_BYTES,
  SURVEY_FILE_PREFIX,
  type SurveyQuestion,
} from '@/lib/surveyModel';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** จำนวนไฟล์สูงสุดที่ผู้ใช้หนึ่งคนอัปโหลดได้ต่อกิจกรรม (รวมไฟล์ที่ลบออกจากคำตอบแล้ว) */
const MAX_FILES_PER_USER = 25;

const safeName = (name: string) =>
  String(name || 'file')
    .normalize('NFC')
    .replace(/[^\w\-.ก-๙() ]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(-80) || 'file';

async function loadSurvey(activityCode: string) {
  const [act] = (await getSql()`
    select activity_code, end_date_time, sessions, survey_config from activities
    where upper(activity_code) = ${activityCode} limit 1
  `) as Array<Record<string, unknown>>;
  return act ?? null;
}

/**
 * POST /api/surveys/upload (multipart: file, activityCode, questionId)
 * อัปโหลดไฟล์ของคำถาม "อัปโหลดไฟล์" — เก็บใน Storage แบบไม่เปิดสาธารณะ (ผู้ดูแลเปิดดูผ่าน /api/admin/surveys/file)
 */
export async function POST(req: NextRequest) {
  try {
    if (!isDbConfigured()) return NextResponse.json({ error: 'ระบบยังไม่พร้อม' }, { status: 503 });
    const user = await verifyUserToken(req);
    const form = await req.formData();
    const file = form.get('file');
    const activityCode = String(form.get('activityCode') || '').trim().toUpperCase().slice(0, 40);
    const questionId = String(form.get('questionId') || '').trim().slice(0, 80);
    if (!(file instanceof File) || !activityCode || !questionId) {
      return NextResponse.json({ error: 'ข้อมูลไม่ครบ' }, { status: 400 });
    }
    if (file.size <= 0) return NextResponse.json({ error: 'ไฟล์ว่างเปล่า' }, { status: 400 });
    if (file.size > SURVEY_FILE_MAX_BYTES) {
      return NextResponse.json({ error: `ไฟล์ใหญ่เกิน ${SURVEY_FILE_MAX_BYTES / 1024 / 1024} MB` }, { status: 413 });
    }

    const act = await loadSurvey(activityCode);
    const cfg = (act?.survey_config ?? null) as ({
      enabled?: boolean;
      questions?: SurveyQuestion[];
      externalForm?: ExternalFormConfig;
    } & Record<string, unknown>) | null;
    const isExternalProofUpload =
      questionId === '__external_proof__' &&
      Boolean(cfg?.externalForm?.enabled && cfg.externalForm.mode === 'direct_gate' && cfg.externalForm.requireProofScreenshot);
    const q = isExternalProofUpload ? null : cfg?.questions?.find((x) => x.id === questionId);
    if (!act || !cfg || (!isExternalProofUpload && (!q || normalizeQuestionType(q.type) !== 'file_upload'))) {
      return NextResponse.json({ error: 'ไม่พบคำถามอัปโหลดไฟล์นี้' }, { status: 404 });
    }
    const win = getSurveyWindowStatus({
      enabled: cfg.enabled,
      questionsLength: cfg.questions?.length ?? 0,
      hasExternalForm: hasExternalSurveyEnabled(cfg),
      openAt: cfg.openAt,
      closeAt: cfg.closeAt,
      surveyOpenMinutes: cfg.surveyOpenMinutes as number | undefined,
      forceOpenUntil: cfg.forceOpenUntil,
      userForceOpenUntil: cfg.userForceOpenUntil as Record<string, unknown> | undefined,
      userId: user.uid,
      endDateTime: act.end_date_time,
      sessions: Array.isArray(act.sessions) ? act.sessions : [],
    } as Parameters<typeof getSurveyWindowStatus>[0]);
    if (!win.open) return NextResponse.json({ error: 'ขณะนี้ไม่ได้เปิดให้ทำแบบประเมิน' }, { status: 403 });

    const rule = isExternalProofUpload ? SURVEY_FILE_ACCEPT.image : SURVEY_FILE_ACCEPT[getFileAccept(q!)];
    const name = safeName(file.name);
    if (!rule.exts.test(name) || (file.type && !rule.mimes.test(file.type))) {
      return NextResponse.json({ error: `รับเฉพาะไฟล์${rule.label}` }, { status: 415 });
    }

    const bucket = getAdminBucket();
    const folder = `${SURVEY_FILE_PREFIX}${activityCode}/${user.uid}/`;
    const [existing] = await bucket.getFiles({ prefix: folder, maxResults: MAX_FILES_PER_USER + 1 });
    if (existing.length >= MAX_FILES_PER_USER) {
      return NextResponse.json({ error: 'อัปโหลดไฟล์ครบจำนวนที่กำหนดแล้ว' }, { status: 429 });
    }

    const path = `${folder}${Date.now()}_${randomBytes(3).toString('hex')}_${name}`;
    await bucket.file(path).save(Buffer.from(await file.arrayBuffer()), {
      resumable: false,
      contentType: file.type || 'application/octet-stream',
      metadata: { cacheControl: 'private, max-age=0', metadata: { uid: user.uid, questionId } },
    });
    return NextResponse.json({ path, name, size: file.size });
  } catch (err) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error('[api/surveys/upload]', err);
    return NextResponse.json({ error: 'อัปโหลดไม่สำเร็จ กรุณาลองใหม่' }, { status: 500 });
  }
}

/** DELETE /api/surveys/upload?code=…&path=… — ลบไฟล์ของตัวเอง (ก่อนส่งแบบประเมิน) */
export async function DELETE(req: NextRequest) {
  try {
    const user = await verifyUserToken(req);
    const code = (req.nextUrl.searchParams.get('code') || '').trim().toUpperCase();
    const path = req.nextUrl.searchParams.get('path') || '';
    if (!isOwnSurveyFile(path, code, user.uid)) return NextResponse.json({ error: 'ไม่มีสิทธิ์ลบไฟล์นี้' }, { status: 403 });
    // ไฟล์ที่ส่งไปแล้วในแบบประเมินห้ามลบ
    const [used] = (await getSql()`
      select 1 from survey_responses
      where upper(activity_code) = ${code} and user_id = ${user.uid} and answers::text like ${'%' + path.replace(/[%_\\]/g, '\\$&') + '%'}
      limit 1
    `) as Array<unknown>;
    if (used) return NextResponse.json({ error: 'ไฟล์นี้ส่งไปกับแบบประเมินแล้ว' }, { status: 409 });
    await getAdminBucket().file(path).delete({ ignoreNotFound: true });
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof ApiAuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error('[api/surveys/upload DELETE]', err);
    return NextResponse.json({ error: 'ลบไม่สำเร็จ' }, { status: 500 });
  }
}
