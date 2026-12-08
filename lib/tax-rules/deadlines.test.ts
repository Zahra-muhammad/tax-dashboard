import { describe, expect, it } from "vitest";
import { UAE_WEEKEND, isoDate, type WorkingCalendar } from "./dates";
import { computeLegalDeadline } from "./deadlines";
import type { TaxRule } from "./rules";

const d = isoDate;

// The same figures as the seeded section 5A rules.
function rule(key: string, value: string, unit: TaxRule["unit"], from: string, to: string | null = null): TaxRule {
  return {
    key,
    name: key,
    value,
    unit,
    legalReference: "test",
    sourceUrl: null,
    effectiveFrom: d(from),
    effectiveTo: to ? d(to) : null,
    confirmedByTaxTeam: false,
  };
}

const rules: TaxRule[] = [
  rule("ct.return.months_after_period_end", "9", "months", "2023-06-01"),
  rule("vat.return.days_after_period_end", "28", "days", "2026-01-01"),
  rule("proc.reconsideration.business_days", "40", "business_days", "2026-01-01"),
  rule("proc.tax_record_update.business_days", "20", "business_days", "2026-01-01"),
  rule("proc.refund.claim_years", "5", "years", "2026-01-01"),
  rule("proc.refund.transitional_deadline", "2026-12-31", "date", "2026-01-01"),
  rule("p2.registration.transitional_deadline", "2026-11-30", "date", "2025-01-01"),
];

const noHolidays: WorkingCalendar = { holidays: new Set(), weekend: UAE_WEEKEND };
const opts = { calendar: noHolidays };

describe("computeLegalDeadline", () => {
  it("CT return for FYE 31 Dec 2025 is due 30 Sep 2026", () => {
    const r = computeLegalDeadline(
      { ruleType: "months_after_year_end", taxRuleKey: "ct.return.months_after_period_end", periodEnd: d("2025-12-31") },
      rules,
      opts,
    );
    expect(r).toMatchObject({ kind: "date", date: "2026-09-30", ruleKey: "ct.return.months_after_period_end", confirmedByTaxTeam: false });
  });

  it("CT return for FYE 31 Mar 2026 is due 31 Dec 2026", () => {
    const r = computeLegalDeadline(
      { ruleType: "months_after_year_end", taxRuleKey: "ct.return.months_after_period_end", periodEnd: d("2026-03-31") },
      rules,
      opts,
    );
    expect(r).toMatchObject({ kind: "date", date: "2026-12-31" });
  });

  it("VAT return is due 28 days after the period ends", () => {
    const r = computeLegalDeadline(
      { ruleType: "days_after_period_end", taxRuleKey: "vat.return.days_after_period_end", periodEnd: d("2026-10-31") },
      rules,
      opts,
    );
    expect(r).toMatchObject({ kind: "date", date: "2026-11-28" });
  });

  it("flags a legal date on a weekend without moving it (default)", () => {
    // 28 Nov 2026 is a Saturday
    const r = computeLegalDeadline(
      { ruleType: "days_after_period_end", taxRuleKey: "vat.return.days_after_period_end", periodEnd: d("2026-10-31") },
      rules,
      opts,
    );
    expect(r).toMatchObject({ kind: "date", date: "2026-11-28", legalDate: "2026-11-28", fallsOnNonWorkingDay: true });
  });

  it("moves it to the next working day only when the tax team switches that setting on", () => {
    const r = computeLegalDeadline(
      { ruleType: "days_after_period_end", taxRuleKey: "vat.return.days_after_period_end", periodEnd: d("2026-10-31") },
      rules,
      { calendar: noHolidays, shiftOnNonWorkingDay: true },
    );
    expect(r).toMatchObject({ kind: "date", date: "2026-11-30", legalDate: "2026-11-28" });
  });

  it("an EmaraTax amendment on Fri 20 Nov 2026 is due 20 business days later", () => {
    const r = computeLegalDeadline(
      { ruleType: "business_days_after_event", taxRuleKey: "proc.tax_record_update.business_days", eventDate: d("2026-11-20") },
      rules,
      opts,
    );
    expect(r).toMatchObject({ kind: "date", date: "2026-12-18" });
  });

  it("a refund claim (5 years) counts years as 60 months from the period end", () => {
    const r = computeLegalDeadline(
      { ruleType: "months_after_event", taxRuleKey: "proc.refund.claim_years", eventDate: d("2026-03-31") },
      rules,
      opts,
    );
    expect(r).toMatchObject({ kind: "date", date: "2031-03-31" });
  });

  it("transitional refunds: a claim whose 5 years have ended, or end by 31 Dec 2026, can be filed until 31 Dec 2026", () => {
    const due = (end: string) => computeLegalDeadline({ ruleType: "months_after_event", taxRuleKey: "proc.refund.claim_years", eventDate: d(end) }, rules, opts);
    // tax year 2019: its 5 years ended in 2024
    expect(due("2019-12-31")).toMatchObject({ kind: "date", date: "2026-12-31", ruleKey: "proc.refund.transitional_deadline" });
    // its 5 years end on 30 Jun 2026, before the transitional date
    expect(due("2021-06-30")).toMatchObject({ kind: "date", date: "2026-12-31", ruleKey: "proc.refund.transitional_deadline" });
    // exactly 31 Dec 2026: the same date either way
    expect(due("2021-12-31")).toMatchObject({ kind: "date", date: "2026-12-31" });
    // its 5 years end after it: the normal rule
    expect(due("2022-03-31")).toMatchObject({ kind: "date", date: "2027-03-31", ruleKey: "proc.refund.claim_years" });
    // without the transitional rule loaded, an old period has no rule: entered by hand, never guessed
    expect(computeLegalDeadline({ ruleType: "months_after_event", taxRuleKey: "proc.refund.claim_years", eventDate: d("2019-12-31") }, rules.filter((r) => r.key !== "proc.refund.transitional_deadline"), opts).kind).toBe("manual");
  });

  it("uses a fixed date rule as it is", () => {
    const r = computeLegalDeadline(
      { ruleType: "fixed_date", taxRuleKey: "p2.registration.transitional_deadline", eventDate: d("2026-01-01") },
      rules,
      opts,
    );
    expect(r).toMatchObject({ kind: "date", date: "2026-11-30" });
  });

  it("never guesses: no rule in force on the date means 'enter manually'", () => {
    // the VAT rule version starts on 1 January 2026
    const r = computeLegalDeadline(
      { ruleType: "days_after_period_end", taxRuleKey: "vat.return.days_after_period_end", periodEnd: d("2025-12-31") },
      rules,
      opts,
    );
    expect(r.kind).toBe("manual");
  });

  it("asks for the missing date instead of guessing", () => {
    const r = computeLegalDeadline(
      { ruleType: "business_days_after_event", taxRuleKey: "proc.reconsideration.business_days", eventDate: null },
      rules,
      opts,
    );
    expect(r).toEqual({ kind: "manual", reason: "Enter the date of the event first." });
  });

  it("manual services say so", () => {
    expect(computeLegalDeadline({ ruleType: "manual", taxRuleKey: null }, rules, opts).kind).toBe("manual");
  });
});
