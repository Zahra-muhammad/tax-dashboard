/**
 * A new client's plan ("Add client" → Services & plan). Today is Tue 8 Dec 2026 in every test.
 */
import { describe, expect, it } from "vitest";
import { buildAcceptPlan, type PlanLine } from "../proposals/plan";
import { UAE_WEEKEND, isoDate } from "../tax-rules/dates";
import type { TaxRule } from "../tax-rules/rules";
import { buildClientPlan, needsEventDate, planSummary, type PlanChoice, type PlanService } from "./plan";

const d = isoDate;
const today = d("2026-12-08");

function rule(key: string, value: string, unit: TaxRule["unit"], from: string, confirmed = false): TaxRule {
  return { key, name: key, value, unit, legalReference: "t", sourceUrl: null, effectiveFrom: d(from), effectiveTo: null, confirmedByTaxTeam: confirmed };
}
const rules: TaxRule[] = [
  rule("ct.return.months_after_period_end", "9", "months", "2023-06-01"),
  rule("vat.return.days_after_period_end", "28", "days", "2026-01-01"),
  rule("ct.registration.resident_company.months_after_incorporation", "3", "months", "2024-03-01", true),
  rule("ct.penalty.late_registration", "1000000", "fils", "2023-06-01"),
  rule("pen.late_filing.first", "100000", "fils", "2026-04-14"),
];
const options = { calendar: { holidays: new Set<string>(), weekend: UAE_WEEKEND } };

const base: Omit<PlanService, "id" | "code" | "name" | "shortName" | "tax"> = {
  enabled: true,
  onHoldReason: null,
  repeats: null,
  ruleType: "manual",
  taxRuleKey: null,
  eventLabel: null,
  ruleDescription: null,
  trackerCode: "advisory",
  expectedDays: null,
  checklist: [],
};
const ctReturn: PlanService = { ...base, id: "s-ct", code: "CT-1.4", name: "Corporate Tax Return Preparation & Filing", shortName: "CT return", tax: "CT", repeats: "yearly", ruleType: "months_after_year_end", taxRuleKey: "ct.return.months_after_period_end", trackerCode: "return" };
const vatReturn: PlanService = { ...base, id: "s-vat", code: "VAT-2.4", name: "VAT Return Preparation & Filing", shortName: "VAT return", tax: "VAT", repeats: "per_vat_period", ruleType: "days_after_period_end", taxRuleKey: "vat.return.days_after_period_end", trackerCode: "return" };
const ctRegistration: PlanService = {
  ...base,
  id: "s-reg",
  code: "CT-1.1",
  name: "Corporate Tax Registration",
  shortName: "CT registration",
  tax: "CT",
  ruleType: "months_after_event",
  taxRuleKey: "ct.registration.resident_company.months_after_incorporation",
  eventLabel: "Date of incorporation",
  ruleDescription: "Within 3 months of incorporation",
  trackerCode: "registration",
  expectedDays: 28,
};
const advisory: PlanService = { ...base, id: "s-adv", code: "CT-1.7", name: "Corporate Tax Advisory & Consultation", shortName: "CT advisory", tax: "CT", ruleDescription: "No legal deadline: advisory work" };
const benchmarking: PlanService = { ...base, id: "s-tp", code: "TP-3.1", name: "TP Benchmarking Report", shortName: "TP benchmarking", tax: "TP", trackerCode: "tp_benchmarking", expectedDays: 7 };
const pillarTwo: PlanService = { ...base, id: "s-p2", code: "P2-4.1", name: "Pillar Two Applicability Assessment", shortName: "Applicability Assessment", tax: "P2", enabled: false, onHoldReason: "On hold" };
const services = [ctReturn, vatReturn, ctRegistration, advisory, benchmarking, pillarTwo];

const yearEndMarch = { financial_year_end_month: 3, financial_year_end_day: 31, vat_tax_period: null, vat_period_start_month: null };
const yearEndDec = { financial_year_end_month: 12, financial_year_end_day: 31, vat_tax_period: null, vat_period_start_month: null };

