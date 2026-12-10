import 'server-only';
import { unstable_cache } from 'next/cache';
import { getGlobalSiteSettingsDb } from '@/lib/activitiesDb';
import {
  DEFAULT_LOGIN_PROVIDERS,
  normalizeLoginProviders,
  type LoginProvidersSettings,
} from '@/lib/loginProviders';

const getCachedLoginProviders = unstable_cache(
  async (): Promise<LoginProvidersSettings> => {
    const dbSettings = await getGlobalSiteSettingsDb();
    return normalizeLoginProviders(dbSettings?.loginProviders);
  },
  ['site-login-providers-neon-v1'],
  { revalidate: 60, tags: ['site-config'] }
);

export async function getInitialLoginProviders(): Promise<LoginProvidersSettings> {
  try {
    return await getCachedLoginProviders();
  } catch (err) {
    console.error('[siteConfigServer] load failed:', err);
    return { ...DEFAULT_LOGIN_PROVIDERS };
  }
}
