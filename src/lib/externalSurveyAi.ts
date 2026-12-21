/**
 * ฝั่งเซิร์ฟเวอร์: ดึงโครงสร้างฟอร์มภายนอกอย่างปลอดภัย (กัน SSRF), วิเคราะห์และจับคู่คำถามด้วย AI (Gemini / OpenAI / Built-in),
 * และส่งต่อคำตอบเข้า Google Forms สาธารณะ (Auto-Relay)
 *
 * นโยบายความปลอดภัย:
 * - ไม่ข้ามระบบล็อกอิน (SSO/Google/Microsoft), ไม่ข้าม CAPTCHA หรือ anti-bot ใด ๆ
 * - บล็อก private IP / localhost / link-local ทุก hop ของการ redirect (SSRF guard)
 */
import 'server-only';
import { lookup } from 'node:dns/promises';
import {
  buildExternalPrefillUrl,
  buildGoogleFormPostBody,
  convertExternalFieldsToSurvey,
  detectExternalFormProvider,
  heuristicMatchExternalFields,
  isPrivateOrReservedIp,
  normalizeExternalFormUrls,
  parseGenericHtmlForm,
  parseGoogleFormHtml,
  parseMicrosoftFormPayload,
  parsePastedFormText,
  resolveExternalSubmissionValues,
  validateExternalHttpUrl,
  type ExternalFieldMapping,
  type ExternalFormConfig,
  type ExternalFormField,
  type ExternalFormProvider,
  type ExternalProfileSource,
  type ExternalSubmissionProfile,
  type ParsedExternalForm,
} from '@/lib/externalSurveyCore';
import type { CanonicalSurveyInput, SurveyAnswerValue, SurveyQuestion, SurveySection } from '@/lib/surveyModel';
import {
  PSU_BLUE_RECOMMENDED_MODELS,
  callPsuBlueJson,
  getPsuBlueConfig,
  type PsuBlueModelSpec,
} from '@/lib/psuBlueAi';
import { readExternalResponseSheetFull } from '@/lib/externalSheetVerify';

export type SurveyAiProviderId = 'psu_blue' | 'gemini' | 'openai' | 'builtin';

export interface SurveyAiReadiness {
  hasPsuBlue: boolean;
  hasGemini: boolean;
  hasOpenAI: boolean;
  defaultEngine: SurveyAiProviderId;
  psuBlueTextModel: string;
  psuBlueVisionModel: string;
  psuBlueModels: readonly PsuBlueModelSpec[];
  geminiModel: string;
  openaiModel: string;
}

const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';

export function getSurveyAiReadiness(): SurveyAiReadiness {
  const psu = getPsuBlueConfig();
  const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());
  const hasOpenAI = Boolean(process.env.OPENAI_API_KEY?.trim());
  const defaultEngine: SurveyAiProviderId = psu.configured
    ? 'psu_blue'
    : hasGemini
      ? 'gemini'
      : hasOpenAI
        ? 'openai'
        : 'builtin';
  return {
    hasPsuBlue: psu.configured,
    hasGemini,
    hasOpenAI,
    defaultEngine,
    psuBlueTextModel: psu.defaultTextModel,
    psuBlueVisionModel: psu.defaultVisionModel,
    psuBlueModels: PSU_BLUE_RECOMMENDED_MODELS,
    geminiModel: process.env.GEMINI_SURVEY_MODEL?.trim() || DEFAULT_GEMINI_MODEL,
    openaiModel: process.env.OPENAI_SURVEY_MODEL?.trim() || DEFAULT_OPENAI_MODEL,
  };
}

/* ───────────── SSRF-Safe Fetcher ───────────── */

const MAX_HTML_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 6;
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

async function assertPublicHost(url: URL): Promise<void> {
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (isPrivateOrReservedIp(host)) {
    throw new Error('ไม่อนุญาตให้เชื่อมต่อที่อยู่เครือข่ายภายใน');
  }
  const records = await lookup(host, { all: true }).catch(() => []);
  if (!records.length) {
    throw new Error(`ไม่พบโดเมน ${host}`);
  }
  for (const r of records) {
    if (isPrivateOrReservedIp(r.address)) {
      throw new Error('ไม่อนุญาตให้เชื่อมต่อที่อยู่เครือข่ายภายใน');
    }
  }
}

