import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminToken } from '@/lib/apiAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export type AIImageProviderId = 'gemini' | 'pollinations' | 'huggingface' | 'openai';

export type AspectRatioKey =
  | 'widescreen_16_9'
  | 'square_1_1'
  | 'classic_4_3'
  | 'social_post_4_5'
  | 'social_story_9_16';

const ASPECT_MAP: Record<
  AspectRatioKey,
  { gemini: string; width: number; height: number; openai: '1536x1024' | '1024x1024' | '1024x1536' }
> = {
  widescreen_16_9: { gemini: '16:9', width: 1280, height: 720, openai: '1536x1024' },
  square_1_1: { gemini: '1:1', width: 1024, height: 1024, openai: '1024x1024' },
  classic_4_3: { gemini: '4:3', width: 1152, height: 864, openai: '1536x1024' },
  social_post_4_5: { gemini: '4:5', width: 896, height: 1120, openai: '1024x1536' },
  social_story_9_16: { gemini: '9:16', width: 720, height: 1280, openai: '1024x1536' },
};

const STYLE_PROMPTS: Record<string, string> = {
  auto: '',
  photo: 'photorealistic, natural lighting, crisp DSLR photography, ultra sharp focus',
  poster: 'modern university event graphic poster design, vibrant balanced composition, clean typography layout, high aesthetic',
  minimal: 'clean minimalist flat vector illustration, soft modern palette, generous whitespace, editorial design',
  '3d': 'sleek modern 3D isometric render, soft studio lighting, smooth clay and glass materials, vibrant accents',
  scifi: 'modern science and technology theme, subtle glowing holographic details, deep clean gradient lighting',
};

interface ProviderMeta {
  id: AIImageProviderId;
  label: string;
  description: string;
  envVar: string;
  configured: boolean;
  freeFallback?: boolean;
  models: { value: string; label: string; badge?: string }[];
}

function getProvidersMeta(): ProviderMeta[] {
  const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());
  const hasOpenAI = Boolean(process.env.OPENAI_API_KEY?.trim());
  const hasHF = Boolean((process.env.HF_TOKEN || process.env.HUGGINGFACE_API_KEY)?.trim());
  const hasPollinations = Boolean(process.env.POLLINATIONS_API_KEY?.trim());

  return [
    {
      id: 'gemini',
      label: 'Google Gemini (Nano Banana 2)',
      description: 'คมชัด เข้าใจภาษาไทยโดยตรง เหมาะกับแบนเนอร์และโปสเตอร์กิจกรรม',
      envVar: 'GEMINI_API_KEY',
      configured: hasGemini,
      models: [
        { value: 'gemini-3.1-flash-image', label: 'Nano Banana 2 (Flash · แนะนำ)', badge: 'เร็ว' },
        { value: 'gemini-3.1-flash-lite-image', label: 'Nano Banana 2 Lite (เร็วพิเศษ)' },
        { value: 'gemini-3-pro-image', label: 'Nano Banana Pro (คุณภาพสูงสุด)', badge: 'Pro' },
      ],
    },
    {
      id: 'pollinations',
      label: 'Pollinations AI (FLUX)',
      description: hasPollinations
        ? 'พร้อมใช้งานด้วย POLLINATIONS_API_KEY — โมเดล FLUX / Turbo'
        : 'ใช้งานได้ทันทีผ่านโหมดฟรีสาธารณะ (ตั้งค่า POLLINATIONS_API_KEY เพื่อความเสถียร)',
      envVar: 'POLLINATIONS_API_KEY',
      configured: true,
      freeFallback: !hasPollinations,
      models: [
        { value: 'flux', label: 'FLUX (สมดุล สวยงาม · แนะนำ)', badge: 'FLUX' },
        { value: 'turbo', label: 'Turbo (สร้างเร็วพิเศษ)' },
        { value: 'gptimage', label: 'GPT Image (เน้นความตรง Prompt)' },
      ],
    },
    {
      id: 'huggingface',
      label: 'Hugging Face (FLUX.1-schnell)',
      description: 'ใช้ FLUX.1-schnell ผ่าน Hugging Face Inference Router (มีโควตาฟรีรายเดือน)',
      envVar: 'HF_TOKEN',
      configured: hasHF,
      models: [
        { value: 'black-forest-labs/FLUX.1-schnell', label: 'FLUX.1-schnell (เร็ว คมชัด)', badge: 'FLUX' },
        { value: 'stabilityai/stable-diffusion-xl-base-1.0', label: 'Stable Diffusion XL 1.0' },
      ],
    },
    {
      id: 'openai',
      label: 'OpenAI (GPT Image 1)',
      description: 'คุณภาพสูง แม่นยำตามคำสั่ง รองรับงานออกแบบกราฟิกและโปสเตอร์',
      envVar: 'OPENAI_API_KEY',
      configured: hasOpenAI,
      models: [{ value: 'gpt-image-1', label: 'GPT Image 1', badge: 'HD' }],
    },
  ];
}

