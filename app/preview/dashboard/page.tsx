import type { Metadata } from "next";
import { DashboardView } from "@/components/dashboard/DashboardView";
import { previewRead } from "@/lib/preview/db";
import { previewDashboard } from "@/lib/preview/queries";

export const metadata: Metadata = { title: "Dashboard" };

/** Preview of app/(app)/dashboard with the fake demo data. */
export default async function PreviewDashboardPage({ searchParams }: PageProps<"/preview/dashboard">) {
  const sp = await searchParams;
  const { viewer, mine, data } = await previewRead(async (tx, v, today) => {
    // Staff see their own work; Head and Admin see everyone's, with a toggle.
    const mine = v.role === "staff" || sp.scope === "mine";
    return { viewer: v, mine, data: await previewDashboard(tx, today, v, mine) };
  });
  return (
    <DashboardView
      userName={viewer.full_name}
      role={viewer.role}
      mine={mine}
      today={data.ctx.today}
      dashboard={data.dashboard}
      tasks={data.tasks}
      feed={data.feed}
    />
  );
}
