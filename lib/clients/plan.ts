/**
 * A new client's plan: the services staff tick on "Add client" (tab "Services & plan"),
 * turned into the work the app sets up. Pure functions: the form shows the plan live,
 * and the server works it out again from the same inputs when the client is saved.
 *
 * In plain words:
 * - A repeating return (a CT return every financial year, a VAT return every VAT period)
 *   becomes a "repeat": the daily job creates each period's task the day after the period
 *   ends. The period that has just ended gets its task now when its return isn't due yet
 *   (the same rule as accepting a proposal). Staff can untick that (e.g. the company didn't
 *   exist yet) or tick it for a return whose deadline has already passed.
 * - Any other service is one task, created now. When its legal deadline counts from an
 *   event (e.g. "within 3 months of incorporation"), staff give the event's date and the
 *   deadline comes from the tax rules. No date and no rule = no deadline: never guessed.
 */
import { repeatStart, repeatTask, type AcceptClient, type RepeatKind, type RepeatStart } from "../proposals/plan";
import { formatDate, isWorkingDay, type IsoDate, type IsoWeekday } from "../tax-rules/dates";
import { computeLegalDeadline, type DeadlineOptions, type DeadlineResult, type DeadlineRuleType } from "../tax-rules/deadlines";
import { penaltyAtRisk } from "../tax-rules/penalties";
import type { TaxRule } from "../tax-rules/rules";
import { expectedEndFor } from "../tax-rules/timeline";

export type ServiceTax = "CT" | "VAT" | "TP" | "EINV" | "P2";

export const TAX_GROUP_LABELS: Record<ServiceTax, string> = {
  CT: "Corporate Tax",
  VAT: "VAT",
  TP: "Transfer Pricing",
  EINV: "E-invoicing",
  P2: "Pillar Two",
};

/** A service as the plan needs it: its deadline rule, tracker and checklist. */
export interface PlanService {
  id: string;
  code: string;
  name: string;
  shortName: string;
  tax: ServiceTax;
  /** false = on hold (Pillar Two) or switched off: it can't be planned */
  enabled: boolean;
  onHoldReason: string | null;
  repeats: RepeatKind | null;
  ruleType: DeadlineRuleType;
  taxRuleKey: string | null;
  /** what an event-based deadline counts from, e.g. "Date of incorporation" */
  eventLabel: string | null;
  ruleDescription: string | null;
  trackerCode: string;
  expectedDays: number | null;
  /** what the client has to give us (documents and information) */
  checklist: { kind: "document" | "information"; label: string; required: boolean }[];
}

/** What staff chose for one ticked service. */
export interface PlanChoice {
  serviceId: string;
  /** the event an event-based deadline counts from */
  eventDate?: IsoDate | null;
  /** a legal deadline typed by hand, when the rule doesn't apply or there is none */
  manualDeadline?: IsoDate | null;
  /** repeating returns: create the task for the period that has just ended now. Default: yes when its return isn't due yet */
  includeLast?: boolean | null;
}

export interface PlanDeadline {
  date: IsoDate;
  source: "rule" | "manual";
  /** false = from a rule the tax team hasn't confirmed yet (yellow tag) */
  confirmed: boolean;
  nonWorkingDay: boolean;
  passed: boolean;
}

/** One line of the plan as staff see it before saving. */
export interface PlanRow {
  serviceId: string;
  tax: ServiceTax;
  kind: "task" | "repeat";
  title: string;
  deadline: PlanDeadline | null;
  note: string;
  /** e.g. "AED 10,000 if late" */
  penalty: string | null;
  /** still needs an answer from staff (shown yellow) */
  needsAnswer: boolean;
}

/** A repeating return's period that has just ended, for the "create it now" tick. */
export interface LastPeriod {
  serviceId: string;
  label: string;
  deadline: PlanDeadline | null;
  stillDue: boolean;
  included: boolean;
  /** the date of incorporation, when the company didn't exist yet in this period (so it's unticked) */
  incorporatedAfter: IsoDate | null;
}

/** A task, as the database function create_client_with_plan takes it. */
export interface PlanTask {
  service_id: string;
  repeat?: true;
  period_label?: string;
  period_start?: IsoDate;
  period_end?: IsoDate;
  event_date: IsoDate | null;
  legal_deadline: IsoDate | null;
  legal_deadline_source: "rule" | "manual" | "none";
  legal_deadline_rule_key: string | null;
  expected_end: IsoDate | null;
  started_at: IsoDate;
  reviewer_id: string | null;
}