async function safeFetchText(rawUrl: string, timeoutMs = 12_000): Promise<{ finalUrl: string; status: number; text: string; contentType: string }> {
  let current = rawUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const check = validateExternalHttpUrl(current);
    if (!check.ok) throw new Error(check.error);
    await assertPublicHost(check.url);

    const res = await fetch(check.url.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
        'Accept-Language': 'th-TH,th;q=0.9,en-US;q=0.8,en;q=0.7',
      },
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) return { finalUrl: check.url.toString(), status: res.status, text: '', contentType: '' };
      current = new URL(loc, check.url).toString();
      continue;
    }

    const contentType = res.headers.get('content-type') || '';
    const buf = await readBoundedBody(res, MAX_HTML_BYTES);
    return {
      finalUrl: check.url.toString(),
      status: res.status,
      text: buf.toString('utf8'),
      contentType,
    };
  }
  throw new Error('ลิงก์มีการเปลี่ยนเส้นทาง (redirect) มากเกินไป');
}

async function readBoundedBody(res: Response, maxBytes: number): Promise<Buffer> {
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        chunks.push(value.slice(0, Math.max(0, value.byteLength - (total - maxBytes))));
        break;
      }
      chunks.push(value);
    }
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c)));
}

/** พยายามดึง public JSON ของ Microsoft Forms (เฉพาะฟอร์มสาธารณะ "ทุกคนสามารถตอบได้" เท่านั้น) */
async function tryFetchMicrosoftFormPublicData(finalUrl: string, html: string): Promise<ParsedExternalForm> {
  const lower = finalUrl.toLowerCase();
  if (lower.includes('login.microsoftonline.com') || lower.includes('login.live.com') || /signin|Sign in to your account/i.test(html.slice(0, 6000))) {
    return {
      provider: 'microsoft_forms',
      requiresSignIn: true,
      fields: [],
      warnings: [
        'Microsoft Form นี้จำกัดสิทธิ์เฉพาะผู้ที่เข้าสู่ระบบ Microsoft 365 (องค์กร) — กรุณาวางข้อความคำถามหรือแนบภาพหน้าจอฟอร์มให้ AI วิเคราะห์แทน',
      ],
    };
  }

  // 1) ลองดึง JSON ที่ฝังในหน้า (window.OfficeFormServerInfo หรือ runtimeForm)
  const embeddedMatch = html.match(/"questions"\s*:\s*\[[\s\S]{10,180000}?\](?=\s*[,}])/);
  if (embeddedMatch) {
    try {
      const titleMatch = html.match(/"title"\s*:\s*"((?:[^"\\]|\\.)*)"/);
      const parsedQuestions = JSON.parse(embeddedMatch[0].replace(/^"questions"\s*:\s*/, ''));
      if (Array.isArray(parsedQuestions) && parsedQuestions.length > 0) {
        return parseMicrosoftFormPayload({
          title: titleMatch ? JSON.parse(`"${titleMatch[1]}"`) : undefined,
          questions: parsedQuestions,
        });
      }
    } catch {
      /* fall through */
    }
  }

  // 2) ลองดึง public runtime endpoint สำหรับฟอร์มที่แชร์แบบสาธารณะ (ถ้ามี id query param)
  try {
    const u = new URL(finalUrl);
    const formId = u.searchParams.get('id');
    if (formId && /^[A-Za-z0-9_-]{10,200}$/.test(formId)) {
      const apiUrl = `https://forms.office.com/formapi/api/forms('${encodeURIComponent(formId)}')?$expand=questions`;
      const apiRes = await safeFetchText(apiUrl, 8_000);
      if (apiRes.status === 200 && apiRes.contentType.includes('json')) {
        const json = JSON.parse(apiRes.text);
        if (json && Array.isArray(json.questions) && json.questions.length > 0) {
          return parseMicrosoftFormPayload(json);
        }
      }
    }
  } catch {
    /* ignore */
  }

  const fallback = parseGenericHtmlForm(html, 'microsoft_forms');
  if (fallback.fields.length === 0) {
    fallback.warnings = [
      'Microsoft Forms โหลดคำถามแบบไดนามิกหรือบังคับเข้าสู่ระบบ — กรุณาก๊อปข้อความคำถามมาวาง หรืออัปโหลดภาพหน้าจอฟอร์มให้ AI วิเคราะห์คำถามได้เลย',
    ];
  }
  return fallback;
}

function extractReadableSnippet(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, '\n')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 14_000);
}

/* ───────────── 3-Tier AI Analyzer (Gemini / OpenAI / Built-in) ───────────── */

export interface ExternalAnalyzeImageInput {
  mimeType: string;
  base64: string;
}

export interface AnalyzeExternalFormInput {
  url?: string;
  responseSheetUrl?: string;
  rawText?: string;
  images?: ExternalAnalyzeImageInput[];
  existingQuestions?: SurveyQuestion[];
  preferredAi?: 'auto' | SurveyAiProviderId;
  preferredModel?: string;
}

