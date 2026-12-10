/**
 * Assigning work: each person's workload as the Assign window shows it, and the warnings before
 * the work is given. Pure functions. The counts are the Team page's own (buildWorkload's cells),
 * so the same person never shows two different numbers.
 */
import { formatDate, isIsoDate, type IsoDate } from "../tax-rules/dates";
import { OPEN_STATUSES, type FilterContext, type TaskRow } from "../tasks/model";
import { cells, type Person } from "./model";

export const PRIORITIES = ["normal", "high", "urgent"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_LABELS: Record<Priority, string> = { normal: "Normal", high: "High", urgent: "Urgent" };

/** From this many overdue tasks on, the Assign window warns before giving the person more. */
export const LOTS_OVERDUE = 5;

export interface AssignPerson {
  id: string;
  name: string;
  role: Person["role"];
  open: number;
  dueThisWeek: number;
  overdue: number;
}

/** A task as the Assign window needs it. */
export interface AssignTask {
  id: string;
  title: string;
  assigneeId: string | null;
  legalDeadline: string | null;
  dueOn: string | null;
  priority: Priority;
}

/** Every active person (Staff first, then the Head and the Admin), each with their open, due-this-week and overdue tasks. */
export function assignPeople(rows: TaskRow[], people: Person[], ctx: FilterContext): AssignPerson[] {
  const order = { staff: 0, head: 1, admin: 2 } as const;
  return people
    .filter((p) => p.active)
    .sort((a, b) => order[a.role] - order[b.role] || a.full_name.localeCompare(b.full_name))
    .map((p) => {
      const c = cells(rows, p.id, ctx);
      return { id: p.id, name: p.full_name, role: p.role, open: c.open.count, dueThisWeek: c.dueThisWeek.count, overdue: c.overdue.count };
    });
}

export const isAssignable = (t: Pick<TaskRow, "status" | "filed_at">): boolean => OPEN_STATUSES.includes(t.status) && t.filed_at === null;

export function toAssignTask(t: TaskRow): AssignTask {
  return {
    id: t.id,
    title: [t.client_name, t.service_name, t.period_label].filter(Boolean).join(" · "),
    assigneeId: t.assignee_id,
    legalDeadline: t.legal_deadline,
    dueOn: t.due_on ?? null,
    priority: t.priority ?? "normal",
  };
}

/** What to say before the work is given. Warnings only: the Head decides. */
export function assignWarnings(input: { person: AssignPerson | null; tasks: readonly AssignTask[]; dueOn: string | null; today: IsoDate }): string[] {
  const { person, tasks, dueOn, today } = input;
  const out: string[] = [];
  if (person && person.overdue >= LOTS_OVERDUE) out.push(`${person.name} already has ${person.overdue} overdue tasks. Check they have time, or choose someone else.`);
  if (dueOn && isIsoDate(dueOn)) {
    // a legal deadline that has already passed can't be met by any date
    const late = tasks.map((t) => t.legalDeadline).filter((d): d is IsoDate => d !== null && isIsoDate(d) && d >= today && d < dueOn).sort();
    if (late[0]) {
      out.push(
        tasks.length === 1
          ? `The finish-by date is after the legal deadline (${formatDate(late[0])}).`
          : `The finish-by date is after the legal deadline of ${late.length} of these tasks (the first is ${formatDate(late[0])}).`,
      );
    }
  }
  return out;
}
