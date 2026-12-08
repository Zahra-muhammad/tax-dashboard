/**
 * Proposals: totals, the approval rule, and what happens on "Accepted".
 * Pure functions (the database function accept_proposal writes the plan).
 */
import { sumFils, vatHalfUp } from "../money";
import { addDays, addMonths, type IsoDate, type WorkingCalendar } from "../tax-rules/dates";
import { computeLegalDeadline, type DeadlineOptions, type DeadlineResult } from "../tax-rules/deadlines";
import { lastEndedFinancialYear, lastEndedVatPeriod, nextFinancialYear, nextVatPeriod, type Period, type VatFrequency } from "../tax-rules/periods";
import type { TaxRule } from "../tax-rules/rules";

export type PaymentTerm = "advance_100" | "on_submission" | "on_completion" | "split_50_50" | "retainer";

export const PAYMENT_TERM_LABELS: Record<PaymentTerm, string> = {
  advance_100: "100% in advance",
  on_submission: "On submission",
  on_completion: "Upon completion",
  split_50_50: "50% in advance, 50% on draft",
  retainer: "Retainer",
};

export interface PlanLine {
  id: string;
  service_id: string;
  service_code: string;
  short_name: string;
  description: string;
  quantity: number;
  unit_fee_fils: number;
  line_total_fils: number;
  recurrence_frequency: "yearly" | "per_vat_period" | null;
}

export interface Totals {
  subtotal: number;
  vat: number;
  total: number;
}

/** Fees before VAT, then VAT (worked out once, on the subtotal), then the total. */
export function proposalTotals(lines: { quantity: number; unit_fee_fils: number }[], vatRateBp: number): Totals {
  const subtotal = sumFils(lines.map((l) => l.quantity * l.unit_fee_fils));
  const vat = vatHalfUp(subtotal, vatRateBp);
  return { subtotal, vat, total: subtotal + vat };
}

/** True when any fee is below the minimum set in Settings (null = no minimum). */
export function needsApproval(lines: { unit_fee_fils: number }[], minFeeFils: number | null): boolean {
  return minFeeFils !== null && lines.some((l) => l.unit_fee_fils < minFeeFils);
}

export interface InvoicePlan {
  proposal_line_id: string | null;
  description: string;
  trigger_event: "acceptance" | "filed" | "closed" | "draft_sent" | "retainer";
  /** set = "Raise invoice" appears on this date; null = waits for the trigger */
  raise_from: IsoDate | null;
  amount_fils: number;
  share_bp: number;
}

/** The invoice records created when a proposal is accepted, by payment term. */
export function invoicesForTerm(term: PaymentTerm, lines: PlanLine[], refNo: string, today: IsoDate): InvoicePlan[] {
  const out: InvoicePlan[] = [];
  switch (term) {
    case "advance_100":
      // the whole fee when the proposal is accepted (work is held until paid)
      out.push({
        proposal_line_id: null,
        description: `${refNo}: ${lines.map((l) => (l.quantity > 1 ? `${l.short_name} × ${l.quantity}` : l.short_name)).join(", ")} (100% advance)`,
        trigger_event: "acceptance",
        raise_from: today,
        amount_fils: sumFils(lines.map((l) => l.line_total_fils)),
        share_bp: 10000,
      });
      break;
    case "on_submission":
    case "on_completion":
      // one invoice per piece of work, raised when that piece is filed / completed
      for (const l of lines) {
        for (let i = 1; i <= l.quantity; i++) {
          out.push({
            proposal_line_id: l.id,
            description: `${refNo}: ${l.short_name}${l.quantity > 1 ? ` (${i} of ${l.quantity})` : ""}`,
            trigger_event: term === "on_submission" ? "filed" : "closed",
            raise_from: null,
            amount_fils: l.unit_fee_fils,
            share_bp: 10000,
          });
        }
      }
      break;
    case "split_50_50":
      for (const l of lines) {
        const first = Math.floor(l.line_total_fils / 2); // an odd fils goes on the second half
        out.push({ proposal_line_id: l.id, description: `${refNo}: ${l.short_name} (50% advance)`, trigger_event: "acceptance", raise_from: today, amount_fils: first, share_bp: 5000 });
        out.push({ proposal_line_id: l.id, description: `${refNo}: ${l.short_name} (50% on draft)`, trigger_event: "draft_sent", raise_from: null, amount_fils: l.line_total_fils - first, share_bp: 5000 });
      }
      break;
    case "retainer":
      // the first period now; the daily job adds one on the same date each month / quarter
      out.push({
        proposal_line_id: null,
        description: `${refNo}: retainer`,
        trigger_event: "retainer",
        raise_from: today,
        amount_fils: retainerPeriodFee(lines),
        share_bp: 10000,
      });
      break;
  }
  return out.filter((i) => i.amount_fils > 0);
}