export interface AnalyzeExternalFormResult {
  provider: ExternalFormProvider;
  formUrl: string;
  submitUrl?: string;
  embedUrl?: string;
  detectedTitle?: string;
  detectedDescription?: string;
  requiresSignIn: boolean;
  isClosed?: boolean;
  sheetRowCount?: number;
  fields: ExternalFormField[];
  suggestedSections: SurveySection[];
  suggestedQuestions: SurveyQuestion[];
  importMappings: ExternalFieldMapping[];
  matchMappings: ExternalFieldMapping[];
  aiEngine: SurveyAiProviderId;
  aiModel?: string;
  warnings: string[];
}

const VALID_INPUT_TYPES = new Set<CanonicalSurveyInput>([
  'likert',
  'single_select',
  'dropdown',
  'multiple_select',
  'text',
  'textarea',
  'number',
  'email',
  'tel',
  'date',
  'time',
  'month',
  'year',
  'file_upload',
]);

const VALID_PROFILE_FIELDS = new Set<ExternalProfileSource>([
  'studentId',
  'fullName',
  'firstName',
  'lastName',
  'email',
  'department',
  'activityCode',
  'activityName',
]);

function buildAiSystemPrompt(): string {
  return [
    'คุณคือผู้เชี่ยวชาญวิเคราะห์แบบประเมินกิจกรรมมหาวิทยาลัย (ภาษาไทยและอังกฤษ)',
    'หน้าที่: วิเคราะห์คำถามจากฟอร์มภายนอก (Google Forms, Microsoft Forms, หรือเว็บอื่น) และจับคู่กับคำถามที่มีอยู่ในระบบของเรา (ถ้ามี)',
    'กฎสำคัญ:',
    '1. ถ้ามีรายการ groundTruthFields (เช่น entry.123456 จาก Google Forms) ห้ามเปลี่ยนหรือสร้าง fieldId ใหม่ ให้คง fieldId เดิมไว้ทุกตัว',
    '2. inferredType ต้องเป็นหนึ่งใน: likert, single_select, dropdown, multiple_select, text, textarea, number, email, tel, date, time, month, year, file_upload',
    '3. สำหรับ matchMappings ให้แมปแต่ละ fieldId เข้ากับ existingQuestions (source: "question", ระบุ questionId + optionValueMap ถ้าค่าตัวเลือกต่างกัน เช่น "5" -> "มากที่สุด") หรือข้อมูลนักศึกษาอัตโนมัติ (source: "profile", profileField: studentId|fullName|firstName|lastName|email|department|activityCode|activityName) หรือ "skip" หากไม่ตรง',
    '4. ตอบกลับเป็น JSON เท่านั้น ตามโครงสร้าง:',
    '{"title":"string?","description":"string?","fields":[{"fieldId":"string","label":"string","description":"string?","inferredType":"...","required":true,"options":["..."],"allowOther":false,"sectionTitle":"string?","scaleMin":1,"scaleMax":5,"scaleLabels":["น้อยที่สุด","","","","มากที่สุด"]}],"matchMappings":[{"externalFieldId":"string","externalLabel":"string","source":"question|profile|static|skip","questionId":"string?","profileField":"string?","optionValueMap":{"5":"มากที่สุด"},"confidence":0.9,"reason":"เหตุผลสั้น ๆ ภาษาไทย"}]}',
  ].join('\n');
}

function buildAiUserText(args: {
  provider: ExternalFormProvider;
  url?: string;
  groundTruthFields: ExternalFormField[];
  rawText?: string;
  htmlSnippet?: string;
  existingQuestions: SurveyQuestion[];
}): string {
  const payload = {
    provider: args.provider,
    url: args.url || null,
    groundTruthFields: args.groundTruthFields.length > 0 ? args.groundTruthFields : undefined,
    pastedText: args.rawText?.trim() ? args.rawText.trim().slice(0, 14_000) : undefined,
    pageTextSnippet:
      args.groundTruthFields.length === 0 && args.htmlSnippet ? args.htmlSnippet.slice(0, 10_000) : undefined,
    existingQuestions: args.existingQuestions.map((q) => ({
      id: q.id,
      type: q.type,
      question: q.question,
      options: q.options,
      levels: q.presentation?.levels,
      scaleLabels: q.presentation?.scaleLabels,
    })),
  };
  return JSON.stringify(payload);
}

