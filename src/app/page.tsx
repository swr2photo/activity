import { headers } from "next/headers";
import ActivitiesExplorer from "@/components/ActivitiesExplorer";
import MaintenanceScreen from "@/components/maintenance/MaintenanceScreen";
import { getInitialActivities } from "@/lib/activitiesServer";
import { getInitialHeroCover } from "@/lib/heroCoverServer";
import { extractClientIpFromHeaders } from "@/lib/psuNetworkAccess";
import { getSiteMaintenanceCached } from "@/lib/psuNetworkServer";
import { evaluateSiteMaintenance } from "@/lib/siteMaintenance";

/** Service account มีเฉพาะ runtime; ข้อมูลด้านในยัง cache 60 วินาที */
export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [h, maintenance] = await Promise.all([headers(), getSiteMaintenanceCached()]);
  const clientIp = extractClientIpFromHeaders((name) => h.get(name));
  const decision = evaluateSiteMaintenance({
    settings: maintenance,
    clientIp,
    pathname: "/",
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

  const [initialActivities, initialHeroCover] = await Promise.all([
    getInitialActivities(),
    getInitialHeroCover(),
  ]);
  return (
    <ActivitiesExplorer
      initialActivities={initialActivities?.items ?? null}
      initialSyncedAt={initialActivities?.syncedAt ?? null}
      initialHeroCover={initialHeroCover}
    />
  );
}
