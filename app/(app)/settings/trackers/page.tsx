import type { Metadata } from "next";
import { TrackerForm } from "@/components/settings/CatalogForms";
import { Card, CardHeader, NoAccess } from "@/components/ui/basics";
import { userFor } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Trackers" };

export default async function TrackersPage() {
  const { allowed } = await userFor("settings-admin");
  if (!allowed) return <NoAccess area="Tracker settings" who="the Admin" />;
  const supabase = await createClient();
  const { data, error: readError } = await supabase.from("tracker_types").select("id, name, stages, expected_days, warn_day, escalate_day, follow_up_every_days, follow_up_stage, expected_time_note").order("name");
  if (readError) throw readError; // never show "nothing" because a read failed
  return (
    <div className="space-y-4">
      <p className="text-[13px] text-muted">Stage names are fixed so existing tasks keep a valid stage. Expected times drive “Day X of ~Y” and the slip board.</p>
      {(data ?? []).map((t) => (
        <Card key={String(t.id)}>
          <CardHeader title={String(t.name)} subtitle={(t.stages as string[]).join(" → ")} />
          <div className="p-5">
            {t.expected_time_note ? <p className="mb-3 text-[13px] text-muted">{String(t.expected_time_note)}</p> : null}
            <TrackerForm t={{ id: String(t.id), expected_days: t.expected_days as number | null, warn_day: t.warn_day as number | null, escalate_day: t.escalate_day as number | null, follow_up_every_days: t.follow_up_every_days as number | null }} />
          </div>
        </Card>
      ))}
    </div>
  );
}
