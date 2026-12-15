// src/app/register/page.tsx
import React from 'react';
import { headers } from 'next/headers';
import MaintenanceScreen from '@/components/maintenance/MaintenanceScreen';
import { getPublicActivityByCode } from '@/lib/activitiesServer';
import { extractClientIpFromHeaders } from '@/lib/psuNetworkAccess';
import { getSiteMaintenanceCached } from '@/lib/psuNetworkServer';
import { evaluateSiteMaintenance } from '@/lib/siteMaintenance';
import RegisterClient from './RegisterClient';

export const dynamic = 'force-dynamic';

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ activity?: string; dt?: string; s?: string }>;
}) {
  const [sp, h, maintenance] = await Promise.all([
    searchParams,
    headers(),
    getSiteMaintenanceCached(),
  ]);

  const clientIp = extractClientIpFromHeaders((name) => h.get(name));
  const decision = evaluateSiteMaintenance({
    settings: maintenance,
    clientIp,
    pathname: '/register',
  });

  if (decision.action === 'render_activities_maintenance') {
    const cfg = maintenance.activitiesMaintenance;
    return (
      <MaintenanceScreen
        mode="activities"
        title={cfg.title}
        message={cfg.message}
        resumeAt={cfg.resumeAt}
        contactNote={cfg.contactNote}
        showAlternativeLinks={cfg.showAlternativeLinks}
      />
    );
  }

  const activityCode = String(sp.activity || '').trim().toUpperCase();
  const initialDt = String(sp.dt || '').trim();
  // QR ของกิจกรรมย่อย → เช็กอินกิจกรรมย่อยนั้นโดยตรง
  const initialSession = String(sp.s || '').trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);

  // Prefetch ข้อมูลกิจกรรมฝั่ง Server เพื่อตัด Client Waterfall (1 RTT ทันที)
  const initialActivity = activityCode ? await getPublicActivityByCode(activityCode) : null;

  return (
    <RegisterClient
      activityCode={activityCode}
      initialDt={initialDt}
      initialSession={initialSession}
      initialActivity={initialActivity}
    />
  );
}