function plan(choices: PlanChoice[], client: Parameters<typeof buildClientPlan>[0]["client"] = yearEndDec, reviewerId: string | null = null) {
  return buildClientPlan({ choices, services, client, today, rules, options, reviewerId });
}

describe("repeating returns", () => {
  it("CT return, year end 31 March: FY 2025/26 has ended and is due 31 Dec 2026, so its task is made now; the repeat's next task comes on 1 Apr 2027", () => {
    const p = plan([{ serviceId: "s-ct" }], yearEndMarch);
    expect(p.problems).toEqual([]);
    expect(p.tasks).toEqual([
      {
        service_id: "s-ct",
        repeat: true,
        period_label: "FY 2025/26",
        period_start: "2025-04-01",
        period_end: "2026-03-31",
        event_date: null,
        legal_deadline: "2026-12-31",
        legal_deadline_source: "rule",
        legal_deadline_rule_key: "ct.return.months_after_period_end",
        expected_end: "2026-12-31",
        started_at: "2026-12-08",
        reviewer_id: null,
      },
    ]);
    expect(p.recurrences).toEqual([{ service_id: "s-ct", frequency: "yearly", anchor_date: "2026-03-31", next_run: "2027-04-01" }]);
    expect(p.lastPeriods).toEqual([expect.objectContaining({ label: "FY 2025/26", stillDue: true, included: true })]);
    const [task, repeat] = p.rows;
    expect(task).toMatchObject({ kind: "task", title: "CT return FY 2025/26", deadline: { date: "2026-12-31", source: "rule", confirmed: false, passed: false } });
    expect(task?.penalty).toBe("AED 1,000 if late (more if repeated)");
    expect(repeat).toMatchObject({ kind: "repeat", title: "CT return, every financial year" });
    expect(repeat?.note).toBe("The FY 2026/27 task is created on 1 Apr 2027 (due 31 Dec 2027), then one after each period ends.");
  });

  it("CT return, year end 31 December: FY 2025 was due 30 Sep 2026, so no task unless staff tick it; the repeat starts with FY 2026 (task on 1 Jan 2027)", () => {
    const p = plan([{ serviceId: "s-ct" }]);
    expect(p.tasks).toEqual([]);
    expect(p.recurrences).toEqual([{ service_id: "s-ct", frequency: "yearly", anchor_date: "2026-12-31", next_run: "2027-01-01" }]);
    expect(p.lastPeriods).toEqual([
      { serviceId: "s-ct", label: "FY 2025", deadline: expect.objectContaining({ date: "2026-09-30", passed: true }), stillDue: false, included: false, incorporatedAfter: null },
    ]);
    expect(p.rows.map((r) => r.kind)).toEqual(["repeat"]);
    expect(p.rows[0]?.note).toContain("FY 2026 task is created on 1 Jan 2027 (due 30 Sep 2027)");

    // staff tick "Create the FY 2025 return now": a late return still to be filed
    const late = plan([{ serviceId: "s-ct", includeLast: true }]);
    expect(late.tasks).toEqual([expect.objectContaining({ period_label: "FY 2025", legal_deadline: "2026-09-30", repeat: true })]);
    expect(late.recurrences[0]).toMatchObject({ anchor_date: "2025-12-31", next_run: "2027-01-01" });
    expect(late.rows[0]).toMatchObject({ kind: "task", deadline: { passed: true }, note: "Created now, although its deadline has passed." });
  });

  it("a company incorporated after that period ended (CT registration ticked) has no return for it: unticked by default", () => {
    const p = plan([{ serviceId: "s-ct" }, { serviceId: "s-reg", eventDate: d("2026-11-20") }], yearEndMarch);
    expect(p.lastPeriods[0]).toMatchObject({ label: "FY 2025/26", stillDue: true, included: false, incorporatedAfter: "2026-11-20" });
    expect(p.tasks.map((t) => t.service_id)).toEqual(["s-reg"]);
    expect(p.recurrences).toEqual([{ service_id: "s-ct", frequency: "yearly", anchor_date: "2027-03-31", next_run: "2027-04-01" }]);
    // incorporated before the period ended: the default stays "create it now"
    expect(plan([{ serviceId: "s-ct" }, { serviceId: "s-reg", eventDate: d("2026-01-10") }], yearEndMarch).lastPeriods[0]).toMatchObject({ included: true, incorporatedAfter: null });
    // and staff can still tick it
    expect(plan([{ serviceId: "s-ct", includeLast: true }, { serviceId: "s-reg", eventDate: d("2026-11-20") }], yearEndMarch).tasks).toHaveLength(2);
  });

  it("staff can untick the just-ended period (e.g. the company didn't exist yet): only the repeat is set up", () => {
    const p = plan([{ serviceId: "s-ct", includeLast: false }], yearEndMarch);
    expect(p.tasks).toEqual([]);
    expect(p.recurrences).toEqual([{ service_id: "s-ct", frequency: "yearly", anchor_date: "2027-03-31", next_run: "2027-04-01" }]);
  });

  it("VAT returns, quarterly from February: Aug–Oct 2026 was due 28 Nov 2026, so the repeat starts with Nov–Jan (task on 1 Feb 2027)", () => {
    const p = plan([{ serviceId: "s-vat" }], { ...yearEndDec, vat_tax_period: "quarterly", vat_period_start_month: 2 });
    expect(p.tasks).toEqual([]);
    expect(p.recurrences).toEqual([{ service_id: "s-vat", frequency: "quarterly", anchor_date: "2027-01-31", next_run: "2027-02-01" }]);
    expect(p.lastPeriods[0]).toMatchObject({ label: "Aug–Oct 2026", stillDue: false });
    expect(p.rows[0]).toMatchObject({ title: "VAT return, every VAT quarter" });
  });

  it("VAT returns, monthly: November 2026 has ended and is due 28 Dec 2026, so its task is made now; the next on 1 Jan 2027", () => {
    const p = plan([{ serviceId: "s-vat" }], { ...yearEndDec, vat_tax_period: "monthly", vat_period_start_month: 1 });
    expect(p.tasks).toEqual([expect.objectContaining({ period_label: "Nov 2026", period_end: "2026-11-30", legal_deadline: "2026-12-28", repeat: true })]);
    expect(p.recurrences).toEqual([{ service_id: "s-vat", frequency: "monthly", anchor_date: "2026-11-30", next_run: "2027-01-01" }]);
  });

  it("starts the repeats exactly where accepting a proposal would", () => {
    const client = { financial_year_end_month: 3, financial_year_end_day: 31, vat_tax_period: "quarterly" as const, vat_period_start_month: 1 };
    const line = (s: PlanService): PlanLine => ({ id: `l-${s.id}`, service_id: s.id, service_code: s.code, short_name: s.shortName, description: s.name, quantity: 1, unit_fee_fils: 0, line_total_fils: 0, recurrence_frequency: s.repeats });
    const accepted = buildAcceptPlan({ term: "on_submission", retainerFrequency: null, refNo: "FA-TAX-2026-0001", lines: [line(ctReturn), line(vatReturn)], client, today, rules, calendar: options.calendar });
    if ("error" in accepted) throw new Error(accepted.error);
    const p = plan([{ serviceId: "s-ct" }, { serviceId: "s-vat" }], client);
    expect(p.recurrences.map(({ service_id, frequency, anchor_date, next_run }) => ({ service_id, frequency, anchor_date, next_run }))).toEqual(
      accepted.recurrences.map(({ service_id, frequency, anchor_date, next_run }) => ({ service_id, frequency, anchor_date, next_run })),
    );
    expect(p.tasks.map((t) => [t.service_id, t.period_label, t.legal_deadline])).toEqual(accepted.tasks.map((t) => [t.service_id, t.period_label, t.legal_deadline]));
  });
});

