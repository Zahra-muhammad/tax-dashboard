/**
 * The services and the open work in an imported file: which service each word means, who looks
 * after the client, whether the work is still open, and what the app sets up for it. Pure
 * functions: the wizard shows the result before anything is saved, and the server works it out
 * again when it saves.
 *
 * In plain words:
 * - A repeating return (CT return, VAT return) is set up to repeat. The period that has just
 *   ended gets its task now only when its return isn't due yet, or when the file says that very
 *   return (same due date) is still open.
 * - Any other service becomes a task only when the file says the work is still open.
 * - Nothing is guessed: a word we don't recognise stays empty until a person chooses.
 */
import { buildClientPlan, needsEventDate, planOptions, type ClientPlan, type PlanChoice, type PlanContext, type PlanService } from "../clients/plan";
import type { AcceptClient } from "../proposals/plan";
import { formatDate, type IsoDate } from "../tax-rules/dates";
import type { Cell } from "./types";

/** open = create the work; finished = nothing to do now; none = leave this service out */
export const WORK_STATES = ["open", "finished", "none"] as const;
export type WorkState = (typeof WORK_STATES)[number];
export const WORK_STATE_LABELS: Record<WorkState, string> = {
  open: "Still open: create the work",
  finished: "Finished, or nothing to do now",
  none: "Don't set this service up",
};

export interface ImportWork {
  /** the service's code, e.g. "CT-1.4" */
  code: string;
  state: WorkState;
  event_date: IsoDate | null;
  deadline: IsoDate | null;
  /** older returns of the same kind the file says are still open, by due date (they are pointed out, not created) */
  also_open?: IsoDate[];
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9.]+/g, " ").trim();

