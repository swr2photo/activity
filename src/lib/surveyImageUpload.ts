'use client';

/**
 * อัปโหลดรูปของแบบประเมิน/ฟอร์ม (แบนเนอร์หัวฟอร์ม, รูปประกอบคำถาม, รูปตัวเลือก) — เฉพาะแอดมิน
 * เก็บใน desc-images/ (ปิดการอ่านตรง) แล้วเสิร์ฟผ่าน /api/images · Storage ใช้ไม่ได้ → ใช้ Data URL ขนาดเล็กแทน
 */
import { ref, uploadBytes } from 'firebase/storage';
import { adminStorage } from '@/lib/firebaseAdminStorage';
import { compressImageFile } from '@/utils/cropImage';

export async function uploadSurveyImage(file: File, kind: 'banner' | 'question' | 'option'): Promise<string> {
  const maxEdge = kind === 'banner' ? 1600 : kind === 'question' ? 1200 : 720;
  const { blob, dataUrl } = await compressImageFile(file, { maxEdge, quality: 0.8, mimeType: 'image/jpeg' });
  try {
    const path = `desc-images/survey/${kind}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.jpg`;
    await uploadBytes(ref(adminStorage, path), blob, { contentType: 'image/jpeg', cacheControl: 'public,max-age=31536000' });
    return `/api/images?path=${encodeURIComponent(path)}`;
  } catch (err) {
    console.warn('[surveyImageUpload] fallback to data URL', err);
    if (dataUrl.length > 400_000) throw new Error('อัปโหลดรูปไม่สำเร็จ — ลองใช้รูปที่เล็กลง', { cause: err });
    return dataUrl;
  }
}