function parseJsonFromAiText(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    const obj = JSON.parse(candidate);
    return obj && typeof obj === 'object' ? (obj as Record<string, unknown>) : null;
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function callGeminiAnalyzer(
  promptText: string,
  images: ExternalAnalyzeImageInput[],
  model: string
): Promise<Record<string, unknown>> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new Error('ไม่มี GEMINI_API_KEY');

  const parts: Array<Record<string, unknown>> = [{ text: promptText }];
  for (const img of images.slice(0, 4)) {
    parts.push({ inlineData: { mimeType: img.mimeType, data: img.base64 } });
  }

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(35_000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: buildAiSystemPrompt() }] },
        contents: [{ role: 'user', parts }],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.1,
        },
      }),
    }
  );
  const json = (await res.json().catch(() => null)) as {
    error?: { message?: string };
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  } | null;
  if (!res.ok) {
    throw new Error(json?.error?.message || `Gemini API error (${res.status})`);
  }
  const text = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const parsed = parseJsonFromAiText(String(text));
  if (!parsed) throw new Error('Gemini ไม่ได้ส่งข้อมูล JSON ที่ถูกต้องกลับมา');
  return parsed;
}

async function callOpenAiAnalyzer(
  promptText: string,
  images: ExternalAnalyzeImageInput[],
  model: string
): Promise<Record<string, unknown>> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) throw new Error('ไม่มี OPENAI_API_KEY');

  const userContent: Array<Record<string, unknown>> = [{ type: 'text', text: promptText }];
  for (const img of images.slice(0, 4)) {
    userContent.push({
      type: 'image_url',
      image_url: { url: `data:${img.mimeType};base64,${img.base64}`, detail: 'high' },
    });
  }

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    signal: AbortSignal.timeout(35_000),
    body: JSON.stringify({
      model,
      temperature: 0.1,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: buildAiSystemPrompt() },
        { role: 'user', content: userContent },
      ],
    }),
  });
  const json = (await res.json().catch(() => null)) as {
    error?: { message?: string };
    choices?: Array<{ message?: { content?: string } }>;
  } | null;
  if (!res.ok) {
    throw new Error(json?.error?.message || `OpenAI API error (${res.status})`);
  }
  const text = json?.choices?.[0]?.message?.content || '';
  const parsed = parseJsonFromAiText(String(text));
  if (!parsed) throw new Error('OpenAI ไม่ได้ส่งข้อมูล JSON ที่ถูกต้องกลับมา');
  return parsed;
}

function sanitizeAiFields(rawFields: unknown, groundTruth: ExternalFormField[]): ExternalFormField[] {
  // ถ้ามี ground-truth (เช่น entry.xxx จาก Google Forms) ให้คง fieldId และ pageIndex เดิมเสมอ
  if (groundTruth.length > 0) {
    const aiById = new Map<string, Record<string, unknown>>();
    if (Array.isArray(rawFields)) {
      for (const rf of rawFields) {
        if (rf && typeof rf === 'object') {
          const rec = rf as Record<string, unknown>;
          if (typeof rec.fieldId === 'string') aiById.set(rec.fieldId, rec);
        }
      }
    }
    return groundTruth.map((gt) => {
      const ai = aiById.get(gt.fieldId);
      if (!ai) return gt;
      const aiType = typeof ai.inferredType === 'string' && VALID_INPUT_TYPES.has(ai.inferredType as CanonicalSurveyInput)
        ? (ai.inferredType as CanonicalSurveyInput)
        : gt.inferredType;
      return {
        ...gt,
        inferredType: gt.inferredType === 'file_upload' ? 'file_upload' : aiType,
      };
    });
  }

  if (!Array.isArray(rawFields)) return [];
  const out: ExternalFormField[] = [];
  rawFields.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const r = item as Record<string, unknown>;
    const label = String(r.label || '').trim();
    if (!label) return;
    const rawType = String(r.inferredType || 'text') as CanonicalSurveyInput;
    const inferredType: CanonicalSurveyInput = VALID_INPUT_TYPES.has(rawType) ? rawType : 'text';
    const options = Array.isArray(r.options)
      ? r.options.map((o) => String(o || '').trim()).filter(Boolean)
      : undefined;
    out.push({
      fieldId: String(r.fieldId || `ext_q_${idx + 1}`).trim() || `ext_q_${idx + 1}`,
      label,
      ...(typeof r.description === 'string' && r.description.trim() ? { description: r.description.trim() } : {}),
      inferredType,
      required: Boolean(r.required),
      ...(options && options.length > 0 ? { options } : {}),
      ...(r.allowOther ? { allowOther: true } : {}),
      ...(typeof r.sectionTitle === 'string' && r.sectionTitle.trim() ? { sectionTitle: r.sectionTitle.trim() } : {}),
      ...(typeof r.scaleMin === 'number' ? { scaleMin: r.scaleMin } : {}),
      ...(typeof r.scaleMax === 'number' ? { scaleMax: r.scaleMax } : {}),
      ...(Array.isArray(r.scaleLabels) ? { scaleLabels: r.scaleLabels.map((s) => String(s || '')) } : {}),
    });
  });
  return out;
}