describe("one-off work", () => {
  it("CT registration for a company incorporated on 20 Nov 2026: due 20 Feb 2027 (3 months), a Saturday; AED 10,000 if late", () => {
    const p = plan([{ serviceId: "s-reg", eventDate: d("2026-11-20") }]);
    expect(p.tasks).toEqual([
      {
        service_id: "s-reg",
        event_date: "2026-11-20",
        legal_deadline: "2027-02-20",
        legal_deadline_source: "rule",
        legal_deadline_rule_key: "ct.registration.resident_company.months_after_incorporation",
        expected_end: "2027-01-05", // the registration tracker's ~28 days
        started_at: "2026-12-08",
        reviewer_id: null,
      },
    ]);
    expect(p.rows[0]).toMatchObject({ deadline: { date: "2027-02-20", confirmed: true, nonWorkingDay: true }, penalty: "AED 10,000 if late", needsAnswer: false });
  });

  it("no date of incorporation yet: the task is still made, with no deadline (never guessed), and the row asks for the date", () => {
    const p = plan([{ serviceId: "s-reg" }]);
    expect(p.tasks[0]).toMatchObject({ legal_deadline: null, legal_deadline_source: "none", legal_deadline_rule_key: null, event_date: null });
    expect(p.rows[0]).toMatchObject({ deadline: null, needsAnswer: true });
    expect(p.rows[0]?.note).toContain("Add the date of incorporation");
  });

  it("a deadline typed by hand wins and shows as entered by hand", () => {
    const p = plan([{ serviceId: "s-reg", eventDate: d("2026-11-20"), manualDeadline: d("2027-01-15") }]);
    expect(p.tasks[0]).toMatchObject({ legal_deadline: "2027-01-15", legal_deadline_source: "manual", legal_deadline_rule_key: null });
    expect(p.rows[0]).toMatchObject({ deadline: { date: "2027-01-15", source: "manual" }, note: "Legal deadline entered by hand." });
  });

  it("advisory and TP benchmarking have no legal deadline; TP is expected within its 7 days", () => {
    const p = plan([{ serviceId: "s-adv" }, { serviceId: "s-tp" }]);
    expect(p.tasks.map((t) => [t.service_id, t.legal_deadline, t.expected_end])).toEqual([
      ["s-adv", null, null],
      ["s-tp", null, "2026-12-15"],
    ]);
    expect(p.rows[0]?.note).toBe("No legal deadline: advisory work.");
    expect(p.rows[1]?.note).toMatch(/\. Expected to take about 7 days\.$/); // two sentences, each with its full stop
  });

  it("only event-based rules ask for an event date", () => {
    expect([ctRegistration, ctReturn, advisory].map(needsEventDate)).toEqual([true, false, false]);
  });
});

