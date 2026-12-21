/**
 * ตรวจสอบภาพหน้าจอหลักฐานการส่งแบบประเมินภายนอกด้วย PSU dotBlue Vision AI (Claude Haiku 5.5 / GPT-6 Luna)
 * พร้อมตรวจจับภาพซ้ำด้วย SHA-256 hash ภายในกิจกรรมเดียวกัน
 */
import 'server-only';
import { createHash } from 'node:crypto';
import { getSql } from '@/lib/db';
import { getAdminBucket } from '@/lib/firebaseAdmin';
import { callPsuBlueJson, getPsuBlueConfig } from '@/lib/psuBlueAi';
import { EXTERNAL_PROVIDER_LABELS, type ExternalFormProvider } from '@/lib/externalSurveyCore';

export interface ExternalProofVerification {
  verdict: 'verified' | 'suspicious' | 'unverified';
  confidence: number;
  reason: string;
  detectedPlatform?: string;
  detectedText?: string;
  imageHash: string;
  duplicateCount: number;
  model?: string;
  verifiedAt: string;
}

function guessMimeFromPath(path: string, contentType?: string): string {
  if (contentType && /^image\/(jpeg|png|webp|gif)$/i.test(contentType)) return contentType;
  const lower = path.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
}

export async function verifyExternalProofScreenshot(input: {
  proofPath: string;
  activityCode: string;
  expectedProvider?: ExternalFormProvider;
  expectedTitle?: string;
  excludeResponseId?: string;
}): Promise<ExternalProofVerification> {
  const nowIso = new Date().toISOString();
  const bucket = getAdminBucket();
  const file = bucket.file(input.proofPath);
  const [metadata] = await file.getMetadata().catch(() => [{ contentType: undefined }]);
  const [buf] = await file.download();

  const imageHash = createHash('sha256').update(buf).digest('hex');

  // ตรวจจับภาพหลักฐานซ้ำกับคนอื่นในกิจกรรมเดียวกัน
  let duplicateCount: number;
  try {
    const sql = getSql();
    const rows = (input.excludeResponseId
      ? await sql`
          select count(*)::int as n from survey_responses
          where upper(activity_code) = upper(${input.activityCode})
            and id <> ${input.excludeResponseId}
            and meta->'externalProofVerification'->>'imageHash' = ${imageHash}
        `
      : await sql`
          select count(*)::int as n from survey_responses
          where upper(activity_code) = upper(${input.activityCode})
            and meta->'externalProofVerification'->>'imageHash' = ${imageHash}
        `) as Array<{ n: number }>;
    duplicateCount = Number(rows[0]?.n || 0);
  } catch {
    duplicateCount = 0;
  }

  if (duplicateCount > 0) {
    return {
      verdict: 'suspicious',
      confidence: 0.99,
      reason: `พบภาพหลักฐานซ้ำกับผู้ส่งรายอื่นในกิจกรรมนี้ (${duplicateCount} รายการ) — ควรตรวจสอบ`,
      imageHash,
      duplicateCount,
      verifiedAt: nowIso,
    };
  }

  if (!getPsuBlueConfig().configured) {
    return {
      verdict: 'unverified',
      confidence: 0,
      reason: 'ยังไม่ได้ตั้งค่า PSU_BLUE_API_KEY สำหรับตรวจภาพอัตโนมัติ (บันทึกภาพไว้ให้แอดมินตรวจ)',
      imageHash,
      duplicateCount: 0,
      verifiedAt: nowIso,
    };
  }

  if (buf.byteLength > 4_000_000) {
    return {
      verdict: 'unverified',
      confidence: 0,
      reason: 'ไฟล์ภาพใหญ่เกินขีดจำกัดการส่งตรวจ AI Vision — แอดมินสามารถเปิดดูภาพได้โดยตรง',
      imageHash,
      duplicateCount: 0,
      verifiedAt: nowIso,
    };
  }

  const mimeType = guessMimeFromPath(input.proofPath, metadata?.contentType);
  const providerName = input.expectedProvider ? EXTERNAL_PROVIDER_LABELS[input.expectedProvider] : 'แบบประเมินออนไลน์';

  const systemPrompt = [
    'คุณคือผู้ตรวจสอบภาพหน้าจอหลักฐานการส่งแบบประเมินออนไลน์ (Google Forms, Microsoft Forms, Typeform, Tally, Jotform, หรือเว็บประเมิน)',
    'หน้าที่: ดูภาพหน้าจอว่าแสดงหน้ายืนยันการส่งแบบประเมินสำเร็จจริงหรือไม่ (เช่น "บันทึกคำตอบของคุณแล้ว", "Your response has been recorded", "ขอบคุณ", "Thanks! Your response was submitted", "ส่งแบบประเมินเรียบร้อย")',
    'ถ้าเป็นภาพหน้ากรอกคำถามที่ยังไม่ได้กดส่ง, ภาพหน้าจออื่นที่ไม่ใช่แบบประเมิน, หรือภาพมั่ว ให้ตอบ verdict: "suspicious"',
    'ถ้าเป็นหน้ายืนยันส่งสำเร็จจริง ให้ตอบ verdict: "verified"',
    'ตอบกลับเป็น JSON เท่านั้น:',
    '{"verdict":"verified|suspicious|unverified","confidence":0.95,"detectedPlatform":"Google Forms|Microsoft Forms|อื่นๆ","detectedText":"ข้อความยืนยันที่อ่านได้จากภาพ","reason":"เหตุผลสั้น ๆ ภาษาไทย"}',
  ].join('\n');

  const userText = `ตรวจสอบภาพหน้าจอนี้ว่าเป็นหลักฐานการส่งแบบประเมิน${input.expectedTitle ? ` "${input.expectedTitle}"` : ''} บน ${providerName} จริงหรือไม่`;

  try {
    const ai = await callPsuBlueJson({
      systemPrompt,
      userText,
      images: [{ mimeType, base64: buf.toString('base64') }],
      temperature: 0,
      maxTokens: 600,
      timeoutMs: 25_000,
    });
    const j = ai.json;
    const rawVerdict = String(j.verdict || 'unverified');
    const verdict: ExternalProofVerification['verdict'] =
      rawVerdict === 'verified' || rawVerdict === 'suspicious' ? rawVerdict : 'unverified';
    return {
      verdict,
      confidence: Math.max(0, Math.min(1, Number(j.confidence) || 0.5)),
      reason: String(j.reason || (verdict === 'verified' ? 'พบข้อความยืนยันการส่งแบบประเมินในภาพ' : 'ควรตรวจสอบภาพเพิ่มเติม')).trim(),
      detectedPlatform: typeof j.detectedPlatform === 'string' ? j.detectedPlatform.trim() : undefined,
      detectedText: typeof j.detectedText === 'string' ? j.detectedText.trim().slice(0, 180) : undefined,
      imageHash,
      duplicateCount: 0,
      model: ai.model,
      verifiedAt: nowIso,
    };
  } catch (err) {
    return {
      verdict: 'unverified',
      confidence: 0,
      reason: `AI Vision ตรวจภาพไม่สำเร็จ (${err instanceof Error ? err.message : 'ไม่ทราบสาเหตุ'}) — บันทึกภาพไว้ให้แอดมินตรวจแล้ว`,
      imageHash,
      duplicateCount: 0,
      verifiedAt: nowIso,
    };
  }
}