function sanitizeAiMappings(
  rawMappings: unknown,
  fields: readonly ExternalFormField[],
  existingQuestions: readonly SurveyQuestion[]
): ExternalFieldMapping[] | null {
  if (!Array.isArray(rawMappings) || rawMappings.length === 0) return null;
  const qIds = new Set(existingQuestions.map((q) => q.id));
  const aiById = new Map<string, Record<string, unknown>>();
  for (const m of rawMappings) {
    if (m && typeof m === 'object') {
      const rec = m as Record<string, unknown>;
      if (typeof rec.externalFieldId === 'string') aiById.set(rec.externalFieldId, rec);
    }
  }
  const fallback = heuristicMatchExternalFields(fields, existingQuestions);
  const fallbackById = new Map(fallback.map((m) => [m.externalFieldId, m]));

  return fields.map((f) => {
    const raw = aiById.get(f.fieldId);
    if (!raw) return fallbackById.get(f.fieldId) ?? { externalFieldId: f.fieldId, externalLabel: f.label, source: 'skip' };
    const src = String(raw.source || 'skip');
    const confidence = typeof raw.confidence === 'number' ? Math.max(0, Math.min(1, raw.confidence)) : undefined;
    const reason = typeof raw.reason === 'string' ? raw.reason.trim().slice(0, 120) : undefined;

    if (src === 'question' && typeof raw.questionId === 'string' && qIds.has(raw.questionId)) {
      const optMapRaw = raw.optionValueMap;
      const optionValueMap: Record<string, string> = {};
      if (optMapRaw && typeof optMapRaw === 'object') {
        for (const [k, v] of Object.entries(optMapRaw as Record<string, unknown>)) {
          if (typeof v === 'string' && v.trim()) optionValueMap[k] = v.trim();
        }
      }
      return {
        externalFieldId: f.fieldId,
        externalLabel: f.label,
        source: 'question',
        questionId: raw.questionId,
        ...(Object.keys(optionValueMap).length > 0 ? { optionValueMap } : {}),
        ...(confidence != null ? { confidence } : {}),
        ...(reason ? { reason } : {}),
      };
    }

    if (src === 'profile' && typeof raw.profileField === 'string' && VALID_PROFILE_FIELDS.has(raw.profileField as ExternalProfileSource)) {
      return {
        externalFieldId: f.fieldId,
        externalLabel: f.label,
        source: 'profile',
        profileField: raw.profileField as ExternalProfileSource,
        ...(confidence != null ? { confidence } : {}),
        ...(reason ? { reason } : {}),
      };
    }

    if (src === 'static' && typeof raw.staticValue === 'string' && raw.staticValue.trim()) {
      return {
        externalFieldId: f.fieldId,
        externalLabel: f.label,
        source: 'static',
        staticValue: raw.staticValue.trim(),
        ...(confidence != null ? { confidence } : {}),
        ...(reason ? { reason } : {}),
      };
    }

    return {
      externalFieldId: f.fieldId,
      externalLabel: f.label,
      source: 'skip',
      ...(confidence != null ? { confidence } : {}),
      ...(reason ? { reason } : {}),
    };
  });
}

