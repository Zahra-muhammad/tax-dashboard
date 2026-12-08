import { describe, expect, it } from "vitest";
import { parseHolidayLines } from "@/lib/holidays";

describe("pasting the public holiday list", () => {
  it("reads one holiday per line", () => {
    expect(parseHolidayLines("2027-01-01 New Year's Day\n\n2027-12-02, National Day")).toEqual([
      { date: "2027-01-01", name: "New Year's Day" },
      { date: "2027-12-02", name: "National Day" },
    ]);
  });
  it("refuses impossible dates with the line number", () => {
    expect(parseHolidayLines("2027-01-01 A\n2027-02-30 B")).toEqual({ error: 'Line 2: use "YYYY-MM-DD Name".' });
  });
});
