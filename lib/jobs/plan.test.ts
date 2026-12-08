import { describe, expect, it } from "vitest";
import { isoDate } from "../tax-rules/dates";
import { clientDocThresholdsReached, duePeriods, followUpBucket, newThresholds, staffDeadlineThresholdsReached } from "./plan";

const d = isoDate;

describe("repeating work", () => {
  it("creates the VAT period the day after it ends, then moves to the next", () => {
    const r = duePeriods({ frequency: "quarterly", nextRun: d("2027-01-01"), vatStartMonth: 1 }, d("2027-01-01"));
    expect(r.periods.map((p) => p.label)).toEqual(["Oct–Dec 2026"]);
    expect(r.nextRun).toBe("2027-04-01");
  });
  it("nothing is due before next_run", () => {
    expect(duePeriods({ frequency: "monthly", nextRun: d("2026-12-01"), vatStartMonth: 1 }, d("2026-11-30")).periods).toEqual([]);
  });
  it("catches up if the job missed some days", () => {
    const r = duePeriods({ frequency: "monthly", nextRun: d("2026-11-01"), vatStartMonth: 1 }, d("2027-01-05"));
    expect(r.periods.map((p) => p.label)).toEqual(["Oct 2026", "Nov 2026", "Dec 2026"]);
    expect(r.nextRun).toBe("2027-02-01");
  });
  it("a CT return is created the day after the financial year ends", () => {
    const r = duePeriods({ frequency: "yearly", nextRun: d("2027-01-01"), vatStartMonth: null }, d("2027-01-01"));
    expect(r.periods).toEqual([{ start: "2026-01-01", end: "2026-12-31", label: "FY 2026" }]);
    expect(r.nextRun).toBe("2028-01-01");
  });
});

describe("reminder thresholds", () => {
  it("client reminders on day 3, 7 and 14", () => {
    expect(clientDocThresholdsReached(d("2026-11-01"), d("2026-11-03"), [3, 7, 14])).toEqual([]);
    expect(clientDocThresholdsReached(d("2026-11-01"), d("2026-11-04"), [3, 7, 14])).toEqual([3]);
    expect(clientDocThresholdsReached(d("2026-11-01"), d("2026-11-15"), [3, 7, 14])).toEqual([3, 7, 14]);
  });
  it("staff reminders 14, 7 and 1 days before the deadline", () => {
    expect(staffDeadlineThresholdsReached(d("2026-12-01"), d("2026-11-17"), [14, 7, 1])).toEqual([14]);
    expect(staffDeadlineThresholdsReached(d("2026-12-01"), d("2026-11-30"), [14, 7, 1])).toEqual([14, 7, 1]);
    expect(staffDeadlineThresholdsReached(d("2026-12-01"), d("2026-12-02"), [14, 7, 1])).toEqual([]);
  });
  it("records every reached threshold but sends only the most urgent one, once", () => {
    expect(newThresholds([3, 7], new Set(), "max")).toEqual({ record: [3, 7], send: 7 });
    expect(newThresholds([3, 7, 14], new Set([3, 7]), "max")).toEqual({ record: [14], send: 14 });
    expect(newThresholds([3, 7], new Set([3, 7]), "max")).toEqual({ record: [], send: null });
    expect(newThresholds([14, 7], new Set([14]), "min")).toEqual({ record: [7], send: 7 });
  });
  it("deregistration follow-up every 14 days", () => {
    expect(followUpBucket(d("2026-11-01"), d("2026-11-14"), 14)).toBe(0);
    expect(followUpBucket(d("2026-11-01"), d("2026-11-15"), 14)).toBe(1);
    expect(followUpBucket(d("2026-11-01"), d("2026-11-29"), 14)).toBe(2);
  });
});
