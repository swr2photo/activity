import ActivitiesExplorer from "@/components/ActivitiesExplorer";
import { getInitialActivities } from "@/lib/activitiesServer";
import { getInitialHeroCover } from "@/lib/heroCoverServer";

/** Service account มีเฉพาะ runtime; ข้อมูลด้านในยัง cache 60 วินาที */
export const dynamic = "force-dynamic";

export default async function HomePage() {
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
