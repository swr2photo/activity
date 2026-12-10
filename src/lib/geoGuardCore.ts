/**
 * ตรวจตำแหน่ง GPS ตอนเช็กอินกิจกรรมแบบหลายชั้น (ใช้ได้ทั้งฝั่งเซิร์ฟเวอร์และเบราว์เซอร์ — ไม่มีโค้ดฝั่งเซิร์ฟเวอร์)
 *
 * 1) ความแม่นยำ: เก็บหลายค่าแล้วรวมแบบถ่วงน้ำหนักตามความแม่นยำ (โทรศัพท์บางรุ่นตำแหน่งกระโดด/ค่าแรกคลาดมาก)
 * 2) กันปลอมตำแหน่ง: ค่าซ้ำจากรอบก่อน (replay), ตำแหน่งกระโดดเร็วเกินจริง, ค่าที่ "สมบูรณ์เกินจริง"
 *    (ความแม่นยำ < 1 ม., พิกัดทศนิยมน้อยแบบพิมพ์เอง), เครื่องเดียวเช็กอินหลายบัญชี, เขตเวลาไม่ใช่ไทย
 * 3) ระดับความเข้มงวดตั้งได้ต่อกิจกรรม — ค่าที่น่าสงสัยแต่ไม่ชัดเจนจะ "ติดธง" ให้แอดมินตรวจ แทนการบล็อกคนจริง
 *
 * ข้อจำกัด: เว็บเบราว์เซอร์ตรวจแอปปลอมตำแหน่งระดับระบบปฏิบัติการได้ไม่ 100%
 * กิจกรรมที่ต้องการความแน่นอนสูงสุดควรเปิด QR แบบเปลี่ยนรหัส (Dynamic QR) ที่หน้างานร่วมด้วย
 */

export type GeoSample = {
  lat: number;
  lng: number;
  /** ความแม่นยำ (เมตร) */
  acc: number;
  /** เวลาของค่า (ms ตามนาฬิกาเครื่องผู้ใช้) */
  t: number;
};

export type GeoGuardLevel = 'off' | 'standard' | 'strict';

export type GeoGuardConfig = {
  /** off = ตรวจแค่ระยะ / standard = บล็อกเมื่อหลักฐานชัด ติดธงเมื่อน่าสงสัย / strict = บล็อกเมื่อน่าสงสัย */
  level: GeoGuardLevel;
  /** GPS ใช้ไม่ได้ → ยืนยันด้วย QR แบบเปลี่ยนรหัสที่หน้างานแทน (เฉพาะกิจกรรมที่เปิด Dynamic QR) */
  qrFallback: boolean;
  /** ความแม่นยำแย่กว่านี้ (เมตร) ไม่รับ ให้ลองใหม่ */
  maxAccuracyM: number;
};

export const DEFAULT_GEO_GUARD: GeoGuardConfig = { level: 'standard', qrFallback: true, maxAccuracyM: 150 };

export function normalizeGeoGuard(raw: unknown): GeoGuardConfig {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const level = (['off', 'standard', 'strict'] as const).includes(d.level as GeoGuardLevel) ? (d.level as GeoGuardLevel) : DEFAULT_GEO_GUARD.level;
  const acc = Math.round(Number(d.maxAccuracyM));
  return {
    level,
    qrFallback: d.qrFallback !== false,
    maxAccuracyM: Number.isFinite(acc) ? Math.min(1000, Math.max(20, acc)) : DEFAULT_GEO_GUARD.maxAccuracyM,
  };
}

export const CHALLENGE_TTL_MS = 5 * 60_000;
const MAX_SAMPLES = 12;
/** เร็วกว่านี้ (ม./วินาที ≈ 250 กม./ชม.) ระหว่างค่าที่ต่อกัน = ตำแหน่งถูกเปลี่ยนแบบกระโดด */
const MAX_SPEED_MS = 70;

const toRad = (d: number) => (d * Math.PI) / 180;
export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}