/** วิเคราะห์ฟอร์มภายนอกครบวงจร: ดึง URL (ถ้ามี) + วิเคราะห์ข้อความ/ภาพด้วย AI + จับคู่คำถาม */
export async function analyzeExternalFormWithAi(input: AnalyzeExternalFormInput): Promise<AnalyzeExternalFormResult> {
  const existingQuestions = Array.isArray(input.existingQuestions) ? input.existingQuestions : [];
  const images = Array.isArray(input.images) ? input.images.slice(0, 4) : [];
  const rawText = (input.rawText || '').trim();
  const rawUrl = (input.url || '').trim();
  const responseSheetUrl = (input.responseSheetUrl || '').trim();
  const warnings: string[] = [];

  let provider: ExternalFormProvider = rawUrl
    ? detectExternalFormProvider(rawUrl)
    : responseSheetUrl
      ? 'google_forms'
      : 'custom';
  let formUrl = rawUrl;
  let submitUrl: string | undefined;
  let embedUrl: string | undefined;
  let detectedTitle: string | undefined;
  let detectedDescription: string | undefined;
  let requiresSignIn = false;
  let isClosed = false;
  let sheetRowCount: number | undefined;
  let fromResponseSheet = false;
  let groundTruthFields: ExternalFormField[] = [];
  let htmlSnippet = '';

  // 1) ถ้ามี URL ให้ดึงหน้าเว็บอย่างปลอดภัย (ตาม shortlink forms.gle ฯลฯ ด้วย)
  if (rawUrl) {
    try {
      const fetched = await safeFetchText(rawUrl);
      const norm = normalizeExternalFormUrls(fetched.finalUrl || rawUrl);
      provider = norm.provider;
      formUrl = norm.formUrl;
      submitUrl = norm.submitUrl;
      embedUrl = norm.embedUrl;

      let parsed: ParsedExternalForm;
      if (provider === 'google_forms') {
        parsed = parseGoogleFormHtml(fetched.text, fetched.finalUrl);
      } else if (provider === 'microsoft_forms') {
        parsed = await tryFetchMicrosoftFormPublicData(fetched.finalUrl, fetched.text);
      } else {
        parsed = parseGenericHtmlForm(fetched.text, provider);
      }

      detectedTitle = parsed.title;
      detectedDescription = parsed.description;
      requiresSignIn = parsed.requiresSignIn;
      isClosed = Boolean(parsed.isClosed);
      groundTruthFields = parsed.fields;
      warnings.push(...parsed.warnings);
      htmlSnippet = extractReadableSnippet(fetched.text);
    } catch (err) {
      const norm = normalizeExternalFormUrls(rawUrl);
      provider = norm.provider;
      formUrl = norm.formUrl;
      submitUrl = norm.submitUrl;
      embedUrl = norm.embedUrl;
      warnings.push(
        `ไม่สามารถดึงข้อมูลจากลิงก์ได้โดยตรง (${err instanceof Error ? err.message : 'เชื่อมต่อไม่สำเร็จ'}) — ใช้ข้อมูลจากชีตคำตอบ/ข้อความ/ภาพที่แนบแทน`
      );
    }
  }

  // 1.5) ถ้ามีลิงก์ Google Sheet เก็บคำตอบ (เช่น กรณีฟอร์มปิดไปแล้ว หรือติดสิทธิ์ล็อกอิน) → อ่านหัวคอลัมน์ + ชนิดคำถามจากชีตโดยตรง
  if (responseSheetUrl && (groundTruthFields.length === 0 || isClosed || !rawUrl)) {
    try {
      const sheetData = await readExternalResponseSheetFull(responseSheetUrl);
      sheetRowCount = sheetData.rowCount;
      if (!detectedTitle && sheetData.sheetTitle) {
        detectedTitle = sheetData.sheetTitle;
      }
      if (sheetData.parsed.fields.length > 0) {
        groundTruthFields = sheetData.parsed.fields;
        fromResponseSheet = true;
      } else {
        warnings.push(
          `อ่านชีต "${sheetData.sheetTitle}" สำเร็จ (${sheetData.rowCount} แถว) แต่ไม่พบคอลัมน์คำถามในแถวหัวตาราง`
        );
      }
    } catch (err) {
      if (!rawUrl && !rawText && images.length === 0) {
        throw err;
      }
      warnings.push(
        `อ่าน Google Sheet คำตอบไม่สำเร็จ: ${err instanceof Error ? err.message : 'ไม่ทราบสาเหตุ'}`
      );
    }
  }

  // 2) เลือก AI Engine (PSU dotBlue → Gemini → OpenAI → Built-in)
  const readiness = getSurveyAiReadiness();
  const want = input.preferredAi || 'auto';
  const enginesToTry: SurveyAiProviderId[] = [];
  if (want === 'psu_blue' && readiness.hasPsuBlue) enginesToTry.push('psu_blue');
  else if (want === 'gemini' && readiness.hasGemini) enginesToTry.push('gemini');
  else if (want === 'openai' && readiness.hasOpenAI) enginesToTry.push('openai');
  else if (want === 'auto') {
    if (readiness.hasPsuBlue) enginesToTry.push('psu_blue');
    if (readiness.hasGemini) enginesToTry.push('gemini');
    if (readiness.hasOpenAI) enginesToTry.push('openai');
  }
  enginesToTry.push('builtin');

  if (images.length > 0 && !readiness.hasPsuBlue && !readiness.hasGemini && !readiness.hasOpenAI) {
    warnings.push(
      'การอ่านคำถามจากภาพหน้าจอต้องตั้งค่า PSU_BLUE_API_KEY, GEMINI_API_KEY หรือ OPENAI_API_KEY บนเซิร์ฟเวอร์ (ระบบจะวิเคราะห์จากลิงก์/ข้อความที่ระบุแทน)'
    );
  }

  let usedEngine: SurveyAiProviderId = 'builtin';
  let usedModel: string | undefined;
  let finalFields: ExternalFormField[] = groundTruthFields;
  let matchMappings: ExternalFieldMapping[] = [];

  const shouldCallLlm =
    enginesToTry[0] !== 'builtin' &&
    (images.length > 0 || rawText.length > 0 || existingQuestions.length > 0 || groundTruthFields.length === 0);

  if (shouldCallLlm) {
    const promptText = buildAiUserText({
      provider,
      url: formUrl,
      groundTruthFields,
      rawText,
      htmlSnippet,
      existingQuestions,
    });
    for (const eng of enginesToTry) {
      if (eng === 'builtin') break;
      try {
        let aiJson: Record<string, unknown>;
        let modelUsed: string | undefined;
        if (eng === 'psu_blue') {
          const res = await callPsuBlueJson({
            systemPrompt: buildAiSystemPrompt(),
            userText: promptText,
            images,
            preferredModel: input.preferredModel,
          });
          aiJson = res.json;
          modelUsed = res.model;
        } else if (eng === 'gemini') {
          aiJson = await callGeminiAnalyzer(promptText, images, readiness.geminiModel);
          modelUsed = readiness.geminiModel;
        } else {
          aiJson = await callOpenAiAnalyzer(promptText, images, readiness.openaiModel);
          modelUsed = readiness.openaiModel;
        }

        if (!detectedTitle && typeof aiJson.title === 'string' && aiJson.title.trim()) {
          detectedTitle = aiJson.title.trim();
        }
        if (!detectedDescription && typeof aiJson.description === 'string' && aiJson.description.trim()) {
          detectedDescription = aiJson.description.trim();
        }
        const aiFields = sanitizeAiFields(aiJson.fields, groundTruthFields);
        if (aiFields.length > 0) {
          finalFields = aiFields;
          usedEngine = eng;
          usedModel = modelUsed;
          const aiMaps = sanitizeAiMappings(aiJson.matchMappings, finalFields, existingQuestions);
          if (aiMaps) matchMappings = aiMaps;
          break;
        }
      } catch (err) {
        const engName = eng === 'psu_blue' ? 'PSU dotBlue' : eng === 'gemini' ? 'Gemini' : 'OpenAI';
        warnings.push(
          `AI (${engName}) ตอบกลับไม่สำเร็จ: ${err instanceof Error ? err.message : 'ไม่ทราบสาเหตุ'} — ใช้ตัววิเคราะห์สำรองแทน`
        );
      }
    }
  }

  // 3) Fallback ตัววิเคราะห์ในตัว (ไม่ต้องใช้ API Key)
  if (finalFields.length === 0 && rawText) {
    const parsedText = parsePastedFormText(rawText, provider);
    finalFields = parsedText.fields;
    if (!detectedTitle && parsedText.title) detectedTitle = parsedText.title;
  }

  if (matchMappings.length === 0 && finalFields.length > 0) {
    matchMappings = heuristicMatchExternalFields(finalFields, existingQuestions);
  }

  const converted = convertExternalFieldsToSurvey(finalFields, {
    autoMapProfileFields: !fromResponseSheet,
  });

  // ล้าง warning ซ้ำ
  const uniqueWarnings = Array.from(new Set(warnings.filter(Boolean)));

  return {
    provider,
    formUrl,
    submitUrl,
    embedUrl,
    detectedTitle,
    detectedDescription,
    requiresSignIn,
    ...(isClosed ? { isClosed: true } : {}),
    ...(sheetRowCount != null ? { sheetRowCount } : {}),
    fields: finalFields,
    suggestedSections: converted.sections,
    suggestedQuestions: converted.questions,
    importMappings: converted.mappings,
    matchMappings,
    aiEngine: usedEngine,
    ...(usedModel ? { aiModel: usedModel } : {}),
    warnings: uniqueWarnings,
  };
}

