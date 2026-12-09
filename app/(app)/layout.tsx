import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { buildNav, ROLE_LABELS } from "@/lib/auth/permissions";
import { getCurrentUser } from "@/lib/auth/session";
import { emailLive } from "@/lib/env";
import { parseNavCounts } from "@/lib/nav-counts";
import { createClient } from "@/lib/supabase/server";
import { OPEN_TASK_STATUSES } from "@/lib/tasks";

// Every page in here shows the logged-in person's live data: always render per request.
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  if (user.must_change_password) redirect("/reset-password?first=1");

  const supabase = await createClient();
  const [openTasks, demo, counts] = await Promise.all([
    supabase
      .from("tasks")
      .select("id", { count: "exact", head: true })
      .eq("assignee_id", user.id)
      .in("status", [...OPEN_TASK_STATUSES])
      .is("archived_at", null),
    supabase.from("settings").select("value").eq("key", "demo_loaded").maybeSingle(),
    supabase.rpc("sidebar_counts"),
  ]);

  const nav = buildNav(user.role, {
    emailLive: emailLive(),
    myOpenTasks: openTasks.count ?? 0,
    counts: parseNavCounts(counts.data),
  });
  return (
    <AppShell nav={nav} role={user.role} userName={user.full_name} roleLabel={ROLE_LABELS[user.role]} demo={demo.data?.value === true}>
      {children}
    </AppShell>
  );
}
