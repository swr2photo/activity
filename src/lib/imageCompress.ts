'use client';

/** ย่อรูปในเบราว์เซอร์ → WebP (หรือ JPEG ถ้าทำ WebP ไม่ได้) ให้ไฟล์เล็กก่อนอัปโหลด */
export async function compressImageToDataUrl(file: File, { maxWidth = 1280, targetBytes = 450 * 1024 } = {}): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxWidth / bitmap.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const bytesOf = (dataUrl: string) => Math.ceil(((dataUrl.length - dataUrl.indexOf(',') - 1) * 3) / 4);
  for (const type of ['image/webp', 'image/jpeg']) {
    for (const q of [0.88, 0.78, 0.68, 0.58, 0.48]) {
      const url = canvas.toDataURL(type, q);
      if (!url.startsWith(`data:${type}`)) break;
      if (bytesOf(url) <= targetBytes) return url;
    }
  }
  return canvas.toDataURL('image/jpeg', 0.42);
}
