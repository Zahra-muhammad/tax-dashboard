import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { PreviewBar } from "@/components/preview/PreviewBar";
import { AppShell } from "@/components/shell/AppShell";
import { buildNav, ROLE_LABELS } from "@/lib/auth/permissions";
import { emailLive, previewEnabled } from "@/lib/env";
import { previewRead } from "@/lib/preview/db";
import { parseNavCounts } from "@/lib/nav-counts";
import { previewOpenTaskCount, previewSidebarCounts } from "@/lib/preview/queries";

/**
 * Preview mode (see lib/preview/db.ts). The proxy serves the normal addresses
 * (/dashboard, /clients ...) from these pages while Supabase isn't connected,
 * in `npm run dev` only. Same shell and sidebar as the real app.
 */
export const dynamic = "force-dynamic";

export default async function PreviewLayout({ children }: { children: ReactNode }) {
  if (!previewEnabled()) notFound();
  const { viewer, openTasks, counts } = await previewRead(async (tx, v) => ({
    viewer: v,
    openTasks: await previewOpenTaskCount(tx, v.id),
    counts: await previewSidebarCounts(tx),
  }));
  const nav = buildNav(viewer.role, { emailLive: emailLive(), myOpenTasks: openTasks, counts: parseNavCounts(counts) });
  return (
    <AppShell nav={nav} role={viewer.role} userName={viewer.full_name} roleLabel={ROLE_LABELS[viewer.role]} demo={false} preview={<PreviewBar current={viewer.key} />}>
      {children}
    </AppShell>
  );
}
