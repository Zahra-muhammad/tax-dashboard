/**
 * The task filters used by lists AND by the dashboard counts. Because both use
 * the same functions, every number on the dashboard matches the list it opens.
 * Pure functions.
 */
import { daysBetween, isIsoDate, type IsoDate } from "../tax-rules/dates";
import { taskTimeline } from "../tax-rules/timeline";

export type TaxCode = "CT" | "VAT" | "TP" | "EINV" | "P2";

export interface TaskRow {
  id: string;
  client_id: string;
  client_name: string;
  client_status: string;
  service_id: string;
  service_code: string;
  service_name: string;
  tax: TaxCode;
  tracker_code: string;
  stages: string[];
  expected_days: number | null;
  warn_day: number | null;
  escalate_day: number | null;
  stage: string;
  status: string;
  assignee_id: string | null;
  assignee_name: string | null;
  reviewer_id: string | null;
  period_label: string | null;
  period_end: string | null;
  legal_deadline: string | null;
  legal_deadline_source: string;
  legal_deadline_rule_key: string | null;
  /** the target end from the tracker type (shown as an internal review date) */
  expected_end?: string | null;
  /** FinApt's own finish-by date, set when the work was assigned (never the legal deadline) */
  due_on?: string | null;
  priority?: "normal" | "high" | "urgent";
  started_at: string;
  last_update_at: string;
  fta_query_reply_by: string | null;
  filed_at: string | null;
  closed_at: string | null;
  /** fils of invoices for this task that aren't raised yet (or the task's fee if no invoice exists) */
  unbilled_fils: number;
}

export const OPEN_STATUSES = ["open", "waiting_on_client", "with_fta"];

export interface FilterContext {
  today: IsoDate;
  dueSoonDays: number;
  noUpdateDays: number;
  /** "YYYY-MM" of today in Dubai, for "this month" */
  month: string;
}

export const TASK_FILTERS = {
  open: "Open",
  overdue: "Overdue",
  due_soon: "Due soon",
  with_fta: "Stuck with the FTA",
  waiting_on_client: "Waiting on client",
  client_not_responding: "Client not responding",
  past_expected: "Past expected time",
  no_update: "No update recently",
  fta_query: "FTA query with a reply deadline",
  done_unbilled: "Done but not billed",
  filed_this_month: "Filed this month",
  done: "Done",
  all: "All",
} as const;

export type TaskFilter = keyof typeof TASK_FILTERS;

export function isTaskFilter(v: unknown): v is TaskFilter {
  return typeof v === "string" && v in TASK_FILTERS;
}

const isOpen = (t: TaskRow) => OPEN_STATUSES.includes(t.status);
const daysTo = (d: string | null, today: IsoDate) => (d && isIsoDate(d) ? daysBetween(today, d) : null);

export function isFinished(t: TaskRow): boolean {
  return t.status === "done" || t.status === "closed";
}

export function timelineOf(t: TaskRow, today: IsoDate) {
  return taskTimeline({
    today,
    startedAt: isIsoDate(t.started_at) ? t.started_at : today,
    expectedDays: t.expected_days,
    warnDay: t.warn_day,
    escalateDay: t.escalate_day,
    legalDeadline: t.legal_deadline && isIsoDate(t.legal_deadline) ? t.legal_deadline : null,
    finished: isFinished(t) || t.status === "skipped",
  });
}

function dubaiDate(ts: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ts));
}

export function matchesFilter(t: TaskRow, filter: TaskFilter, ctx: FilterContext): boolean {
  switch (filter) {
    case "all":
      return t.status !== "skipped";
    case "open":
      return isOpen(t);
    case "done":
      return isFinished(t);
    case "overdue": {
      const d = daysTo(t.legal_deadline, ctx.today);
      return isOpen(t) && d !== null && d < 0;
    }
    case "due_soon": {
      const d = daysTo(t.legal_deadline, ctx.today);
      return isOpen(t) && d !== null && d >= 0 && d <= ctx.dueSoonDays;
    }
    case "with_fta":
      return t.status === "with_fta";
    case "waiting_on_client":
      return t.status === "waiting_on_client";
    case "client_not_responding":
      return isOpen(t) && t.client_status === "not_responding";
    case "past_expected":
      return isOpen(t) && timelineOf(t, ctx.today).overExpected;
    case "no_update": {
      const last = dubaiDate(t.last_update_at);
      return isOpen(t) && isIsoDate(last) && daysBetween(last, ctx.today) >= ctx.noUpdateDays;
    }
    case "fta_query":
      return isOpen(t) && t.fta_query_reply_by !== null;
    case "done_unbilled":
      return isFinished(t) && t.unbilled_fils > 0;
    case "filed_this_month":
      return t.filed_at !== null && dubaiDate(t.filed_at).slice(0, 7) === ctx.month;
  }
}

export interface TaskQuery {
  filter: TaskFilter;
  tax?: TaxCode | null;
  serviceId?: string | null;
  /** one type of work across the taxes, e.g. "registration" (CT and VAT registrations) */
  trackerCode?: string | null;
  clientId?: string | null;
  assigneeId?: string | null;
  /** only tasks nobody is assigned to (the Team page's "Not assigned" row) */
  unassigned?: boolean;
  q?: string | null;
  dueFrom?: string | null;
  dueTo?: string | null;
}

export function applyTaskQuery(rows: TaskRow[], query: TaskQuery, ctx: FilterContext): TaskRow[] {
  const q = query.q?.trim().toLowerCase();
  return rows
    .filter((t) => matchesFilter(t, query.filter, ctx))
    .filter((t) => !query.tax || t.tax === query.tax)
    .filter((t) => !query.serviceId || t.service_id === query.serviceId)
    .filter((t) => !query.trackerCode || t.tracker_code === query.trackerCode)
    .filter((t) => !query.clientId || t.client_id === query.clientId)
    .filter((t) => !query.assigneeId || t.assignee_id === query.assigneeId)
    .filter((t) => !query.unassigned || !t.assignee_id)
    .filter((t) => !q || t.client_name.toLowerCase().includes(q) || t.service_name.toLowerCase().includes(q))
    .filter((t) => !query.dueFrom || (t.legal_deadline !== null && t.legal_deadline >= query.dueFrom))
    .filter((t) => !query.dueTo || (t.legal_deadline !== null && t.legal_deadline <= query.dueTo))
    .sort((a, b) => {
      // most urgent first: earliest deadline, then oldest start
      const da = a.legal_deadline ?? "9999-12-31";
      const dbb = b.legal_deadline ?? "9999-12-31";
      return da === dbb ? a.started_at.localeCompare(b.started_at) : da.localeCompare(dbb);
    });
}