describe("what stops the plan", () => {
  it("a return needs the client's year end or VAT period, and Pillar Two can't be planned: nothing is set up for them", () => {
    const none = { financial_year_end_month: null, financial_year_end_day: null, vat_tax_period: null, vat_period_start_month: null };
    const p = plan([{ serviceId: "s-ct" }, { serviceId: "s-vat" }, { serviceId: "s-p2" }, { serviceId: "s-adv" }], none);
    expect(p.problems).toEqual([
      { serviceId: "s-ct", message: "CT return: set the client's financial year end (Tax tab)." },
      { serviceId: "s-vat", message: "VAT return: set the client's VAT period and the month its periods start in (Tax tab)." },
      { serviceId: "s-p2", message: "Applicability Assessment is on hold and can't be planned yet." },
    ]);
    expect(p.recurrences).toEqual([]);
    expect(p.tasks.map((t) => t.service_id)).toEqual(["s-adv"]);
  });

  it("an unknown service is a problem too", () => {
    expect(plan([{ serviceId: "nope" }]).problems).toHaveLength(1);
  });
});

describe("the rest", () => {
  it("the reviewer goes on every task; a service ticked twice counts once", () => {
    const p = plan([{ serviceId: "s-ct", includeLast: true }, { serviceId: "s-adv" }, { serviceId: "s-adv" }], yearEndDec, "rev-1");
    expect(p.tasks.map((t) => [t.service_id, t.reviewer_id])).toEqual([
      ["s-ct", "rev-1"],
      ["s-adv", "rev-1"],
    ]);
  });

  it("sums the plan up in plain words", () => {
    expect(planSummary(2, 1)).toBe("2 tasks now and 1 repeating return");
    expect(planSummary(1, 0)).toBe("1 task now");
    expect(planSummary(0, 0)).toBe("nothing yet");
  });
});