/** A retainer's fee per period: one unit of each line (e.g. "monthly VAT return × 12 at AED 1,200" = AED 1,200 a month). */
export function retainerPeriodFee(lines: { unit_fee_fils: number }[]): number {
  return sumFils(lines.map((l) => l.unit_fee_fils));
}

export function nextRetainerDate(from: IsoDate, frequency: "monthly" | "quarterly"): IsoDate {
  return addMonths(from, frequency === "monthly" ? 1 : 3);
}

export interface AcceptClient {
  vat_tax_period: VatFrequency | null;
  vat_period_start_month: number | null;
  financial_year_end_month: number | null;
  financial_year_end_day: number | null;
}

export interface AcceptTask {
  service_id: string;
  proposal_line_id: string;
  notes: string;
  hold_until_paid: boolean;
  /** a repeat's first task, created now because its period has ended and its return isn't due yet */
  repeat?: true;
  period_label?: string;
  period_start?: IsoDate;
  period_end?: IsoDate;
  legal_deadline?: IsoDate | null;
  legal_deadline_source?: "rule" | "none";
  legal_deadline_rule_key?: string | null;
  expected_end?: IsoDate | null;
  started_at?: IsoDate;
}

export interface AcceptPlan {
  recurrences: { service_id: string; proposal_line_id: string; frequency: "monthly" | "quarterly" | "yearly"; anchor_date: IsoDate; next_run: IsoDate }[];
  tasks: AcceptTask[];
  invoices: InvoicePlan[];
  next_retainer_date: IsoDate | null;
}

export type RepeatKind = "yearly" | "per_vat_period";

/** Where a repeating return starts. Shared by an accepted proposal and a new client's plan. */
export interface RepeatStart {
  frequency: "monthly" | "quarterly" | "yearly";
  ruleKey: "vat.return.days_after_period_end" | "ct.return.months_after_period_end";
  ruleType: "days_after_period_end" | "months_after_year_end";
  /** the period that ended most recently */
  last: Period;
  lastDeadline: DeadlineResult;
  /** the last period's return is not due yet (its deadline is today or later) */
  lastStillDue: boolean;
  /** the period after it: the daily job creates its task the day after it ends */
  next: Period;
  nextDeadline: DeadlineResult;
  /** the day the daily job first creates a task for this repeat */
  next_run: IsoDate;
}

/**
 * A repeating return: a CT return every financial year, or a VAT return every VAT period
 * (the client's own periods). Works out the period that has just ended and the next one.
 * Returns what's missing from the client record when it can't.
 */
export function repeatStart(
  kind: RepeatKind,
  client: AcceptClient,
  today: IsoDate,
  rules: readonly TaxRule[],
  options: DeadlineOptions,
): RepeatStart | { missing: "vat_period" | "year_end" } {
  if (kind === "per_vat_period") {
    if (!client.vat_tax_period || !client.vat_period_start_month) return { missing: "vat_period" };
    const last = lastEndedVatPeriod(today, client.vat_tax_period, client.vat_period_start_month);
    const next = nextVatPeriod(last.end, client.vat_tax_period, client.vat_period_start_month);
    return finishRepeat(client.vat_tax_period, "vat.return.days_after_period_end", "days_after_period_end", last, next, today, rules, options);
  }
  if (!client.financial_year_end_month || !client.financial_year_end_day) return { missing: "year_end" };
  const last = lastEndedFinancialYear(today, client.financial_year_end_month, client.financial_year_end_day);
  return finishRepeat("yearly", "ct.return.months_after_period_end", "months_after_year_end", last, nextFinancialYear(last.end), today, rules, options);
}

