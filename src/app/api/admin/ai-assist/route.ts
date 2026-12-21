import { NextRequest, NextResponse } from 'next/server';
import { ApiAuthError, verifyAdminToken } from '@/lib/apiAuth';
import { callPsuBlueJson, getPsuBlueConfig } from '@/lib/psuBlueAi';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/admin/ai-assist
 * ผู้ช่วย AI (PSU dotBlue — qwen/qwen4-max) สำหรับทีมงาน:
 * - mode: 'activity_copy' → ร่างหัวข้อและคำอธิบายกิจกรรม (HTML สะอาด) จากข้อมูลเบื้องต้น
 * - mode: 'banner_prompt' → แปลและแต่ง Prompt ภาษาอังกฤษคุณภาพสูงสำหรับสร้างภาพแบนเนอร์/โปสเตอร์
 */
export async function POST(req: NextRequest) {
  try {
    await verifyAdminToken(req, { requiredPermission: 'manage_activities' });
    if (!getPsuBlueConfig().configured) {
      return NextResponse.json(
        { error: 'ยังไม่ได้ตั้งค่า PSU_BLUE_API_KEY บนเซิร์ฟเวอร์ (เพิ่มได้ใน Vercel Environment Variables)' },
        { status: 503 }
      );
    }

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const mode = body?.mode === 'banner_prompt' ? 'banner_prompt' : 'activity_copy';

    if (mode === 'banner_prompt') {
      const rawPrompt = String(body?.prompt || '').trim();
      const style = String(body?.style || 'poster').trim();
      if (!rawPrompt) {
        return NextResponse.json({ error: 'กรุณาพิมพ์คำอธิบายรูปภาพเบื้องต้นก่อน' }, { status: 400 });
      }
      const res = await callPsuBlueJson({
        systemPrompt: [
          'You are an expert visual art director specializing in university event posters and modern web banners.',
          'Convert the user Thai/English idea into a vivid, clean English image-generation prompt suitable for FLUX / Imagen / GPT-Image.',
          'Rules: Focus on composition, lighting, color palette, modern academic/science aesthetic, and clean negative space. Explicitly avoid garbled text inside the image unless a short English title is requested.',
          'Return JSON only: {"prompt":"detailed English prompt (40-80 words)","thaiSummary":"สรุปแนวภาพภาษาไทยสั้น ๆ 1 ประโยค"}',
        ].join('\n'),
        userText: JSON.stringify({ idea: rawPrompt, style }),
        temperature: 0.4,
        maxTokens: 600,
      });
      return NextResponse.json({
        prompt: String(res.json.prompt || rawPrompt).trim(),
        thaiSummary: String(res.json.thaiSummary || '').trim(),
        model: res.model,
      });
    }

    const activityName = String(body?.activityName || '').trim();
    const location = String(body?.location || '').trim();
    const notes = String(body?.notes || '').trim();
    if (!activityName && !notes) {
      return NextResponse.json({ error: 'กรุณาระบุชื่อกิจกรรมหรือรายละเอียดคร่าว ๆ ก่อน' }, { status: 400 });
    }

    const res = await callPsuBlueJson({
      systemPrompt: [
        'คุณคือนักประชาสัมพันธ์กิจกรรมนักศึกษา มหาวิทยาลัยสงขลานครินทร์ (ม.อ.)',
        'หน้าที่: ช่วยร่างคำโปรยหัวข้อ (headerTitle) และรายละเอียดกิจกรรมภาษาไทยในรูปแบบ HTML ที่สะอาด (ใช้เฉพาะ <p>, <strong>, <ul>, <li> เท่านั้น ห้ามใส่ <script> หรือ style แปลก ๆ)',
        'โทนภาษา: น่าสนใจ เป็นกันเองแต่สุภาพ กระชับ อ่านง่ายบนมือถือ แบ่งหัวข้อชัดเจน (ไฮไลต์กิจกรรม / สิ่งที่ผู้เข้าร่วมจะได้รับ / ข้อควรทราบ)',
        'ตอบกลับเป็น JSON เท่านั้น: {"headerTitle":"หัวข้อโปรยสั้น ๆ ไม่เกิน 90 ตัวอักษร","descriptionHtml":"<p>...</p><ul><li>...</li></ul>"}',
      ].join('\n'),
      userText: JSON.stringify({ activityName, location, notes }),
      temperature: 0.4,
      maxTokens: 1400,
    });

    // ทำความสะอาด HTML พื้นฐานกัน tag อันตราย
    const rawHtml = String(res.json.descriptionHtml || '').trim();
    const safeHtml = rawHtml
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/\son\w+="[^"]*"/gi, '')
      .replace(/\son\w+='[^']*'/gi, '');

    return NextResponse.json({
      headerTitle: String(res.json.headerTitle || '').trim().slice(0, 120),
      descriptionHtml: safeHtml,
      model: res.model,
    });
  } catch (err) {
    if (err instanceof ApiAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[api/admin/ai-assist] error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'ไม่สามารถใช้ผู้ช่วย AI ได้' },
      { status: 500 }
    );
  }
}
