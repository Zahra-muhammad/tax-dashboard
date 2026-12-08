/**
 * Legal deadlines. Pure function, no database.
 *
 * A service's deadline rule says HOW to count (e.g. "months after year end")
 * and WHICH tax rule gives the number (e.g. ct.return.months_after_period_end = 9).
 * The number is taken from the version of that rule in force on the date that
 * matters: the end of the tax period, or the date of the event.
 *
 * If something is missing (no rule, no rule in force on that date, no period
 * end or event date), the answer is "manual" with a plain reason. We never
 * guess a legal deadline.
 */
import { addBusinessDays, addDays, addMonths, compareDates, isIsoDate, isWorkingDay, type IsoDate, type WorkingCalendar } from "./dates";
import { dateValue, intValue, ruleInForce, type TaxRule } from "./rules";

export type DeadlineRuleType =
  | "months_after_year_end"
  | "days_after_period_end"
  | "days_after_event"
  | "business_days_after_event"
  | "months_after_event"
  | "fixed_date"
  | "manual";

export interface DeadlineInput {
  ruleType: DeadlineRuleType;
  taxRuleKey: string | null;
  periodEnd?: IsoDate | null;
  eventDate?: IsoDate | null;
}

export interface DeadlineOptions {
  calendar: WorkingCalendar;
  /** Setting shift_deadline_on_holiday. Default false: show the legal date with a note. */
  shiftOnNonWorkingDay?: boolean;
}

export type DeadlineResult =
  | {
      kind: "date";
      /** the date to work to */
      date: IsoDate;
      /** the date the law gives (same as `date` unless shifting is switched on) */
      legalDate: IsoDate;
      ruleKey: string;
      /** false = show "Not yet confirmed by the tax team" */
      confirmedByTaxTeam: boolean;
      /** the legal date is a weekend or public holiday */
      fallsOnNonWorkingDay: boolean;
    }
  | { kind: "manual"; reason: string };

const manual = (reason: string): DeadlineResult => ({ kind: "manual", reason });

const REFUND_CLAIM = "proc.refund.claim_years";
const REFUND_TRANSITIONAL = "proc.refund.transitional_deadline";

function finish(legalDate: IsoDate, rule: TaxRule, options: DeadlineOptions): DeadlineResult {
  const fallsOnNonWorkingDay = !isWorkingDay(legalDate, options.calendar);
  let date = legalDate;
  if (fallsOnNonWorkingDay && options.shiftOnNonWorkingDay) {
    while (!isWorkingDay(date, options.calendar)) date = addDays(date, 1);
  }
  return { kind: "date", date, legalDate, ruleKey: rule.key, confirmedByTaxTeam: rule.confirmedByTaxTeam, fallsOnNonWorkingDay };
}

/**
 * A refund claim (section 5A): within 5 years of the end of the tax period it relates to.
 * Transitional rule: a claim whose 5 years have already ended, or end by 31 December 2026,
 * can still be filed until 31 December 2026 (roughly tax years 2018 to 2020).
 */
function refundDeadline(periodEnd: IsoDate, rules: readonly TaxRule[], options: DeadlineOptions): DeadlineResult {
  // the transitional rule: a version in force on its own date
  const transitional = rules.find((r) => r.key === REFUND_TRANSITIONAL && r.unit === "date" && isIsoDate(r.value) && r.effectiveFrom <= r.value && (r.effectiveTo === null || r.value <= r.effectiveTo)) ?? null;
  // the 5-year rule in force on the period end; for an old period (before it was loaded), the one in force on the transitional date
  const claim = ruleInForce(rules, REFUND_CLAIM, periodEnd) ?? (transitional ? ruleInForce(rules, REFUND_CLAIM, dateValue(transitional)) : null);
  if (!claim) return manual(`No version of rule "${REFUND_CLAIM}" is in force on ${periodEnd}. Enter the deadline manually.`);
  const n = intValue(claim, "months", "years");
  const fiveYears = addMonths(periodEnd, claim.unit === "years" ? n * 12 : n);
  if (transitional && compareDates(fiveYears, dateValue(transitional)) <= 0) return finish(dateValue(transitional), transitional, options);
  return finish(fiveYears, claim, options);
}

export function computeLegalDeadline(
  input: DeadlineInput,
  rules: readonly TaxRule[],
  options: DeadlineOptions,
): DeadlineResult {
  if (input.ruleType === "manual" || !input.taxRuleKey) {
    return manual("There is no legal deadline rule for this service. Enter the deadline manually.");
  }

  const periodBased = input.ruleType === "months_after_year_end" || input.ruleType === "days_after_period_end";
  const anchor = periodBased ? input.periodEnd : input.eventDate;
  if (input.ruleType !== "fixed_date" && !anchor) {
    return manual(periodBased ? "Enter the end of the tax period first." : "Enter the date of the event first.");
  }

  if (input.taxRuleKey === REFUND_CLAIM && anchor) return refundDeadline(anchor, rules, options);

  // The rule version in force on the period end / event date (fixed dates: on the anchor if any).
  const lookupDate = anchor ?? input.periodEnd ?? input.eventDate;
  if (!lookupDate) return manual("Enter the date the deadline depends on first.");
  const rule = ruleInForce(rules, input.taxRuleKey, lookupDate);
  if (!rule) {
    return manual(`No version of rule "${input.taxRuleKey}" is in force on ${lookupDate}. Enter the deadline manually.`);
  }

  let legalDate: IsoDate;
  switch (input.ruleType) {
    case "months_after_year_end":
    case "months_after_event": {
      const n = intValue(rule, "months", "years");
      legalDate = addMonths(anchor as IsoDate, rule.unit === "years" ? n * 12 : n);
      break;
    }
    case "days_after_period_end":
    case "days_after_event":
      legalDate = addDays(anchor as IsoDate, intValue(rule, "days"));
      break;
    case "business_days_after_event":
      legalDate = addBusinessDays(anchor as IsoDate, intValue(rule, "business_days"), options.calendar);
      break;
    case "fixed_date":
      legalDate = dateValue(rule);
      break;
  }

  const fallsOnNonWorkingDay = !isWorkingDay(legalDate, options.calendar);
  let date = legalDate;
  if (fallsOnNonWorkingDay && options.shiftOnNonWorkingDay) {
    while (!isWorkingDay(date, options.calendar)) date = addDays(date, 1);
  }

  return {
    kind: "date",
    date,
    legalDate,
    ruleKey: rule.key,
    confirmedByTaxTeam: rule.confirmedByTaxTeam,
    fallsOnNonWorkingDay,
  };
}
