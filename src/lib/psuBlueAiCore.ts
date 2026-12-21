/**
 * ฟังก์ชันบริสุทธิ์สำหรับ PSU dotBlue AI (แชร์ได้ทั้งฝั่ง client UI, server, และ unit tests)
 */

export const DEFAULT_PSU_BLUE_BASE_URL = 'https://ai.psu.blue/v1';

export interface PsuBlueModelSpec {
  id: string;
  label: string;
  tier: 'flagship' | 'fast' | 'free';
  supportsVision: boolean;
  note: string;
}

export const PSU_BLUE_RECOMMENDED_MODELS: readonly PsuBlueModelSpec[] = [
  {
    id: 'qwen/qwen4-max',
    label: 'Qwen4-Max (Flagship)',
    tier: 'flagship',
    supportsVision: false,
    note: 'วิเคราะห์เชิงลึก ภาษาไทยและเหตุผลแม่นยำที่สุด (~2 วิ)',
  },
  {
    id: 'anthropic/claude-haiku-5.5',
    label: 'Claude Haiku 5.5 (เร็ว + Vision)',
    tier: 'fast',
    supportsVision: true,
    note: 'เร็วที่สุด (~1.2 วิ) อ่านภาพหน้าจอและจัดโครงสร้าง JSON แม่นยำ',
  },
  {
    id: 'openai/gpt-6-luna',
    label: 'GPT-6 Luna (Reasoning + Vision)',
    tier: 'flagship',
    supportsVision: true,
    note: 'คิดเชิงลึกและอ่านภาพหน้าจอซับซ้อนได้ดี',
  },
  {
    id: 'z-ai/glm-5.4',
    label: 'GLM-5.4',
    tier: 'flagship',
    supportsVision: false,
    note: 'โมเดลวิเคราะห์โครงสร้างและสรุปผล',
  },
  {
    id: 'openai/gpt-4o-mini',
    label: 'GPT-4o mini (Vision)',
    tier: 'fast',
    supportsVision: true,
    note: 'สำรองสำหรับอ่านภาพหน้าจอและ JSON',
  },
  {
    id: 'PSU-LLM2/psu-qwen',
    label: 'PSU Qwen (ฟรี)',
    tier: 'free',
    supportsVision: false,
    note: 'โมเดลฟรีของ ม.อ. ใช้สำรองโดยไม่เสียเครดิต',
  },
] as const;

export const DEFAULT_TEXT_MODEL_CHAIN = [
  'qwen/qwen4-max',
  'anthropic/claude-haiku-5.5',
  'PSU-LLM2/psu-qwen',
] as const;

export const DEFAULT_VISION_MODEL_CHAIN = [
  'anthropic/claude-haiku-5.5',
  'openai/gpt-6-luna',
  'openai/gpt-4o-mini',
] as const;

/** แปลงข้อความตอบกลับจาก gateway ทั้งแบบ JSON ปกติและแบบ SSE (data: {...}) */
export function extractChatCompletionText(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> } }>;
      };
      const content = parsed?.choices?.[0]?.message?.content;
      if (typeof content === 'string') return content;
      if (Array.isArray(content)) {
        return content
          .map((part) => (part && typeof part.text === 'string' ? part.text : ''))
          .join('');
      }
      return '';
    } catch {
      /* fallback to SSE parsing */
    }
  }

  let acc = '';
  for (const line of trimmed.split(/\r?\n/)) {
    const m = line.match(/^data:\s*(.+)$/);
    if (!m) continue;
    const payload = m[1].trim();
    if (!payload || payload === '[DONE]') continue;
    try {
      const chunk = JSON.parse(payload) as {
        choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
      };
      const delta = chunk?.choices?.[0]?.delta?.content ?? chunk?.choices?.[0]?.message?.content;
      if (typeof delta === 'string') acc += delta;
    } catch {
      /* ignore partial line */
    }
  }
  return acc;
}

/** ดึงอ็อบเจกต์ JSON จากข้อความที่โมเดลตอบกลับ (รองรับ ```json ... ``` หรือข้อความครอบ) */
export function extractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    const obj = JSON.parse(candidate);
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? (obj as Record<string, unknown>) : null;
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        const obj = JSON.parse(candidate.slice(start, end + 1));
        return obj && typeof obj === 'object' && !Array.isArray(obj) ? (obj as Record<string, unknown>) : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}

export function buildPsuBlueModelChain(args: {
  hasImages: boolean;
  preferredModel?: string;
  defaultTextModel?: string;
  defaultVisionModel?: string;
}): string[] {
  const baseChain = args.hasImages
    ? [args.defaultVisionModel || DEFAULT_VISION_MODEL_CHAIN[0], ...DEFAULT_VISION_MODEL_CHAIN]
    : [args.defaultTextModel || DEFAULT_TEXT_MODEL_CHAIN[0], ...DEFAULT_TEXT_MODEL_CHAIN];

  const ordered: string[] = [];
  const pref = args.preferredModel?.trim();
  if (pref) {
    const spec = PSU_BLUE_RECOMMENDED_MODELS.find((m) => m.id === pref);
    if (!args.hasImages || !spec || spec.supportsVision) {
      ordered.push(pref);
    }
  }
  for (const m of baseChain) {
    if (m && !ordered.includes(m)) ordered.push(m);
  }
  return ordered;
}
