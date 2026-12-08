import { describe, expect, it } from "vitest";
import {
  UAE_WEEKEND,
  addBusinessDays,
  addDays,
  addMonths,
  daysBetween,
  dubaiToday,
  isIsoDate,
  isWorkingDay,
  isoDate,
  isoWeekday,
  type WorkingCalendar,
} from "./dates";

const d = isoDate;
const noHolidays: WorkingCalendar = { holidays: new Set(), weekend: UAE_WEEKEND };

describe("isoDate", () => {
  it("accepts real dates only", () => {
    expect(isIsoDate("2026-02-28")).toBe(true);
    expect(isIsoDate("2028-02-29")).toBe(true); // leap year
    expect(isIsoDate("2026-02-29")).toBe(false);
    expect(isIsoDate("2026-04-31")).toBe(false);
    expect(isIsoDate("2026-13-01")).toBe(false);
    expect(isIsoDate("26-1-1")).toBe(false);
    expect(() => isoDate("2026-02-30")).toThrow();
  });
});

describe("addMonths (end-of-month aware)", () => {
  it("9 months after 31 Dec 2025 = 30 Sep 2026 (CT return, FYE 31 Dec)", () => {
    expect(addMonths(d("2025-12-31"), 9)).toBe("2026-09-30");
  });
  it("9 months after 31 March = 31 December", () => {
    expect(addMonths(d("2026-03-31"), 9)).toBe("2026-12-31");
  });
  it("9 months after 30 June = 31 March (30 June is a month end)", () => {
    expect(addMonths(d("2026-06-30"), 9)).toBe("2027-03-31");
  });
  it("3 months after 30 November = 28 February, or 29 in a leap year", () => {
    expect(addMonths(d("2026-11-30"), 3)).toBe("2027-02-28");
    expect(addMonths(d("2027-11-30"), 3)).toBe("2028-02-29");
  });
  it("from 29 February (a month end) lands on month ends", () => {
    expect(addMonths(d("2028-02-29"), 12)).toBe("2029-02-28");
    expect(addMonths(d("2028-02-29"), 1)).toBe("2028-03-31");
  });
  it("a mid-month date keeps its day; a day that doesn't exist is clamped", () => {
    expect(addMonths(d("2026-01-15"), 3)).toBe("2026-04-15");
    expect(addMonths(d("2026-01-30"), 1)).toBe("2026-02-28");
    expect(addMonths(d("2026-01-31"), 1)).toBe("2026-02-28");
  });
  it("crosses years both ways", () => {
    expect(addMonths(d("2026-10-31"), 15)).toBe("2028-01-31");
    expect(addMonths(d("2026-03-31"), -1)).toBe("2026-02-28");
  });
});

describe("addDays (counting starts the day after the event)", () => {
  it("28 days after the end of Q1 = 28 April", () => {
    expect(addDays(d("2026-03-31"), 28)).toBe("2026-04-28");
  });
  it("crosses a leap day", () => {
    expect(addDays(d("2028-02-28"), 1)).toBe("2028-02-29");
    expect(addDays(d("2028-02-28"), 2)).toBe("2028-03-01");
  });
  it("crosses the year end", () => {
    expect(addDays(d("2026-12-31"), 1)).toBe("2027-01-01");
  });
});

describe("business days", () => {
  it("knows the UAE weekend is Saturday and Sunday", () => {
    expect(isoWeekday(d("2026-11-20"))).toBe(5); // Friday
    expect(isoWeekday(d("2026-11-21"))).toBe(6); // Saturday
    expect(isWorkingDay(d("2026-11-20"), noHolidays)).toBe(true);
    expect(isWorkingDay(d("2026-11-21"), noHolidays)).toBe(false);
    expect(isWorkingDay(d("2026-11-22"), noHolidays)).toBe(false);
  });

  it("skips weekends: 1 business day after Friday is Monday", () => {
    expect(addBusinessDays(d("2026-11-20"), 1, noHolidays)).toBe("2026-11-23");
  });

  it("20 business days after Fri 20 Nov 2026 with no holidays = Fri 18 Dec 2026", () => {
    expect(addBusinessDays(d("2026-11-20"), 20, noHolidays)).toBe("2026-12-18");
  });

  it("skips public holidays, including ones right before the deadline", () => {
    // test-only holidays (not official dates)
    const cal: WorkingCalendar = { holidays: new Set(["2026-12-17", "2026-12-18"]), weekend: UAE_WEEKEND };
    expect(addBusinessDays(d("2026-11-20"), 20, cal)).toBe("2026-12-22");
  });

  it("an event on a weekend starts counting on the next working day", () => {
    expect(addBusinessDays(d("2026-11-21"), 1, noHolidays)).toBe("2026-11-23");
  });

  it("0 business days is the event date itself", () => {
    expect(addBusinessDays(d("2026-11-20"), 0, noHolidays)).toBe("2026-11-20");
  });
});

describe("daysBetween", () => {
  it("counts whole calendar days", () => {
    expect(daysBetween(d("2026-07-13"), d("2026-11-21"))).toBe(131);
    expect(daysBetween(d("2026-11-21"), d("2026-11-21"))).toBe(0);
    expect(daysBetween(d("2026-11-21"), d("2026-11-20"))).toBe(-1);
  });
});

describe("dubaiToday", () => {
  it("is already tomorrow in Dubai at 21:00 UTC", () => {
    expect(dubaiToday(new Date("2026-11-21T21:00:00Z"))).toBe("2026-11-22");
    expect(dubaiToday(new Date("2026-11-21T19:59:59Z"))).toBe("2026-11-21");
  });
});
