import { describe, expect, it } from "vitest";
import { formatAed, parseAedToFils, sumFils, vatHalfUp } from "./money";

describe("formatAed", () => {
  it("shows whole dirhams with thousands separators", () => {
    expect(formatAed(1_250_000)).toBe("AED 12,500");
    expect(formatAed(0)).toBe("AED 0");
    expect(formatAed(37_500_000)).toBe("AED 375,000");
  });
  it("shows fils only when there are some", () => {
    expect(formatAed(1_250_050)).toBe("AED 12,500.50");
    expect(formatAed(5)).toBe("AED 0.05");
  });
  it("handles negatives", () => {
    expect(formatAed(-100_000)).toBe("-AED 1,000");
  });
  it("refuses fractions of a fils", () => {
    expect(() => formatAed(1.5)).toThrow();
  });
});

describe("parseAedToFils", () => {
  it("parses typed amounts without floating point", () => {
    expect(parseAedToFils("12,500")).toBe(1_250_000);
    expect(parseAedToFils("AED 1,000.25")).toBe(100_025);
    expect(parseAedToFils("0.1")).toBe(10);
    expect(parseAedToFils("0.29")).toBe(29); // 0.29 * 100 is 28.999... in floating point
  });
  it("rejects nonsense and more than 2 decimals", () => {
    expect(parseAedToFils("abc")).toBeNull();
    expect(parseAedToFils("1.234")).toBeNull();
    expect(parseAedToFils("")).toBeNull();
  });
});

describe("vatHalfUp", () => {
  it("5% of AED 11,000 = AED 550", () => {
    expect(vatHalfUp(1_100_000, 500)).toBe(55_000);
  });
  it("rounds half up to the fils", () => {
    expect(vatHalfUp(1001, 500)).toBe(50); // 50.05 -> 50
    expect(vatHalfUp(1010, 500)).toBe(51); // 50.5  -> 51 (half rounds up)
    expect(vatHalfUp(1009, 500)).toBe(50); // 50.45 -> 50
  });
  it("is worked out once on the total, not per line", () => {
    // three lines of AED 0.10: per-line VAT would be 3 x 0.5 fils -> 3 x 1 = 3 fils; on the total it is 1.5 -> 2 fils
    expect(vatHalfUp(sumFils([10, 10, 10]), 500)).toBe(2);
  });
  it("stays exact for very large amounts", () => {
    expect(vatHalfUp(9_000_000_000_000, 500)).toBe(450_000_000_000);
  });
});
