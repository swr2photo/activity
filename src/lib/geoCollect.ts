/**
 * เก็บพิกัด GPS แบบหลายค่า (ฝั่งเบราว์เซอร์) — แม่นกว่าการอ่านครั้งเดียว และรองรับโทรศัพท์ที่ตำแหน่งกระโดด
 * - watchPosition + enableHighAccuracy + maximumAge 0 (ไม่ใช้ค่าเก่าในแคช)
 * - เก็บจนได้ค่าที่แม่นพอ (≤ targetAcc) อย่างน้อย minSamples ค่า หรือครบเวลา settleMs
 * - ระบบสำรอง: GPS ไม่ตอบ/หมดเวลา (ในอาคาร, เครื่องบางรุ่น) → ใช้ตำแหน่งจากเครือข่าย (Wi-Fi/เสาสัญญาณ)
 */
import { fuseSamples, type GeoSample } from '@/lib/geoGuardCore';

export type GeoProgress = { samples: number; bestAcc: number | null; source: 'gps' | 'network' };
export type GeoFix = { samples: GeoSample[]; fused: { lat: number; lng: number; acc: number }; source: 'gps' | 'network' };

export class GeoCollectError extends Error {
  constructor(
    readonly kind: 'unsupported' | 'denied' | 'unavailable' | 'timeout',
    message: string
  ) {
    super(message);
    this.name = 'GeoCollectError';
  }
}

const toSample = (p: GeolocationPosition): GeoSample => ({
  lat: p.coords.latitude,
  lng: p.coords.longitude,
  acc: p.coords.accuracy,
  t: p.timestamp || Date.now(),
});

function networkFix(timeoutMs: number): Promise<GeoSample> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve(toSample(p)),
      (e) =>
        reject(
          e.code === e.PERMISSION_DENIED
            ? new GeoCollectError('denied', 'กรุณาอนุญาตการเข้าถึงตำแหน่ง (Location) ในเบราว์เซอร์แล้วกดตรวจใหม่')
            : new GeoCollectError(e.code === e.TIMEOUT ? 'timeout' : 'unavailable', 'ระบุตำแหน่งไม่ได้ — เปิด GPS/Location และ Wi-Fi แล้วลองใหม่ในที่โล่ง')
        ),
      { enableHighAccuracy: false, maximumAge: 0, timeout: timeoutMs }
    );
  });
}

export function collectGeoFix({
  settleMs = 8000,
  maxMs = 15000,
  targetAcc = 25,
  minSamples = 3,
  onProgress,
}: {
  settleMs?: number;
  maxMs?: number;
  targetAcc?: number;
  minSamples?: number;
  onProgress?: (p: GeoProgress) => void;
} = {}): Promise<GeoFix> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.reject(new GeoCollectError('unsupported', 'อุปกรณ์หรือเบราว์เซอร์นี้ไม่รองรับการระบุตำแหน่ง'));
  }
  const started = Date.now();
  const samples: GeoSample[] = [];

  return new Promise<GeoFix>((resolve, reject) => {
    let done = false;
    let watchId: number | null = null;
    const timers: number[] = [];
    const cleanup = () => {
      done = true;
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      timers.forEach((t) => window.clearTimeout(t));
    };
    const finish = () => {
      if (done) return;
      const fused = fuseSamples(samples);
      if (!fused) return;
      cleanup();
      resolve({ samples: samples.slice(-10), fused, source: 'gps' });
    };
    const fallback = async () => {
      if (done) return;
      cleanup();
      onProgress?.({ samples: 0, bestAcc: null, source: 'network' });
      try {
        const s = await networkFix(10_000);
        resolve({ samples: [s], fused: fuseSamples([s])!, source: 'network' });
      } catch (e) {
        reject(e);
      }
    };

    watchId = navigator.geolocation.watchPosition(
      (p) => {
        if (done) return;
        // ข้ามค่าที่ค้างในแคชก่อนเริ่มตรวจรอบนี้
        if (p.timestamp && p.timestamp < started - 3000) return;
        samples.push(toSample(p));
        const best = Math.min(...samples.map((s) => s.acc));
        onProgress?.({ samples: samples.length, bestAcc: Math.round(best), source: 'gps' });
        if (samples.length >= minSamples && best <= targetAcc && Date.now() - started >= 2500) finish();
      },
      (e) => {
        if (done) return;
        if (e.code === e.PERMISSION_DENIED) {
          cleanup();
          reject(new GeoCollectError('denied', 'กรุณาอนุญาตการเข้าถึงตำแหน่ง (Location) ในเบราว์เซอร์แล้วกดตรวจใหม่'));
        } else if (!samples.length) {
          void fallback();
        }
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: maxMs }
    );

    // ครบเวลาแล้วมีค่าอย่างน้อย 1 ค่า → ใช้ค่าที่ดีที่สุด / ยังไม่มีเลยจนหมดเวลา → ใช้ตำแหน่งจากเครือข่าย
    timers.push(window.setTimeout(() => samples.length && finish(), settleMs));
    timers.push(window.setTimeout(() => (samples.length ? finish() : void fallback()), maxMs));
  });
}

const DEVICE_KEY = 'scc.device.v1';

/** รหัสอุปกรณ์แบบสุ่ม (เก็บในเครื่อง) — ใช้ตรวจ "เครื่องเดียวเช็กอินแทนหลายบัญชี" */
export function getDeviceId(): string | null {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id || !/^[A-Za-z0-9-]{16,64}$/.test(id)) {
      id = crypto.randomUUID();
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}

/** ลายนิ้วมือคร่าว ๆ ของเครื่อง (ไม่มีข้อมูลส่วนตัว) — เก็บไว้ให้แอดมินตรวจย้อนหลังเท่านั้น */
export async function deviceFingerprint(): Promise<string | null> {
  try {
    const n = navigator as Navigator & { deviceMemory?: number };
    const parts = [
      n.userAgent,
      n.language,
      Intl.DateTimeFormat().resolvedOptions().timeZone,
      `${screen.width}x${screen.height}@${window.devicePixelRatio}`,
      n.hardwareConcurrency,
      n.deviceMemory ?? '',
      n.maxTouchPoints,
    ].join('|');
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(parts));
    return Array.from(new Uint8Array(buf).slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}
