/**
 * One client, every service it has with FinApt, each with ONE status (user, 9 Dec 2026:
 * "if they have more than one service show the status of all the services of the
 * company"). Pure: the client page loads the tasks and repeats, this sums them up.
 *
 * A service's status comes from its most pressing task: an open one (the soonest legal
 * deadline first), else the latest finished one.
 */
import { daysBetween, isIsoDate, type IsoDate } from "@/lib/tax-rules/dates";

export const TAX_ORDER = ["CT", "VAT", "TP", "EINV", "P2"] as const;
export type Tax = (typeof TAX_ORDER)[number];

export interface ServiceTask {
  id: string;
  serviceId: string;
  code: string;
  name: string;
  tax: Tax;
  stages: string[];
  stage: string;
  status: string;
  periodLabel: string | null;
  legalDeadline: string | null;
  /** when it was filed, closed or last changed (for "Done on …") */
  finishedAt: string | null;
  createdAt: string;
  assignee: string | null;
}

export interface ServiceRepeat {
  serviceId: string;
  frequency: string;
  nextRun: string;
}

export type ServiceState = "overdue" | "due_soon" | "waiting_on_client" | "with_fta" | "in_progress" | "done" | "skipped";

export interface ServiceStatus {
  serviceId: string;
  code: string;
  name: string;
  tax: Tax;
  state: ServiceState;
  /** plain words for the state */
  label: string;
  /** the task the status comes from */
  task: { id: string; period: string | null; stage: string; step: number; steps: number; deadline: string | null; daysLeft: number | null; assignee: string | null; finishedAt: string | null };
  open: number;
  done: number;
  /** "Every quarter" when the service repeats; null when it doesn't */
  repeats: string | null;
}

const OPEN = new Set(["open", "waiting_on_client", "with_fta"]);
/** a deadline this close counts as "due soon" */
export const DUE_SOON_DAYS = 14;

const FREQUENCY: Record<string, string> = { monthly: "Every month", quarterly: "Every quarter", yearly: "Every year", every_14_days: "Every 14 days" };

export const STATE_LABEL: Record<ServiceState, string> = {
  overdue: "Overdue",
  due_soon: "Due soon",
  waiting_on_client: "Waiting on the client",
  with_fta: "With the FTA",
  in_progress: "In progress",
  done: "Done",
  skipped: "Skipped",
};

/** most urgent first: what the client page lists first */
const STATE_RANK: Record<ServiceState, number> = { overdue: 0, due_soon: 1, waiting_on_client: 2, with_fta: 3, in_progress: 4, done: 5, skipped: 6 };

function stateOf(t: ServiceTask, today: IsoDate): { state: ServiceState; daysLeft: number | null } {
  const daysLeft = t.legalDeadline && isIsoDate(t.legalDeadline) ? daysBetween(today, t.legalDeadline) : null;
  if (!OPEN.has(t.status)) return { state: t.status === "skipped" ? "skipped" : "done", daysLeft: null };
  if (daysLeft !== null && daysLeft < 0) return { state: "overdue", daysLeft };
  if (t.status === "waiting_on_client") return { state: "waiting_on_client", daysLeft };
  if (t.status === "with_fta") return { state: "with_fta", daysLeft };
  if (daysLeft !== null && daysLeft <= DUE_SOON_DAYS) return { state: "due_soon", daysLeft };
  return { state: "in_progress", daysLeft };
}

/** open work first (the soonest deadline first, no deadline last), then the newest finished */
function pressing(a: ServiceTask, b: ServiceTask): number {
  const ao = OPEN.has(a.status) ? 0 : 1;
  const bo = OPEN.has(b.status) ? 0 : 1;
  if (ao !== bo) return ao - bo;
  if (ao === 0) return (a.legalDeadline ?? "9999-12-31").localeCompare(b.legalDeadline ?? "9999-12-31") || a.createdAt.localeCompare(b.createdAt);
  return (b.finishedAt ?? b.createdAt).localeCompare(a.finishedAt ?? a.createdAt);
}

export function clientServices(tasks: ServiceTask[], repeats: ServiceRepeat[], today: IsoDate): ServiceStatus[] {
  const byService = new Map<string, ServiceTask[]>();
  for (const t of tasks) byService.set(t.serviceId, [...(byService.get(t.serviceId) ?? []), t]);

  const out: ServiceStatus[] = [];
  for (const list of byService.values()) {
    const sorted = [...list].sort(pressing);
    const top = sorted[0];
    if (!top) continue;
    const { state, daysLeft } = stateOf(top, today);
    const repeat = repeats.find((r) => r.serviceId === top.serviceId);
    const step = Math.max(0, top.stages.indexOf(top.stage));
    out.push({
      serviceId: top.serviceId,
      code: top.code,
      name: top.name,
      tax: top.tax,
      state,
      label: STATE_LABEL[state],
      task: {
        id: top.id,
        period: top.periodLabel,
        stage: top.stage,
        step: state === "done" ? top.stages.length : step + 1,
        steps: Math.max(1, top.stages.length),
        deadline: top.legalDeadline,
        daysLeft,
        assignee: top.assignee,
        finishedAt: OPEN.has(top.status) ? null : top.finishedAt,
      },
      open: list.filter((t) => OPEN.has(t.status)).length,
      done: list.filter((t) => !OPEN.has(t.status) && t.status !== "skipped").length,
      repeats: repeat ? (FREQUENCY[repeat.frequency] ?? "Repeats") : null,
    });
  }
  // by tax (CT, VAT, TP, E-invoicing, Pillar Two), then the most urgent, then the service code
  return out.sort(
    (a, b) => TAX_ORDER.indexOf(a.tax) - TAX_ORDER.indexOf(b.tax) || STATE_RANK[a.state] - STATE_RANK[b.state] || a.code.localeCompare(b.code, "en", { numeric: true }),
  );
}

/** Open work in the order it needs doing: the soonest legal deadline first, then our own date, then no date. */
export function openWorkFirst<T extends { legal_deadline: string | null; due_on: string | null }>(work: T[]): T[] {
  const key = (t: T) => t.legal_deadline ?? t.due_on ?? "9999";
  return [...work].sort((a, b) => key(a).localeCompare(key(b)));
}

/**
 * "New task" opened from a client's page lists only the services that client has been
 * under (user, 10 Dec 2026). A client with none yet gets the whole list, or there would
 * be nothing to choose.
 */
export function servicesForClient<T extends { value: string }>(all: T[], clientServiceIds: Iterable<string>): { list: T[]; own: boolean } {
  const ids = new Set(clientServiceIds);
  const list = all.filter((s) => ids.has(s.value));
  return list.length > 0 ? { list, own: true } : { list: all, own: false };
}

/** "in 5 days", "today", "3 days late" */
export function daysText(daysLeft: number): string {
  if (daysLeft === 0) return "due today";
  if (daysLeft === 1) return "due tomorrow";
  if (daysLeft > 0) return `in ${daysLeft} days`;
  return daysLeft === -1 ? "1 day late" : `${-daysLeft} days late`;
}
