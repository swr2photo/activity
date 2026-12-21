/**
 * แกนกลางสำหรับเชื่อมแบบประเมินภายนอก (Google Forms, Microsoft Forms, Typeform, Tally, Jotform, อื่น ๆ)
 * ฟังก์ชันบริสุทธิ์ทั้งหมด — ทดสอบได้โดยไม่ต้องต่อ DB/เครือข่าย และใช้ร่วมกันทั้งฝั่งเซิร์ฟเวอร์และหน้าเว็บ
 */
import type {
  CanonicalSurveyInput,
  SurveyAnswerValue,
  SurveyConfig,
  SurveyQuestion,
  SurveySection,
} from './surveyModel.ts';
import {
  DEFAULT_SECTION_ID,
  formatAnswerForDisplay,
  normalizeQuestionType,
} from './surveyModel.ts';

export type ExternalFormProvider =
  | 'google_forms'
  | 'microsoft_forms'
  | 'typeform'
  | 'tally'
  | 'jotform'
  | 'custom';

export type ExternalSurveyMode = 'mirror' | 'direct_gate';

export type ExternalDeliveryMethod = 'auto_relay' | 'prefill_redirect';

export type ExternalProfileSource =
  | 'studentId'
  | 'fullName'
  | 'firstName'
  | 'lastName'
  | 'email'
  | 'department'
  | 'activityCode'
  | 'activityName';

export interface ExternalFormField {
  /** รหัสฟิลด์ในฟอร์มภายนอก เช่น entry.123456789 (Google Forms), question id (MS Forms), หรือ input name */
  fieldId: string;
  label: string;
  description?: string;
  inferredType: CanonicalSurveyInput;
  required?: boolean;
  options?: string[];
  allowOther?: boolean;
  pageIndex?: number;
  sectionTitle?: string;
  rowLabel?: string;
  scaleMin?: number;
  scaleMax?: number;
  scaleLabels?: string[];
}

export interface ExternalFieldMapping {
  externalFieldId: string;
  externalLabel: string;
  source: 'question' | 'profile' | 'static' | 'skip';
  questionId?: string;
  profileField?: ExternalProfileSource;
  staticValue?: string;
  /** แปลงค่าตัวเลือกของระบบเรา → ค่าที่ฟอร์มภายนอกคาดหวัง (เช่น "5" → "มากที่สุด") */
  optionValueMap?: Record<string, string>;
  confidence?: number;
  reason?: string;
}

export interface ExternalFormConfig {
  enabled: boolean;
  provider: ExternalFormProvider;
  mode: ExternalSurveyMode;
  formUrl: string;
  submitUrl?: string;
  embedUrl?: string;
  detectedTitle?: string;
  requiresSignIn?: boolean;
  delivery?: ExternalDeliveryMethod;
  allowEmbed?: boolean;
  requireProofScreenshot?: boolean;
  /** ใช้ PSU dotBlue Vision ตรวจภาพหน้าจอหลักฐานอัตโนมัติ (ค่าเริ่มต้นเปิดเมื่อบังคับแนบภาพ) */
  aiVerifyProof?: boolean;
  /** บล็อกทันทีหาก AI ตรวจพบว่าภาพไม่ใช่หน้าจอยืนยันส่งแบบประเมิน (ค่าเริ่มต้น: บันทึกไว้และติดป้ายให้แอดมินตรวจ) */
  strictAiProof?: boolean;
  /** ลิงก์ Google Sheet เก็บคำตอบของฟอร์มภายนอก (แชร์สิทธิ์อ่านให้ Service Account) สำหรับตรวจสถานะ 2 ทาง */
  responseSheetUrl?: string;
  hasResponseSheet?: boolean;
  /** ดึงข้อมูลอัตโนมัติเมื่อชีตมีการอัปเดต (ค่าเริ่มต้นเปิดเมื่อมีลิงก์ชีต) */
  autoSyncSheet?: boolean;
  /** นำเข้าคำตอบของทุกคนในชีตระหว่างการซิงก์อัตโนมัติ (รวมคนที่ไม่ได้เช็กอินผ่านเว็บ) */
  sheetAutoSyncImportAll?: boolean;
  /** เวลาล่าสุดที่ซิงก์ข้อมูลจาก Google Sheet (ISO string) */
  lastSheetSyncedAt?: string;
  /** จำนวนแถวคำตอบล่าสุดในชีตที่ซิงก์แล้ว */
  lastSheetRowCount?: number;
  /** ลายนิ้วมือ SHA-256 ของข้อมูลในชีตเพื่อข้ามการอัปเดตซ้ำเมื่อข้อมูลไม่เปลี่ยน (ลบออกก่อนส่งให้ผู้ใช้ทั่วไป) */
  lastSheetFingerprint?: string;
  /** รหัสลับสำหรับ Webhook จาก Google Apps Script ซิงก์ทันทีเมื่อมีคนส่งฟอร์ม/แก้ชีต (ลบออกก่อนส่งให้ผู้ใช้ทั่วไป) */
  sheetWebhookSecret?: string;
  hasSheetWebhook?: boolean;
  /** เก็บไว้เฉพาะฝั่งแอดมิน/ฐานข้อมูล — ถูกลบออกและแทนที่ด้วย hasCompletionCode เมื่อส่งให้ผู้ใช้ทั่วไป */
  completionCode?: string;
  hasCompletionCode?: boolean;
  instructions?: string;
  fields?: ExternalFormField[];
  mappings?: ExternalFieldMapping[];
  analyzedAt?: string;
  analyzedBy?: 'psu_blue' | 'gemini' | 'openai' | 'builtin';
  analyzedModel?: string;
}

export interface ExternalSubmissionProfile {
  studentId?: string;
  firstName?: string;
  lastName?: string;
  fullName?: string;
  email?: string;
  department?: string;
  activityCode?: string;
  activityName?: string;
}

export interface ResolvedExternalEntry {
  fieldId: string;
  label: string;
  values: string[];
  otherValue?: string;
  inferredType?: CanonicalSurveyInput;
}

export const EXTERNAL_PROVIDER_LABELS: Record<ExternalFormProvider, string> = {
  google_forms: 'Google Forms',
  microsoft_forms: 'Microsoft Forms',
  typeform: 'Typeform',
  tally: 'Tally',
  jotform: 'Jotform',
  custom: 'ฟอร์มภายนอกอื่น ๆ',
};

export const EXTERNAL_PROFILE_LABELS: Record<ExternalProfileSource, string> = {
  studentId: 'รหัสนักศึกษา',
  fullName: 'ชื่อ-นามสกุล',
  firstName: 'ชื่อจริง',
  lastName: 'นามสกุล',
  email: 'อีเมล',
  department: 'สาขา/หน่วยงาน',
  activityCode: 'รหัสกิจกรรม',
  activityName: 'ชื่อกิจกรรม',
};

/** ตรวจว่ากิจกรรมมีแบบประเมินภายนอกที่เปิดใช้งานจริงหรือไม่ */
export function hasExternalSurveyEnabled(cfg: Partial<SurveyConfig> | Record<string, unknown> | null | undefined): boolean {
  if (!cfg || typeof cfg !== 'object') return false;
  const ext = (cfg as { externalForm?: ExternalFormConfig | null }).externalForm;
  if (!ext || typeof ext !== 'object') return false;
  return Boolean(ext.enabled && typeof ext.formUrl === 'string' && ext.formUrl.trim());
}

/** ลบรหัสลับ (completionCode, responseSheetUrl, sheetWebhookSecret, lastSheetFingerprint) ก่อนส่ง surveyConfig ให้ฝั่งผู้ใช้งานทั่วไป */
export function sanitizeSurveyConfigForPublic<T>(cfg: T): T {
  if (!cfg || typeof cfg !== 'object') return cfg;
  const rec = cfg as Record<string, unknown>;
  const ext = rec.externalForm;
  if (!ext || typeof ext !== 'object') return cfg;
  const extRec = ext as Record<string, unknown>;
  const hasCode = Boolean(typeof extRec.completionCode === 'string' && extRec.completionCode.trim());
  const hasSheet = Boolean(typeof extRec.responseSheetUrl === 'string' && extRec.responseSheetUrl.trim());
  const hasWebhook = Boolean(typeof extRec.sheetWebhookSecret === 'string' && extRec.sheetWebhookSecret.trim());
  const nextExt: Record<string, unknown> = {
    ...extRec,
    hasCompletionCode: hasCode || Boolean(extRec.hasCompletionCode),
    hasResponseSheet: hasSheet || Boolean(extRec.hasResponseSheet),
    hasSheetWebhook: hasWebhook || Boolean(extRec.hasSheetWebhook),
  };
  delete nextExt.completionCode;
  delete nextExt.responseSheetUrl;
  delete nextExt.sheetWebhookSecret;
  delete nextExt.lastSheetFingerprint;
  return { ...rec, externalForm: nextExt } as T;
}

/** ตรวจความปลอดภัย URL ภายนอก (กัน SSRF เบื้องต้นระดับ hostname/protocol) */
export function validateExternalHttpUrl(rawUrl: string): { ok: true; url: URL } | { ok: false; error: string } {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return { ok: false, error: 'กรุณาระบุลิงก์แบบประเมิน' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'รูปแบบลิงก์ไม่ถูกต้อง (ต้องขึ้นต้นด้วย https://)' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'รองรับเฉพาะลิงก์ https:// หรือ http:// เท่านั้น' };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost') ||
    isPrivateOrReservedIp(host)
  ) {
    return { ok: false, error: 'ไม่อนุญาตให้เชื่อมลิงก์เครือข่ายภายในหรือ localhost' };
  }
  return { ok: true, url: parsed };
}

