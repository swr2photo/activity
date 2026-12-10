import { useSyncExternalStore } from 'react';
import type { LoginProvidersSettings } from '@/lib/loginProviders';

export type LastLoginProvider = 'microsoft' | 'google';
export type LastLoginScope = 'user' | 'admin';

export interface LastLoginAccount {
  provider: LastLoginProvider;
  email: string;
  displayName: string;
  photoURL?: string;
  studentId?: string;
  lastLoginAt: number;
}

const STORAGE_KEYS: Record<LastLoginScope, string> = {
  user: 'scc_last_login_account_v1',
  admin: 'scc_last_admin_login_account_v1',
};

const CHANGE_EVENT = 'scc:last-login-account-changed';

// Cache snapshot object per scope so useSyncExternalStore gets referential stability
const snapshotCache: Record<LastLoginScope, { raw: string | null; parsed: LastLoginAccount | null }> = {
  user: { raw: null, parsed: null },
  admin: { raw: null, parsed: null },
};

export function sanitizeLastLoginAccount(raw: unknown): LastLoginAccount | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const provider = r.provider === 'microsoft' || r.provider === 'google' ? r.provider : null;
  const email = typeof r.email === 'string' ? r.email.trim().toLowerCase() : '';
  if (!provider || !email || !email.includes('@')) return null;

  const displayName =
    typeof r.displayName === 'string' && r.displayName.trim()
      ? r.displayName.trim()
      : email.split('@')[0];
  const photoURL =
    typeof r.photoURL === 'string' && /^https?:\/\//i.test(r.photoURL.trim())
      ? r.photoURL.trim()
      : undefined;
  const studentId =
    typeof r.studentId === 'string' && r.studentId.trim() ? r.studentId.trim() : undefined;
  const lastLoginAt =
    typeof r.lastLoginAt === 'number' && Number.isFinite(r.lastLoginAt)
      ? r.lastLoginAt
      : Date.now();

  return { provider, email, displayName, photoURL, studentId, lastLoginAt };
}

export function readLastLoginAccount(scope: LastLoginScope = 'user'): LastLoginAccount | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS[scope]);
    if (raw === snapshotCache[scope].raw) {
      return snapshotCache[scope].parsed;
    }
    const parsed = raw ? sanitizeLastLoginAccount(JSON.parse(raw)) : null;
    snapshotCache[scope] = { raw, parsed };
    return parsed;
  } catch {
    return null;
  }
}

export function saveLastLoginAccount(
  account: Omit<LastLoginAccount, 'lastLoginAt'> & { lastLoginAt?: number },
  scope: LastLoginScope = 'user'
): void {
  if (typeof window === 'undefined') return;
  const clean = sanitizeLastLoginAccount({
    ...account,
    lastLoginAt: account.lastLoginAt ?? Date.now(),
  });
  if (!clean) return;
  try {
    const serialized = JSON.stringify(clean);
    window.localStorage.setItem(STORAGE_KEYS[scope], serialized);
    snapshotCache[scope] = { raw: serialized, parsed: clean };
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: scope }));
  } catch {
    /* quota or private mode */
  }
}

export function clearLastLoginAccount(scope: LastLoginScope = 'user'): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(STORAGE_KEYS[scope]);
    snapshotCache[scope] = { raw: null, parsed: null };
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: scope }));
  } catch {
    /* ignore */
  }
}

export function isLastAccountEligible(
  account: LastLoginAccount | null,
  opts: { providers: LoginProvidersSettings; universityOnly?: boolean }
): boolean {
  if (!account) return false;
  if (!opts.providers[account.provider]) return false;
  if (opts.universityOnly && !account.email.toLowerCase().endsWith('@psu.ac.th')) {
    return false;
  }
  return true;
}

export function formatLastLoginRelativeTh(lastLoginAt: number, nowMs = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((nowMs - lastLoginAt) / 1000));
  if (diffSec < 60) return 'เมื่อสักครู่';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} นาทีที่แล้ว`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} ชม. ที่แล้ว`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay} วันที่แล้ว`;
  return 'เคยเข้าใช้งานแล้ว';
}

export function useLastLoginAccount(scope: LastLoginScope = 'user'): LastLoginAccount | null {
  return useSyncExternalStore(
    (onStoreChange) => {
      if (typeof window === 'undefined') return () => {};
      const onCustom = (e: Event) => {
        const detail = (e as CustomEvent).detail;
        if (!detail || detail === scope) onStoreChange();
      };
      const onStorage = (e: StorageEvent) => {
        if (!e.key || e.key === STORAGE_KEYS[scope]) onStoreChange();
      };
      window.addEventListener(CHANGE_EVENT, onCustom);
      window.addEventListener('storage', onStorage);
      return () => {
        window.removeEventListener(CHANGE_EVENT, onCustom);
        window.removeEventListener('storage', onStorage);
      };
    },
    () => readLastLoginAccount(scope),
    () => null
  );
}
