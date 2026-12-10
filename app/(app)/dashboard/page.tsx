import type { Metadata } from "next";
import { markAllReadAction } from "../notifications/actions";
import { DashboardView, type FeedItem } from "@/components/dashboard/DashboardView";
import { getCurrentUser } from "@/lib/auth/session";
import { loadDashboard } from "@/lib/data/dashboard";
import { createClient } from "@/lib/supabase/server";
import { loadNotifications } from "@/lib/notifications/data";
import { openLink } from "@/lib/notifications/types";
import { logError } from "@/lib/log-error";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  const sp = await searchParams;
  const user = await getCurrentUser();
  // Staff see their own work; Head and Admin see everyone's, with a toggle.
  const mine = user.role === "staff" || sp.scope === "mine";
  const supabase = await createClient();
  const [{ dashboard, ctx, tasks }, notes] = await Promise.all([
    loadDashboard(supabase, user, mine),
    // one card that can't be read says so; the rest of the dashboard still opens
    loadNotifications(supabase, "all", 15).catch((error: unknown) => {
      logError(error, { where: "dashboard: updates" });
      return null;
    }),
  ]);
  const feed: FeedItem[] | null = notes && notes.map((n) => ({ id: n.id, kind: n.kind, title: n.title, body: n.body, href: openLink(n.link, user.role), created_at: n.created_at, unread: n.unread }));

  return (
    <DashboardView
      userName={user.full_name}
      role={user.role}
      mine={mine}
      today={ctx.today}
      dashboard={dashboard}
      tasks={tasks}
      feed={feed}
      passwordChanged={sp.password === "changed"}
      markAllReadAction={markAllReadAction}
    />
  );
}
