/** Figures that count up on screen: the number is found in the text and every step is written the same way. */
import { describe, expect, it } from "vitest";
import { numberInText, writeLike } from "@/lib/motion/count";

describe("numberInText", () => {
  it("finds the number and the words around it", () => {
    expect(numberInText("AED 13,000")).toEqual({ before: "AED ", after: "", value: 13_000, decimals: 0, grouped: true });
    expect(numberInText("44,500.00")).toMatchObject({ value: 44_500, decimals: 2, grouped: true });
    expect(numberInText("12 overdue")).toMatchObject({ before: "", after: " overdue", value: 12, grouped: true });
    expect(numberInText("-1,250.50")).toMatchObject({ value: -1250.5, decimals: 2 });
  });

  it("takes the first number only (the rest stays as written)", () => {
    expect(numberInText("6,500.00 · 400.00")).toMatchObject({ value: 6500, after: " · 400.00" });
  });

  it("a big number written without commas (a year) keeps no commas", () => {
    expect(numberInText("FY 2025")).toMatchObject({ value: 2025, grouped: false });
  });

  it("no number: nothing to count", () => {
    expect(numberInText("No client name yet")).toBeNull();
    expect(numberInText("")).toBeNull();
  });
});

describe("writeLike", () => {
  it("writes a step of the count like the final figure", () => {
    expect(writeLike(8_775.4, numberInText("AED 17,550")!)).toBe("AED 8,775");
    expect(writeLike(1_234.567, numberInText("AED 0.00")!)).toBe("AED 1,234.57");
    expect(writeLike(0, numberInText("44,500.00")!)).toBe("0.00");
    expect(writeLike(1_000.4, numberInText("FY 2025")!)).toBe("FY 1000");
    expect(writeLike(-625.25, numberInText("-1,250.50")!)).toBe("-625.25");
  });

  it("the last step is exactly the figure", () => {
    for (const text of ["AED 13,000", "44,500.00", "12", "-1,250.50", "AED 2,850,000"]) {
      const n = numberInText(text)!;
      expect(writeLike(n.value, n)).toBe(text);
    }
  });
});
