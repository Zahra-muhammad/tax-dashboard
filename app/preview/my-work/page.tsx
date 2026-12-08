import type { Metadata } from "next";
import { TaskBoard } from "@/components/tasks/TaskBoard";
import { TaskFilters } from "@/components/tasks/TaskFilters";
import { TaskTable } from "@/components/tasks/TaskTable";
import { ButtonLink, Card, PageHeader } from "@/components/ui/basics";
import { previewRead } from "@/lib/preview/db";
import { previewFilterContext, previewServiceOptions, previewTaskRows, previewUnconfirmedRuleKeys } from "@/lib/preview/queries";
import { boardGroups } from "@/lib/tasks/board";
import { applyTaskQuery } from "@/lib/tasks/model";
import { taskQueryFrom } from "@/lib/tasks/query-params";

export const metadata: Metadata = { title: "My Work" };

/** Preview of app/(app)/my-work with the fake demo data (the board can't be dragged). */
export default async function PreviewMyWorkPage({ searchParams }: PageProps<"/preview/my-work">) {
  const sp = await searchParams;
  const { query, params } = taskQueryFrom(sp);
  const { tasks, ctx, unconfirmed, services } = await previewRead(async (tx, v, today) => {
    const rows = await previewTaskRows(tx, { assigneeId: v.id });
    const ctx = await previewFilterContext(tx, today);
    return { tasks: applyTaskQuery(rows, query, ctx), ctx, unconfirmed: await previewUnconfirmedRuleKeys(tx), services: await previewServiceOptions(tx) };
  });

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
          <TaskBoard groups={boardGroups(tasks, ctx.today)} readOnly />
        ) : (
          <TaskTable tasks={tasks} today={ctx.today} unconfirmed={unconfirmed} showAssignee={false} emptyTitle="No open tasks 🎉" />
        )}
      </Card>
    </>
  );
}
