import type { Metadata } from "next";
import { TaskBoard } from "@/components/tasks/TaskBoard";
import { TaskFilters } from "@/components/tasks/TaskFilters";
import { TaskTable } from "@/components/tasks/TaskTable";
import { ButtonLink, Card, PageHeader } from "@/components/ui/basics";
import { getCurrentUser } from "@/lib/auth/session";
import { serviceOptions } from "@/lib/data/lookups";
import { filterContext, loadTaskRows, unconfirmedRuleKeys } from "@/lib/data/tasks";
import { createClient } from "@/lib/supabase/server";
import { boardGroups } from "@/lib/tasks/board";
import { applyTaskQuery } from "@/lib/tasks/model";
import { taskQueryFrom } from "@/lib/tasks/query-params";

export const metadata: Metadata = { title: "My Work" };

export default async function MyWorkPage({ searchParams }: PageProps<"/my-work">) {
  const sp = await searchParams;
  const user = await getCurrentUser();
  const { query, params } = taskQueryFrom(sp);
  const supabase = await createClient();
  const [rows, ctx, unconfirmed, services] = await Promise.all([
    loadTaskRows(supabase, { assigneeId: user.id }),
    filterContext(supabase),
    unconfirmedRuleKeys(supabase),
    serviceOptions(),
  ]);
  const tasks = applyTaskQuery(rows, query, ctx);

  return (
    <>
      <PageHeader
        title="My Work"
        description="Your tasks, most urgent first. Switch to the board and drag a card to move its stage."
        actions={<ButtonLink href="/tasks/new" variant="primary">New task</ButtonLink>}
      />
      <TaskFilters basePath="/my-work" params={params} services={services} />
      <Card className={params.view === "board" ? "p-4" : undefined}>
        {params.view === "board" ? (
          <TaskBoard groups={boardGroups(tasks, ctx.today)} />
        ) : (
          <TaskTable tasks={tasks} today={ctx.today} unconfirmed={unconfirmed} showAssignee={false} emptyTitle="No open tasks 🎉" />
        )}
      </Card>
    </>
  );
}
