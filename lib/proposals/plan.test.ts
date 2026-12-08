import { describe, expect, it } from "vitest";
import { UAE_WEEKEND, isoDate } from "../tax-rules/dates";
import type { TaxRule } from "../tax-rules/rules";
import { buildAcceptPlan, invoicesForTerm, needsApproval, proposalTotals, type PlanLine } from "./plan";

const d = isoDate;
const ctReturn: PlanLine = { id: "l1", service_id: "s-ct", service_code: "CT-1.4", short_name: "CT return", description: "CT return", quantity: 1, unit_fee_fils: 500_000, line_total_fils: 500_000, recurrence_frequency: "yearly" };
const vatReturns: PlanLine = { id: "l2", service_id: "s-vat", service_code: "VAT-2.4", short_name: "VAT return", description: "VAT returns", quantity: 4, unit_fee_fils: 150_000, line_total_fils: 600_000, recurrence_frequency: "per_vat_period" };
const registration: PlanLine = { id: "l3", service_id: "s-reg", service_code: "VAT-2.1", short_name: "VAT registration", description: "VAT registration", quantity: 1, unit_fee_fils: 350_001, line_total_fils: 350_001, recurrence_frequency: null };

function rule(key: string, value: string, unit: TaxRule["unit"], from: string): TaxRule {
  return { key, name: key, value, unit, legalReference: "t", sourceUrl: null, effectiveFrom: d(from), effectiveTo: null, confirmedByTaxTeam: false };
}
const rules = [rule("ct.return.months_after_period_end", "9", "months", "2023-06-01"), rule("vat.return.days_after_period_end", "28", "days", "2026-01-01")];
const calendar = { holidays: new Set<string>(), weekend: UAE_WEEKEND };

describe("proposal totals", () => {
  it("CT return AED 5,000 + 4 × VAT return AED 1,500 = 11,000; VAT 550; total 11,550", () => {
    expect(proposalTotals([ctReturn, vatReturns], 500)).toEqual({ subtotal: 1_100_000, vat: 55_000, total: 1_155_000 });
  });
  it("a fee under the minimum forces approval", () => {
    expect(needsApproval([{ unit_fee_fils: 75_000 }], 100_000)).toBe(true);
    expect(needsApproval([{ unit_fee_fils: 100_000 }], 100_000)).toBe(false);
    expect(needsApproval([{ unit_fee_fils: 1 }], null)).toBe(false);
  });
});

describe("invoice records by payment term", () => {
  const today = d("2026-11-22");
  it("100% advance: one invoice for the whole fee, ready to raise now", () => {
    const inv = invoicesForTerm("advance_100", [ctReturn, vatReturns], "FA-TAX-2026-0001", today);
    expect(inv).toHaveLength(1);
    expect(inv[0]).toMatchObject({ trigger_event: "acceptance", raise_from: "2026-11-22", amount_fils: 1_100_000 });
  });
  it("on submission: one invoice per filing, waiting for it", () => {
    const inv = invoicesForTerm("on_submission", [ctReturn, vatReturns], "R", today);
    expect(inv).toHaveLength(5);
    expect(inv.every((i) => i.trigger_event === "filed" && i.raise_from === null)).toBe(true);
    expect(inv.map((i) => i.amount_fils)).toEqual([500_000, 150_000, 150_000, 150_000, 150_000]);
  });
  it("upon completion: waits for the task to be closed", () => {
    expect(invoicesForTerm("on_completion", [registration], "R", today)[0]?.trigger_event).toBe("closed");
  });
  it("50/50: half now, half when the draft goes to the client; an odd fils goes on the second half", () => {
    const inv = invoicesForTerm("split_50_50", [registration], "R", today);
    expect(inv.map((i) => [i.trigger_event, i.raise_from, i.amount_fils])).toEqual([
      ["acceptance", "2026-11-22", 175_000],
      ["draft_sent", null, 175_001],
    ]);
  });
  it("retainer: the first period now (one unit of each line)", () => {
    const inv = invoicesForTerm("retainer", [{ ...vatReturns, quantity: 12, unit_fee_fils: 120_000, line_total_fils: 1_440_000 }], "R", today);
    expect(inv).toEqual([expect.objectContaining({ trigger_event: "retainer", raise_from: "2026-11-22", amount_fils: 120_000 })]);
  });
});

describe("accepting: repeats and tasks", () => {
  const client = { vat_tax_period: "quarterly" as const, vat_period_start_month: 2, financial_year_end_month: 12, financial_year_end_day: 31 };
  it("sets up the repeats, and creates now the task for a period that has ended whose return isn't due yet", () => {
    const plan = buildAcceptPlan({ term: "on_submission", retainerFrequency: null, refNo: "R", lines: [ctReturn, vatReturns, registration], client, today: d("2026-11-22"), rules, calendar });
    if ("error" in plan) throw new Error(plan.error);
    // FY 2025 was due 30 Sep 2026 (passed): the CT repeat starts with FY 2026, its task on 1 Jan 2027.
    // Aug–Oct 2026 VAT is due 28 Nov 2026 (not yet): its task is created now; the repeat goes on with Nov–Jan.
    expect(plan.recurrences).toEqual([
      { service_id: "s-ct", proposal_line_id: "l1", frequency: "yearly", anchor_date: "2026-12-31", next_run: "2027-01-01" },
      { service_id: "s-vat", proposal_line_id: "l2", frequency: "quarterly", anchor_date: "2026-10-31", next_run: "2027-02-01" },
    ]);
    expect(plan.tasks).toEqual([
      expect.objectContaining({ service_id: "s-vat", proposal_line_id: "l2", repeat: true, period_start: "2026-08-01", period_end: "2026-10-31", legal_deadline: "2026-11-28", legal_deadline_rule_key: "vat.return.days_after_period_end", started_at: "2026-11-22" }),
      { service_id: "s-reg", proposal_line_id: "l3", notes: "VAT registration", hold_until_paid: false },
    ]);
  });

  it("a CT year that has ended with its return not yet due gets its task now too", () => {
    const plan = buildAcceptPlan({ term: "on_submission", retainerFrequency: null, refNo: "R", lines: [ctReturn], client: { ...client, financial_year_end_month: 3, financial_year_end_day: 31 }, today: d("2026-11-22"), rules, calendar });
    if ("error" in plan) throw new Error(plan.error);
    // FY to 31 Mar 2026 is due 31 Dec 2026: created now; the repeat goes on with the year to 31 Mar 2027
    expect(plan.tasks).toEqual([expect.objectContaining({ repeat: true, period_end: "2026-03-31", legal_deadline: "2026-12-31" })]);
    expect(plan.recurrences[0]).toMatchObject({ anchor_date: "2026-03-31", next_run: "2027-04-01" });
  });
  it("holds work until paid on 100% advance", () => {
    const plan = buildAcceptPlan({ term: "advance_100", retainerFrequency: null, refNo: "R", lines: [registration], client, today: d("2026-11-22"), rules, calendar });
    expect("tasks" in plan && plan.tasks[0]?.hold_until_paid).toBe(true);
  });
  it("needs the client's VAT period and year end", () => {
    const plan = buildAcceptPlan({ term: "on_submission", retainerFrequency: null, refNo: "R", lines: [vatReturns], client: { ...client, vat_tax_period: null }, today: d("2026-11-22"), rules, calendar });
    expect(plan).toEqual({ error: expect.stringMatching(/VAT period/) });
  });
});
