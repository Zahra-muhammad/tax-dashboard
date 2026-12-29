import type { Metadata } from "next";
import { markAllReadAction } from "./actions";
import { SlidingTabs } from "@/components/motion/SlidingTabs";
import { Reveal } from "@/components/motion/Reveal";
import { dayName } from "@/components/notifications/look";
import { NotificationRow } from "@/components/notifications/NotificationRow";
import { Button, ButtonLink, Card, EmptyState, PageHeader } from "@/components/ui/basics";
import { getCurrentUser } from "@/lib/auth/session";
import { loadNotificationCounts, loadNotifications } from "@/lib/notifications/data";
import { isShowFilter, openLink, SHOW_FILTERS, type NotificationItem, type ShowFilter } from "@/lib/notifications/types";
import { createClient } from "@/lib/supabase/server";
import { dubaiToday } from "@/lib/tax-rules/dates";

export const metadata: Metadata = { title: "Notifications" };

const STEP = 50;
const MAX = 1000;

const EMPTY: Record<ShowFilter, string> = {
  all: "Work assigned to you, deadlines, client documents and approvals will show here.",
  unread: "You’re up to date.",
  assigned: "Work given to you will show here.",
  due_soon: "Work due within 2 days (finish-by date or legal deadline), and legal deadlines 14 and 7 days away, will show here.",
  overdue: "Overdue work, yours or work you assigned, will show here.",
  clients: "Documents received and proposals answered will show here.",
  approvals: "Anything waiting for your approval will show here.",
  system: "Tax rule changes, finished imports and other updates will show here.",
};

export default async function NotificationsPage({ searchParams }: PageProps<"/notifications">) {
  const sp = await searchParams;
  const user = await getCurrentUser();
  const show: ShowFilter = isShowFilter(sp.show) ? sp.show : "all";
  const asked = Number(sp.limit);
  const limit = Number.isInteger(asked) ? Math.min(Math.max(asked, STEP), MAX - 1) : STEP;
  const supabase = await createClient();
  // one more than shown: is there anything older?
  const [rows, counts] = await Promise.all([loadNotifications(supabase, show, limit + 1), loadNotificationCounts(supabase)]);
  const items = rows.slice(0, limit);
  const today = dubaiToday();

  const days: { day: string; items: NotificationItem[] }[] = [];
  for (const n of items) {
    const day = dayName(n.created_at, today);
    const group = days.at(-1);
    if (group?.day === day) group.items.push(n);
    else days.push({ day, items: [n] });
  }
  const countFor = (key: ShowFilter) => (key === "all" ? 0 : counts[key]);

  return (
    <>
      <PageHeader
        title="Notifications"
        description={counts.unread === 0 ? "Nothing unread." : `${counts.unread} unread.`}
        actions={
          <>
            <ButtonLink href="/account#notifications">Settings</ButtonLink>
            {counts.unread > 0 ? (
              <form action={markAllReadAction}>
                <Button type="submit">Mark all as read</Button>
              </form>
            ) : null}
          </>
        }
      />
      <SlidingTabs
        label="Show notifications"
        className="mb-4"
        items={SHOW_FILTERS.map((f) => ({
          key: f.key,
          href: f.key === "all" ? "/notifications" : `/notifications?show=${f.key}`,
          current: show === f.key,
          testId: `show-${f.key}`,
          label:
            countFor(f.key) > 0 ? (
              <>
                {f.label} <span className="text-muted tabular-nums">{countFor(f.key)}</span>
                {f.key === "unread" ? null : <span className="sr-only"> unread</span>}
              </>
            ) : (
              f.label
            ),
        }))}
      />
      <Reveal k={show}>
        {items.length === 0 ? (
          <Card>
            <EmptyState title="Nothing here" icon="✓">
              {EMPTY[show]}
            </EmptyState>
          </Card>
        ) : (
          <div className="space-y-5" data-testid="notifications">
            {days.map((g) => (
              <section key={g.day}>
                <h2 className="mb-2 text-[13px] font-medium text-muted">{g.day}</h2>
                <Card className="px-4 sm:px-5">
                  <ul className="divide-y divide-divider">
                    {g.items.map((n) => (
                      <li key={`${n.id}:${n.unread}`}>
                        <NotificationRow item={{ ...n, href: openLink(n.link, user.role) }} today={today} />
                      </li>
                    ))}
                  </ul>
                </Card>
              </section>
            ))}
            {rows.length > limit && limit < MAX - 1 ? (
              <div className="text-center">
                <ButtonLink scroll={false} href={`/notifications?${new URLSearchParams({ ...(show === "all" ? {} : { show }), limit: String(limit + STEP) }).toString()}`}>
                  Show older
                </ButtonLink>
              </div>
            ) : null}
          </div>
        )}
      </Reveal>
    </>
  );
}
