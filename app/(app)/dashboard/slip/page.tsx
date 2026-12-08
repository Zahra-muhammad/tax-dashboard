import type { Metadata } from "next";
import Link from "next/link";
import { Card, cx, EmptyState, PageHeader, Pill } from "@/components/ui/basics";
import { getCurrentUser } from "@/lib/auth/session";
import { loadDashboard } from "@/lib/data/dashboard";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Don't let it slip" };

export default async function SlipPage({ searchParams }: PageProps<"/dashboard/slip">) {
  const sp = await searchParams;
  const user = await getCurrentUser();
  const mine = user.role === "staff" || sp.scope === "mine";
  const supabase = await createClient();
  const { dashboard } = await loadDashboard(supabase, user, mine);
  return (
    <>
      <PageHeader title="Don't let it slip" description={`${dashboard.slip.length} items, most urgent first.`} />
      <Card>
        {dashboard.slip.length === 0 ? (
          <EmptyState title="Nothing is slipping 🎉" icon="✓" />
        ) : (
          <ul className="divide-y divide-divider">
            {dashboard.slip.map((s, i) => (
              <li key={`${s.kind}-${s.href}-${i}`}>
                <Link href={s.href} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 hover:bg-hover/50">
                  <span>
                    <span className="flex items-center gap-2 font-medium"><span className={cx("size-1.5 rounded-full", s.tone === "red" ? "bg-red-fg" : "bg-amber-fg")} />{s.title}</span>
                    <span className="block text-[13px] text-muted">{s.detail}</span>
                  </span>
                  {s.penalty ? <Pill tone="red">{s.penalty}</Pill> : null}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