/* ───────────── ส่งต่อคำตอบไปยัง Google Forms สาธารณะ (Auto-Relay) ───────────── */

export interface ExternalRelayResult {
  status: 'synced' | 'prefill_ready' | 'needs_manual' | 'skipped';
  provider: ExternalFormProvider;
  syncedAt?: string;
  reason?: string;
  prefillUrl?: string;
  supportsPrefill?: boolean;
  copyPairs: Array<{ label: string; value: string }>;
}

export async function relaySubmissionToExternalForm(input: {
  externalForm: ExternalFormConfig;
  questions: readonly SurveyQuestion[];
  answers: Record<string, SurveyAnswerValue>;
  otherAnswers?: Record<string, string>;
  profile?: ExternalSubmissionProfile;
}): Promise<ExternalRelayResult> {
  const { externalForm, questions, answers, otherAnswers, profile } = input;
  const entries = resolveExternalSubmissionValues({ externalForm, questions, answers, otherAnswers, profile });
  const prefill = buildExternalPrefillUrl(externalForm, entries);
  const copyPairs = entries.map((e) => ({
    label: e.label,
    value: [...e.values, ...(e.otherValue ? [e.otherValue] : [])].join(', '),
  }));

  if (!externalForm.enabled || externalForm.mode !== 'mirror') {
    return { status: 'skipped', provider: externalForm.provider, copyPairs };
  }

  const delivery = externalForm.delivery || 'auto_relay';
  const canTryGoogleRelay =
    delivery === 'auto_relay' &&
    externalForm.provider === 'google_forms' &&
    !externalForm.requiresSignIn &&
    Boolean(externalForm.submitUrl) &&
    entries.some((e) => /^entry\.\d+$/.test(e.fieldId));

  if (!canTryGoogleRelay) {
    return {
      status: 'prefill_ready',
      provider: externalForm.provider,
      prefillUrl: prefill.url || externalForm.formUrl,
      supportsPrefill: prefill.supportsPrefill,
      copyPairs,
      reason:
        externalForm.provider === 'microsoft_forms'
          ? 'Microsoft Forms ต้องส่งผ่านหน้าฟอร์มต้นทางโดยตรง (คัดลอกคำตอบด้านล่างไปวางได้ทันที)'
          : externalForm.requiresSignIn
            ? 'ฟอร์มนี้บังคับล็อกอิน — เปิดลิงก์เติมคำตอบล่วงหน้าแล้วกดส่งด้วยบัญชีของคุณ'
            : undefined,
    };
  }

  try {
    const check = validateExternalHttpUrl(externalForm.submitUrl!);
    if (!check.ok) throw new Error(check.error);
    await assertPublicHost(check.url);

    const body = buildGoogleFormPostBody(entries, externalForm.fields || []);
    const res = await fetch(check.url.toString(), {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'User-Agent': BROWSER_UA,
      },
      body: body.toString(),
    });

    const loc = (res.headers.get('location') || '').toLowerCase();
    if (res.status >= 300 && res.status < 400 && loc.includes('accounts.google.com')) {
      return {
        status: 'needs_manual',
        provider: externalForm.provider,
        prefillUrl: prefill.url || externalForm.formUrl,
        supportsPrefill: prefill.supportsPrefill,
        copyPairs,
        reason: 'Google Form นี้บังคับเข้าสู่ระบบ — กดปุ่มเปิดลิงก์เติมคำตอบล่วงหน้าเพื่อส่งด้วยบัญชีของคุณ',
      };
    }

    const html = await readBoundedBody(res, 250_000).then((b) => b.toString('utf8'));
    const blockedByAuthOrBot =
      /accounts\.google\.com|g-recaptcha|captcha/i.test(html) ||
      res.status === 401 ||
      res.status === 403;

    if (res.ok && !blockedByAuthOrBot) {
      return {
        status: 'synced',
        provider: externalForm.provider,
        syncedAt: new Date().toISOString(),
        prefillUrl: prefill.url || externalForm.formUrl,
        supportsPrefill: prefill.supportsPrefill,
        copyPairs,
      };
    }

    return {
      status: 'needs_manual',
      provider: externalForm.provider,
      prefillUrl: prefill.url || externalForm.formUrl,
      supportsPrefill: prefill.supportsPrefill,
      copyPairs,
      reason: `Google Form ตอบกลับสถานะ ${res.status} — กดเปิดลิงก์เติมคำตอบล่วงหน้าเพื่อส่งให้สมบูรณ์`,
    };
  } catch (err) {
    return {
      status: 'needs_manual',
      provider: externalForm.provider,
      prefillUrl: prefill.url || externalForm.formUrl,
      supportsPrefill: prefill.supportsPrefill,
      copyPairs,
      reason: `ไม่สามารถส่งต่ออัตโนมัติได้ (${err instanceof Error ? err.message : 'เชื่อมต่อไม่สำเร็จ'}) — ใช้ลิงก์เติมคำตอบล่วงหน้าแทนได้ทันที`,
    };
  }
}
