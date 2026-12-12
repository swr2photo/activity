/**
 * ตัวอ่าน QR ฝั่งเบราว์เซอร์ (ใช้ในหน้าต่างสแกนทั่วไป) — อยู่บนตัวอ่านกลาง src/lib/scan/scanEngine.ts
 * BarcodeDetector → ZXing WebAssembly ใน Worker → jsQR
 */
import { createScanEngine, type ScanSource } from '@/lib/scan/scanEngine';

export type QrDecoder = ((src: ScanSource) => Promise<string | null>) & { dispose: () => void };

/** barcodes = อ่านบาร์โค้ดบัตรนักศึกษาด้วย */
export async function makeQrDecoder({ barcodes = false }: { barcodes?: boolean } = {}): Promise<QrDecoder> {
  const engine = await createScanEngine({ barcodes });
  const fn = async (src: ScanSource) => (await engine.decode(src))?.text ?? null;
  return Object.assign(fn, { dispose: engine.dispose });
}

/** อ่าน QR/บาร์โค้ดจากไฟล์รูป (ทางสำรองเมื่อเปิดกล้องสดไม่ได้) */
export async function decodeQrFromFile(file: File, { barcodes = false }: { barcodes?: boolean } = {}): Promise<string | null> {
  const url = URL.createObjectURL(file);
  const decode = await makeQrDecoder({ barcodes });
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    // ลองสองครั้ง (เฟรมเต็ม + แถบกลาง) ให้ได้ทั้ง QR และบาร์โค้ด
    return (await decode(img)) ?? (await decode(img));
  } finally {
    decode.dispose();
    URL.revokeObjectURL(url);
  }
}
