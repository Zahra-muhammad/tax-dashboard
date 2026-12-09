/**
 * Calendar events and the month/week grids. Pure functions.
 * Colours: government deadlines red, client items blue, internal reviews green,
 * reminders grey.
 */
import { dubaiDateOf } from "./format";
import { formatAed } from "./money";
import { addDays, daysBetween, isIsoDate, isoWeekday, type IsoDate } from "./tax-rules/dates";

export type EventKind = "government" | "client" | "internal" | "reminder";

/** Where an event comes from: a task's deadline, an FTA query, a task's target, a client's document expiring, an invoice falling due, a reminder sent. */
export type EventSource = "task" | "fta" | "target" | "expiry" | "invoice" | "sent";

export interface CalendarEvent {
  date: IsoDate;
  kind: EventKind;
  source: EventSource;
  /** the whole line, e.g. "VAT return: Al Noor Trading LLC" */
  title: string;
  /** what it is ("VAT return") and who for ("Al Noor Trading LLC") */
  what: string;
  who: string;
  href: string;
}

export interface CalendarInput {
  tasks: { id: string; client_name: string; service_name: string; legal_deadline: string | null; fta_query_reply_by: string | null; expected_end: string | null; open: boolean }[];
  clients: { id: string; legal_name: string; trade_license_expiry: string | null; emirates_id_expiry: string | null; passport_expiry: string | null }[];
  invoices: { id: string; client_name: string; invoice_no: string | null; due_at: string | null; open: boolean }[];
  /** Reminders the daily job sent (the `reminders` log), on the day they went out. */
  reminders?: { id: string; date: string; kind: string; audience: string; task_id: string | null; client_id: string | null; invoice_id: string | null; client_name: string }[];
}

/** A reminder's kind in plain words: "missing_docs_day_7" → "Documents reminder (day 7)". */
export function reminderLabel(kind: string): string {
  const day = /^missing_docs_day_(\d+)$/.exec(kind);
  if (day) return `Documents reminder (day ${day[1]})`;
  const due = /^deadline_in_(\d+)$/.exec(kind);
  if (due) return `Deadline in ${due[1]} day${due[1] === "1" ? "" : "s"}`;
  const inv = /^invoice_overdue_(\d+)$/.exec(kind);
  if (inv) return `Invoice ${inv[1]} days overdue`;
  const known: Record<string, string> = {
    no_update: "No update for 14 days",
    overdue: "Overdue",
    past_expected: "Past its expected time",
    fta_follow_up: "Check EmaraTax",
    licence_renewal: "Licence renewal",
    retainer_renewal: "Retainer renewal",
    invoice_overdue_head: "Invoice overdue (Head)",
  };
  return known[kind] ?? kind.replace(/_/g, " ");
}

export function buildEvents(input: CalendarInput, from: IsoDate, to: IsoDate): CalendarEvent[] {
  const events: CalendarEvent[] = [];
  const add = (date: string | null, kind: EventKind, source: EventSource, what: string, who: string, href: string, title = who ? `${what}: ${who}` : what) => {
    if (date && isIsoDate(date) && date >= from && date <= to) events.push({ date, kind, source, title, what, who, href });
  };
  for (const t of input.tasks) {
    if (!t.open) continue;
    add(t.legal_deadline, "government", "task", t.service_name, t.client_name, `/tasks/${t.id}`);
    add(t.fta_query_reply_by, "government", "fta", "FTA query reply", t.client_name, `/tasks/${t.id}`);
    if (t.expected_end !== t.legal_deadline) add(t.expected_end, "internal", "target", `Target: ${t.service_name}`, t.client_name, `/tasks/${t.id}`, `Target: ${t.service_name}, ${t.client_name}`);
  }
  for (const c of input.clients) {
    add(c.trade_license_expiry, "client", "expiry", "Licence expires", c.legal_name, `/clients/${c.id}`);
    add(c.emirates_id_expiry, "client", "expiry", "Emirates ID expires", c.legal_name, `/clients/${c.id}`);
    add(c.passport_expiry, "client", "expiry", "Passport expires", c.legal_name, `/clients/${c.id}`);
  }
  for (const i of input.invoices) {
    if (i.open) add(i.due_at, "reminder", "invoice", i.invoice_no ? `Invoice ${i.invoice_no} due` : "Invoice due", i.client_name, `/payments/${i.id}`);
  }
  for (const r of input.reminders ?? []) {
    const href = r.task_id ? `/tasks/${r.task_id}` : r.invoice_id ? `/payments/${r.invoice_id}` : r.client_id ? `/clients/${r.client_id}` : "/calendar";
    add(r.date, "reminder", "sent", reminderLabel(r.kind), r.client_name, href);
  }
  const order: Record<EventKind, number> = { government: 0, client: 1, internal: 2, reminder: 3 };
  return events.sort((a, b) => (a.date === b.date ? order[a.kind] - order[b.kind] : a.date.localeCompare(b.date)));
}