/** ตรวจว่า IP string เป็น private / loopback / link-local / metadata หรือไม่ */
export function isPrivateOrReservedIp(host: string): boolean {
  const clean = host.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (clean === '::1' || clean === '::' || clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80:')) {
    return true;
  }
  if (clean.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(clean.slice(7));
  }
  const ipv4 = clean.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!ipv4) return false;
  const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

/** ตรวจจับแพลตฟอร์มจาก URL */
export function detectExternalFormProvider(rawUrl: string): ExternalFormProvider {
  try {
    const u = new URL(rawUrl.trim());
    const h = u.hostname.toLowerCase();
    const p = u.pathname.toLowerCase();
    if (h === 'forms.gle' || (h.endsWith('google.com') && p.includes('/forms'))) return 'google_forms';
    if (
      h === 'forms.office.com' ||
      h === 'forms.microsoft.com' ||
      h === 'forms.cloud.microsoft' ||
      h.endsWith('.forms.office.com')
    ) {
      return 'microsoft_forms';
    }
    if (h === 'typeform.com' || h.endsWith('.typeform.com')) return 'typeform';
    if (h === 'tally.so' || h.endsWith('.tally.so')) return 'tally';
    if (h === 'jotform.com' || h.endsWith('.jotform.com')) return 'jotform';
    return 'custom';
  } catch {
    return 'custom';
  }
}