function finishRepeat(
  frequency: RepeatStart["frequency"],
  ruleKey: RepeatStart["ruleKey"],
  ruleType: RepeatStart["ruleType"],
  last: Period,
  next: Period,
  today: IsoDate,
  rules: readonly TaxRule[],
  options: DeadlineOptions,
): RepeatStart {
  const lastDeadline = computeLegalDeadline({ ruleType, taxRuleKey: ruleKey, periodEnd: last.end }, rules, options);
  const nextDeadline = computeLegalDeadline({ ruleType, taxRuleKey: ruleKey, periodEnd: next.end }, rules, options);
  return {
    frequency,
    ruleKey,
    ruleType,
    last,
    lastDeadline,
    lastStillDue: lastDeadline.kind === "date" && lastDeadline.date >= today,
    next,
    nextDeadline,
    next_run: addDays(next.end, 1),
  };
}

/**
 * What "Accepted" creates. Repeating returns become a repeat whose tasks the daily job
 * creates on time. When the period that just ended has a return that isn't due yet, its task
 * is created now (the same task the daily job would create) and the repeat starts with the
 * period after it; otherwise the repeat starts with the current period.
 */
export function buildAcceptPlan(input: {
  term: PaymentTerm;
  retainerFrequency: "monthly" | "quarterly" | null;
  refNo: string;
  lines: PlanLine[];
  client: AcceptClient;
  today: IsoDate;
  rules: TaxRule[];
  calendar: WorkingCalendar;
}): AcceptPlan | { error: string } {
  const plan: AcceptPlan = { recurrences: [], tasks: [], invoices: [], next_retainer_date: null };
  const { today, client } = input;

  for (const l of input.lines) {
    if (l.recurrence_frequency === "per_vat_period" || l.recurrence_frequency === "yearly") {
      const r = repeatStart(l.recurrence_frequency, client, today, input.rules, { calendar: input.calendar });
      if ("missing" in r) {
        return {
          error:
            r.missing === "vat_period"
              ? "Set the client's VAT period (monthly or quarterly, and its start month) before accepting VAT returns."
              : "Set the client's financial year end before accepting a Corporate Tax return.",
        };
      }
      if (r.lastStillDue) {
        plan.tasks.push({ service_id: l.service_id, proposal_line_id: l.id, notes: l.description, hold_until_paid: input.term === "advance_100", ...repeatTask(r.last, r.lastDeadline, today) });
      }
      plan.recurrences.push({ service_id: l.service_id, proposal_line_id: l.id, frequency: r.frequency, anchor_date: r.lastStillDue ? r.last.end : r.next.end, next_run: r.next_run });
    } else {
      plan.tasks.push({ service_id: l.service_id, proposal_line_id: l.id, notes: l.description, hold_until_paid: input.term === "advance_100" });
    }
  }
  plan.invoices = invoicesForTerm(input.term, input.lines, input.refNo, today);
  if (input.term === "retainer") plan.next_retainer_date = nextRetainerDate(today, input.retainerFrequency ?? "monthly");
  return plan;
}

/**
 * A repeat's task for one period that has ended, with its legal deadline from the rule
 * (the same fields the daily job fills in). The caller adds the service and the links.
 */
export function repeatTask(period: Period, deadline: DeadlineResult, today: IsoDate) {
  const legal = deadline.kind === "date" ? deadline.date : null;
  return {
    repeat: true as const,
    period_label: period.label,
    period_start: period.start,
    period_end: period.end,
    legal_deadline: legal,
    legal_deadline_source: legal ? ("rule" as const) : ("none" as const),
    legal_deadline_rule_key: deadline.kind === "date" ? deadline.ruleKey : null,
    // a return is expected to be finished by its legal deadline
    expected_end: legal,
    started_at: today,
  };
}
