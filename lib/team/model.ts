/**
 * Team panel: workload per person and the approvals queue. Pure functions.
 * Counts use the same task filters as the task lists, so every number matches
 * the list it links to.
 */
import { weekStart } from "../calendar";
import { addDays, type IsoDate } from "../tax-rules/dates";
import { applyTaskQuery, type FilterContext, type TaskQuery, type TaskRow } from "../tasks/model";

export interface Person {
  id: string;
  full_name: string;
  role: "admin" | "head" | "staff";
  active: boolean;
}

export interface WorkloadCell {
  count: number;
  /** query string for /tasks */
  href: string;
}

export interface WorkloadRow {
  personId: string | null;
  name: string;
  role: Person["role"] | null;
  open: WorkloadCell;
  dueThisWeek: WorkloadCell;
  overdue: WorkloadCell;
  waitingOnClient: WorkloadCell;
  filedThisMonth: WorkloadCell;
}

/** Today to Sunday of this week (Mon–Sun weeks). */
export function thisWeek(today: IsoDate): { from: IsoDate; to: IsoDate } {
  return { from: today, to: addDays(weekStart(today), 6) };
}

function hrefFor(q: Partial<TaskQuery> & { filter: TaskQuery["filter"] }): string {
  const p = new URLSearchParams({ filter: q.filter });
  if (q.assigneeId) p.set("assignee", q.assigneeId);
  else if (q.unassigned) p.set("assignee", "none");
  if (q.dueFrom) p.set("due_from", q.dueFrom);
  if (q.dueTo) p.set("due_to", q.dueTo);
  return `/tasks?${p.toString()}`;
}

/** One person's counts, each with the list it opens. */
export function cells(rows: TaskRow[], assigneeId: string | null, ctx: FilterContext) {
  const week = thisWeek(ctx.today);
  const cell = (q: Omit<TaskQuery, "assigneeId">): WorkloadCell => ({
    count: applyTaskQuery(rows, { ...q, assigneeId }, ctx).length,
    // the "Not assigned" row opens the list of tasks nobody has (not everyone's)
    href: assigneeId ? hrefFor({ ...q, assigneeId }) : hrefFor({ ...q, unassigned: true }),
  });
  return {
    open: cell({ filter: "open" }),
    dueThisWeek: cell({ filter: "open", dueFrom: week.from, dueTo: week.to }),
    overdue: cell({ filter: "overdue" }),
    waitingOnClient: cell({ filter: "waiting_on_client" }),
    filedThisMonth: cell({ filter: "filed_this_month" }),
  };
}

/** One row per active person (Staff first, then Head and Admin if they have work), plus "Not assigned". */
export function buildWorkload(rows: TaskRow[], people: Person[], ctx: FilterContext): WorkloadRow[] {
  const order = { staff: 0, head: 1, admin: 2 } as const;
  const result: WorkloadRow[] = people
    .filter((p) => p.active || rows.some((t) => t.assignee_id === p.id))
    .sort((a, b) => order[a.role] - order[b.role] || a.full_name.localeCompare(b.full_name))
    .map((p) => ({ personId: p.id, name: p.full_name, role: p.role, ...cells(rows, p.id, ctx) }))
    .filter((r) => r.role === "staff" || r.open.count + r.filedThisMonth.count > 0);
  const unassigned = rows.filter((t) => !t.assignee_id);
  if (unassigned.length) result.push({ personId: null, name: "Not assigned", role: null, ...cells(unassigned, null, ctx) });
  return result;
}

/** Return stages where the work is ready for the reviewer but not signed off yet. */
export const SIGN_OFF_STAGES = ["Prepared", "Reviewed", "Client OK"];

export function awaitingSignOff(t: TaskRow & { reviewer_signed_off_at: string | null }): boolean {
  return t.tracker_code === "return" && t.filed_at === null && t.reviewer_signed_off_at === null && SIGN_OFF_STAGES.includes(t.stage) && ["open", "waiting_on_client"].includes(t.status);
}
