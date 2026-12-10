import type { Metadata } from "next";
import { TaskBoard } from "@/components/tasks/TaskBoard";
import { TaskFilters } from "@/components/tasks/TaskFilters";
import { TaskTable } from "@/components/tasks/TaskTable";
import { ButtonLink, Card, PageHeader } from "@/components/ui/basics";
import { getCurrentUser } from "@/lib/auth/session";
import { serviceOptions, staffOptions, workTypeOptions } from "@/lib/data/lookups";
import { filterContext, loadTaskRows, unconfirmedRuleKeys } from "@/lib/data/tasks";
import { createClient } from "@/lib/supabase/server";
import { boardGroups } from "@/lib/tasks/board";
import { applyTaskQuery, TASK_FILTERS } from "@/lib/tasks/model";
import { taskQueryFrom } from "@/lib/tasks/query-params";
import { formatAed } from "@/lib/money";

export const metadata: Metadata = { title: "Tasks" };

/** Every task, filtered. Dashboard cards and rows link here with the same filters. */
export default async function TasksPage({ searchParams }: PageProps<"/tasks">) {
  const sp = await searchParams;
  const user = await getCurrentUser();
  // Staff see their own work on the dashboard; "mine=1" keeps that view here too.
  const mine = sp.mine === "1" || user.role === "staff" ? user.id : undefined;
  const { query, params } = taskQueryFrom(sp, { assigneeId: mine ?? null });
  const supabase = await createClient();
  const [rows, ctx, unconfirmed, services, staff, types] = await Promise.all([loadTaskRows(supabase), filterContext(supabase), unconfirmedRuleKeys(supabase), serviceOptions(), staffOptions(), workTypeOptions()]);
  const tasks = applyTaskQuery(rows, query, ctx);
  // "Done but not billed": the list shows its total too, the figure the dashboard opens it from
  const unbilled = query.filter === "done_unbilled" ? tasks.reduce((s, t) => s + t.unbilled_fils, 0) : null;

  return (
    <>
      <PageHeader
        title={TASK_FILTERS[query.filter] === "Open" ? "Tasks" : `Tasks: ${TASK_FILTERS[query.filter]}`}
        description={
          <>
            {`${tasks.length} task${tasks.length === 1 ? "" : "s"}${mine ? " assigned to you" : ""}.`}
            {unbilled !== null ? (
              <>
                {" "}
                Not billed: <span data-testid="unbilled-total">{formatAed(unbilled)}</span>
              </>
            ) : null}
          </>
        }
        actions={<ButtonLink href="/tasks/new" variant="primary">New task</ButtonLink>}
      />
      <TaskFilters basePath="/tasks" params={params} services={services} types={types} assignees={user.role === "staff" ? undefined : staff} />
      <Card className={params.view === "board" ? "p-4" : undefined}>
        {params.view === "board" ? <TaskBoard groups={boardGroups(tasks, ctx.today)} /> : <TaskTable tasks={tasks} today={ctx.today} unconfirmed={unconfirmed} assign={user.role === "staff" ? "no" : "select"} />}
      </Card>
    </>
  );
}
