/**
 * ไคลเอนต์กลางฝั่งเซิร์ฟเวอร์สำหรับเรียก PSU dotBlue AI Gateway (https://ai.psu.blue/v1)
 */
import 'server-only';
import {
  DEFAULT_PSU_BLUE_BASE_URL,
  DEFAULT_TEXT_MODEL_CHAIN,
  DEFAULT_VISION_MODEL_CHAIN,
  PSU_BLUE_RECOMMENDED_MODELS,
  buildPsuBlueModelChain,
  extractChatCompletionText,
  extractJsonObject,
  type PsuBlueModelSpec,
} from '@/lib/psuBlueAiCore';

export { PSU_BLUE_RECOMMENDED_MODELS, type PsuBlueModelSpec };

export function getPsuBlueConfig(): {
  configured: boolean;
  apiKey: string | null;
  baseUrl: string;
  defaultTextModel: string;
  defaultVisionModel: string;
} {
  const apiKey = process.env.PSU_BLUE_API_KEY?.trim() || null;
  const baseUrl = (process.env.PSU_BLUE_BASE_URL?.trim() || DEFAULT_PSU_BLUE_BASE_URL).replace(/\/+$/, '');
  const defaultTextModel = process.env.PSU_BLUE_MODEL?.trim() || DEFAULT_TEXT_MODEL_CHAIN[0];
  const defaultVisionModel = process.env.PSU_BLUE_VISION_MODEL?.trim() || DEFAULT_VISION_MODEL_CHAIN[0];
  return {
    configured: Boolean(apiKey),
    apiKey,
    baseUrl,
    defaultTextModel,
    defaultVisionModel,
  };
}

export interface PsuBlueImageInput {
  mimeType: string;
  base64: string;
}

export interface PsuBlueJsonCallOptions {
  systemPrompt: string;
  userText: string;
  images?: PsuBlueImageInput[];
  preferredModel?: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}

export interface PsuBlueJsonCallResult {
  json: Record<string, unknown>;
  model: string;
  latencyMs: number;
}

/** เรียก PSU dotBlue AI เพื่อให้ตอบกลับเป็น JSON พร้อมระบบสลับโมเดลสำรองอัตโนมัติ */
export async function callPsuBlueJson(opts: PsuBlueJsonCallOptions): Promise<PsuBlueJsonCallResult> {
  const cfg = getPsuBlueConfig();
  if (!cfg.apiKey) {
    throw new Error('ยังไม่ได้ตั้งค่า PSU_BLUE_API_KEY บนเซิร์ฟเวอร์');
  }

  const images = (opts.images || []).slice(0, 4);
  const hasImages = images.length > 0;
  const models = buildPsuBlueModelChain({
    hasImages,
    preferredModel: opts.preferredModel,
    defaultTextModel: cfg.defaultTextModel,
    defaultVisionModel: cfg.defaultVisionModel,
  });
  const timeoutMs = opts.timeoutMs ?? 35_000;
  const maxTokens = opts.maxTokens ?? 4000;
  const temperature = opts.temperature ?? 0.1;

  const userContent: string | Array<Record<string, unknown>> = hasImages
    ? [
        { type: 'text', text: opts.userText },
        ...images.map((img) => ({
          type: 'image_url',
          image_url: { url: `data:${img.mimeType};base64,${img.base64}`, detail: 'high' },
        })),
      ]
    : opts.userText;

  let lastError = 'ไม่สามารถเชื่อมต่อ PSU dotBlue AI ได้';

  for (const model of models) {
    const t0 = Date.now();
    try {
      const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify({
          model,
          stream: false,
          temperature,
          max_tokens: maxTokens,
          messages: [
            { role: 'system', content: opts.systemPrompt },
            { role: 'user', content: userContent },
          ],
        }),
      });

      const raw = await res.text();
      if (!res.ok) {
        let msg = `HTTP ${res.status}`;
        try {
          const errJson = JSON.parse(raw) as { error?: { message?: string } };
          if (errJson?.error?.message) msg = errJson.error.message;
        } catch {
          if (raw.trim()) msg = raw.trim().slice(0, 140);
        }
        lastError = `${model}: ${msg}`;
        continue;
      }

      const text = extractChatCompletionText(raw);
      const parsed = extractJsonObject(text);
      if (!parsed) {
        lastError = `${model}: ไม่ได้ส่ง JSON ที่ถูกต้องกลับมา`;
        continue;
      }

      return {
        json: parsed,
        model,
        latencyMs: Date.now() - t0,
      };
    } catch (err) {
      lastError = `${model}: ${err instanceof Error ? err.message : 'timeout/network error'}`;
    }
  }

  throw new Error(`PSU dotBlue AI ไม่สามารถประมวลผลได้ (${lastError})`);
}
