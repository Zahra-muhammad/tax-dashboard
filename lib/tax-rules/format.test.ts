import { describe, expect, it } from "vitest";
import { formatBasisPoints, formatRuleValue } from "./format";

describe("formatRuleValue", () => {
  it("shows each unit in plain words", () => {
    expect(formatRuleValue("37500000", "fils")).toBe("AED 375,000");
    expect(formatRuleValue("900", "basis_points")).toBe("9%");
    expect(formatRuleValue("9", "months")).toBe("9 months");
    expect(formatRuleValue("1", "months")).toBe("1 month");
    expect(formatRuleValue("20", "business_days")).toBe("20 business days");
    expect(formatRuleValue("2029-12-31", "date")).toBe("31 Dec 2029");
    expect(formatRuleValue("03-31", "month_day")).toBe("31 March");
    expect(formatRuleValue("750000000", "eur")).toBe("EUR 750,000,000");
    expect(formatRuleValue("false", "boolean")).toBe("No");
  });
  it("shows fractional percentages", () => {
    expect(formatBasisPoints(1400)).toBe("14%");
    expect(formatBasisPoints(117)).toBe("1.17%");
    expect(formatBasisPoints(50)).toBe("0.5%");
  });
});
