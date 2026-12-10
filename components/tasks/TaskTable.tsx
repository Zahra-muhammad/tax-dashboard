import Link from "next/link";
import { AssignButton } from "@/components/tasks/AssignDialog";
import { PriorityPill } from "@/components/tasks/PriorityPill";
import { TaskSelection } from "@/components/tasks/TaskSelection";
import { cx, EmptyState, Pill, TaxDot, UnconfirmedTag } from "@/components/ui/basics";
import { fmtDate } from "@/lib/format";
import { timelineOf, type TaskRow } from "@/lib/tasks/model";
import type { IsoDate } from "@/lib/tax-rules/dates";
import { isAssignable, toAssignTask } from "@/lib/team/assign";

export function TaskTable({
  tasks,
  today,
  unconfirmed,
  showAssignee = true,
  emptyTitle = "No tasks here 🎉",
  assign = "no",
}: {
  tasks: TaskRow[];
  today: IsoDate;
  unconfirmed: Set<string>;
  showAssignee?: boolean;
  emptyTitle?: string;
  /** Head and Admin: "Reassign" on each row ("row"), and ticking several at once ("select") */
  assign?: "no" | "row" | "select";
}) {
  if (tasks.length === 0) return <EmptyState title={emptyTitle} icon="✓" />;
  const select = assign === "select";
  const table = (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] text-left">
        <thead className="border-b border-line text-[12px] text-muted">
          <tr>
            {select ? (
              <th className="hidden w-10 py-2.5 pl-5 group-data-[selecting]/select:table-cell">
                <input type="checkbox" data-task-all aria-label="Select all tasks" />
              </th>
            ) : null}
            <th className="px-5 py-2.5 font-medium">Client</th>
            <th className="px-3 py-2.5 font-medium">Service</th>
            <th className="px-3 py-2.5 font-medium">Stage</th>
            <th className="px-3 py-2.5 font-medium">Time</th>
            {showAssignee ? <th className="px-3 py-2.5 font-medium">Assignee</th> : null}
            <th className="px-5 py-2.5 font-medium">Legal deadline</th>
          </tr>
        </thead>
        <tbody>
          {tasks.map((t) => {
            const tl = timelineOf(t, today);
            return (
              <tr key={t.id} className="border-b border-line last:border-0 hover:bg-hover/50">
                {select ? (
                  <td className="hidden w-10 py-3 pl-5 group-data-[selecting]/select:table-cell">
                    {isAssignable(t) ? <input type="checkbox" data-task-id={t.id} aria-label={`Select ${toAssignTask(t).title}`} /> : null}
                  </td>
                ) : null}
                <td className="px-5 py-3">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <Link href={`/tasks/${t.id}`} className="font-medium hover:underline">
                      {t.client_name}
                    </Link>
                    <PriorityPill priority={t.priority} />
                  </span>
                </td>
                <td className="px-3 py-3">
                  <span className="flex items-center gap-2 text-[13px]">
                    <TaxDot tax={t.tax} />
                    {t.service_name}
                    {t.period_label ? <span className="text-muted">· {t.period_label}</span> : null}
                  </span>
                </td>
                <td className="px-3 py-3">
                  <Pill tone={t.status === "done" || t.status === "closed" ? "green" : "grey"}>{t.stage}</Pill>
                </td>
                <td className="px-3 py-3">
                  <Pill tone={tl.dayTone}>{tl.dayLabel}</Pill>
                </td>
                {showAssignee ? (
                  <td className="px-3 py-3 text-[13px]">
                    <span className="flex flex-wrap items-baseline gap-x-2">
                      {t.assignee_name ?? "—"}
                      {assign !== "no" && isAssignable(t) ? <AssignButton tasks={[toAssignTask(t)]} look="link" name={toAssignTask(t).title} /> : null}
                    </span>
                  </td>
                ) : null}
                <td className="px-5 py-3 text-[13px]">
                  {t.legal_deadline ? (
                    <span className="flex flex-wrap items-center gap-1.5">
                      {fmtDate(t.legal_deadline)}
                      {tl.deadlineLabel ? <Pill tone={tl.deadlineTone}>{tl.deadlineLabel}</Pill> : null}
                      {t.legal_deadline_source === "rule" && t.legal_deadline_rule_key && unconfirmed.has(t.legal_deadline_rule_key) ? <UnconfirmedTag /> : null}
                    </span>
                  ) : (
                    <span className="text-muted">—</span>
                  )}
                  {t.due_on && isAssignable(t) ? (
                    <span className={cx("mt-0.5 block text-[12px]", t.due_on < today ? "font-medium text-red-fg" : "text-muted")}>Finish by {fmtDate(t.due_on)}</span>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
  return select ? <TaskSelection tasks={tasks.filter(isAssignable).map(toAssignTask)}>{table}</TaskSelection> : table;
}
