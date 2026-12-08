import type { Metadata } from "next";
import { TaskBoard } from "@/components/tasks/TaskBoard";
import { TaskFilters } from "@/components/tasks/TaskFilters";
import { TaskTable } from "@/components/tasks/TaskTable";
import { ButtonLink, Card, PageHeader } from "@/components/ui/basics";
import { previewRead } from "@/lib/preview/db";
import { previewFilterContext, previewServiceOptions, previewStaffOptions, previewTaskRows, previewUnconfirmedRuleKeys } from "@/lib/preview/queries";
import { boardGroups } from "@/lib/tasks/board";
import { applyTaskQuery, TASK_FILTERS } from "@/lib/tasks/model";
import { taskQueryFrom } from "@/lib/tasks/query-params";

export const metadata: Metadata = { title: "Tasks" };

/** Preview of app/(app)/tasks with the fake demo data. Dashboard cards and rows link here. */
export default async function PreviewTasksPage({ searchParams }: PageProps<"/preview/tasks">) {
  const sp = await searchParams;
  const r = await previewRead(async (tx, v, today) => {
    // Staff see their own work on the dashboard; "mine=1" keeps that view here too.
    const mine = sp.mine === "1" || v.role === "staff" ? v.id : undefined;
    const { query, params } = taskQueryFrom(sp, { assigneeId: mine ?? null });
    const rows = await previewTaskRows(tx);
    const ctx = await previewFilterContext(tx, today);
    return {
      role: v.role,
      mine,
      query,
      params,
      ctx,
      tasks: applyTaskQuery(rows, query, ctx),
      unconfirmed: await previewUnconfirmedRuleKeys(tx),
      services: await previewServiceOptions(tx),
      staff: await previewStaffOptions(tx),
    };
  });

  return (
    <>
      <PageHeader
        title={TASK_FILTERS[r.query.filter] === "Open" ? "Tasks" : `Tasks: ${TASK_FILTERS[r.query.filter]}`}
        description={`${r.tasks.length} task${r.tasks.length === 1 ? "" : "s"}${r.mine ? " assigned to you" : ""}.`}
        actions={<ButtonLink href="/tasks/new" variant="primary">New task</ButtonLink>}
      />
      <TaskFilters basePath="/tasks" params={r.params} services={r.services} assignees={r.role === "staff" ? undefined : r.staff} />
      <Card className={r.params.view === "board" ? "p-4" : undefined}>
        {r.params.view === "board" ? (
          <TaskBoard groups={boardGroups(r.tasks, r.ctx.today)} readOnly />
        ) : (
          <TaskTable tasks={r.tasks} today={r.ctx.today} unconfirmed={r.unconfirmed} />
        )}
      </Card>
    </>
  );
}
