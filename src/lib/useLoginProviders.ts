'use client';

import { useEffect, useState } from 'react';
import {
  DEFAULT_LOGIN_PROVIDERS,
  normalizeLoginProviders,
  type LoginProvidersSettings,
} from '@/lib/loginProviders';

type Listener = (next: LoginProvidersSettings) => void;

let cachedProviders: LoginProvidersSettings | null = null;
let inflight: Promise<LoginProvidersSettings> | null = null;
const listeners = new Set<Listener>();

function emit(next: LoginProvidersSettings) {
  cachedProviders = next;
  listeners.forEach((fn) => fn(next));
}

export function setCachedLoginProviders(next: LoginProvidersSettings) {
  emit(normalizeLoginProviders(next));
}

async function fetchLoginProviders(): Promise<LoginProvidersSettings> {
  if (cachedProviders) return cachedProviders;
  if (!inflight) {
    inflight = fetch('/api/site-config', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return DEFAULT_LOGIN_PROVIDERS;
        const json = (await res.json()) as { loginProviders?: unknown };
        const normalized = normalizeLoginProviders(json.loginProviders);
        emit(normalized);
        return normalized;
      })
      .catch(() => DEFAULT_LOGIN_PROVIDERS)
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

/** อ่านการตั้งค่าช่องทางเข้าสู่ระบบ (Microsoft / Google) ที่แอดมินกำหนดไว้ */
export function useLoginProviders(): {
  providers: LoginProvidersSettings;
  loaded: boolean;
} {
  const [providers, setProviders] = useState<LoginProvidersSettings>(
    () => cachedProviders ?? DEFAULT_LOGIN_PROVIDERS
  );
  const [loaded, setLoaded] = useState<boolean>(() => cachedProviders !== null);

  useEffect(() => {
    const onUpdate: Listener = (next) => {
      setProviders(next);
      setLoaded(true);
    };
    listeners.add(onUpdate);
    if (!cachedProviders) {
      void fetchLoginProviders().then(onUpdate);
    }
    return () => {
      listeners.delete(onUpdate);
    };
  }, []);

  return { providers, loaded };
}
