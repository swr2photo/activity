import 'server-only';
import { unstable_cache } from 'next/cache';
import { getGlobalSiteSettingsDb } from '@/lib/activitiesDb';
import {
  DEFAULT_LOGIN_PROVIDERS,
  normalizeLoginProviders,
  type LoginProvidersSettings,
} from '@/lib/loginProviders';

export interface PublicSiteConfig {
  loginProviders: LoginProvidersSettings;
  transcriptSystemEnabled: boolean;
}

const getCachedPublicSiteConfig = unstable_cache(
  async (): Promise<PublicSiteConfig> => {
    const dbSettings = await getGlobalSiteSettingsDb();
    return {
      loginProviders: normalizeLoginProviders(dbSettings?.loginProviders),
      transcriptSystemEnabled: dbSettings?.transcriptSystemEnabled !== false,
    };
  },
  ['site-public-config-neon-v2'],
  { revalidate: 60, tags: ['site-config'] }
);

export async function getPublicSiteConfig(): Promise<PublicSiteConfig> {
  try {
    return await getCachedPublicSiteConfig();
  } catch (err) {
    console.error('[siteConfigServer] load failed:', err);
    return {
      loginProviders: { ...DEFAULT_LOGIN_PROVIDERS },
      transcriptSystemEnabled: true,
    };
  }
}

export async function getInitialLoginProviders(): Promise<LoginProvidersSettings> {
  const cfg = await getPublicSiteConfig();
  return cfg.loginProviders;
}
