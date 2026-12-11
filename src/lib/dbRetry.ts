/**
 * ลองต่อฐานข้อมูล Neon ใหม่อัตโนมัติเมื่อการเชื่อมต่อหลุดชั่วคราว (ใช้เป็น neonConfig.fetchFunction)
 *
 * กันข้อมูลซ้ำ: คำสั่งเขียน (INSERT/UPDATE/DELETE …) ลองใหม่เฉพาะกรณีที่แน่ใจว่าคำขอยังไม่ถึงเซิร์ฟเวอร์
 * (ต่อไม่ติด / หา host ไม่เจอ) — ถ้าหลุดระหว่างทาง (reset / socket ปิด / timeout) คำสั่งอาจทำไปแล้ว
 * จึงลองใหม่เฉพาะคำสั่งอ่านอย่างเดียว
 */

/** ต่อไม่ติดตั้งแต่ต้น — คำขอไม่ได้ส่งถึงเซิร์ฟเวอร์ ลองใหม่ได้ทุกคำสั่ง */
const PRE_SEND = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT', 'ENETUNREACH', 'EHOSTUNREACH']);
/** หลุดระหว่างทาง — ไม่รู้ว่าเซิร์ฟเวอร์ทำคำสั่งไปแล้วหรือยัง ลองใหม่เฉพาะคำสั่งอ่าน */
const MID_FLIGHT = new Set([
  'ECONNRESET',
  'ETIMEDOUT',
  'EPIPE',
  'UND_ERR_SOCKET',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_CLOSED',
]);
const RETRY_STATUS = new Set([502, 503, 504]);

const WRITE_WORDS = /\b(insert|update|delete|merge|upsert|alter|create|drop|truncate|grant|revoke|copy|lock|call|do|vacuum|reindex|refresh|comment|nextval|setval|pg_advisory_lock)\b/i;

/** คำสั่ง SQL นี้อ่านอย่างเดียวหรือไม่ (ตัดสินแบบระวัง: สงสัย = ถือว่าเขียน) */
export function isReadOnlySql(text: string): boolean {
  const sql = String(text || '')
    .replace(/--[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .trim()
    .replace(/^\(+/, '')
    .toLowerCase();
  if (!/^(select|with|show|values|table|explain)\b/.test(sql)) return false;
  if (/^explain\b/.test(sql) && /\banalyze\b/.test(sql)) return false;
  return !WRITE_WORDS.test(sql);
}

/** body ของคำขอ Neon HTTP ({query} หรือ {queries:[…]}) อ่านอย่างเดียวทั้งหมดหรือไม่ */
export function isReadOnlyBody(body: unknown): boolean {
  if (typeof body !== 'string') return false;
  try {
    const b = JSON.parse(body) as { query?: unknown; queries?: Array<{ query?: unknown }> };
    if (Array.isArray(b.queries)) return b.queries.length > 0 && b.queries.every((q) => isReadOnlySql(String(q?.query ?? '')));
    return isReadOnlySql(String(b.query ?? ''));
  } catch {
    return false;
  }
}

/** รหัสข้อผิดพลาดเครือข่ายทั้งสาย cause (fetch failed → SocketError → …) */
export function errorCodes(err: unknown): string[] {
  const out: string[] = [];
  let cur: unknown = err;
  for (let depth = 0; cur && depth < 5; depth++) {
    const c = cur as { code?: unknown; cause?: unknown };
    if (typeof c.code === 'string') out.push(c.code);
    cur = c.cause;
  }
  return out;
}

export type RetryDecision = 'retry' | 'stop';

/** ควรลองใหม่ไหม — ดูจากชนิดข้อผิดพลาดและคำสั่งเป็นการอ่านอย่างเดียวหรือไม่ */
export function shouldRetry(failure: { error?: unknown; status?: number }, readOnly: boolean): RetryDecision {
  if (failure.status !== undefined) return readOnly && RETRY_STATUS.has(failure.status) ? 'retry' : 'stop';
  const codes = errorCodes(failure.error);
  if (codes.some((c) => PRE_SEND.has(c))) return 'retry';
  if (readOnly && (codes.some((c) => MID_FLIGHT.has(c)) || (codes.length === 0 && failure.error instanceof TypeError))) return 'retry';
  return 'stop';
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * fetch ที่ลองใหม่สูงสุด `retries` ครั้ง (หน่วง ~150ms, ~450ms + สุ่มเล็กน้อย)
 * ใช้กับ neonConfig.fetchFunction — รับอาร์กิวเมนต์เหมือน fetch ปกติ
 */
export function makeRetryingFetch(
  baseFetch: typeof fetch = fetch,
  { retries = 2, baseDelayMs = 150, log = (m: string) => console.warn(m) }: { retries?: number; baseDelayMs?: number; log?: (m: string) => void } = {}
): typeof fetch {
  return async (input, init) => {
    const readOnly = isReadOnlyBody(init?.body);
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await baseFetch(input, init);
        if (attempt < retries && shouldRetry({ status: res.status }, readOnly) === 'retry') {
          log(`[db] Neon ตอบ ${res.status} — ลองใหม่ครั้งที่ ${attempt + 1}`);
          await sleep(baseDelayMs * 3 ** attempt + Math.random() * 50);
          continue;
        }
        return res;
      } catch (err) {
        if (attempt >= retries || shouldRetry({ error: err }, readOnly) === 'stop') throw err;
        log(`[db] การเชื่อมต่อ Neon หลุด (${errorCodes(err).join('/') || 'fetch failed'}) — ลองใหม่ครั้งที่ ${attempt + 1}`);
        await sleep(baseDelayMs * 3 ** attempt + Math.random() * 50);
      }
    }
  };
}
