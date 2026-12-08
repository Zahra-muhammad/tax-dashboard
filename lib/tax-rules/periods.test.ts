import { describe, expect, it } from "vitest";
import { isoDate } from "./dates";
import { financialYearEnding, lastEndedFinancialYear, lastEndedVatPeriod, nextFinancialYear, nextVatPeriod, vatPeriodContaining } from "./periods";

const d = isoDate;

describe("VAT periods (the client's own FTA periods)", () => {
  it("quarterly from January: Jan–Mar, Apr–Jun…", () => {
    expect(vatPeriodContaining(d("2026-11-21"), "quarterly", 1)).toEqual({ start: "2026-10-01", end: "2026-12-31", label: "Oct–Dec 2026" });
  });
  it("quarterly from February: Feb–Apr, May–Jul, Aug–Oct, Nov–Jan (across the year end)", () => {
    expect(vatPeriodContaining(d("2026-11-21"), "quarterly", 2)).toEqual({ start: "2026-11-01", end: "2027-01-31", label: "Nov 2026–Jan 2027" });
    expect(vatPeriodContaining(d("2026-10-31"), "quarterly", 2)).toEqual({ start: "2026-08-01", end: "2026-10-31", label: "Aug–Oct 2026" });
  });
  it("monthly", () => {
    expect(vatPeriodContaining(d("2028-02-10"), "monthly", 1)).toEqual({ start: "2028-02-01", end: "2028-02-29", label: "Feb 2028" });
  });
  it("finds the period that has just ended", () => {
    expect(lastEndedVatPeriod(d("2026-11-21"), "quarterly", 2).label).toBe("Aug–Oct 2026");
    expect(lastEndedVatPeriod(d("2026-11-01"), "quarterly", 2).label).toBe("Aug–Oct 2026");
    expect(lastEndedVatPeriod(d("2026-11-21"), "monthly", 1).label).toBe("Oct 2026");
    // on the last day of a period, that period hasn't ended yet
    expect(lastEndedVatPeriod(d("2026-12-31"), "quarterly", 1).label).toBe("Jul–Sep 2026");
  });
  it("steps to the next period", () => {
    expect(nextVatPeriod(d("2026-10-31"), "quarterly", 2).label).toBe("Nov 2026–Jan 2027");
    expect(nextVatPeriod(d("2026-12-31"), "monthly", 1).label).toBe("Jan 2027");
  });
});

describe("financial years (Corporate Tax periods)", () => {
  it("calendar year", () => {
    expect(lastEndedFinancialYear(d("2026-11-21"), 12, 31)).toEqual({ start: "2025-01-01", end: "2025-12-31", label: "FY 2025" });
  });
  it("year ending 31 March", () => {
    expect(lastEndedFinancialYear(d("2026-11-21"), 3, 31)).toEqual({ start: "2025-04-01", end: "2026-03-31", label: "FY 2025/26" });
  });
  it("on the year-end day itself, that year hasn't ended yet", () => {
    expect(lastEndedFinancialYear(d("2026-12-31"), 12, 31).label).toBe("FY 2025");
  });
  it("a February year end follows leap years", () => {
    expect(financialYearEnding(d("2028-02-29"))).toEqual({ start: "2027-03-01", end: "2028-02-29", label: "FY 2027/28" });
    expect(nextFinancialYear(d("2028-02-29")).end).toBe("2029-02-28");
    expect(nextFinancialYear(d("2027-02-28")).end).toBe("2028-02-29");
  });
  it("steps to the next year", () => {
    expect(nextFinancialYear(d("2025-12-31"))).toEqual({ start: "2026-01-01", end: "2026-12-31", label: "FY 2026" });
  });
});
