'use client';

/**
 * Re-export wrapper เพื่อรองรับการ import เดิม — เปลี่ยนระบบสร้างรูปจาก Magnific AI ไปใช้ AIImageDialog (Gemini / Pollinations FLUX / Hugging Face / OpenAI)
 */
export { AIImageDialog as MagnificImageDialog, AIImageDialog as default } from './AIImageDialog';
export type { AIImageDialogProps as MagnificImageDialogProps, MagnificAspectRatio } from './AIImageDialog';
