import { describe, expect, it } from "vitest";
import { parseRuleInput } from "./input";

describe("parseRuleInput", () => {
  it("converts typed values to stored units without floating point", () => {
    expect(parseRuleInput("fils", "375,000")).toBe("37500000");
    expect(parseRuleInput("basis_points", "9")).toBe("900");
    expect(parseRuleInput("basis_points", "9%")).toBe("900");
    expect(parseRuleInput("basis_points", "1.25")).toBe("125");
    expect(parseRuleInput("basis_points", "0.5")).toBe("50");
    expect(parseRuleInput("months", "9")).toBe("9");
    expect(parseRuleInput("date", "2029-12-31")).toBe("2029-12-31");
    expect(parseRuleInput("month_day", "03-31")).toBe("03-31");
    expect(parseRuleInput("boolean", "false")).toBe("false");
  });
  it("refuses values that don't fit the unit", () => {
    expect(() => parseRuleInput("basis_points", "9.125")).toThrow();
    expect(() => parseRuleInput("months", "9.5")).toThrow();
    expect(() => parseRuleInput("date", "2029-02-30")).toThrow();
    expect(() => parseRuleInput("fils", "-5")).toThrow();
    expect(() => parseRuleInput("boolean", "maybe")).toThrow();
  });
});
