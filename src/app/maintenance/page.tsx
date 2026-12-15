import type { Metadata } from 'next';
import MaintenanceScreen from '@/components/maintenance/MaintenanceScreen';
import { getSiteMaintenanceCached } from '@/lib/psuNetworkServer';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'ปิดปรับปรุงชั่วคราว | SCC Event',
  robots: { index: false, follow: false },
};

type Props = {
  searchParams: Promise<{ preview?: string }>;
};

export default async function MaintenancePage({ searchParams }: Props) {
  const [sp, settings] = await Promise.all([searchParams, getSiteMaintenanceCached()]);

  const previewMode = sp.preview === 'activities' ? 'activities' : sp.preview === 'site' ? 'site' : null;
  if (previewMode === 'activities') {
    const cfg = settings.activitiesMaintenance;
    return (
      <MaintenanceScreen
        mode="activities"
        title={cfg.title}
        message={cfg.message}
        resumeAt={cfg.resumeAt}
        contactNote={cfg.contactNote}
        showAlternativeLinks={cfg.showAlternativeLinks}
        isPreview
      />
    );
  }

  const siteCfg = settings.siteClosed;
  const isPreview = previewMode === 'site';
  return (
    <MaintenanceScreen
      mode="site"
      title={siteCfg.title}
      message={siteCfg.message}
      resumeAt={siteCfg.resumeAt}
      contactNote={siteCfg.contactNote}
      isPreview={isPreview}
      isAlreadyOpen={!isPreview && !siteCfg.enabled}
    />
  );
}