/** ทำความสะอาดค่าที่รับจากเบราว์เซอร์ (ตัดค่าเพี้ยน/เกินจำนวน) */
export function sanitizeSamples(raw: unknown): GeoSample[] {
  if (!Array.isArray(raw)) return [];
  const out: GeoSample[] = [];
  for (const r of raw.slice(0, MAX_SAMPLES)) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    const lat = Number(o.lat);
    const lng = Number(o.lng);
    const acc = Number(o.acc);
    const t = Number(o.t);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
    if (!Number.isFinite(acc) || acc < 0 || acc > 100_000 || !Number.isFinite(t)) continue;
    out.push({ lat, lng, acc, t });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** รวมหลายค่าเป็นตำแหน่งเดียว: ใช้เฉพาะค่าที่แม่นพอ (≤ 2 เท่าของค่าที่ดีที่สุด) ถ่วงน้ำหนัก 1/acc² */
export function fuseSamples(samples: GeoSample[]): { lat: number; lng: number; acc: number } | null {
  if (!samples.length) return null;
  const best = Math.max(1, Math.min(...samples.map((s) => s.acc)));
  const good = samples.filter((s) => s.acc <= best * 2);
  let wSum = 0;
  let lat = 0;
  let lng = 0;
  for (const s of good) {
    const w = 1 / Math.max(1, s.acc) ** 2;
    wSum += w;
    lat += s.lat * w;
    lng += s.lng * w;
  }
  return { lat: lat / wSum, lng: lng / wSum, acc: Math.round(best) };
}

/** ระยะเผื่อตามความแม่นยำ (ไม่เกิน 30 ม.) */
export const toleranceFor = (acc: number) => Math.min(30, Math.max(0, acc * 0.35));

const decimals = (n: number) => {
  const s = String(n);
  const i = s.indexOf('.');
  return i < 0 ? 0 : s.length - i - 1;
};

export type GeoFlag = { code: string; weight: number; note: string };

export type GeoAssessment = {
  verdict: 'ok' | 'flag' | 'block';
  /** รหัสเหตุผลเมื่อ block */
  code?: 'LOCATION_REQUIRED' | 'ACCURACY_TOO_LOW' | 'OUT_OF_RANGE' | 'LOCATION_SUSPICIOUS' | 'LOCATION_STALE';
  distance: number | null;
  fused: { lat: number; lng: number; acc: number } | null;
  flags: GeoFlag[];
  score: number;
};

export function assessGeo(input: {
  samples: GeoSample[];
  target: { lat: number; lng: number; radius: number };
  config: GeoGuardConfig;
  /** เวลาออก challenge ตามนาฬิกาเซิร์ฟเวอร์ (null = ไม่มี/ไม่ถูกต้อง) */
  challengeIssuedAt: number | null;
  /** เวลาเซิร์ฟเวอร์ตอนรับคำขอ */
  serverNow: number;
  /** เวลาเครื่องผู้ใช้ตอนส่ง (ใช้ชดเชยนาฬิกาเครื่องเพี้ยน) */
  clientNow: number | null;
  clientTz?: string | null;
  /** เครื่องนี้ (device id เดียวกัน) เพิ่งเช็กอินกิจกรรมนี้ด้วยบัญชีอื่น */
  deviceShared?: boolean;
}): GeoAssessment {
  const { samples, target, config } = input;
  const flags: GeoFlag[] = [];
  const add = (code: string, weight: number, note: string) => flags.push({ code, weight, note });

  const fused = fuseSamples(samples);
  if (!fused) return { verdict: 'block', code: 'LOCATION_REQUIRED', distance: null, fused: null, flags, score: 0 };
  const distance = haversineMeters(fused.lat, fused.lng, target.lat, target.lng);

  if (config.level !== 'off') {
    // ── ความสดของค่า (กันส่งพิกัดชุดเก่าซ้ำ) ──
    if (input.challengeIssuedAt == null) {
      add('no_challenge', 3, 'ไม่มีรหัสยืนยันรอบตรวจตำแหน่ง หรือรหัสหมดอายุ');
    } else {
      const skew = input.clientNow != null && Number.isFinite(input.clientNow) ? input.serverNow - input.clientNow : 0;
      const stale = samples.some((s) => s.t + skew < input.challengeIssuedAt! - 15_000 || s.t + skew > input.serverNow + 15_000);
      if (stale) add('stale_sample', 3, 'เวลาของพิกัดไม่อยู่ในรอบตรวจนี้ (อาจเป็นค่าที่บันทึกไว้ก่อน)');
    }

    // ── ตำแหน่งกระโดดเร็วเกินจริง ──
    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1];
      const b = samples[i];
      const dt = (b.t - a.t) / 1000;
      if (dt < 0.5) continue;
      const d = haversineMeters(a.lat, a.lng, b.lat, b.lng) - a.acc - b.acc;
      if (d / dt > MAX_SPEED_MS) {
        add('teleport', 3, `ตำแหน่งเปลี่ยน ${Math.round(d)} ม. ใน ${dt.toFixed(1)} วินาที`);
        break;
      }
    }

    // ── ค่าที่ "สมบูรณ์เกินจริง" ──
    if (samples.some((s) => s.acc < 1)) add('acc_too_perfect', 2, 'ความแม่นยำต่ำกว่า 1 เมตร (เครื่องจริงแทบไม่เกิดขึ้น)');
    if (samples.every((s) => decimals(s.lat) <= 4 && decimals(s.lng) <= 4)) add('low_precision', 2, 'พิกัดมีทศนิยมน้อยผิดปกติ (ลักษณะพิกัดที่พิมพ์เอง)');
    if (samples.length >= 3) {
      const same = samples.every((s) => s.lat === samples[0].lat && s.lng === samples[0].lng && s.acc === samples[0].acc);
      if (same) add('no_jitter', 1, 'พิกัดทุกค่าเหมือนกันทุกตำแหน่ง');
    }

    if (input.clientTz && input.clientTz !== 'Asia/Bangkok') add('timezone', 1, `เขตเวลาของเครื่องเป็น ${input.clientTz}`);
    if (input.deviceShared) add('device_shared', 3, 'อุปกรณ์นี้เพิ่งใช้เช็กอินกิจกรรมนี้ด้วยบัญชีอื่น');
    if (config.level === 'strict' && samples.length < 2) add('few_samples', 1, 'มีค่าพิกัดน้อยเกินไป');
  }

  const score = flags.reduce((n, f) => n + f.weight, 0);
  const strong = flags.some((f) => f.weight >= 3);

  if (config.level !== 'off') {
    if (flags.some((f) => f.code === 'no_challenge' || f.code === 'stale_sample')) {
      return { verdict: 'block', code: 'LOCATION_STALE', distance, fused, flags, score };
    }
    if (config.level === 'strict' ? score >= 2 : strong || score >= 4) {
      return { verdict: 'block', code: 'LOCATION_SUSPICIOUS', distance, fused, flags, score };
    }
  }
  if (fused.acc > config.maxAccuracyM) return { verdict: 'block', code: 'ACCURACY_TOO_LOW', distance, fused, flags, score };
  if (distance > target.radius + toleranceFor(fused.acc)) return { verdict: 'block', code: 'OUT_OF_RANGE', distance, fused, flags, score };
  return { verdict: score > 0 ? 'flag' : 'ok', distance, fused, flags, score };
}
