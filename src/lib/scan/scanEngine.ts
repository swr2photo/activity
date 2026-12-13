'use client';

/**
 * ตัวอ่านโค้ดจากกล้อง (ใช้ร่วมกันทั้งตู้เช็กอิน เครื่องสแกนแอดมิน และหน้าต่างสแกน QR)
 * ลำดับ: BarcodeDetector ของเบราว์เซอร์ (เร็วสุด) → ZXing WebAssembly ใน Web Worker (อ่านได้ทั้ง QR และบาร์โค้ดบัตรนักศึกษา
 * โดยไม่ถ่วงเธรดหลัก) → jsQR (QR อย่างเดียว ทางสุดท้าย)
 * โหมดบาร์โค้ด: ทุกตัวอ่านมีตัวอ่าน Code 128 แบบผ่อนปรนเสริม (code128Loose) สำหรับบัตรนักศึกษาดิจิทัล
 * ที่บาร์ชนขอบบัตร ซึ่งตัวอ่านมาตรฐานไม่ยอมอ่าน
 */
import { decodeCode128FromImage } from './code128Loose';
import { createReadConfirmer } from './scanConfirm';
import { extractStudentId } from './studentCode';

export type ScanHit = { text: string; format: string | null };
export type ScanSource = HTMLVideoElement | HTMLImageElement | HTMLCanvasElement;
export type ScanEngine = {
  kind: 'native' | 'wasm' | 'jsqr';
  /** รองรับบาร์โค้ดเส้น (บัตรนักศึกษา) หรือไม่ */
  barcodes: boolean;
  decode: (src: ScanSource) => Promise<ScanHit | null>;
  dispose: () => void;
};

type BarcodeDetectorLike = { detect: (src: CanvasImageSource) => Promise<Array<{ rawValue: string; format?: string }>> };
type BarcodeDetectorCtor = (new (opts?: { formats?: string[] }) => BarcodeDetectorLike) & { getSupportedFormats?: () => Promise<string[]> };

const NATIVE_LINEAR = ['code_128', 'code_39', 'ean_13', 'codabar', 'itf'];
const WASM_FORMATS = ['QRCode', 'Code128', 'Code39', 'EAN13', 'ITF', 'Codabar'] as const;

const sizeOf = (src: ScanSource) =>
  src instanceof HTMLVideoElement ? [src.videoWidth, src.videoHeight] : src instanceof HTMLImageElement ? [src.naturalWidth, src.naturalHeight] : [src.width, src.height];

/**
 * เตรียมภาพสำหรับถอดรหัส: สลับเฟรมเต็ม (ย่อ ≤1024) กับ “แถบกลาง” ความละเอียดเต็ม
 * (บาร์โค้ดเส้นต้องการความละเอียดแนวนอน — ถือบัตรไว้กลางกล้องจะอ่านง่ายขึ้นมาก)
 */