export interface PlanRepeat {
  service_id: string;
  frequency: "monthly" | "quarterly" | "yearly";
  /** the end of the repeat's first period */
  anchor_date: IsoDate;
  /** the day the daily job creates its next task */
  next_run: IsoDate;
}

/**
 * Everything needed to work a plan out, as plain data (it is sent to the browser, so the
 * holidays are an array here). Loaded by lib/data/client-plan.ts.
 */
export interface PlanContext {
  services: PlanService[];
  rules: TaxRule[];
  holidays: string[];
  weekend: IsoWeekday[];
  shiftOnNonWorkingDay: boolean;
  today: IsoDate;
}

/** The deadline options (holiday calendar, shift setting) from a plan context. */
export function planOptions(ctx: Pick<PlanContext, "holidays" | "weekend" | "shiftOnNonWorkingDay">): DeadlineOptions {
  return { calendar: { holidays: new Set(ctx.holidays), weekend: ctx.weekend }, shiftOnNonWorkingDay: ctx.shiftOnNonWorkingDay };
}

export interface ClientPlan {
  rows: PlanRow[];
  lastPeriods: LastPeriod[];
  /** why the work can't be started yet; nothing is saved until they are fixed */
  problems: { serviceId: string; message: string }[];
  tasks: PlanTask[];
  recurrences: PlanRepeat[];
}

const EVENT_RULES: readonly DeadlineRuleType[] = ["days_after_event", "business_days_after_event", "months_after_event"];

/** True when the service's legal deadline counts from an event staff must give (e.g. incorporation). */
export function needsEventDate(s: Pick<PlanService, "ruleType" | "taxRuleKey">): boolean {
  return s.taxRuleKey !== null && EVENT_RULES.includes(s.ruleType);
}

const EVERY: Record<RepeatStart["frequency"], string> = {
  yearly: "every financial year",
  quarterly: "every VAT quarter",
  monthly: "every month",
};

function fromRule(d: DeadlineResult, today: IsoDate): PlanDeadline | null {
  if (d.kind !== "date") return null;
  return { date: d.date, source: "rule", confirmed: d.confirmedByTaxTeam, nonWorkingDay: d.fallsOnNonWorkingDay, passed: d.date < today };
}

/** Ends a description with a full stop, so another sentence can follow it. */
function sentence(text: string): string {
  const t = text.trim();
  return /[.!?]$/.test(t) ? t : `${t}.`;
}

function penaltyText(code: string, deadline: PlanDeadline | null, rules: readonly TaxRule[]): string | null {
  const p = penaltyAtRisk(code, deadline?.date ?? null, rules);
  return p.kind === "amount" || p.kind === "right_lost" ? p.text : null;
}

