// src/lib/firebaseAdmin.ts
import { applicationDefault, cert, getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import {
  FieldValue,
  Timestamp,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';

type SA = { project_id?: string; client_email: string; private_key: string };

export function parseServiceAccount(raw?: string): SA {
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT_KEY_JSON is missing');

  // รองรับทั้ง JSON ตรง, Base64 และกรณีไฟล์ .env ใส่ \" หรือห่อด้วยเครื่องหมายคำพูดซ้อนมา
  let s = raw.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    try {
      const unwrapped = JSON.parse(s);
      if (typeof unwrapped === 'string') {
        s = unwrapped.trim();
      } else {
        s = s.slice(1, -1).trim();
      }
    } catch {
      s = s.slice(1, -1).trim();
    }
  }
  if (s.startsWith('{\\"')) {
    try {
      const unwrapped = JSON.parse(`"${s}"`);
      if (typeof unwrapped === 'string') s = unwrapped.trim();
    } catch {
      s = s.replace(/\\"/g, '"');
    }
  }
  const json = s.startsWith('{') ? s : Buffer.from(s, 'base64').toString('utf8');
  let parsed = JSON.parse(json);
  if (typeof parsed === 'string') {
    parsed = JSON.parse(parsed);
  }

  if (!parsed || typeof parsed !== 'object' || !parsed.client_email || !parsed.private_key) {
    throw new Error('Invalid service account JSON');
  }

  // แก้ไข \n ใน private key
  const private_key = String(parsed.private_key).replace(/\\n/g, '\n');

  return { project_id: parsed.project_id, client_email: parsed.client_email, private_key };
}

function parseFirebaseConfigEnv(): { projectId?: string; storageBucket?: string } {
  const raw = process.env.FIREBASE_CONFIG;
  if (!raw || !raw.trim().startsWith('{')) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function ensureApp() {
  if (getApps().length) return getApp();

  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY_JSON;
  const fbCfg = parseFirebaseConfigEnv();

  if (raw && raw.trim()) {
    const sa = parseServiceAccount(raw);
    const projectId =
      process.env.FIREBASE_PROJECT_ID ||
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
      sa.project_id ||
      fbCfg.projectId;

    if (!projectId) {
      throw new Error('Project Id is missing.');
    }

    initializeApp({
      credential: cert({
        projectId,
        clientEmail: sa.client_email,
        privateKey: sa.private_key,
      }),
      projectId,
    });

    return getApp();
  }

  // Fallback สำหรับ Firebase App Hosting / Cloud Run / GCP ADC เมื่อไม่ได้ตั้งค่า FIREBASE_SERVICE_ACCOUNT_KEY_JSON
  if (
    process.env.K_SERVICE ||
    process.env.FIREBASE_CONFIG ||
    process.env.GOOGLE_APPLICATION_CREDENTIALS ||
    process.env.GOOGLE_CLOUD_PROJECT
  ) {
    const projectId =
      process.env.FIREBASE_PROJECT_ID ||
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
      process.env.GOOGLE_CLOUD_PROJECT ||
      fbCfg.projectId ||
      'webapp-78231';

    initializeApp({
      credential: applicationDefault(),
      projectId,
    });

    return getApp();
  }

  throw new Error('FIREBASE_SERVICE_ACCOUNT_KEY_JSON is missing');
}

export function getFirebaseProjectId(): string {
  const fbCfg = parseFirebaseConfigEnv();
  return (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    fbCfg.projectId ||
    'webapp-78231'
  );
}

export function isFirebaseAdminConfigured(): boolean {
  if (getApps().length > 0) return true;
  if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY_JSON?.trim()) return true;
  if (
    process.env.K_SERVICE ||
    process.env.FIREBASE_CONFIG ||
    process.env.GOOGLE_APPLICATION_CREDENTIALS ||
    process.env.GOOGLE_CLOUD_PROJECT
  ) {
    return true;
  }
  return false;
}

const globalForFirebaseAdmin = globalThis as typeof globalThis & {
  __activityAdminDb?: Firestore;
};

// Export functions to ensure initialization happens at runtime
export function getAdminDb(): Firestore {
  if (globalForFirebaseAdmin.__activityAdminDb) {
    return globalForFirebaseAdmin.__activityAdminDb;
  }
  const app = ensureApp();
  let db: Firestore;
  try {
    // ใช้ REST แทน gRPC เพื่อลดเวลา handshake/cold connect จากเซิร์ฟเวอร์ในไทยไปยัง Google Firestore
    db = initializeFirestore(app, { preferRest: true });
  } catch {
    db = getFirestore(app);
  }
  globalForFirebaseAdmin.__activityAdminDb = db;
  return db;
}
/** alias ของ getAdminDb (Firestore ฝั่งเซิร์ฟเวอร์) */
export const getAdminFirestore = getAdminDb;
export function getAdminAuth() {
  return getAuth(ensureApp());
}
export function getAdminBucket() {
  const fbCfg = parseFirebaseConfigEnv();
  const bucketName = (
    process.env.FIREBASE_STORAGE_BUCKET ||
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ||
    fbCfg.storageBucket ||
    ''
  ).replace(/^gs:\/\//, '');
  if (!bucketName) {
    throw new Error('Storage bucket is not configured (NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET)');
  }
  return getStorage(ensureApp()).bucket(bucketName);
}

export { FieldValue, Timestamp };