function pickDefaultProvider(list: ProviderMeta[]): AIImageProviderId {
  const keyed = list.find((p) => p.configured && !p.freeFallback);
  if (keyed) return keyed.id;
  return 'pollinations';
}

/** GET — รายการผู้ให้บริการสร้างรูปภาพ AI และสถานะการตั้งค่าบนเซิร์ฟเวอร์ */
export async function GET(request: NextRequest) {
  try {
    await verifyAdminToken(request);
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Unauthorized' }, { status: error?.status || 401 });
  }

  const providers = getProvidersMeta();
  return NextResponse.json({
    providers,
    defaultProvider: pickDefaultProvider(providers),
  });
}

async function generateWithGemini(prompt: string, model: string, aspect: AspectRatioKey) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('ยังไม่ได้ตั้งค่า GEMINI_API_KEY บนเซิร์ฟเวอร์ (เพิ่มได้ใน Vercel Environment Variables หรือเลือกใช้ Pollinations AI แทน)');
  }
  const allowedModels = new Set([
    'gemini-3.1-flash-image',
    'gemini-3.1-flash-lite-image',
    'gemini-3-pro-image',
  ]);
  const safeModel = allowedModels.has(model) ? model : 'gemini-3.1-flash-image';

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${safeModel}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(45_000),
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          responseModalities: ['IMAGE'],
          imageConfig: {
            aspectRatio: ASPECT_MAP[aspect].gemini,
            imageSize: '1K',
          },
        },
      }),
    }
  );

  const json = (await res.json().catch(() => null)) as any;
  if (!res.ok) {
    const msg = json?.error?.message || `Gemini API error (${res.status})`;
    throw new Error(msg);
  }

  const parts = json?.candidates?.[0]?.content?.parts;
  const imgPart = Array.isArray(parts) ? parts.find((p: any) => p?.inlineData?.data) : null;
  if (!imgPart?.inlineData?.data) {
    throw new Error('Gemini ไม่ได้ส่งคืนรูปภาพ กรุณาปรับคำอธิบาย (Prompt) แล้วลองใหม่');
  }
  const mimeType = String(imgPart.inlineData.mimeType || 'image/png');
  return {
    dataUrl: `data:${mimeType};base64,${imgPart.inlineData.data}`,
    mimeType,
    model: safeModel,
  };
}

async function generateWithPollinations(prompt: string, model: string, aspect: AspectRatioKey) {
  const apiKey = process.env.POLLINATIONS_API_KEY?.trim();
  const safeModel = ['flux', 'turbo', 'gptimage'].includes(model) ? model : 'flux';
  const { width, height } = ASPECT_MAP[aspect];
  const seed = Math.floor(Math.random() * 1_000_000_000);
  const encoded = encodeURIComponent(prompt.slice(0, 900));
  const query = `model=${encodeURIComponent(safeModel)}&width=${width}&height=${height}&seed=${seed}&nologo=true`;

  const url = apiKey
    ? `https://gen.pollinations.ai/image/${encoded}?${query}`
    : `https://image.pollinations.ai/prompt/${encoded}?${query}`;

  const res = await fetch(url, {
    method: 'GET',
    headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined,
    signal: AbortSignal.timeout(45_000),
  });

  if (!res.ok) {
    if (res.status === 401 || res.status === 403 || res.status === 429) {
      throw new Error(
        apiKey
          ? `Pollinations AI ปฏิเสธคำขอ (${res.status}) — ตรวจสอบ POLLINATIONS_API_KEY หรือโควตาการใช้งาน`
          : `โหมดฟรีของ Pollinations AI กำลังหนาแน่นหรือจำกัดสิทธิ์ (${res.status}) — แนะนำให้ตั้งค่า POLLINATIONS_API_KEY ฟรีที่ enter.pollinations.ai หรือใช้ GEMINI_API_KEY`
      );
    }
    throw new Error(`Pollinations AI สร้างรูปไม่สำเร็จ (HTTP ${res.status})`);
  }

  const contentType = res.headers.get('content-type') || 'image/jpeg';
  if (!contentType.startsWith('image/') || contentType.includes('svg')) {
    throw new Error('ผู้ให้บริการไม่ได้ส่งคืนไฟล์รูปภาพ กรุณาลองใหม่อีกครั้ง');
  }

  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length === 0) throw new Error('ไฟล์รูปภาพที่ได้มีขนาด 0 ไบต์');
  const mimeType = contentType.split(';')[0].trim();
  return {
    dataUrl: `data:${mimeType};base64,${buf.toString('base64')}`,
    mimeType,
    model: safeModel,
  };
}