function makeFrameGrabber() {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  let n = 0;
  return (src: ScanSource): ImageData | null => {
    const [w, h] = sizeOf(src);
    if (!w || !h) return null;
    const crop = n++ % 2 === 1;
    let sx = 0;
    let sy = 0;
    let sw = w;
    let sh = h;
    if (crop) {
      sw = Math.round(w * 0.8);
      sh = Math.round(h * 0.5);
      sx = Math.round((w - sw) / 2);
      sy = Math.round((h - sh) / 2);
    }
    const scale = Math.min(1, (crop ? 1280 : 1024) / Math.max(sw, sh));
    canvas.width = Math.max(1, Math.round(sw * scale));
    canvas.height = Math.max(1, Math.round(sh * scale));
    ctx.drawImage(src, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  };
}

async function nativeEngine(barcodes: boolean): Promise<ScanEngine | null> {
  const BD = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (!BD) return null;
  try {
    const supported = (await BD.getSupportedFormats?.().catch(() => null)) ?? ['qr_code'];
    if (!supported.includes('qr_code')) return null;
    const linear = NATIVE_LINEAR.filter((f) => supported.includes(f));
    // ต้องการบาร์โค้ดแต่เบราว์เซอร์อ่านไม่ได้ → ใช้ WASM แทน
    if (barcodes && !linear.includes('code_128') && !linear.includes('code_39')) return null;
    const det = new BD({ formats: barcodes ? ['qr_code', ...linear] : ['qr_code'] });
    return {
      kind: 'native',
      barcodes,
      decode: async (src) => {
        const r = (await det.detect(src))[0];
        return r?.rawValue ? { text: r.rawValue, format: r.format ?? null } : null;
      },
      dispose: () => undefined,
    };
  } catch {
    return null;
  }
}

async function wasmEngine(barcodes: boolean): Promise<ScanEngine | null> {
  if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') return null;
  let worker: Worker;
  try {
    // สคริปต์ worker อยู่ใน /public/vendor (ไม่ผ่าน bundler — ทำงานเหมือนกันทั้ง dev/production)
    worker = new Worker('/vendor/scan-worker.js?v=3.1.9-1');
  } catch {
    return null;
  }
  // รอให้โหลด wasm สำเร็จก่อน (ไม่สำเร็จใน 8 วินาที → ใช้ตัวสำรอง)
  const ok = await new Promise<boolean>((resolve) => {
    const t = window.setTimeout(() => resolve(false), 8000);
    worker.onmessage = (e: MessageEvent<{ ready?: boolean }>) => {
      window.clearTimeout(t);
      resolve(Boolean(e.data?.ready));
    };
    worker.onerror = () => {
      window.clearTimeout(t);
      resolve(false);
    };
    worker.postMessage({ ping: true });
  });
  if (!ok) {
    worker.terminate();
    return null;
  }
  const grab = makeFrameGrabber();
  let seq = 0;
  const pending = new Map<number, (hit: ScanHit | null) => void>();
  worker.onmessage = (e: MessageEvent<{ id: number; text: string | null; format: string | null }>) => {
    const done = pending.get(e.data.id);
    if (!done) return;
    pending.delete(e.data.id);
    done(e.data.text ? { text: e.data.text, format: e.data.format } : null);
  };
  const formats = barcodes ? [...WASM_FORMATS] : ['QRCode'];
  return {
    kind: 'wasm',
    barcodes,
    decode: (src) => {
      const image = grab(src);
      if (!image) return Promise.resolve(null);
      const id = ++seq;
      return new Promise((resolve) => {
        const t = window.setTimeout(() => {
          pending.delete(id);
          resolve(null);
        }, 2500);
        pending.set(id, (hit) => {
          window.clearTimeout(t);
          resolve(hit);
        });
        worker.postMessage({ id, image, formats }, [image.data.buffer]);
      });
    },
    dispose: () => {
      pending.forEach((done) => done(null));
      pending.clear();
      worker.terminate();
    },
  };
}

async function jsqrEngine(): Promise<ScanEngine> {
  const jsQR = (await import('jsqr')).default;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  let n = 0;
  return {
    kind: 'jsqr',
    barcodes: false,
    decode: async (src) => {
      const [w, h] = sizeOf(src);
      if (!w || !h) return null;
      const scale = Math.min(1, 720 / Math.max(w, h));
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      // สลับลองภาพกลับสีทีละเฟรม (ไม่ทำทั้งคู่ทุกเฟรม — เบาเครื่องกว่า)
      const r = jsQR(img.data, img.width, img.height, { inversionAttempts: n++ % 4 === 3 ? 'onlyInvert' : 'dontInvert' });
      return r?.data ? { text: r.data, format: 'QRCode' } : null;
    },
    dispose: () => undefined,
  };
}

/** มุมเอียงเส้นสแกนที่สลับใช้ทีละเฟรม (องศา) — อ่านบัตรที่ถือเอียงได้ราว ±17° */
const LOOSE_ANGLES = [0, 9, 0, -9];

/**
 * เสริมตัวอ่าน Code 128 แบบผ่อนปรน (รับเฉพาะผลที่เป็นรหัสนักศึกษา)
 * รันบนเธรดหลักระหว่างรอ Worker/BarcodeDetector ถอดรหัสเฟรมเดียวกัน (~1–5 ms ต่อเฟรม 720p)
 */
function withLooseCode128(engine: ScanEngine): ScanEngine {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return engine;
  let n = 0;
  const loose = (src: ScanSource): ScanHit | null => {
    const [w, h] = sizeOf(src);
    if (!w || !h) return null;
    const scale = Math.min(1, 1280 / Math.max(w, h));
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const i = n++;
    const text = decodeCode128FromImage(img, {
      phase: i % 2 ? 0.25 : 0.75,
      angle: LOOSE_ANGLES[i % LOOSE_ANGLES.length],
      accept: (t) => extractStudentId(t) !== null,
    });
    return text ? { text, format: 'Code128' } : null;
  };
  return {
    ...engine,
    barcodes: true,
    decode: async (src) => {
      // เริ่มตัวอ่านหลักก่อน (จับภาพเฟรมทันที) แล้วอ่านแบบผ่อนปรนระหว่างรอผล
      const main = engine.decode(src).catch(() => null);
      let fallback: ScanHit | null;
      try {
        fallback = loose(src);
      } catch {
        fallback = null;
      }
      return (await main) ?? fallback;
    },
  };
}

/** สร้างตัวอ่านที่ดีที่สุดที่เครื่องนี้ใช้ได้ */
export async function createScanEngine({ barcodes = false }: { barcodes?: boolean } = {}): Promise<ScanEngine> {
  const engine = (await nativeEngine(barcodes)) ?? (await wasmEngine(barcodes)) ?? (await jsqrEngine());
  return barcodes ? withLooseCode128(engine) : engine;
}

/**
 * วนอ่านจากวิดีโอโดยไม่ถ่วงกล้อง: ทำงานเมื่อมีเฟรมใหม่ (requestVideoFrameCallback), ทีละครั้ง, ห่างอย่างน้อย intervalMs
 * บาร์โค้ดเส้นต้องอ่านได้ค่าเดียวกัน 2 ครั้งก่อนส่ง (กันอ่านเพี้ยน) — QR ส่งทันที
 */
export function startScanLoop(
  video: HTMLVideoElement,
  engine: ScanEngine,
  onCode: (text: string, format: string | null) => void | Promise<void>,
  { isPaused = () => false, intervalMs = 90 }: { isPaused?: () => boolean; intervalMs?: number } = {}
): () => void {
  let stopped = false;
  let busy = false;
  let last = 0;
  const confirm = createReadConfirmer();
  type VideoWithRvfc = HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number; cancelVideoFrameCallback?: (h: number) => void };
  const v = video as VideoWithRvfc;
  let handle = 0;
  let timer = 0;

  const schedule = () => {
    if (stopped) return;
    if (v.requestVideoFrameCallback) handle = v.requestVideoFrameCallback(tick);
    else timer = window.setTimeout(tick, intervalMs);
  };
  const tick = async () => {
    if (stopped) return;
    const now = performance.now();
    if (busy || isPaused() || now - last < intervalMs || video.readyState < 2 || document.hidden) {
      schedule();
      return;
    }
    busy = true;
    last = now;
    try {
      const hit = await engine.decode(video);
      if (hit && !stopped) {
        const text = confirm(hit.text, hit.format);
        if (text) await onCode(text, hit.format);
      }
    } catch {
      /* เฟรมเสีย ข้าม */
    } finally {
      busy = false;
      schedule();
    }
  };
  schedule();
  return () => {
    stopped = true;
    if (handle && v.cancelVideoFrameCallback) v.cancelVideoFrameCallback(handle);
    window.clearTimeout(timer);
  };
}

/** ค่ากล้องที่เหมาะกับการสแกน: 720p, 30fps, โฟกัสต่อเนื่อง (ถ้ากล้องรองรับ) */
export function scanVideoConstraints(opts: { deviceId?: string; facing?: 'user' | 'environment' }): MediaTrackConstraints {
  const base: MediaTrackConstraints = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } };
  const c: MediaTrackConstraints = opts.deviceId
    ? { ...base, deviceId: { exact: opts.deviceId } }
    : { ...base, facingMode: { ideal: opts.facing ?? 'environment' } };
  // focusMode ยังไม่อยู่ใน type มาตรฐานของ TS แต่ Chrome รองรับ
  (c as MediaTrackConstraints & { advanced?: unknown[] }).advanced = [{ focusMode: 'continuous' }];
  return c;
}
