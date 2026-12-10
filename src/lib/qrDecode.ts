/** ตัวอ่าน QR ฝั่งเบราว์เซอร์: BarcodeDetector (เร็ว) → สำรองด้วย jsQR (โหลดเมื่อจำเป็น) */

type BarcodeDetectorLike = { detect: (src: CanvasImageSource) => Promise<Array<{ rawValue: string }>> };
type BarcodeDetectorCtor = new (opts?: { formats?: string[] }) => BarcodeDetectorLike;
export type QrDecoder = (src: HTMLVideoElement | HTMLImageElement) => Promise<string | null>;

export async function makeQrDecoder(): Promise<QrDecoder> {
  const BD = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (BD) {
    try {
      const det = new BD({ formats: ['qr_code'] });
      return async (src) => (await det.detect(src))[0]?.rawValue ?? null;
    } catch {
      /* ใช้ jsQR แทน */
    }
  }
  const jsQR = (await import('jsqr')).default;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  return async (src) => {
    const w = src instanceof HTMLVideoElement ? src.videoWidth : src.naturalWidth;
    const h = src instanceof HTMLVideoElement ? src.videoHeight : src.naturalHeight;
    if (!w || !h) return null;
    const scale = Math.min(1, 900 / Math.max(w, h));
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' })?.data ?? null;
  };
}

/** อ่าน QR จากไฟล์รูป (ทางสำรองเมื่อเปิดกล้องสดไม่ได้) */
export async function decodeQrFromFile(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return await (await makeQrDecoder())(img);
  } finally {
    URL.revokeObjectURL(url);
  }
}