/** แปลง URL ให้ได้ formUrl (view), submitUrl (สำหรับ Google Forms relay), และ embedUrl (สำหรับ iframe) */
export function normalizeExternalFormUrls(rawUrl: string): {
  provider: ExternalFormProvider;
  formUrl: string;
  submitUrl?: string;
  embedUrl?: string;
} {
  const trimmed = rawUrl.trim();
  const provider = detectExternalFormProvider(trimmed);
  try {
    const u = new URL(trimmed);
    if (provider === 'google_forms') {
      const mE = u.pathname.match(/(\/forms\/(?:u\/\d+\/)?d\/e\/[a-zA-Z0-9_-]+)/);
      const mD = !mE ? u.pathname.match(/(\/forms\/(?:u\/\d+\/)?d\/[a-zA-Z0-9_-]+)/) : null;
      const base = mE?.[1] || mD?.[1];
      if (base) {
        const cleanBase = base.replace(/\/u\/\d+\//, '/');
        const origin = 'https://docs.google.com';
        return {
          provider,
          formUrl: `${origin}${cleanBase}/viewform`,
          submitUrl: `${origin}${cleanBase}/formResponse`,
          embedUrl: `${origin}${cleanBase}/viewform?embedded=true`,
        };
      }
      return { provider, formUrl: trimmed };
    }
    if (provider === 'microsoft_forms') {
      const embed = new URL(u.toString());
      embed.searchParams.set('embed', 'true');
      return { provider, formUrl: trimmed, embedUrl: embed.toString() };
    }
    if (provider === 'tally') {
      const embed = new URL(u.toString());
      embed.pathname = embed.pathname.replace(/^\/r\//, '/embed/');
      embed.searchParams.set('transparentBackground', '1');
      return { provider, formUrl: trimmed, embedUrl: embed.toString() };
    }
    if (provider === 'typeform' || provider === 'jotform') {
      return { provider, formUrl: trimmed, embedUrl: trimmed };
    }
    return { provider, formUrl: trimmed, embedUrl: trimmed };
  } catch {
    return { provider, formUrl: trimmed };
  }
}

/* ───────────── ตัวแยกโครงสร้าง Google Forms (FB_PUBLIC_LOAD_DATA_) ───────────── */

export interface ParsedExternalForm {
  provider: ExternalFormProvider;
  title?: string;
  description?: string;
  requiresSignIn: boolean;
  /** true เมื่อตรวจพบว่าฟอร์มต้นทางปิดรับคำตอบแล้ว */
  isClosed?: boolean;
  fields: ExternalFormField[];
  warnings: string[];
}

/** ดึงอาร์เรย์ JSON ของตัวแปร FB_PUBLIC_LOAD_DATA_ จาก HTML ของ Google Forms */
export function extractGoogleFormPublicData(html: string): unknown[] | null {
  const marker = 'FB_PUBLIC_LOAD_DATA_';
  const idx = html.indexOf(marker);
  if (idx === -1) return null;
  const start = html.indexOf('[', idx);
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '[') {
      depth++;
    } else if (ch === ']') {
      depth--;
      if (depth === 0) {
        const slice = html.slice(start, i + 1);
        try {
          const parsed = JSON.parse(slice);
          return Array.isArray(parsed) ? parsed : null;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/** แปลง HTML หน้า viewform ของ Google Forms เป็นรายการฟิลด์พร้อม entry.<id> จริง */
export function parseGoogleFormHtml(html: string, finalUrl = ''): ParsedExternalForm {
  const warnings: string[] = [];
  const lowerUrl = finalUrl.toLowerCase();
  const looksLogin =
    lowerUrl.includes('accounts.google.com') ||
    /servicelogin|identifierid/i.test(html.slice(0, 8000));
  const looksClosed =
    /no longer accepting responses|ไม่รับคำตอบแล้ว|ปิดรับคำตอบ|form is closed|ไม่เปิดรับคำตอบ/i.test(
      html.slice(0, 20000)
    );

  const data = extractGoogleFormPublicData(html);
  if (!data || !Array.isArray(data[1])) {
    return {
      provider: 'google_forms',
      requiresSignIn: looksLogin,
      isClosed: looksClosed,
      fields: [],
      warnings: [
        looksClosed
          ? 'Google Form นี้ปิดรับคำตอบแล้ว — สามารถวางลิงก์ Google Sheet เก็บคำตอบด้านล่างเพื่อดึงคำถามและนำเข้าคำตอบของทุกคนแทนได้เลย'
          : looksLogin
            ? 'Google Form นี้บังคับให้เข้าสู่ระบบ (เช่น เฉพาะบัญชีองค์กรหรือจำกัด 1 คำตอบ) — กรุณาวางข้อความคำถาม แนบภาพหน้าจอ หรือวางลิงก์ Google Sheet เก็บคำตอบแทน'
            : 'ไม่พบข้อมูลคำถามสาธารณะในหน้า Google Form นี้ — ลองวางข้อความคำถาม แนบภาพหน้าจอ หรือวางลิงก์ Google Sheet เก็บคำตอบแทน',
      ],
    };
  }

  const formBody = data[1] as unknown[];
  const description = typeof formBody[0] === 'string' ? formBody[0].trim() : undefined;
  const rawItems = Array.isArray(formBody[1]) ? (formBody[1] as unknown[]) : [];
  const title =
    (typeof formBody[8] === 'string' && formBody[8].trim()) ||
    (typeof data[3] === 'string' && data[3].trim()) ||
    undefined;

  // ฟอร์มที่เปิดเก็บอีเมลอัตโนมัติหรือจำกัด 1 คำตอบ มักมี flag ใน formBody[10]
  const settings = Array.isArray(formBody[10]) ? (formBody[10] as unknown[]) : [];
  const collectsEmailAuto = settings[6] === 2 || settings[6] === 3;
  const limitOneResponse = settings[1] === 1;
  const requiresSignIn = looksLogin || collectsEmailAuto || limitOneResponse;
  if (requiresSignIn) {
    warnings.push(
      'ฟอร์ม Google นี้ตั้งค่าบังคับล็อกอินหรือจำกัด 1 คำตอบ — แนะนำใช้โหมดเปิดลิงก์เติมคำตอบล่วงหน้า (Pre-fill) หรือเปิดฟอร์มโดยตรงเพื่อให้ผู้ตอบกดส่งด้วยบัญชีตัวเอง'
    );
  }

  const fields: ExternalFormField[] = [];
  let pageIndex = 0;
  let currentSectionTitle: string | undefined;

  for (const item of rawItems) {
    if (!Array.isArray(item)) continue;
    const label = typeof item[1] === 'string' ? item[1].trim() : '';
    const desc = typeof item[2] === 'string' && item[2].trim() ? item[2].trim() : undefined;
    const typeCode = Number(item[3]);
    const entries = Array.isArray(item[4]) ? (item[4] as unknown[]) : [];

    // 8 = Page break / Section header
    if (typeCode === 8) {
      pageIndex++;
      currentSectionTitle = label || `ส่วนที่ ${pageIndex + 1}`;
      continue;
    }
    // 6 = Title & description block, 11 = Image, 12 = Video (ไม่ใช่ช่องกรอก)
    if (typeCode === 6 || typeCode === 11 || typeCode === 12) continue;

    // 7 = Multiple-choice grid / Checkbox grid (หลายแถว แต่ละแถวมี entry id ของตัวเอง)
    if (typeCode === 7 && entries.length > 0) {
      for (const rowEntry of entries) {
        if (!Array.isArray(rowEntry)) continue;
        const entryId = rowEntry[0];
        if (entryId == null) continue;
        const rawChoices = Array.isArray(rowEntry[1]) ? (rowEntry[1] as unknown[]) : [];
        const options = rawChoices
          .map((c) => (Array.isArray(c) && typeof c[0] === 'string' ? c[0].trim() : ''))
          .filter(Boolean);
        const required = rowEntry[2] === 1;
        const rowLabel =
          Array.isArray(rowEntry[3]) && typeof rowEntry[3][0] === 'string'
            ? rowEntry[3][0].trim()
            : '';
        const isCheckboxGrid = Array.isArray(rowEntry[11]) && rowEntry[11][0] === 1;
        const fullLabel = rowLabel ? (label ? `${label} — ${rowLabel}` : rowLabel) : label || `คำถาม #${fields.length + 1}`;
        fields.push({
          fieldId: `entry.${String(entryId)}`,
          label: fullLabel,
          description: desc,
          inferredType: isCheckboxGrid ? 'multiple_select' : 'single_select',
          required,
          options,
          pageIndex,
          sectionTitle: currentSectionTitle,
          rowLabel: rowLabel || undefined,
        });
      }
      continue;
    }

    const first = Array.isArray(entries[0]) ? (entries[0] as unknown[]) : null;
    if (!first || first[0] == null) continue;
    const entryId = `entry.${String(first[0])}`;
    const required = first[2] === 1;
    const rawChoices = Array.isArray(first[1]) ? (first[1] as unknown[]) : [];

    let allowOther = false;
    const options: string[] = [];
    for (const c of rawChoices) {
      if (!Array.isArray(c)) continue;
      if (c[4] === 1) {
        allowOther = true;
        continue;
      }
      if (typeof c[0] === 'string' && c[0].trim()) {
        options.push(c[0].trim());
      }
    }

    let inferredType: CanonicalSurveyInput;
    let scaleMin: number | undefined;
    let scaleMax: number | undefined;
    let scaleLabels: string[] | undefined;

    switch (typeCode) {
      case 0: // Short text
        inferredType = /อีเมล|email/i.test(label)
          ? 'email'
          : /เบอร์|โทร|phone|tel/i.test(label)
            ? 'tel'
            : 'text';
        break;
      case 1: // Paragraph
        inferredType = 'textarea';
        break;
      case 2: // Radio / Multiple choice
        inferredType = 'single_select';
        break;
      case 3: // Dropdown
        inferredType = 'dropdown';
        break;
      case 4: // Checkboxes
        inferredType = 'multiple_select';
        break;
      case 5: // Linear scale
      case 18: { // Star/Rating (newer Google Forms)
        inferredType = 'likert';
        const nums = options.map((o) => Number(o)).filter((n) => Number.isFinite(n));
        scaleMin = nums.length ? Math.min(...nums) : 1;
        scaleMax = nums.length ? Math.max(...nums) : 5;
        const lowHigh = Array.isArray(first[3]) ? (first[3] as unknown[]) : [];
        const lowLabel = typeof lowHigh[0] === 'string' ? lowHigh[0].trim() : '';
        const highLabel = typeof lowHigh[1] === 'string' ? lowHigh[1].trim() : '';
        const levels = Math.max(2, Math.min(10, scaleMax - scaleMin + 1));
        if (lowLabel || highLabel) {
          const labels = Array.from({ length: levels }, () => '');
          if (lowLabel) labels[0] = lowLabel;
          if (highLabel) labels[levels - 1] = highLabel;
          scaleLabels = labels;
        }
        break;
      }
      case 9: // Date
        inferredType = 'date';
        break;
      case 10: // Time
        inferredType = 'time';
        break;
      case 13: // File upload
        inferredType = 'file_upload';
        warnings.push(`คำถาม "${label || entryId}" เป็นแบบอัปโหลดไฟล์บน Google Drive (ต้องอัปโหลดบน Google Forms โดยตรง)`);
        break;
      default:
        inferredType = options.length > 0 ? 'single_select' : 'text';
    }

    fields.push({
      fieldId: entryId,
      label: label || `คำถาม #${fields.length + 1}`,
      description: desc,
      inferredType,
      required,
      ...(options.length > 0 && inferredType !== 'likert' ? { options } : {}),
      ...(allowOther ? { allowOther: true } : {}),
      pageIndex,
      ...(currentSectionTitle ? { sectionTitle: currentSectionTitle } : {}),
      ...(scaleMin != null ? { scaleMin } : {}),
      ...(scaleMax != null ? { scaleMax } : {}),
      ...(scaleLabels ? { scaleLabels } : {}),
    });
  }

  return {
    provider: 'google_forms',
    title,
    description,
    requiresSignIn,
    fields,
    warnings,
  };
}

/* ───────────── ตัวแยกโครงสร้าง Microsoft Forms (Public JSON / HTML) ───────────── */

export function parseMicrosoftFormPayload(payload: unknown): ParsedExternalForm {
  const warnings: string[] = [];
  if (!payload || typeof payload !== 'object') {
    return {
      provider: 'microsoft_forms',
      requiresSignIn: true,
      fields: [],
      warnings: [
        'ไม่พบโครงสร้างสาธารณะของ Microsoft Forms (มักบังคับล็อกอิน Microsoft 365) — วางข้อความคำถามหรือแนบภาพหน้าจอให้ AI วิเคราะห์ได้ทันที',
      ],
    };
  }
  const obj = payload as Record<string, unknown>;
  const title = typeof obj.title === 'string' ? obj.title.trim() : undefined;
  const description = typeof obj.description === 'string' ? obj.description.trim() : undefined;
  const rawQuestions = Array.isArray(obj.questions) ? (obj.questions as Record<string, unknown>[]) : [];

  const fields: ExternalFormField[] = [];
  let sectionTitle: string | undefined;
  let pageIndex = 0;

  const sorted = [...rawQuestions].sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0));
  for (const q of sorted) {
    const qType = String(q.type || '');
    const label = String(q.title || '').replace(/<[^>]+>/g, '').trim();
    const desc = typeof q.subtitle === 'string' && q.subtitle.trim()
      ? q.subtitle.replace(/<[^>]+>/g, '').trim()
      : undefined;
    const id = String(q.id || `ms_${fields.length + 1}`);
    const required = Boolean(q.required);

    if (qType === 'Question.ColumnGroup' || qType === 'Question.Section') {
      pageIndex++;
      sectionTitle = label || `ส่วนที่ ${pageIndex + 1}`;
      continue;
    }

    let info: Record<string, unknown> = {};
    if (typeof q.questionInfo === 'string') {
      try {
        info = JSON.parse(q.questionInfo) as Record<string, unknown>;
      } catch {
        info = {};
      }
    } else if (q.questionInfo && typeof q.questionInfo === 'object') {
      info = q.questionInfo as Record<string, unknown>;
    }

    if (qType === 'Question.Choice') {
      const choicesRaw = Array.isArray(info.Choices) ? (info.Choices as Array<{ Description?: string }>) : [];
      const options = choicesRaw.map((c) => String(c?.Description || '').trim()).filter(Boolean);
      const isMulti = Number(info.ChoiceType) === 2;
      const isDropdown = Boolean(info.IsDropdown);
      fields.push({
        fieldId: id,
        label: label || `คำถาม #${fields.length + 1}`,
        description: desc,
        inferredType: isMulti ? 'multiple_select' : isDropdown ? 'dropdown' : 'single_select',
        required,
        options,
        ...(info.AllowOtherAnswer ? { allowOther: true } : {}),
        pageIndex,
        ...(sectionTitle ? { sectionTitle } : {}),
      });
    } else if (qType === 'Question.Rating' || qType === 'Question.NPS') {
      const maxLen = qType === 'Question.NPS' ? 10 : Math.max(2, Math.min(10, Number(info.Length) || 5));
      const minVal = qType === 'Question.NPS' ? 0 : 1;
      fields.push({
        fieldId: id,
        label: label || `คำถาม #${fields.length + 1}`,
        description: desc,
        inferredType: 'likert',
        required,
        scaleMin: minVal,
        scaleMax: maxLen,
        pageIndex,
        ...(sectionTitle ? { sectionTitle } : {}),
      });
    } else if (qType === 'Question.DateTime') {
      fields.push({
        fieldId: id,
        label: label || `คำถาม #${fields.length + 1}`,
        description: desc,
        inferredType: 'date',
        required,
        pageIndex,
        ...(sectionTitle ? { sectionTitle } : {}),
      });
    } else if (qType === 'Question.TextField') {
      const multiline = Boolean(info.Multiline);
      fields.push({
        fieldId: id,
        label: label || `คำถาม #${fields.length + 1}`,
        description: desc,
        inferredType: multiline ? 'textarea' : /อีเมล|email/i.test(label) ? 'email' : 'text',
        required,
        pageIndex,
        ...(sectionTitle ? { sectionTitle } : {}),
      });
    } else if (qType === 'Question.MatrixChoiceGroup') {
      const cols = Array.isArray(info.Choices)
        ? (info.Choices as Array<{ Description?: string }>).map((c) => String(c?.Description || '').trim()).filter(Boolean)
        : [];
      const rows = Array.isArray(q.rows) ? (q.rows as Array<{ id?: string; title?: string }>) : [];
      for (const r of rows) {
        const rTitle = String(r.title || '').trim();
        fields.push({
          fieldId: String(r.id || `${id}_${fields.length + 1}`),
          label: rTitle ? `${label} — ${rTitle}` : label,
          description: desc,
          inferredType: 'single_select',
          required,
          options: cols,
          pageIndex,
          ...(sectionTitle ? { sectionTitle } : {}),
          ...(rTitle ? { rowLabel: rTitle } : {}),
        });
      }
    }
  }

  return {
    provider: 'microsoft_forms',
    title,
    description,
    requiresSignIn: false,
    fields,
    warnings,
  };
}

/* ───────────── ตัวแยกข้อความคำถามที่วางเอง / HTML ทั่วไป (Fallback ไม่ต้องใช้ AI Key) ───────────── */

function stripHtmlTags(s: string): string {
  return s
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, '\n')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

/** แยกคำถามจาก HTML ฟอร์มทั่วไป (<label>, <input>, <select>, <textarea>) */
export function parseGenericHtmlForm(html: string, provider: ExternalFormProvider = 'custom'): ParsedExternalForm {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripHtmlTags(titleMatch[1]).replace(/\s+/g, ' ').trim() : undefined;

  const labelByFor = new Map<string, string>();
  const labelRe = /<label\b[^>]*for=["']([^"']+)["'][^>]*>([\s\S]*?)<\/label>/gi;
  let lm: RegExpExecArray | null;
  while ((lm = labelRe.exec(html)) !== null) {
    const clean = stripHtmlTags(lm[2]).replace(/\s+/g, ' ').trim();
    if (clean) labelByFor.set(lm[1], clean);
  }

  const fields: ExternalFormField[] = [];
  const seen = new Set<string>();
  const radioGroups = new Map<string, ExternalFormField>();

  const fieldRe = /<(input|textarea|select)\b([^>]*)>([\s\S]*?(?:<\/select>)?)/gi;
  let fm: RegExpExecArray | null;
  while ((fm = fieldRe.exec(html)) !== null) {
    const tag = fm[1].toLowerCase();
    const attrs = fm[2] || '';
    const inner = fm[3] || '';
    const getAttr = (k: string) => {
      const m = attrs.match(new RegExp(`\\b${k}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
      return (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').trim();
    };
    const type = (getAttr('type') || (tag === 'textarea' ? 'textarea' : tag === 'select' ? 'select' : 'text')).toLowerCase();
    if (['hidden', 'submit', 'button', 'reset', 'image', 'password', 'csrf'].includes(type)) continue;

    const name = getAttr('name') || getAttr('id');
    if (!name || /^(csrf|_token|fbzx|fvv|draftResponse|pageHistory)$/i.test(name)) continue;

    const id = getAttr('id');
    const aria = getAttr('aria-label') || getAttr('placeholder');
    const rawLabel = (id && labelByFor.get(id)) || aria || name;
    const required = /\brequired\b/i.test(attrs) || rawLabel.includes('*');
    const label = rawLabel.replace(/\s*\*\s*$/, '').trim();

    if (type === 'radio' || type === 'checkbox') {
      const val = getAttr('value') || label;
      const existing = radioGroups.get(name);
      if (existing) {
        if (val && val !== 'on' && !existing.options?.includes(val)) {
          existing.options = [...(existing.options || []), val];
        }
        continue;
      }
      const field: ExternalFormField = {
        fieldId: name,
        label: label || name,
        inferredType: type === 'checkbox' ? 'multiple_select' : 'single_select',
        required,
        options: val && val !== 'on' ? [val] : [],
      };
      radioGroups.set(name, field);
      fields.push(field);
      continue;
    }

    if (seen.has(name)) continue;
    seen.add(name);

    if (tag === 'select') {
      const options: string[] = [];
      const optRe = /<option\b[^>]*>([\s\S]*?)<\/option>/gi;
      let om: RegExpExecArray | null;
      while ((om = optRe.exec(inner)) !== null) {
        const text = stripHtmlTags(om[1]).replace(/\s+/g, ' ').trim();
        if (text && !/^(เลือก|กรุณาเลือก|select|--)/i.test(text)) options.push(text);
      }
      fields.push({
        fieldId: name,
        label: label || name,
        inferredType: 'dropdown',
        required,
        options,
      });
      continue;
    }

    const inferredType: CanonicalSurveyInput =
      tag === 'textarea'
        ? 'textarea'
        : type === 'email'
          ? 'email'
          : type === 'tel'
            ? 'tel'
            : type === 'number'
              ? 'number'
              : type === 'date'
                ? 'date'
                : type === 'time'
                  ? 'time'
                  : 'text';
    fields.push({ fieldId: name, label: label || name, inferredType, required });
  }

  return {
    provider,
    title,
    requiresSignIn: /sign in|log in|เข้าสู่ระบบ/i.test(title || '') && fields.length === 0,
    fields,
    warnings:
      fields.length === 0
        ? ['หน้าเว็บนี้โหลดคำถามด้วย JavaScript หรือจำกัดสิทธิ์เข้าถึง — กรุณาวางข้อความคำถามหรืออัปโหลดภาพหน้าจอให้ AI วิเคราะห์แทน']
        : [],
  };
}

/** แยกคำถามจากข้อความที่แอดมินก๊อปมาวาง (รองรับไทย/อังกฤษ, เลขข้อ, ตัวเลือก, สเกล 1-5) */
export function parsePastedFormText(rawText: string, provider: ExternalFormProvider = 'custom'): ParsedExternalForm {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const fields: ExternalFormField[] = [];
  let title: string | undefined;
  let currentSection: string | undefined;
  let pageIndex = 0;
  let current: ExternalFormField | null = null;

  const flush = () => {
    if (!current) return;
    if (current.options && current.options.length > 0 && current.inferredType === 'text') {
      current.inferredType = 'single_select';
    }
    fields.push(current);
    current = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^(ส่วนที่|ตอนที่|section|part)\s*\d*/i.test(line)) {
      flush();
      pageIndex++;
      currentSection = line;
      continue;
    }

    const qNumMatch = line.match(/^(?:ข้อที่\s*)?(\d{1,2})\s*[.)]\s+(.+)$/);
    const optMatch = line.match(/^(?:[-•*○◯☐□[\]()]+|[a-zก-ฮ]\))\s+(.+)$/i);

    if (qNumMatch) {
      flush();
      const rawQ = qNumMatch[2].trim();
      const required = /\*\s*$|จำเป็น|required/i.test(rawQ);
      const label = rawQ.replace(/\s*\*\s*$/, '').trim();
      const isScale = /(1\s*(?:[-–]|ถึง)\s*5|ระดับความพึงพอใจ|ความพึงพอใจ|มากที่สุด.*น้อยที่สุด|rating|scale)/i.test(label);
      const isMulti = /(เลือกได้มากกว่า|เลือกได้หลาย|checkbox|multiple)/i.test(label);
      const isLong = /(ข้อเสนอแนะ|ความคิดเห็น|อธิบาย|เพิ่มเติม|comment|feedback|suggestion)/i.test(label);
      const isEmail = /(อีเมล|e-?mail)/i.test(label);
      const isTel = /(เบอร์โทร|โทรศัพท์|phone)/i.test(label);
      const isDate = /(วันที่|date)/i.test(label);

      current = {
        fieldId: `ext_q_${fields.length + 1}`,
        label,
        inferredType: isMulti
          ? 'multiple_select'
          : isScale
            ? 'likert'
            : isLong
              ? 'textarea'
              : isEmail
                ? 'email'
                : isTel
                  ? 'tel'
                  : isDate
                    ? 'date'
                    : 'text',
        required,
        pageIndex,
        ...(currentSection ? { sectionTitle: currentSection } : {}),
        ...(isScale ? { scaleMin: 1, scaleMax: 5 } : {}),
      };
      continue;
    }

    if (optMatch && current) {
      const optText = optMatch[1].trim();
      if (/^(อื่น\s*ๆ|other)/i.test(optText)) {
        current.allowOther = true;
      } else if (optText) {
        current.options = [...(current.options || []), optText];
        if (current.inferredType === 'text' || current.inferredType === 'likert') {
          current.inferredType = 'single_select';
        }
      }
      continue;
    }

    if (i === 0 && !current && lines.length > 1) {
      title = line;
      continue;
    }

    // บรรทัดที่ลงท้ายด้วย ? หรือ * โดยไม่มีเลขข้อ
    if (!current || /[?*]$/.test(line)) {
      flush();
      const required = /\*\s*$/.test(line);
      const label = line.replace(/\s*\*\s*$/, '').trim();
      if (label.length >= 2) {
        const isLong = /(ข้อเสนอแนะ|ความคิดเห็น|เพิ่มเติม|comment|feedback)/i.test(label);
        const isScale = /(ความพึงพอใจ|ระดับ|มากที่สุด|rating)/i.test(label);
        current = {
          fieldId: `ext_q_${fields.length + 1}`,
          label,
          inferredType: isScale ? 'likert' : isLong ? 'textarea' : 'text',
          required,
          pageIndex,
          ...(currentSection ? { sectionTitle: currentSection } : {}),
          ...(isScale ? { scaleMin: 1, scaleMax: 5 } : {}),
        };
      }
    } else if (current) {
      // ตัวเลือกที่ขึ้นบรรทัดใหม่สั้น ๆ หลังคำถาม
      if (line.length <= 60 && !/^(คำตอบของคุณ|your answer|กรุณากรอก)/i.test(line)) {
        if (/^(อื่น\s*ๆ|other)/i.test(line)) {
          current.allowOther = true;
        } else {
          current.options = [...(current.options || []), line];
          if (current.inferredType === 'text') current.inferredType = 'single_select';
        }
      }
    }
  }
  flush();

  return {
    provider,
    title,
    requiresSignIn: false,
    fields,
    warnings: [],
  };
}

/* ───────────── ตัวช่วยตรวจโปรไฟล์และจับคู่คำถามแบบ Heuristic (ไม่พึ่ง API Key) ───────────── */

const PROFILE_PATTERNS: Array<{ field: ExternalProfileSource; re: RegExp }> = [
  { field: 'studentId', re: /รหัสนักศึกษา|รหัสประจำตัว|รหัส\s*นศ|student\s*id|psu\s*id/i },
  { field: 'email', re: /อีเมล|e-?mail|เมล\s*ม\.อ/i },
  { field: 'fullName', re: /ชื่อ\s*[-–]?\s*(?:นาม)?สกุล|ชื่อเต็ม|full\s*name|your\s*name/i },
  { field: 'firstName', re: /^ชื่อ(?:จริง)?$|\bfirst\s*name\b/i },
  { field: 'lastName', re: /^นามสกุล$|^สกุล$|\blast\s*name\b|\bsurname\b/i },
  { field: 'department', re: /สาขาวิชา|ภาควิชา|คณะ|หน่วยงาน|หลักสูตร|department|faculty|major/i },
  { field: 'activityCode', re: /รหัสกิจกรรม|activity\s*code/i },
  { field: 'activityName', re: /ชื่อกิจกรรม|หัวข้อกิจกรรม|activity\s*name/i },
];

export function detectProfileField(label: string, inferredType?: CanonicalSurveyInput): ExternalProfileSource | null {
  const clean = label.trim();
  if (!clean) return null;
  if (inferredType === 'likert' || inferredType === 'multiple_select' || inferredType === 'date' || inferredType === 'time') {
    return null;
  }
  for (const p of PROFILE_PATTERNS) {
    if (p.re.test(clean)) return p.field;
  }
  return null;
}

function tokenizeForMatch(text: string): Set<string> {
  const clean = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const tokens = new Set<string>();
  for (const w of clean.split(' ')) {
    if (!w) continue;
    tokens.add(w);
    // สร้าง Thai/general 3-gram เพื่อเทียบคำไทยที่ไม่มีเว้นวรรคได้แม่นยำขึ้น
    if (w.length >= 4) {
      for (let i = 0; i <= w.length - 3; i++) {
        tokens.add(w.slice(i, i + 3));
      }
    }
  }
  return tokens;
}

function similarityScore(a: string, b: string): number {
  const ta = tokenizeForMatch(a);
  const tb = tokenizeForMatch(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let inter = 0;
  for (const t of ta) {
    if (tb.has(t)) inter++;
  }
  return (2 * inter) / (ta.size + tb.size);
}

/** จับคู่ค่าตัวเลือกของฝั่งเรา → ค่าที่ฟอร์มภายนอกคาดหวัง (เช่น 1..5 ↔ น้อยที่สุด..มากที่สุด) */
export function buildOptionValueMap(
  localQ: SurveyQuestion,
  extField: ExternalFormField
): Record<string, string> | undefined {
  const localType = normalizeQuestionType(localQ.type);
  const extOpts = extField.options || [];

  // กรณีฝั่งเราเป็น likert (1..5) และฟอร์มภายนอกเป็นตัวเลือก 5 ระดับ
  if (localType === 'likert' && extField.inferredType !== 'likert' && extOpts.length >= 2) {
    const start = localQ.presentation?.startFrom ?? 1;
    const levels = localQ.presentation?.levels ?? 5;
    if (extOpts.length === levels) {
      // ตรวจว่าตัวเลือกภายนอกเรียงจาก "มากที่สุด → น้อยที่สุด" หรือ "น้อยที่สุด → มากที่สุด"
      const firstIsHigh = /มากที่สุด|ดีมาก|เห็นด้วยอย่างยิ่ง|5|highest|excellent/i.test(extOpts[0]);
      const map: Record<string, string> = {};
      for (let i = 0; i < levels; i++) {
        const val = String(start + i);
        map[val] = firstIsHigh ? extOpts[levels - 1 - i] : extOpts[i];
      }
      return map;
    }
  }

  // กรณีทั้งคู่เป็นตัวเลือก (radio / dropdown / checkbox) ที่ข้อความต่างกันเล็กน้อย
  const localOpts = localQ.options || [];
  if (localOpts.length > 0 && extOpts.length > 0) {
    const map: Record<string, string> = {};
    let hasDiff = false;
    for (const lo of localOpts) {
      if (extOpts.includes(lo)) {
        map[lo] = lo;
        continue;
      }
      let best = '';
      let bestScore = 0;
      for (const eo of extOpts) {
        const sc = similarityScore(lo, eo);
        if (sc > bestScore) {
          bestScore = sc;
          best = eo;
        }
      }
      if (best && bestScore >= 0.45) {
        map[lo] = best;
        hasDiff = true;
      }
    }
    if (hasDiff) return map;
  }

  return undefined;
}

/** จับคู่ฟิลด์ภายนอกกับคำถามที่มีอยู่แล้วในระบบเรา + ข้อมูลโปรไฟล์นักศึกษา (ไม่พึ่ง API Key) */
export function heuristicMatchExternalFields(
  fields: readonly ExternalFormField[],
  existingQuestions: readonly SurveyQuestion[]
): ExternalFieldMapping[] {
  const usedQuestions = new Set<string>();

  return fields.map((f) => {
    const profile = detectProfileField(f.label, f.inferredType);

    let bestQ: SurveyQuestion | null = null;
    let bestScore = 0;
    for (const q of existingQuestions) {
      if (usedQuestions.has(q.id)) continue;
      let sc = similarityScore(f.label, q.question);
      const qType = normalizeQuestionType(q.type);
      if (qType === f.inferredType) sc += 0.12;
      if (
        (qType === 'likert' && (f.inferredType === 'single_select' || f.inferredType === 'likert')) ||
        (f.inferredType === 'likert' && qType === 'single_select')
      ) {
        sc += 0.08;
      }
      if (sc > bestScore) {
        bestScore = sc;
        bestQ = q;
      }
    }

    if (bestQ && bestScore >= 0.5) {
      usedQuestions.add(bestQ.id);
      const optionValueMap = buildOptionValueMap(bestQ, f);
      return {
        externalFieldId: f.fieldId,
        externalLabel: f.label,
        source: 'question',
        questionId: bestQ.id,
        ...(optionValueMap ? { optionValueMap } : {}),
        confidence: Math.min(0.98, Number(bestScore.toFixed(2))),
        reason: `ตรงกับคำถาม "${bestQ.question.slice(0, 48)}"`,
      };
    }

    if (profile) {
      return {
        externalFieldId: f.fieldId,
        externalLabel: f.label,
        source: 'profile',
        profileField: profile,
        confidence: 0.9,
        reason: `เติมอัตโนมัติจากโปรไฟล์ (${EXTERNAL_PROFILE_LABELS[profile]})`,
      };
    }

    if (bestQ && bestScore >= 0.32) {
      usedQuestions.add(bestQ.id);
      const optionValueMap = buildOptionValueMap(bestQ, f);
      return {
        externalFieldId: f.fieldId,
        externalLabel: f.label,
        source: 'question',
        questionId: bestQ.id,
        ...(optionValueMap ? { optionValueMap } : {}),
        confidence: Number(bestScore.toFixed(2)),
        reason: `ใกล้เคียงกับ "${bestQ.question.slice(0, 48)}" (ควรตรวจสอบ)`,
      };
    }

    return {
      externalFieldId: f.fieldId,
      externalLabel: f.label,
      source: 'skip',
      confidence: 0,
      reason: 'ยังไม่มีคำถามที่ตรงกันในระบบ',
    };
  });
}

/** แปลงรายการฟิลด์จากฟอร์มภายนอก → สร้าง Sections + Questions + 1-to-1 Mappings ในระบบเรา */
export function convertExternalFieldsToSurvey(
  fields: readonly ExternalFormField[],
  opts: { autoMapProfileFields?: boolean } = {}
): {
  sections: SurveySection[];
  questions: SurveyQuestion[];
  mappings: ExternalFieldMapping[];
} {
  const autoProfile = opts.autoMapProfileFields !== false;
  const sectionMap = new Map<string, SurveySection>();
  const ensureSection = (title?: string): string => {
    const clean = (title || '').trim();
    if (!clean) {
      if (!sectionMap.has(DEFAULT_SECTION_ID)) {
        sectionMap.set(DEFAULT_SECTION_ID, { id: DEFAULT_SECTION_ID, label: 'แบบประเมิน', order: 0 });
      }
      return DEFAULT_SECTION_ID;
    }
    const existing = [...sectionMap.values()].find((s) => s.label === clean);
    if (existing) return existing.id;
    const id = `sec_ext_${sectionMap.size + 1}`;
    sectionMap.set(id, { id, label: clean, order: sectionMap.size });
    return id;
  };

  const questions: SurveyQuestion[] = [];
  const mappings: ExternalFieldMapping[] = [];

  fields.forEach((f, idx) => {
    const profile = autoProfile ? detectProfileField(f.label, f.inferredType) : null;
    // ถ้าฟิลด์เป็นข้อมูลนักศึกษาที่ระบบมีอยู่แล้ว (รหัส นศ., อีเมล, ชื่อ-สกุล) และไม่ใช่ dropdown ตัวเลือกพิเศษ → ผูกโปรไฟล์อัตโนมัติไม่ต้องถามซ้ำ
    if (profile && (!f.options || f.options.length === 0)) {
      mappings.push({
        externalFieldId: f.fieldId,
        externalLabel: f.label,
        source: 'profile',
        profileField: profile,
        confidence: 0.95,
        reason: `เติมอัตโนมัติจากโปรไฟล์ (${EXTERNAL_PROFILE_LABELS[profile]})`,
      });
      return;
    }

    const sectionId = ensureSection(f.sectionTitle);
    const qId = `q_ext_${idx + 1}_${f.fieldId.replace(/[^a-zA-Z0-9]/g, '').slice(-8) || idx}`;

    const q: SurveyQuestion = {
      id: qId,
      type: f.inferredType,
      question: f.label,
      ...(f.description ? { description: f.description } : {}),
      sectionId,
      required: Boolean(f.required),
      ...(f.options && f.options.length > 0 ? { options: f.options } : {}),
      ...(f.allowOther ? { allowOther: true } : {}),
      ...(f.inferredType === 'likert'
        ? {
            presentation: {
              shape: 'circle',
              levels: Math.max(2, Math.min(10, (f.scaleMax ?? 5) - (f.scaleMin ?? 1) + 1)),
              startFrom: f.scaleMin === 0 ? 0 : 1,
              connect: true,
              ...(f.scaleLabels?.length ? { scaleLabels: f.scaleLabels } : {}),
            },
          }
        : {}),
    };
    questions.push(q);
    mappings.push({
      externalFieldId: f.fieldId,
      externalLabel: f.label,
      source: 'question',
      questionId: qId,
      confidence: 1,
      reason: 'นำเข้าตรงจากฟอร์มภายนอก',
    });
  });

  const sections = [...sectionMap.values()].sort((a, b) => a.order - b.order);
  return {
    sections: sections.length > 1 ? sections : [],
    questions,
    mappings,
  };
}

/* ───────────── สร้างค่าที่จะส่ง & ลิงก์ Pre-fill ───────────── */

function resolveProfileValue(field: ExternalProfileSource, p?: ExternalSubmissionProfile): string {
  if (!p) return '';
  switch (field) {
    case 'studentId':
      return (p.studentId || '').trim();
    case 'firstName':
      return (p.firstName || '').trim();
    case 'lastName':
      return (p.lastName || '').trim();
    case 'fullName':
      return (p.fullName || [p.firstName, p.lastName].filter(Boolean).join(' ')).trim();
    case 'email':
      return (p.email || '').trim();
    case 'department':
      return (p.department || '').trim();
    case 'activityCode':
      return (p.activityCode || '').trim();
    case 'activityName':
      return (p.activityName || '').trim();
    default:
      return '';
  }
}

/** แปลงคำตอบในระบบเรา + โปรไฟล์นักศึกษา → ชุดฟิลด์พร้อมส่งเข้าฟอร์มภายนอก */
export function resolveExternalSubmissionValues(input: {
  externalForm: ExternalFormConfig;
  questions: readonly SurveyQuestion[];
  answers: Record<string, SurveyAnswerValue>;
  otherAnswers?: Record<string, string>;
  profile?: ExternalSubmissionProfile;
}): ResolvedExternalEntry[] {
  const { externalForm, questions, answers, otherAnswers = {}, profile } = input;
  const mappings = externalForm.mappings || [];
  const fieldById = new Map((externalForm.fields || []).map((f) => [f.fieldId, f]));
  const qById = new Map(questions.map((q) => [q.id, q]));
  const out: ResolvedExternalEntry[] = [];

  for (const m of mappings) {
    if (m.source === 'skip' || !m.externalFieldId) continue;
    const extField = fieldById.get(m.externalFieldId);
    const label = m.externalLabel || extField?.label || m.externalFieldId;

    if (m.source === 'static') {
      const v = (m.staticValue || '').trim();
      if (v) out.push({ fieldId: m.externalFieldId, label, values: [v], inferredType: extField?.inferredType });
      continue;
    }

    if (m.source === 'profile' && m.profileField) {
      const v = resolveProfileValue(m.profileField, profile);
      if (v) out.push({ fieldId: m.externalFieldId, label, values: [v], inferredType: extField?.inferredType });
      continue;
    }

    if (m.source === 'question' && m.questionId) {
      const q = qById.get(m.questionId);
      const raw = answers[m.questionId];
      if (raw === undefined || raw === null || raw === '') continue;

      const mapVal = (s: string) => (m.optionValueMap && m.optionValueMap[s] ? m.optionValueMap[s] : s);
      const otherText = (otherAnswers[m.questionId] || '').trim();

      if (Array.isArray(raw)) {
        const vals: string[] = [];
        let otherVal: string | undefined;
        for (const item of raw) {
          const s = String(item);
          if (s === '__other__') {
            if (otherText) otherVal = otherText;
          } else if (s === '__none__') {
            vals.push('ไม่มี');
          } else {
            vals.push(mapVal(s));
          }
        }
        if (vals.length > 0 || otherVal) {
          out.push({
            fieldId: m.externalFieldId,
            label,
            values: vals,
            ...(otherVal ? { otherValue: otherVal } : {}),
            inferredType: extField?.inferredType,
          });
        }
      } else {
        const s = String(raw);
        if (s === '__other__') {
          if (otherText) {
            out.push({
              fieldId: m.externalFieldId,
              label,
              values: [],
              otherValue: otherText,
              inferredType: extField?.inferredType,
            });
          }
        } else if (s === '__none__') {
          out.push({ fieldId: m.externalFieldId, label, values: ['ไม่มี'], inferredType: extField?.inferredType });
        } else {
          const formatted = m.optionValueMap?.[s]
            ? m.optionValueMap[s]
            : q && normalizeQuestionType(q.type) !== 'likert' && normalizeQuestionType(q.type) !== 'date' && normalizeQuestionType(q.type) !== 'time'
              ? formatAnswerForDisplay(q, raw, otherText)
              : s;
          if (formatted) {
            out.push({ fieldId: m.externalFieldId, label, values: [formatted], inferredType: extField?.inferredType });
          }
        }
      }
    }
  }

  return out;
}

/** สร้างลิงก์ Pre-fill URL สำหรับเปิดฟอร์มภายนอกพร้อมเติมคำตอบไว้ล่วงหน้า */
export function buildExternalPrefillUrl(
  externalForm: ExternalFormConfig,
  entries: readonly ResolvedExternalEntry[]
): { url: string; supportsPrefill: boolean } {
  const base = externalForm.formUrl?.trim();
  if (!base) return { url: '', supportsPrefill: false };
  if (entries.length === 0) return { url: base, supportsPrefill: false };

  try {
    const u = new URL(base);
    if (externalForm.provider === 'google_forms') {
      u.searchParams.set('usp', 'pp_url');
      let added = 0;
      for (const e of entries) {
        if (!/^entry\.\d+$/.test(e.fieldId)) continue;
        for (const v of e.values) {
          u.searchParams.append(e.fieldId, v);
          added++;
        }
        if (e.otherValue) {
          u.searchParams.append(e.fieldId, '__other_option__');
          u.searchParams.append(`${e.fieldId}.other_option_response`, e.otherValue);
          added++;
        }
      }
      return { url: u.toString(), supportsPrefill: added > 0 };
    }

    if (externalForm.provider === 'tally' || externalForm.provider === 'jotform') {
      let added = 0;
      for (const e of entries) {
        const val = [...e.values, ...(e.otherValue ? [e.otherValue] : [])].join(', ');
        if (!val || e.fieldId.startsWith('ext_q_')) continue;
        u.searchParams.set(e.fieldId, val);
        added++;
      }
      return { url: u.toString(), supportsPrefill: added > 0 };
    }

    if (externalForm.provider === 'typeform') {
      const hashParts: string[] = [];
      for (const e of entries) {
        const val = [...e.values, ...(e.otherValue ? [e.otherValue] : [])].join(', ');
        if (!val || e.fieldId.startsWith('ext_q_')) continue;
        hashParts.push(`${encodeURIComponent(e.fieldId)}=${encodeURIComponent(val)}`);
      }
      if (hashParts.length > 0) {
        u.hash = hashParts.join('&');
        return { url: u.toString(), supportsPrefill: true };
      }
      return { url: base, supportsPrefill: false };
    }

    // Microsoft Forms ไม่อนุญาตให้ส่งคำตอบผ่าน query string สาธารณะ (จะใช้หน้าผู้ช่วยคัดลอกคำตอบแทน)
    return { url: base, supportsPrefill: false };
  } catch {
    return { url: base, supportsPrefill: false };
  }
}

/** สร้าง FormData (URLSearchParams) สำหรับส่งต่อเข้า Google Forms /formResponse */
export function buildGoogleFormPostBody(
  entries: readonly ResolvedExternalEntry[],
  fields: readonly ExternalFormField[] = []
): URLSearchParams {
  const params = new URLSearchParams();
  let maxPage = 0;
  for (const f of fields) {
    if (typeof f.pageIndex === 'number' && f.pageIndex > maxPage) maxPage = f.pageIndex;
  }

  for (const e of entries) {
    if (!/^entry\.\d+$/.test(e.fieldId)) continue;
    if (e.inferredType === 'date' && e.values[0]) {
      const m = e.values[0].match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (m) {
        params.append(`${e.fieldId}_year`, m[1]);
        params.append(`${e.fieldId}_month`, String(Number(m[2])));
        params.append(`${e.fieldId}_day`, String(Number(m[3])));
        continue;
      }
    }
    if (e.inferredType === 'time' && e.values[0]) {
      const m = e.values[0].match(/^(\d{1,2}):(\d{2})/);
      if (m) {
        params.append(`${e.fieldId}_hour`, m[1].padStart(2, '0'));
        params.append(`${e.fieldId}_minute`, m[2]);
        continue;
      }
    }
    for (const v of e.values) {
      params.append(e.fieldId, v);
    }
    if (e.otherValue) {
      params.append(e.fieldId, '__other_option__');
      params.append(`${e.fieldId}.other_option_response`, e.otherValue);
    }
  }

  if (maxPage > 0) {
    params.set(
      'pageHistory',
      Array.from({ length: maxPage + 1 }, (_, i) => String(i)).join(',')
    );
  }
  return params;
}

/* ───────────── ตรวจจับการเปลี่ยนแปลงของฟอร์มปลายทาง (Schema Drift Check) ───────────── */

export interface SchemaDriftReport {
  hasDrift: boolean;
  addedFields: ExternalFormField[];
  removedFields: ExternalFormField[];
  changedLabels: Array<{ fieldId: string; oldLabel: string; newLabel: string }>;
  changedOptions: Array<{ fieldId: string; label: string; added: string[]; removed: string[] }>;
  brokenMappings: Array<{ externalFieldId: string; externalLabel: string; reason: string }>;
}

/** เปรียบเทียบโครงสร้างฟิลด์เดิมกับฟิลด์ล่าสุดจากฟอร์มปลายทาง */
export function compareExternalFormSchemas(
  savedFields: readonly ExternalFormField[],
  savedMappings: readonly ExternalFieldMapping[],
  liveFields: readonly ExternalFormField[]
): SchemaDriftReport {
  const savedById = new Map(savedFields.map((f) => [f.fieldId, f]));
  const liveById = new Map(liveFields.map((f) => [f.fieldId, f]));

  const addedFields = liveFields.filter((f) => !savedById.has(f.fieldId));
  const removedFields = savedFields.filter((f) => !liveById.has(f.fieldId));
  const changedLabels: SchemaDriftReport['changedLabels'] = [];
  const changedOptions: SchemaDriftReport['changedOptions'] = [];

  for (const live of liveFields) {
    const prev = savedById.get(live.fieldId);
    if (!prev) continue;
    if (prev.label.trim() !== live.label.trim()) {
      changedLabels.push({ fieldId: live.fieldId, oldLabel: prev.label, newLabel: live.label });
    }
    const prevOpts = new Set(prev.options || []);
    const liveOpts = new Set(live.options || []);
    const added = [...liveOpts].filter((o) => !prevOpts.has(o));
    const removed = [...prevOpts].filter((o) => !liveOpts.has(o));
    if (added.length > 0 || removed.length > 0) {
      changedOptions.push({ fieldId: live.fieldId, label: live.label, added, removed });
    }
  }

  const brokenMappings: SchemaDriftReport['brokenMappings'] = [];
  for (const m of savedMappings) {
    if (m.source === 'skip') continue;
    const live = liveById.get(m.externalFieldId);
    if (!live) {
      brokenMappings.push({
        externalFieldId: m.externalFieldId,
        externalLabel: m.externalLabel,
        reason: 'ฟิลด์นี้ถูกลบหรือเปลี่ยนรหัสในฟอร์มปลายทางแล้ว',
      });
    } else if (m.optionValueMap) {
      const liveOptSet = new Set(live.options || []);
      if (liveOptSet.size > 0) {
        const missingMapped = Object.values(m.optionValueMap).filter((v) => !liveOptSet.has(v));
        if (missingMapped.length > 0) {
          brokenMappings.push({
            externalFieldId: m.externalFieldId,
            externalLabel: live.label,
            reason: `ตัวเลือกที่แมปไว้หายไปจากฟอร์มปลายทาง: ${missingMapped.slice(0, 3).join(', ')}`,
          });
        }
      }
    }
  }

  const hasDrift =
    addedFields.length > 0 ||
    removedFields.length > 0 ||
    changedLabels.length > 0 ||
    changedOptions.length > 0 ||
    brokenMappings.length > 0;

  return { hasDrift, addedFields, removedFields, changedLabels, changedOptions, brokenMappings };
}

/* ───────────── ทดสอบส่งต่อแบบ Dry-run / Test Pre-fill ───────────── */

export interface ExternalDryRunPreview {
  entries: ResolvedExternalEntry[];
  prefillUrl: string;
  supportsPrefill: boolean;
  postPairs: Array<{ key: string; value: string }>;
  unmappedRequiredFields: Array<{ fieldId: string; label: string }>;
}

/** สร้างชุดคำตอบจำลองเพื่อตรวจลิงก์ Pre-fill และ payload ที่จะส่งเข้าฟอร์มปลายทางก่อนเปิดงานจริง */
export function buildDryRunPreview(
  externalForm: ExternalFormConfig,
  questions: readonly SurveyQuestion[]
): ExternalDryRunPreview {
  const sampleAnswers: Record<string, SurveyAnswerValue> = {};
  for (const q of questions) {
    const t = normalizeQuestionType(q.type);
    if (t === 'likert') {
      const start = q.presentation?.startFrom ?? 1;
      const levels = q.presentation?.levels ?? 5;
      sampleAnswers[q.id] = String(start + levels - 1);
    } else if (t === 'single_select' || t === 'dropdown') {
      sampleAnswers[q.id] = q.options?.[0] || 'ตัวเลือกตัวอย่าง';
    } else if (t === 'multiple_select') {
      sampleAnswers[q.id] = q.options?.length ? q.options.slice(0, 2) : ['ตัวเลือกตัวอย่าง'];
    } else if (t === 'number') {
      sampleAnswers[q.id] = String(q.min ?? 1);
    } else if (t === 'email') {
      sampleAnswers[q.id] = '6910210001@psu.ac.th';
    } else if (t === 'tel') {
      sampleAnswers[q.id] = '0812345678';
    } else if (t === 'date') {
      sampleAnswers[q.id] = '2026-12-20';
    } else if (t === 'time') {
      sampleAnswers[q.id] = '17:00';
    } else {
      sampleAnswers[q.id] = 'คำตอบทดสอบจากระบบ PSU SCC';
    }
  }

  const entries = resolveExternalSubmissionValues({
    externalForm,
    questions,
    answers: sampleAnswers,
    profile: {
      studentId: '6910210001',
      firstName: 'สมชาย',
      lastName: 'ทดสอบระบบ',
      fullName: 'นายสมชาย ทดสอบระบบ',
      email: '6910210001@psu.ac.th',
      department: 'วิทยาการคอมพิวเตอร์',
      activityCode: 'TEST-ACT',
      activityName: 'กิจกรรมทดสอบระบบ',
    },
  });

  const prefill = buildExternalPrefillUrl(externalForm, entries);
  const body = buildGoogleFormPostBody(entries, externalForm.fields || []);
  const postPairs = [...body.entries()].map(([key, value]) => ({ key, value }));

  const mappedActive = new Set(
    (externalForm.mappings || []).filter((m) => m.source !== 'skip').map((m) => m.externalFieldId)
  );
  const unmappedRequiredFields = (externalForm.fields || [])
    .filter((f) => f.required && !mappedActive.has(f.fieldId))
    .map((f) => ({ fieldId: f.fieldId, label: f.label }));

  return {
    entries,
    prefillUrl: prefill.url,
    supportsPrefill: prefill.supportsPrefill,
    postPairs,
    unmappedRequiredFields,
  };
}

/* ───────────── วิเคราะห์และนำเข้าคำถาม + คำตอบจาก Google Sheet เก็บคำตอบ (กรณีฟอร์มปิดไปแล้ว) ───────────── */

export type SheetColumnRole =
  | 'timestamp'
  | 'email'
  | 'studentId'
  | 'fullName'
  | 'firstName'
  | 'lastName'
  | 'department'
  | 'ignore'
  | 'question';

export interface ParsedSheetColumn {
  colIndex: number;
  header: string;
  role: SheetColumnRole;
  field?: ExternalFormField;
}

export interface ParsedResponseSheet {
  columns: ParsedSheetColumn[];
  fields: ExternalFormField[];
  rowCount: number;
}

const THAI_LIKERT_5_MAP: Array<{ re: RegExp; val: string }> = [
  { re: /^5\b|มากที่สุด|ดีมาก|พึงพอใจมากที่สุด|เห็นด้วยอย่างยิ่ง|excellent|strongly\s*agree/i, val: '5' },
  { re: /^4\b|^มาก$|^ดี$|พึงพอใจมาก|เห็นด้วย$|good|\bagree\b/i, val: '4' },
  { re: /^3\b|ปานกลาง|พอใช้|เฉย\s*ๆ|neutral|average|moderate/i, val: '3' },
  { re: /^2\b|^น้อย$|ควรปรับปรุง|ไม่ค่อย|ไม่เห็นด้วย$|poor|\bdisagree\b/i, val: '2' },
  { re: /^1\b|น้อยที่สุด|แย่ที่สุด|ไม่พึงพอใจ|ไม่เห็นด้วยอย่างยิ่ง|very\s*poor|strongly\s*disagree/i, val: '1' },
];

export function classifyResponseSheetHeader(header: string): SheetColumnRole {
  const h = header.trim();
  if (!h) return 'ignore';
  if (/^(ประทับเวลา|timestamp|start\s*time|completion\s*time|เวลาส่ง|วันที่ส่ง|submitted(\s*at)?)$/i.test(h)) {
    return 'timestamp';
  }
  if (/^(id|score|คะแนน|total\s*points|ลำดับ|ที่|#)$/i.test(h)) {
    return 'ignore';
  }
  if (/^(ที่อยู่อีเมล|อีเมล|email(\s*address)?|e-?mail|เมล(\s*ม\.อ\.?)?)$/i.test(h)) {
    return 'email';
  }
  if (/รหัสนักศึกษา|รหัสประจำตัว|รหัส\s*นศ|student\s*id|psu\s*id/i.test(h) && h.length <= 45) {
    return 'studentId';
  }
  if (/^(ชื่อ\s*[-–]?\s*(?:นาม)?สกุล|ชื่อเต็ม|name|full\s*name|ผู้ตอบ)$/i.test(h)) {
    return 'fullName';
  }
  if (/^(ชื่อ(?:จริง)?|first\s*name)$/i.test(h)) {
    return 'firstName';
  }
  if (/^(นามสกุล|สกุล|last\s*name|surname)$/i.test(h)) {
    return 'lastName';
  }
  if (/^(สาขา(?:วิชา)?|ภาควิชา|คณะ|หน่วยงาน|สังกัด|หลักสูตร|department|faculty|major)$/i.test(h)) {
    return 'department';
  }
  return 'question';
}

/** แปลงข้อความคะแนนในชีต (เช่น "5", "5 - มากที่สุด", "มากที่สุด") เป็นเลขสเกล 1..5 */
export function parseLikertNumericValue(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^\d{1,2}$/.test(s)) {
    const n = Number(s);
    if (n >= 0 && n <= 10) return String(n);
  }
  const leadNum = s.match(/^(\d{1,2})\s*[-–:.(]/);
  if (leadNum) {
    const n = Number(leadNum[1]);
    if (n >= 0 && n <= 10) return String(n);
  }
  const parenNum = s.match(/\((\d{1,2})\)\s*$/);
  if (parenNum) {
    const n = Number(parenNum[1]);
    if (n >= 0 && n <= 10) return String(n);
  }
  for (const rule of THAI_LIKERT_5_MAP) {
    if (rule.re.test(s)) return rule.val;
  }
  return null;
}

/** วิเคราะห์หัวคอลัมน์และตัวอย่างข้อมูลจาก Google Sheet คำตอบ → สร้าง ExternalFormField[] */
export function parseExternalResponseSheetRows(
  headers: readonly string[],
  dataRows: readonly (readonly string[])[]
): ParsedResponseSheet {
  const columns: ParsedSheetColumn[] = [];
  const fields: ExternalFormField[] = [];

  headers.forEach((rawHeader, colIndex) => {
    const header = String(rawHeader ?? '').trim();
    const role = classifyResponseSheetHeader(header);
    if (role !== 'question') {
      columns.push({ colIndex, header, role });
      return;
    }

    const nonEmpty: string[] = [];
    for (const row of dataRows) {
      const v = String(row?.[colIndex] ?? '').trim();
      if (v) nonEmpty.push(v);
    }

    const distinct = Array.from(new Set(nonEmpty));
    const avgLen = nonEmpty.length ? nonEmpty.reduce((s, v) => s + v.length, 0) / nonEmpty.length : 0;

    // 1) ตรวจว่าเป็นคำถามสเกล Likert (1..5 หรือคำระดับความพึงพอใจ) หรือไม่
    const likertParsed = nonEmpty.map((v) => parseLikertNumericValue(v)).filter((v): v is string => v !== null);
    const likertRatio = nonEmpty.length > 0 ? likertParsed.length / nonEmpty.length : 0;
    const likertNums = likertParsed.map((v) => Number(v));

    let inferredType: CanonicalSurveyInput = 'text';
    let options: string[] | undefined;
    let scaleMin: number | undefined;
    let scaleMax: number | undefined;

    if (nonEmpty.length > 0 && likertRatio >= 0.75) {
      inferredType = 'likert';
      const minV = Math.min(...likertNums);
      const maxV = Math.max(...likertNums);
      scaleMin = minV === 0 ? 0 : 1;
      scaleMax = maxV <= 5 ? 5 : Math.min(10, maxV);
    } else if (/ข้อเสนอแนะ|ความคิดเห็น|อธิบาย|เพิ่มเติม|ประทับใจ|ปรับปรุง|comment|feedback|suggestion/i.test(header)) {
      inferredType = 'textarea';
    } else {
      // 2) ตรวจว่าเป็น multiple_select (คั่นด้วย ; จาก MS Forms หรือ , จาก Google Forms) หรือ single_select
      const hasMultiSep = nonEmpty.some((v) => /;|\s*,\s+/.test(v));
      if (hasMultiSep && avgLen <= 80) {
        const splitTokens = new Set<string>();
        for (const v of nonEmpty) {
          const parts = v.includes(';') ? v.split(';') : v.split(/,\s+/);
          for (const p of parts) {
            const clean = p.trim();
            if (clean) splitTokens.add(clean);
          }
        }
        if (splitTokens.size >= 2 && splitTokens.size <= 15) {
          inferredType = 'multiple_select';
          options = [...splitTokens];
        }
      }
      if (inferredType === 'text') {
        if (distinct.length >= 2 && distinct.length <= 12 && avgLen <= 45 && nonEmpty.length >= distinct.length) {
          inferredType = 'single_select';
          options = distinct;
        } else if (avgLen > 50) {
          inferredType = 'textarea';
        }
      }
    }

    const field: ExternalFormField = {
      fieldId: `sheet_col_${colIndex}`,
      label: header,
      inferredType,
      required: false,
      ...(options && options.length > 0 ? { options } : {}),
      ...(scaleMin != null ? { scaleMin } : {}),
      ...(scaleMax != null ? { scaleMax } : {}),
    };
    fields.push(field);
    columns.push({ colIndex, header, role: 'question', field });
  });

  return { columns, fields, rowCount: dataRows.length };
}

/** แปลงค่าเซลล์จากชีตคำตอบให้เข้ากับชนิดคำถามของระบบเรา (สำหรับเก็บลง survey_responses.answers) */
export function normalizeSheetCellToSurveyValue(
  rawCell: string,
  question: Pick<SurveyQuestion, 'type' | 'options'>
): SurveyAnswerValue | null {
  const s = String(rawCell ?? '').trim();
  if (!s) return null;
  const t = normalizeQuestionType(question.type);
  if (t === 'likert') {
    return parseLikertNumericValue(s) ?? s;
  }
  if (t === 'multiple_select') {
    const parts = (s.includes(';') ? s.split(';') : s.split(/,\s+/))
      .map((p) => p.trim())
      .filter(Boolean);
    return parts.length > 0 ? parts : null;
  }
  return s;
}

/** แปลงเวลาประทับตราจาก Google Forms / MS Forms (รองรับปี พ.ศ. เช่น 20/12/2569 18:15:00) */
export function parseSheetTimestamp(raw: string): Date | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  // รูปแบบ D/M/YYYY H:mm:ss หรือ M/D/YYYY H:mm:ss (Google Sheets)
  const dm = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[\s,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (dm) {
    const a = Number(dm[1]);
    const b = Number(dm[2]);
    let year = Number(dm[3]);
    if (year > 2400) year -= 543; // แปลง พ.ศ. → ค.ศ.
    // ถ้าตัวแรก > 12 แสดงว่าเป็นวัน/เดือน แน่นอน; ถ้าตัวที่สอง > 12 แสดงว่าเป็นเดือน/วัน
    let day = a;
    let month = b;
    if (a <= 12 && b > 12) {
      month = a;
      day = b;
    }
    const hh = Number(dm[4] || 0);
    const mm = Number(dm[5] || 0);
    const ss = Number(dm[6] || 0);
    // Google Sheets ไทยมักเป็นเวลา ICT (+07:00)
    const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}+07:00`;
    const d = new Date(iso);
    if (!Number.isNaN(d.getTime())) return d;
  }
  const direct = new Date(s);
  return Number.isNaN(direct.getTime()) ? null : direct;
}

/** ดึงหมายเลขแท็บ (gid) จาก URL ของ Google Sheet เช่น ?gid=1895653869 หรือ #gid=1895653869 */
export function extractSpreadsheetGid(urlOrId: string): number | null {
  const s = String(urlOrId || '').trim();
  if (!s) return null;
  const m = s.match(/[#?&]gid=(\d+)/i);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

/** สร้างสคริปต์ Google Apps Script สำเร็จรูปสำหรับซิงก์คำตอบเข้าเว็บทันทีเมื่อมีคนส่งฟอร์มหรือแก้ไขชีต */
export function buildSurveySheetAppsScript(opts: {
  webhookUrl: string;
  activityCode: string;
  secret: string;
}): string {
  const urlLit = JSON.stringify(opts.webhookUrl.trim());
  const codeLit = JSON.stringify(opts.activityCode.trim().toUpperCase());
  const tokenLit = JSON.stringify(opts.secret.trim());

  return [
    `// สคริปต์ซิงก์คำตอบแบบประเมินอัตโนมัติ (Real-time) สำหรับกิจกรรม ${opts.activityCode.trim().toUpperCase()}`,
    `// วิธีติดตั้งครั้งเดียว:`,
    `// 1) เปิด Google Sheet คำตอบ -> เมนู ส่วนขยาย (Extensions) -> Apps Script`,
    `// 2) วางโค้ดทั้งหมดนี้แล้วกดบันทึก`,
    `// 3) เลือกฟังก์ชัน installAutoSyncTrigger ด้านบน แล้วกดปุ่ม "เรียกใช้ (Run)" และอนุญาตสิทธิ์`,
    `const WEBHOOK_URL = ${urlLit};`,
    `const ACTIVITY_CODE = ${codeLit};`,
    `const WEBHOOK_TOKEN = ${tokenLit};`,
    ``,
    `function syncSurveyToWeb() {`,
    `  const props = PropertiesService.getScriptProperties();`,
    `  const now = Date.now();`,
    `  const last = Number(props.getProperty('LAST_SYNC_MS') || '0');`,
    `  // กันยิงซ้ำถี่เกินไปเมื่อมีการวางข้อมูลหลายเซลล์พร้อมกัน (เว้นอย่างน้อย 3 วินาที)`,
    `  if (now - last < 3000) return;`,
    `  props.setProperty('LAST_SYNC_MS', String(now));`,
    ``,
    `  const res = UrlFetchApp.fetch(WEBHOOK_URL, {`,
    `    method: 'post',`,
    `    contentType: 'application/json',`,
    `    payload: JSON.stringify({`,
    `      code: ACTIVITY_CODE,`,
    `      token: WEBHOOK_TOKEN,`,
    `      source: 'google_apps_script',`,
    `    }),`,
    `    muteHttpExceptions: true,`,
    `  });`,
    `  Logger.log('Sync status ' + res.getResponseCode() + ': ' + res.getContentText());`,
    `}`,
    ``,
    `function onSheetUpdated() {`,
    `  syncSurveyToWeb();`,
    `}`,
    ``,
    `function installAutoSyncTrigger() {`,
    `  const ss = SpreadsheetApp.getActiveSpreadsheet();`,
    `  const triggers = ScriptApp.getProjectTriggers();`,
    `  for (var i = 0; i < triggers.length; i++) {`,
    `    if (triggers[i].getHandlerFunction() === 'onSheetUpdated') {`,
    `      ScriptApp.deleteTrigger(triggers[i]);`,
    `    }`,
    `  }`,
    `  ScriptApp.newTrigger('onSheetUpdated').forSpreadsheet(ss).onFormSubmit().create();`,
    `  ScriptApp.newTrigger('onSheetUpdated').forSpreadsheet(ss).onChange().create();`,
    `  syncSurveyToWeb();`,
    `  Logger.log('ติดตั้ง Trigger ซิงก์อัตโนมัติสำหรับ ' + ACTIVITY_CODE + ' เรียบร้อยแล้ว');`,
    `}`,
  ].join('\n');
}