/** "CTR Filing/ CT DEREGISTRATION" is two services; "Reconsideration / Complaint" in a service's own name is one. */
export function splitServices(raw: string): string[] {
  return raw
    .split(/[,;\n/+&]|\band\b/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** The service a word in the file means, or null when a person must choose. */
export function suggestService(raw: string, services: readonly Pick<PlanService, "code" | "name" | "shortName">[]): string | null {
  const v = norm(raw);
  if (!v) return null;
  const exact = services.find((s) => v === norm(s.code) || v === norm(s.name) || v === norm(s.shortName) || v.startsWith(`${norm(s.code)} `));
  if (exact) return exact.code;
  // the start of one service's name: "TP Benchmarking" for "TP Benchmarking Report"
  const starts = v.includes(" ") ? services.filter((s) => norm(s.name).startsWith(v) || norm(s.shortName).startsWith(v)) : [];
  if (starts.length === 1 && starts[0]) return starts[0].code;
  const has = (code: string) => (services.some((s) => s.code === code) ? code : null);
  const vat = /\bvat\b/.test(v);
  if (/\bde ?registration\b|\bderegister/.test(v)) return has(vat ? "VAT-2.2" : "CT-1.2");
  if (/\bamendments?\b/.test(v)) return has(vat ? "VAT-2.3" : "CT-1.3");
  if (/\breconsideration|\bcomplai/.test(v)) return has(vat ? "VAT-2.7" : "CT-1.5");
  if (/\bregistration\b/.test(v)) return has(vat ? "VAT-2.1" : "CT-1.1");
  if (/\bctr\b|\bct return|\bcorporate tax return/.test(v)) return has("CT-1.4");
  if (/\bvat return|\bvat filing/.test(v)) return has("VAT-2.4");
  if (/\bvat refund/.test(v)) return has("VAT-2.5");
  return null; // "RETAINERS", "advice"…: a person chooses
}

/** Is the work in this row still open? null when a person must choose. */
export function suggestWorkState(raw: string): WorkState | null {
  const v = norm(raw);
  if (!v) return null;
  if (/\bnot to be filed\b|\bexclude/.test(v)) return "none";
  if (/\bnot registered\b|\bnot respond|\bno client response\b|\bin ?active\b/.test(v)) return null;
  if (/\bpartial|\bwait|\bin ?process\b|\bin ?progress\b|\bin ?review\b|\bawait|\bdelay|\bnot started\b|\byet to start\b|\bpending\b|\bopen\b|\bconditionally\b|\bworking\b/.test(v)) return "open";
  if (/\bsubmitted\b|\bcompleted?\b|\bdone\b|\bregistered\b|\bapproved\b|\bupheld\b|\bfinished\b|\bclosed\b|\bfiled\b|\bnext year\b/.test(v)) return "finished";
  return null;
}

/** The staff member a name in the file means: the full name, or a first name only one person has. */
export function suggestOwner(raw: string, staff: readonly { value: string; label: string }[]): string | null {
  const v = norm(raw);
  if (!v) return null;
  const full = staff.filter((s) => norm(s.label) === v);
  if (full.length === 1) return full[0]?.value ?? null;
  const first = staff.filter((s) => norm(s.label).split(" ")[0] === v);
  return first.length === 1 ? (first[0]?.value ?? null) : null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "Quarterly, Feb" or "Quarterly (Jan - Mar)" or "Monthly". `unclear` = something was written but not understood. */
export function parseVatPeriod(value: Cell): { period: "monthly" | "quarterly"; startMonth: number } | { unclear: string } | null {
  if (value === null) return null;
  const text = String(value).trim();
  if (!text) return null;
  if (/month/i.test(text) && !/quarter/i.test(text)) return { period: "monthly", startMonth: 1 };
  if (/quarter/i.test(text)) {
    const first = /jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec/.exec(text.toLowerCase())?.[0];
    if (first) return { period: "quarterly", startMonth: MONTHS.indexOf(first) + 1 };
  }
  return { unclear: text };
}

/**
 * The same service on several rows or sheets. Two different due dates are two different returns: the
 * later one is kept, and an older one that is still open is remembered. Otherwise open work wins over
 * finished, and dates fill each other's gaps.
 */
export function mergeWork(list: readonly ImportWork[]): ImportWork[] {
  const rank: Record<WorkState, number> = { open: 2, finished: 1, none: 0 };
  const byCode = new Map<string, ImportWork>();
  for (const w of list) {
    const had = byCode.get(w.code);
    if (!had) {
      byCode.set(w.code, { ...w });
      continue;
    }
    if (w.deadline && had.deadline && w.deadline !== had.deadline) {
      const [later, older] = w.deadline > had.deadline ? [w, had] : [had, w];
      const open = [...(w.also_open ?? []), ...(had.also_open ?? []), ...(older.state === "open" && older.deadline ? [older.deadline] : [])];
      byCode.set(w.code, { ...later, ...(open.length ? { also_open: [...new Set(open)].sort() } : {}) });
      continue;
    }
    const top = rank[w.state] > rank[had.state] ? w : had;
    const other = top === w ? had : w;
    // only dates that belong to the same piece of work: never an old return's date on an open one
    byCode.set(w.code, top.state === other.state ? { ...top, event_date: top.event_date ?? other.event_date, deadline: top.deadline ?? other.deadline } : { ...top });
  }
  return [...byCode.values()];
}

export interface ImportPlan {
  plan: ClientPlan;
  /** what won't be set up, and why, in plain words */
  notes: string[];
}

/** What the app sets up for one imported client. Work that can't be set up is left out with a note; the client is still imported. */
export function buildImportPlan(work: readonly ImportWork[], client: AcceptClient, ctx: PlanContext): ImportPlan {
  const byCode = new Map(ctx.services.map((s) => [s.code, s]));
  const notes: string[] = [];
  const choices: (PlanChoice & { deadline: IsoDate | null; state: WorkState })[] = [];
  for (const w of work) {
    if (w.state === "none") continue;
    const s = byCode.get(w.code);
    if (!s) {
      notes.push(`${w.code} isn't a service in the app.`);
      continue;
    }
    if (!s.enabled) {
      notes.push(`${s.shortName} is on hold, so it isn't set up.`);
      continue;
    }
    if (s.repeats) {
      choices.push({ serviceId: s.id, includeLast: w.state === "finished" ? false : null, deadline: w.deadline, state: w.state });
      continue;
    }
    if (w.state === "finished") continue; // done work isn't brought in as a task
    const eventDate = needsEventDate(s) ? w.event_date : null;
    choices.push({ serviceId: s.id, eventDate, manualDeadline: eventDate ? null : w.deadline, deadline: w.deadline, state: w.state });
  }
  const build = (list: typeof choices) => buildClientPlan({ choices: list, services: ctx.services, client, today: ctx.today, rules: ctx.rules, options: planOptions(ctx) });

  for (const c of choices) {
    const w = work.find((x) => byCode.get(x.code)?.id === c.serviceId);
    const s = ctx.services.find((x) => x.id === c.serviceId);
    if (s?.repeats) for (const d of w?.also_open ?? []) notes.push(`${s.shortName} due ${formatDate(d)} is still open in the file. Add it with New task if it must still be done.`);
  }

  // a return that can't repeat yet (no year end, no VAT period) is left out, with the reason
  const first = build(choices);
  const blocked = new Set(first.problems.map((p) => p.serviceId));
  notes.push(...first.problems.map((p) => p.message));
  // the file says THIS return (same due date) is still open, although its deadline has passed: its task is created
  const ready = choices
    .filter((c) => !blocked.has(c.serviceId))
    .map((c) => {
      const last = first.lastPeriods.find((p) => p.serviceId === c.serviceId);
      return last && c.state === "open" && c.deadline !== null && last.deadline?.date === c.deadline ? { ...c, includeLast: true } : c;
    });
  const plan = build(ready);
  for (const r of plan.rows) if (r.needsAnswer) notes.push(`${r.title}: no deadline yet. ${r.note}`);
  return { plan, notes };
}

// ───────────────────────── The template to fill in ─────────────────────────

export const TEMPLATE_CLIENT_COLUMNS = [
  "Client name", "Trade name", "Client type", "Licence type", "Tax treatment", "Client status", "Corporate Tax TRN", "VAT TRN",
  "Trade licence number", "Trade licence expiry", "Tax year", "VAT period", "Revenue (AED)", "Taxable sales (AED)", "Address",
  "Contact name", "Contact email", "Contact phone", "Account owner", "Services", "Notes",
] as const;
export const TEMPLATE_WORK_COLUMNS = ["Client name", "Service", "Work status", "Date the deadline counts from", "Legal deadline"] as const;

/** The template's sheets, as rows of cells. The help sheets have no "Client name" column, so they are never read as clients. */
export function templateSheets(services: readonly Pick<PlanService, "code" | "name" | "enabled" | "eventLabel">[], staff: readonly { label: string }[]): { name: string; rows: (string | null)[][] }[] {
  return [
    { name: "Clients", rows: [[...TEMPLATE_CLIENT_COLUMNS]] },
    { name: "Open work", rows: [[...TEMPLATE_WORK_COLUMNS]] },
    {
      name: "How to fill this in",
      rows: [
        ["Column", "What to write", "Example"],
        ["Sheet 1: Clients", "One row for each client. Only the name is needed; leave anything you don't know empty.", null],
        ["Client name", "The legal name, as on the trade licence.", "Demo Trading LLC"],
        ["Client type", "Juridical person, Natural person, Foundation or Foreign branch.", "Juridical person"],
        ["Licence type", "Mainland, Free zone, QFZP, Individual or Group member.", "Mainland"],
        ["Tax treatment", "Standard, SBR, QFZP or Exempt.", "SBR"],
        ["Client status", "Active, Onboarding, Waiting on client, Not responding or Inactive. Empty = Active.", "Active"],
        ["TRN columns", "15 digits. Format the cell as Text so Excel keeps every digit.", "100000000000003"],
        ["Dates", "Day first.", "31/12/2027"],
        ["Tax year", "The first and last month of the financial year.", "JAN - DEC"],
        ["VAT period", "Monthly, or Quarterly with the first month of a quarter.", "Quarterly, Feb"],
        ["Account owner", "The staff member's name, as on the Lists sheet.", null],
        ["Services", "The codes of the services the client has, with commas. The codes are on the Lists sheet.", "CT-1.4, VAT-2.4"],
        ["What the services do", "CT and VAT returns are set up to repeat by themselves. Put other work on the Open work sheet.", null],
        ["Sheet 2: Open work", "One row for each piece of work that isn't finished. Use the same client name as on the Clients sheet.", null],
        ["Work status", "Open. Rows marked Finished are not brought in.", "Open"],
        ["Date the deadline counts from", "The app works out the legal deadline from it (see the Lists sheet for which date).", "15/11/2026"],
        ["Legal deadline", "Only when there is no date to count from.", "31/01/2027"],
        ["Old invoices", "Don't put them here: invoice numbers must have no gaps. Write what is still owed in Notes.", null],
      ],
    },
    {
      name: "Lists",
      rows: [
        ["Service code", "Service", "Date its deadline counts from", null, "Staff"],
        ...Array.from({ length: Math.max(services.filter((s) => s.enabled).length, staff.length) }, (_, i) => {
          const s = services.filter((x) => x.enabled)[i];
          return [s?.code ?? null, s?.name ?? null, s?.eventLabel ?? null, null, staff[i]?.label ?? null];
        }),
      ],
    },
  ];
}