/**
 * Work that is finished, for the calendar's "Done" list: tasks that were filed,
 * closed or finished, and payments received. Each sits on the day it happened
 * (Dubai time).
 */
export type DoneKind = "filed" | "closed" | "done" | "paid";

export const DONE_LABEL: Record<DoneKind, string> = {
  filed: "Filed",
  closed: "Closed",
  done: "Finished",
  paid: "Paid",
};

export interface DoneEvent {
  /** unique: "task:<id>" or "payment:<id>" */
  id: string;
  date: IsoDate;
  kind: DoneKind;
  title: string;
  what: string;
  who: string;
  href: string;
  /** e.g. "3 days before the deadline", or "AED 3,500 · FA-INV-2026-0004" */
  note: string | null;
  /** finished after its legal deadline */
  late: boolean;
}

export interface DoneInput {
  /** finished tasks (status done or closed) */
  tasks: { id: string; client_name: string; service_name: string; status: string; filed_at: string | null; closed_at: string | null; last_update_at: string; legal_deadline: string | null }[];
  payments: { id: string; invoice_id: string; client_name: string; invoice_no: string | null; amount_fils: number; paid_at: string }[];
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function buildDoneEvents(input: DoneInput, from: IsoDate, to: IsoDate): DoneEvent[] {
  const events: DoneEvent[] = [];
  for (const t of input.tasks) {
    if (t.status !== "done" && t.status !== "closed") continue;
    // A return is finished when it's filed; advice when it's closed. Other work
    // has no "finished at" date of its own, so we use its last update (moving it
    // to the last stage is that update).
    const kind: DoneKind = t.filed_at ? "filed" : t.status === "closed" ? "closed" : "done";
    const when = t.filed_at ?? t.closed_at ?? t.last_update_at;
    const date = dubaiDateOf(when);
    if (!isIsoDate(date) || date < from || date > to) continue;
    let note: string | null = null;
    let late = false;
    // "before / after the deadline" only when we know the real finishing day
    const exact = t.filed_at !== null || (t.status === "closed" && t.closed_at !== null);
    if (exact && t.legal_deadline && isIsoDate(t.legal_deadline)) {
      const early = daysBetween(date, t.legal_deadline);
      late = early < 0;
      note = early > 0 ? `${plural(early, "day")} before the deadline` : early === 0 ? "On the deadline day" : `${plural(-early, "day")} after the deadline`;
    }
    events.push({ id: `task:${t.id}`, date, kind, title: `${t.service_name}: ${t.client_name}`, what: t.service_name, who: t.client_name, href: `/tasks/${t.id}`, note, late });
  }
  for (const p of input.payments) {
    if (!isIsoDate(p.paid_at) || p.paid_at < from || p.paid_at > to) continue;
    events.push({
      id: `payment:${p.id}`,
      date: p.paid_at,
      kind: "paid",
      title: `Payment: ${p.client_name}`,
      what: "Payment received",
      who: p.client_name,
      href: `/payments/${p.invoice_id}`,
      note: `${formatAed(p.amount_fils)}${p.invoice_no ? ` · ${p.invoice_no}` : ""}`,
      late: false,
    });
  }
  return events.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Wed 9 Dec" (with the year when it isn't this year's), plus "Today" / "Tomorrow" / "Yesterday". */
export function dayLabel(d: IsoDate, today: IsoDate): string {
  const base = `${DAY_NAMES[isoWeekday(d) - 1]} ${Number(d.slice(8, 10))} ${MONTH_NAMES[Number(d.slice(5, 7)) - 1]}${d.slice(0, 4) === today.slice(0, 4) ? "" : ` ${d.slice(0, 4)}`}`;
  const gap = daysBetween(today, d);
  const near = gap === 0 ? "Today" : gap === 1 ? "Tomorrow" : gap === -1 ? "Yesterday" : null;
  return near ? `${near} · ${base}` : base;
}

/** Monday of the week containing `d`. */
export function weekStart(d: IsoDate): IsoDate {
  return addDays(d, -(isoWeekday(d) - 1));
}

/** The weeks (Mon–Sun) covering the month that contains `d`. */
export function monthGrid(d: IsoDate): IsoDate[][] {
  const first = `${d.slice(0, 8)}01` as IsoDate;
  const weeks: IsoDate[][] = [];
  let cursor = weekStart(first);
  const month = d.slice(0, 7);
  while (weeks.length < 6) {
    const week = Array.from({ length: 7 }, (_, i) => addDays(cursor, i));
    weeks.push(week);
    cursor = addDays(cursor, 7);
    if (cursor.slice(0, 7) > month) break;
  }
  return weeks;
}
