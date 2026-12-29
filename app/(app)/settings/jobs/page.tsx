import type { Metadata } from "next";
import { RunJobsForm } from "@/components/settings/RunJobsForm";
import { Card, CardHeader, EmptyState, NoAccess, Pill } from "@/components/ui/basics";
import { userFor } from "@/lib/auth/session";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Daily jobs" };

export default async function JobsPage() {
  const { allowed } = await userFor("settings-admin");
  if (!allowed) return <NoAccess area="Daily jobs" who="the Admin" />;
  const supabase = await createClient();
  const { data, error: readError } = await supabase.from("job_runs").select("id, job_name, run_date, status, started_at, details").order("started_at", { ascending: false }).limit(60);
  if (readError) throw readError; // never show "nothing" because a read failed
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title="Run the daily job"
          subtitle="It runs by itself every morning at 06:00 Dubai time: it creates repeating tasks, sends reminders and renewals. At 08:00 the task notices follow (“Due soon” and “Overdue”). This button runs both. Running them twice on the same day changes nothing."
        />
        <div className="p-5"><RunJobsForm /></div>
      </Card>
      <Card>
        <CardHeader title="Recent runs" />
        {(data ?? []).length === 0 ? (
          <EmptyState title="No runs yet" />
        ) : (
          <ul className="divide-y divide-divider">
            {(data ?? []).map((r) => (
              <li key={String(r.id)} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-[13px]">
                <span>
                  <span className="font-medium">{String(r.job_name)}</span> for {fmtDate(String(r.run_date))}
                  <span className="text-muted"> · started {fmtDateTime(String(r.started_at))}</span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="text-[12px] text-muted">
                    {Object.entries((r.details ?? {}) as Record<string, unknown>)
                      .filter(([, v]) => v !== 0)
                      .map(([k, v]) => `${k.replace(/_/g, " ")}: ${String(v)}`)
                      .join(" · ")}
                  </span>
                  <Pill tone={r.status === "succeeded" ? "green" : r.status === "failed" ? "red" : "grey"}>{String(r.status)}</Pill>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
