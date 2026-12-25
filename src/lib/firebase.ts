// src/lib/firebase.ts
import { initializeApp, getApps } from 'firebase/app';
import {
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  connectFirestoreEmulator,
  type Firestore,
} from 'firebase/firestore';
import { getAuth, connectAuthEmulator, type Auth } from 'firebase/auth';

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY!,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN!,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID!,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET!,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID!,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID!,
};

// Singleton pattern for Next.js (เช็กชื่อ '[DEFAULT]' ตรงๆ ป้องกันชนกับ 'admin-app')
export const app =
  getApps().find((candidate) => candidate.name === '[DEFAULT]') ??
  initializeApp(firebaseConfig);

function initSafeFirestore(): Firestore {
  // ฝั่งเบราว์เซอร์: ใช้ IndexedDB cache ข้ามแท็บ + auto-detect long-polling เพื่อลดดีเลย์ตอนเปิดซ้ำและเครือข่ายที่หน่วง WebSocket
  if (typeof window !== 'undefined') {
    try {
      return initializeFirestore(app, {
        localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
        experimentalAutoDetectLongPolling: true,
        ignoreUndefinedProperties: true,
      });
    } catch {
      // fallback ไป memory cache ด้านล่าง (เช่น Private mode / IndexedDB ถูกบล็อก / HMR init แล้ว)
    }
  }
  try {
    // ignoreUndefinedProperties: ช่องที่เป็น undefined ถูกข้ามแทนที่จะทำให้การบันทึกทั้งก้อนล้ม (เช่น ตอนเข้าสู่ระบบครั้งแรก)
    return initializeFirestore(app, {
      localCache: memoryLocalCache(),
      ...(typeof window !== 'undefined' ? { experimentalAutoDetectLongPolling: true } : {}),
      ignoreUndefinedProperties: true,
    });
  } catch {
    return getFirestore(app);
  }
}

export const db = initSafeFirestore();

// Auth depends on browser APIs and validates the public API key immediately.
// Keep server prerender/builds from eagerly creating it; client components use
// it only after hydration or from event handlers.
export const auth: Auth =
  typeof window === 'undefined' ? (null as unknown as Auth) : getAuth(app);

// ---- Emulators (Optional) ----
if (
  typeof window !== 'undefined' &&
  process.env.NODE_ENV === 'development' &&
  process.env.NEXT_PUBLIC_USE_EMULATOR === 'true'
) {
  try {
    if (!(db as any)._emulatorConfig) {
      connectFirestoreEmulator(db, 'localhost', 8080);
    }
    if (!(auth as any).emulatorConfig) {
        connectAuthEmulator(auth, 'http://localhost:9099', { disableWarnings: true });
    }
  } catch (e) {
    console.warn('Emulator connection warning:', e);
  }
}