export function buildClientPlan(input: {
  choices: readonly PlanChoice[];
  services: readonly PlanService[];
  client: AcceptClient;
  today: IsoDate;
  rules: readonly TaxRule[];
  options: DeadlineOptions;
  reviewerId?: string | null;
}): ClientPlan {
  const { today, rules, options } = input;
  const reviewer = input.reviewerId ?? null;
  const plan: ClientPlan = { rows: [], lastPeriods: [], problems: [], tasks: [], recurrences: [] };
  const byId = new Map(input.services.map((s) => [s.id, s]));
  const seen = new Set<string>();
  // a company being registered now (CT registration with its date of incorporation) has no
  // return for a period that ended before it existed
  const incorporatedOn =
    input.choices.find((c) => c.eventDate && byId.get(c.serviceId)?.taxRuleKey?.endsWith(".months_after_incorporation"))?.eventDate ?? null;

  for (const c of input.choices) {
    const s = byId.get(c.serviceId);
    if (!s) {
      plan.problems.push({ serviceId: c.serviceId, message: "A ticked service no longer exists. Untick it and try again." });
      continue;
    }
    if (seen.has(s.id)) continue;
    seen.add(s.id);
    if (!s.enabled) {
      plan.problems.push({ serviceId: s.id, message: `${s.shortName} is on hold and can't be planned yet.` });
      continue;
    }

    // ---------------------------------------------------------------- repeating returns
    if (s.repeats) {
      const r = repeatStart(s.repeats, input.client, today, rules, options);
      if ("missing" in r) {
        const message =
          r.missing === "vat_period"
            ? `${s.shortName}: set the client's VAT period and the month its periods start in (Tax tab).`
            : `${s.shortName}: set the client's financial year end (Tax tab).`;
        plan.problems.push({ serviceId: s.id, message });
        plan.rows.push({ serviceId: s.id, tax: s.tax, kind: "repeat", title: s.shortName, deadline: null, note: message, penalty: null, needsAnswer: true });
        continue;
      }
      const incorporatedAfter = incorporatedOn && incorporatedOn > r.last.end ? incorporatedOn : null;
      const included = c.includeLast ?? (r.lastStillDue && !incorporatedAfter);
      const lastDeadline = fromRule(r.lastDeadline, today);
      plan.lastPeriods.push({ serviceId: s.id, label: r.last.label, deadline: lastDeadline, stillDue: r.lastStillDue, included, incorporatedAfter });
      if (included) {
        plan.tasks.push({ service_id: s.id, ...repeatTask(r.last, r.lastDeadline, today), event_date: null, reviewer_id: reviewer });
        plan.rows.push({
          serviceId: s.id,
          tax: s.tax,
          kind: "task",
          title: `${s.shortName} ${r.last.label}`,
          deadline: lastDeadline,
          note: r.lastStillDue ? "Created now: this period has ended and its return is due." : "Created now, although its deadline has passed.",
          penalty: penaltyText(s.code, lastDeadline, rules),
          needsAnswer: false,
        });
      }
      const nextDue = r.nextDeadline.kind === "date" ? ` (due ${formatDate(r.nextDeadline.date)})` : "";
      plan.rows.push({
        serviceId: s.id,
        tax: s.tax,
        kind: "repeat",
        title: `${s.shortName}, ${EVERY[r.frequency]}`,
        deadline: null,
        note: `The ${r.next.label} task is created on ${formatDate(r.next_run)}${nextDue}, then one after each period ends.`,
        penalty: null,
        needsAnswer: false,
      });
      plan.recurrences.push({ service_id: s.id, frequency: r.frequency, anchor_date: included ? r.last.end : r.next.end, next_run: r.next_run });
      continue;
    }

    // ---------------------------------------------------------------- one-off work
    const eventDate = needsEventDate(s) ? (c.eventDate ?? null) : null;
    const computed = computeLegalDeadline({ ruleType: s.ruleType, taxRuleKey: s.taxRuleKey, eventDate }, rules, options);
    let deadline: PlanDeadline | null;
    let note: string;
    let needsAnswer = false;
    if (c.manualDeadline) {
      deadline = { date: c.manualDeadline, source: "manual", confirmed: true, nonWorkingDay: !isWorkingDay(c.manualDeadline, options.calendar), passed: c.manualDeadline < today };
      note = "Legal deadline entered by hand.";
    } else if (computed.kind === "date") {
      deadline = fromRule(computed, today);
      note = sentence(s.ruleDescription ?? "From the tax rules.");
    } else if (needsEventDate(s) && !eventDate) {
      deadline = null;
      note = `Add the ${(s.eventLabel ?? "date of the event").toLowerCase()} to work out the legal deadline, or enter the deadline by hand.`;
      needsAnswer = true;
    } else {
      deadline = null;
      note = sentence(s.ruleDescription ?? computed.reason);
    }
    const legal = deadline?.date ?? null;
    const expectedEnd = expectedEndFor(s.trackerCode, s.expectedDays, today, legal);
    if (!legal && expectedEnd) note += ` Expected to take about ${s.expectedDays} days.`;
    plan.tasks.push({
      service_id: s.id,
      event_date: eventDate,
      legal_deadline: legal,
      legal_deadline_source: deadline ? deadline.source : "none",
      legal_deadline_rule_key: deadline?.source === "rule" && computed.kind === "date" ? computed.ruleKey : null,
      expected_end: expectedEnd,
      started_at: today,
      reviewer_id: reviewer,
    });
    plan.rows.push({ serviceId: s.id, tax: s.tax, kind: "task", title: s.shortName, deadline, note, penalty: penaltyText(s.code, deadline, rules), needsAnswer });
  }
  return plan;
}

/** "2 tasks now and 2 repeating returns" */
export function planSummary(t: number, r: number): string {
  const parts = [];
  if (t) parts.push(`${t} task${t === 1 ? "" : "s"} now`);
  if (r) parts.push(`${r} repeating return${r === 1 ? "" : "s"}`);
  return parts.length ? parts.join(" and ") : "nothing yet";
}