async function generateWithHuggingFace(prompt: string, model: string, aspect: AspectRatioKey) {
  const token = (process.env.HF_TOKEN || process.env.HUGGINGFACE_API_KEY)?.trim();
  if (!token) {
    throw new Error('ยังไม่ได้ตั้งค่า HF_TOKEN บนเซิร์ฟเวอร์ (สมัครฟรีได้ที่ huggingface.co/settings/tokens)');
  }
  const allowed = new Set([
    'black-forest-labs/FLUX.1-schnell',
    'stabilityai/stable-diffusion-xl-base-1.0',
  ]);
  const safeModel = allowed.has(model) ? model : 'black-forest-labs/FLUX.1-schnell';
  const { width, height } = ASPECT_MAP[aspect];

  const res = await fetch(`https://router.huggingface.co/hf-inference/models/${safeModel}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'image/png',
    },
    signal: AbortSignal.timeout(45_000),
    body: JSON.stringify({
      inputs: prompt,
      parameters: { width, height },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      res.status === 503
        ? 'โมเดล Hugging Face กำลังเริ่มต้นระบบ กรุณากดสร้างใหม่อีกครั้งใน 10–20 วินาที'
        : `Hugging Face error (${res.status}): ${errText.slice(0, 180)}`
    );
  }

  const contentType = res.headers.get('content-type') || 'image/png';
  if (!contentType.startsWith('image/')) {
    throw new Error('Hugging Face ไม่ได้ส่งคืนไฟล์รูปภาพ');
  }
  const buf = Buffer.from(await res.arrayBuffer());
  const mimeType = contentType.split(';')[0].trim();
  return {
    dataUrl: `data:${mimeType};base64,${buf.toString('base64')}`,
    mimeType,
    model: safeModel,
  };
}

async function generateWithOpenAI(prompt: string, model: string, aspect: AspectRatioKey) {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('ยังไม่ได้ตั้งค่า OPENAI_API_KEY บนเซิร์ฟเวอร์');
  }
  const safeModel = model === 'gpt-image-1' ? 'gpt-image-1' : 'gpt-image-1';
  const res = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(50_000),
    body: JSON.stringify({
      model: safeModel,
      prompt,
      size: ASPECT_MAP[aspect].openai,
      n: 1,
    }),
  });

  const json = (await res.json().catch(() => null)) as any;
  if (!res.ok) {
    throw new Error(json?.error?.message || `OpenAI Images API error (${res.status})`);
  }
  const b64 = json?.data?.[0]?.b64_json;
  if (!b64) {
    throw new Error('OpenAI ไม่ได้ส่งคืนข้อมูลรูปภาพ');
  }
  return {
    dataUrl: `data:image/png;base64,${b64}`,
    mimeType: 'image/png',
    model: safeModel,
  };
}

/** POST — สร้างรูปภาพด้วยผู้ให้บริการ AI ที่เลือก (คืนรูปทันทีไม่ต้อง poll) */
export async function POST(request: NextRequest) {
  try {
    await verifyAdminToken(request);
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Unauthorized' }, { status: error?.status || 401 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      prompt?: string;
      provider?: AIImageProviderId;
      model?: string;
      aspectRatio?: AspectRatioKey;
      style?: string;
    };

    const rawPrompt = String(body.prompt ?? '').trim();
    if (!rawPrompt) {
      return NextResponse.json({ error: 'กรุณากรอกคำอธิบายรูปภาพ (Prompt)' }, { status: 400 });
    }

    const providers = getProvidersMeta();
    const provider: AIImageProviderId = ['gemini', 'pollinations', 'huggingface', 'openai'].includes(
      String(body.provider)
    )
      ? (body.provider as AIImageProviderId)
      : pickDefaultProvider(providers);

    const aspect: AspectRatioKey =
      body.aspectRatio && body.aspectRatio in ASPECT_MAP ? body.aspectRatio : 'widescreen_16_9';
    const styleDirective = STYLE_PROMPTS[String(body.style || 'auto')] || '';
    const fullPrompt = styleDirective ? `${rawPrompt}. Style: ${styleDirective}` : rawPrompt;
    const requestedModel = String(body.model ?? '');

    let result: { dataUrl: string; mimeType: string; model: string };
    if (provider === 'gemini') {
      result = await generateWithGemini(fullPrompt, requestedModel, aspect);
    } else if (provider === 'huggingface') {
      result = await generateWithHuggingFace(fullPrompt, requestedModel, aspect);
    } else if (provider === 'openai') {
      result = await generateWithOpenAI(fullPrompt, requestedModel, aspect);
    } else {
      result = await generateWithPollinations(fullPrompt, requestedModel, aspect);
    }

    return NextResponse.json({
      dataUrl: result.dataUrl,
      mimeType: result.mimeType,
      provider,
      model: result.model,
    });
  } catch (err: any) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return NextResponse.json(
      { error: isTimeout ? 'หมดเวลารอการสร้างรูปภาพ กรุณาลองใหม่อีกครั้ง' : err?.message || 'สร้างรูปภาพไม่สำเร็จ' },
      { status: isTimeout ? 504 : 500 }
    );
  }
}
