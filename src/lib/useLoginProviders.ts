'use client';

import { useEffect, useState } from 'react';
import {
  DEFAULT_LOGIN_PROVIDERS,
  normalizeLoginProviders,
  type LoginProvidersSettings,
} from '@/lib/loginProviders';

interface CachedPublicSiteConfig {
  loginProviders: LoginProvidersSettings;
  transcriptSystemEnabled: boolean;
}

type Listener = (next: CachedPublicSiteConfig) => void;

const DEFAULT_PUBLIC: CachedPublicSiteConfig = {
  loginProviders: DEFAULT_LOGIN_PROVIDERS,
  transcriptSystemEnabled: true,
};

let cachedConfig: CachedPublicSiteConfig | null = null;
let inflight: Promise<CachedPublicSiteConfig> | null = null;
const listeners = new Set<Listener>();

function emit(next: CachedPublicSiteConfig) {
  cachedConfig = next;
  listeners.forEach((fn) => fn(next));
}

export function setCachedLoginProviders(next: LoginProvidersSettings) {
  emit({
    loginProviders: normalizeLoginProviders(next),
    transcriptSystemEnabled: cachedConfig?.transcriptSystemEnabled ?? true,
  });
}

export function setCachedTranscriptSystemEnabled(enabled: boolean) {
  emit({
    loginProviders: cachedConfig?.loginProviders ?? DEFAULT_LOGIN_PROVIDERS,
    transcriptSystemEnabled: Boolean(enabled),
  });
}

async function fetchPublicSiteConfig(): Promise<CachedPublicSiteConfig> {
  if (cachedConfig) return cachedConfig;
  if (!inflight) {
    inflight = fetch('/api/site-config', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return DEFAULT_PUBLIC;
        const json = (await res.json()) as {
          loginProviders?: unknown;
          transcriptSystemEnabled?: unknown;
        };
        const next: CachedPublicSiteConfig = {
          loginProviders: normalizeLoginProviders(json.loginProviders),
          transcriptSystemEnabled: json.transcriptSystemEnabled !== false,
        };
        emit(next);
        return next;
      })
      .catch(() => DEFAULT_PUBLIC)
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

/** อ่านการตั้งค่าช่องทางเข้าสู่ระบบ (Microsoft / Google) ที่แอดมินกำหนดไว้ */
export function useLoginProviders(): {
  providers: LoginProvidersSettings;
  transcriptSystemEnabled: boolean;
  loaded: boolean;
} {
  const [cfg, setCfg] = useState<CachedPublicSiteConfig>(() => cachedConfig ?? DEFAULT_PUBLIC);
  const [loaded, setLoaded] = useState<boolean>(() => cachedConfig !== null);

  useEffect(() => {
    const onUpdate: Listener = (next) => {
      setCfg(next);
      setLoaded(true);
    };
    listeners.add(onUpdate);
    if (!cachedConfig) {
      void fetchPublicSiteConfig().then(onUpdate);
    }
    return () => {
      listeners.delete(onUpdate);
    };
  }, []);

  return {
    providers: cfg.loginProviders,
    transcriptSystemEnabled: cfg.transcriptSystemEnabled,
    loaded,
  };
}

/** อ่านสถานะเปิด-ปิดระบบทรานสคริปต์ทั้งเว็บ (ใช้แคชร่วมกับ /api/site-config ไม่ยิง request เพิ่ม) */
export function useTranscriptSystemEnabled(): {
  enabled: boolean;
  loaded: boolean;
} {
  const { transcriptSystemEnabled, loaded } = useLoginProviders();
  return { enabled: transcriptSystemEnabled, loaded };
}
