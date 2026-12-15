import type { Metadata } from "next";
import { headers } from "next/headers";
import ActivitiesExplorer from "@/components/ActivitiesExplorer";
import MaintenanceScreen from "@/components/maintenance/MaintenanceScreen";
import { getInitialActivities } from "@/lib/activitiesServer";
import { extractClientIpFromHeaders } from "@/lib/psuNetworkAccess";
import { getSiteMaintenanceCached } from "@/lib/psuNetworkServer";
import { evaluateSiteMaintenance } from "@/lib/siteMaintenance";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "กิจกรรมทั้งหมด | SCC Event",
  description: "ค้นหาและเรียกดูกิจกรรมที่เปิดรับสมัครทั้งหมด",
};

export default async function ActivitiesPage() {
  const [h, maintenance] = await Promise.all([headers(), getSiteMaintenanceCached()]);
  const clientIp = extractClientIpFromHeaders((name) => h.get(name));
  const decision = evaluateSiteMaintenance({
    settings: maintenance,
    clientIp,
    pathname: "/activities",
  });

  if (decision.action === "render_activities_maintenance") {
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

  const initialActivities = await getInitialActivities();
  return (
    <ActivitiesExplorer
      initialActivities={initialActivities?.items ?? null}
      initialSyncedAt={initialActivities?.syncedAt ?? null}
    />
  );
}
