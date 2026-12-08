import type { Metadata } from "next";
import { markAllReadAction } from "./actions";
import { DashboardView, type FeedItem } from "@/components/dashboard/DashboardView";
import { getCurrentUser } from "@/lib/auth/session";
import { loadDashboard } from "@/lib/data/dashboard";
import { createClient } from "@/lib/supabase/server";
import { rowsOf } from "@/lib/data/must";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  const sp = await searchParams;
  const user = await getCurrentUser();
  // Staff see their own work; Head and Admin see everyone's, with a toggle.
  const mine = user.role === "staff" || sp.scope === "mine";
  const supabase = await createClient();
  const [{ dashboard, ctx, tasks }, notes, reads] = await Promise.all([
    loadDashboard(supabase, user, mine),
    supabase.from("notifications").select("id, user_id, kind, title, body, link, read_at, created_at").is("archived_at", null).order("created_at", { ascending: false }).limit(15),
    supabase.from("notification_reads").select("notification_id").eq("user_id", user.id),
  ]);
  const readSet = new Set(rowsOf(reads).map((r) => String(r.notification_id)));
  const feed: FeedItem[] = rowsOf(notes).map((n) => ({
    id: String(n.id),
    kind: String(n.kind),
    title: String(n.title),
    body: n.body ? String(n.body) : null,
    link: n.link ? String(n.link) : null,
    created_at: String(n.created_at),
    unread: n.user_id ? !n.read_at : !readSet.has(String(n.id)),
  }));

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
