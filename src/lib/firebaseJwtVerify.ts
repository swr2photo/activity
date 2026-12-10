import crypto from 'node:crypto';

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

export interface VerifiedFirebaseToken {
  uid: string;
  sub: string;
  aud: string;
  iss: string;
  iat: number;
  exp: number;
  auth_time: number;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
  firebase?: {
    sign_in_provider?: string;
    identities?: Record<string, unknown>;
  };
  role?: string;
  department?: string;
  isActive?: boolean;
  [key: string]: unknown;
}

type CertCache = {
  certs: Record<string, string>;
  expiresAt: number;
};

let certCache: CertCache | null = null;
let certFetchInFlight: Promise<Record<string, string>> | null = null;

function parseMaxAgeSeconds(cacheControl: string | null): number {
  if (!cacheControl) return 3600;
  const match = cacheControl.match(/max-age=(\d+)/i);
  if (!match) return 3600;
  const n = Number(match[1]);
  return Number.isFinite(n) ? Math.max(60, Math.min(86_400, n)) : 3600;
}

async function fetchGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && certCache && certCache.expiresAt > now) {
    return certCache.certs;
  }
  if (!forceRefresh && certFetchInFlight) {
    return certFetchInFlight;
  }

  certFetchInFlight = (async () => {
    const res = await fetch(GOOGLE_CERTS_URL, { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(`Failed to fetch Google Firebase public certs (${res.status})`);
    }
    const certs = (await res.json()) as Record<string, string>;
    const maxAgeSec = parseMaxAgeSeconds(res.headers.get('cache-control'));
    certCache = {
      certs,
      expiresAt: Date.now() + maxAgeSec * 1000,
    };
    return certs;
  })();

  try {
    return await certFetchInFlight;
  } finally {
    certFetchInFlight = null;
  }
}

function decodeBase64UrlJson<T>(segment: string): T {
  const json = Buffer.from(segment, 'base64url').toString('utf8');
  return JSON.parse(json) as T;
}

/**
 * ตรวจสอบ Firebase ID Token (RS256) ตามสเปกทางการของ Firebase Auth
 * ด้วย Public X.509 Certificates (ไม่ต้องใช้ Service Account Private Key)
 */
export function verifyFirebaseJwtWithCerts(
  token: string,
  certs: Record<string, string>,
  opts: { projectId: string; nowMs?: number; clockSkewSec?: number }
): VerifiedFirebaseToken {
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) {
    throw new Error('Empty JWT segment');
  }

  const header = decodeBase64UrlJson<{ alg?: string; kid?: string; typ?: string }>(headerB64);
  if (header.alg !== 'RS256') {
    throw new Error(`Unsupported JWT algorithm: ${header.alg ?? 'unknown'}`);
  }
  if (!header.kid || !certs[header.kid]) {
    throw new Error('UNKNOWN_KID');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigBuf = Buffer.from(sigB64, 'base64url');
  const validSig = verifier.verify(certs[header.kid], sigBuf);
  if (!validSig) {
    throw new Error('Invalid JWT signature');
  }

  const payload = decodeBase64UrlJson<Record<string, unknown>>(payloadB64);
  const projectId = opts.projectId.trim();
  if (!projectId) {
    throw new Error('Missing Firebase projectId');
  }

  const nowSec = Math.floor((opts.nowMs ?? Date.now()) / 1000);
  const skew = opts.clockSkewSec ?? 300; // เผื่อ clock skew สูงสุด 5 นาที

  const exp = Number(payload.exp);
  const iat = Number(payload.iat);
  const authTime = Number(payload.auth_time);
  const sub = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  const aud = typeof payload.aud === 'string' ? payload.aud : '';
  const iss = typeof payload.iss === 'string' ? payload.iss : '';

  if (!Number.isFinite(exp) || exp <= nowSec - 60) {
    throw new Error('Token expired');
  }
  if (!Number.isFinite(iat) || iat > nowSec + skew) {
    throw new Error('Token iat is in the future');
  }
  if (Number.isFinite(authTime) && authTime > nowSec + skew) {
    throw new Error('Token auth_time is in the future');
  }
  if (aud !== projectId) {
    throw new Error(`Invalid token audience: ${aud}`);
  }
  if (iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error(`Invalid token issuer: ${iss}`);
  }
  if (!sub || sub.length > 128) {
    throw new Error('Invalid token subject');
  }

  return {
    ...(payload as Record<string, unknown>),
    uid: sub,
    sub,
    aud,
    iss,
    iat,
    exp,
    auth_time: Number.isFinite(authTime) ? authTime : iat,
  } as VerifiedFirebaseToken;
}

export async function verifyFirebaseIdTokenPublic(
  token: string,
  projectId: string
): Promise<VerifiedFirebaseToken> {
  const certs = await fetchGooglePublicCerts(false);
  try {
    return verifyFirebaseJwtWithCerts(token, certs, { projectId });
  } catch (err) {
    if (err instanceof Error && err.message === 'UNKNOWN_KID') {
      const refreshed = await fetchGooglePublicCerts(true);
      return verifyFirebaseJwtWithCerts(token, refreshed, { projectId });
    }
    throw err;
  }
}

/** แปลงค่าเอกสารจาก Firestore REST API v1 → JavaScript object ปกติ */
export function decodeFirestoreRestValue(v: unknown): unknown {
  if (!v || typeof v !== 'object') return null;
  const obj = v as Record<string, unknown>;
  if ('stringValue' in obj) return String(obj.stringValue);
  if ('booleanValue' in obj) return Boolean(obj.booleanValue);
  if ('integerValue' in obj) return Number(obj.integerValue);
  if ('doubleValue' in obj) return Number(obj.doubleValue);
  if ('timestampValue' in obj) return String(obj.timestampValue);
  if ('nullValue' in obj) return null;
  if ('arrayValue' in obj) {
    const arr = (obj.arrayValue as { values?: unknown[] } | undefined)?.values;
    return Array.isArray(arr) ? arr.map(decodeFirestoreRestValue) : [];
  }
  if ('mapValue' in obj) {
    const fields = (obj.mapValue as { fields?: Record<string, unknown> } | undefined)?.fields;
    return decodeFirestoreRestFields(fields);
  }
  return null;
}

export function decodeFirestoreRestFields(
  fields?: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields || typeof fields !== 'object') return out;
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeFirestoreRestValue(v);
  }
  return out;
}

/**
 * อ่านเอกสาร adminUsers/{uid} ผ่าน Firestore REST API ทางการโดยใช้ Firebase ID Token ของผู้ใช้เอง
 * (บังคับใช้ Firestore Security Rules ของโปรเจกต์จริงโดยไม่ต้องมี Service Account Private Key)
 */
export async function fetchFirestoreDocViaRest(
  projectId: string,
  collectionPath: string,
  docId: string,
  idToken: string
): Promise<Record<string, unknown> | null> {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${collectionPath}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${idToken}` },
    cache: 'no-store',
  });
  if (res.status === 404 || res.status === 403) return null;
  if (!res.ok) {
    throw new Error(`Firestore REST error (${res.status})`);
  }
  const json = (await res.json()) as { fields?: Record<string, unknown> };
  return decodeFirestoreRestFields(json.fields);
}
