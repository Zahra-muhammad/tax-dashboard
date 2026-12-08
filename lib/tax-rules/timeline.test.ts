import { describe, expect, it } from "vitest";
import { isoDate } from "./dates";
import { penaltyAtRisk } from "./penalties";
import type { TaxRule } from "./rules";
import { expectedEndFor, taskTimeline } from "./timeline";

const d = isoDate;
const base = { today: d("2026-11-21"), warnDay: null, escalateDay: null, legalDeadline: null, finished: false };

describe("taskTimeline", () => {
  it('a deregistration started 131 days ago shows "Day 131 of ~120" in red', () => {
    const t = taskTimeline({ ...base, startedAt: d("2026-07-13"), expectedDays: 120 });
    expect(t.dayLabel).toBe("Day 131 of ~120");
    expect(t.dayTone).toBe("red");
    expect(t.overExpected).toBe(true);
  });
  it("on day 120 of ~120 it is not yet over", () => {
    const t = taskTimeline({ ...base, startedAt: d("2026-07-24"), expectedDays: 120 });
    expect(t.dayLabel).toBe("Day 120 of ~120");
    expect(t.dayTone).toBe("grey");
  });
  it("TP benchmarking warns on day 5 and escalates on day 7", () => {
    const tp = { ...base, expectedDays: 7, warnDay: 5, escalateDay: 7 };
    expect(taskTimeline({ ...tp, startedAt: d("2026-11-17") }).dayTone).toBe("grey"); // day 4
    expect(taskTimeline({ ...tp, startedAt: d("2026-11-16") }).dayTone).toBe("amber"); // day 5
    expect(taskTimeline({ ...tp, startedAt: d("2026-11-14") }).dayTone).toBe("red"); // day 7
  });
  it("counts down to the legal deadline", () => {
    expect(taskTimeline({ ...base, startedAt: d("2026-11-01"), expectedDays: null, legalDeadline: d("2026-11-28") })).toMatchObject({
      deadlineLabel: "7 days left",
      deadlineTone: "amber",
    });
    expect(taskTimeline({ ...base, startedAt: d("2026-11-01"), expectedDays: null, legalDeadline: d("2026-11-20") })).toMatchObject({
      deadlineLabel: "1 day overdue",
      deadlineTone: "red",
    });
  });
  it("finished work is green and has no countdown", () => {
    const t = taskTimeline({ ...base, startedAt: d("2026-01-01"), expectedDays: 28, legalDeadline: d("2026-02-01"), finished: true });
    expect(t.dayTone).toBe("green");
    expect(t.deadlineLabel).toBeNull();
  });
});

function rule(key: string, value: string, from: string, to: string | null = null): TaxRule {
  return { key, name: key, value, unit: "fils", legalReference: "t", sourceUrl: null, effectiveFrom: d(from), effectiveTo: to ? d(to) : null, confirmedByTaxTeam: false };
}

describe("penaltyAtRisk", () => {
  const rules = [rule("ct.penalty.late_registration", "1000000", "2024-03-01"), rule("pen.late_filing.first", "100000", "2026-04-14")];
  it("shows the late registration penalty", () => {
    expect(penaltyAtRisk("CT-1.1", d("2026-12-01"), rules)).toMatchObject({ kind: "amount", text: "AED 10,000 if late" });
  });
  it("uses the rule in force on the deadline date: before 14 April 2026 the new penalties don't apply", () => {
    expect(penaltyAtRisk("CT-1.4", d("2026-04-14"), rules)).toMatchObject({ kind: "amount", fils: 100_000 });
    expect(penaltyAtRisk("CT-1.4", d("2026-04-13"), rules)).toEqual({ kind: "unknown", text: "Penalty rule for this date not loaded" });
  });
  it("says when a right is lost instead of a fine", () => {
    expect(penaltyAtRisk("VAT-2.7", d("2026-12-01"), rules).kind).toBe("right_lost");
  });
  it("late VAT deregistration: AED 1,000 per month late, capped at AED 10,000 (both from the rules)", () => {
    const vat = [rule("vat.penalty.late_deregistration_per_month", "100000", "2026-01-01"), rule("vat.penalty.late_deregistration_cap", "1000000", "2026-01-01")];
    expect(penaltyAtRisk("VAT-2.2", d("2026-12-01"), vat)).toMatchObject({ kind: "amount", fils: 100_000, text: "AED 1,000 per month if late, up to AED 10,000" });
  });
  it("advisory work has no penalty", () => {
    expect(penaltyAtRisk("CT-1.7", d("2026-12-01"), rules)).toEqual({ kind: "none" });
  });
});

describe("expectedEndFor (New task and the daily job agree)", () => {
  it("a return is expected by its legal deadline", () => {
    expect(expectedEndFor("return", null, isoDate("2026-10-01"), isoDate("2026-10-28"))).toBe("2026-10-28");
  });
  it("other trackers: started + their expected days; none without an expected time", () => {
    expect(expectedEndFor("deregistration", 120, isoDate("2026-01-01"), null)).toBe("2026-05-01");
    expect(expectedEndFor("advisory", null, isoDate("2026-01-01"), null)).toBeNull();
  });
});
