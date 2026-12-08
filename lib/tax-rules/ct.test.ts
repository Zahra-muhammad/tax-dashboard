/**
 * Corporate Tax calculation, on the tax rules exactly as seeded by the
 * migrations (section 5A). Money in fils: AED 1 = 100.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { seededRules } from "../../tests/fixtures-rules";
import { computeCorporateTax, type CtInput, type CtLine } from "./ct";
import { isoDate } from "./dates";
import type { TaxRule } from "./rules";

let rules: TaxRule[];
beforeAll(async () => {
  rules = await seededRules();
}, 60_000);

const AED = (n: number) => n * 100;
const base: Omit<CtInput, "lines"> = {
  periodStart: isoDate("2025-01-01"),
  periodEnd: isoDate("2025-12-31"),
  elections: { sbr: false },
  earlierPeriodsWithinSbrLimit: true,
  isQfzp: false,
  mneGroupRevenueFils: null,
  lossesBroughtForwardFils: 0,
};

/** a P&L whose accounting profit is `profit` AED, with `revenue` AED of revenue */
function pnl(profit: number, revenue = Math.max(profit, 0) + 1_000_000, extra: CtLine[] = []): CtLine[] {
  const extraCost = extra.filter((l) => !["revenue", "other_income", "exempt_income", "interest_income"].includes(l.category)).reduce((s, l) => s + l.amountFils, 0);
  const extraIncome = extra.filter((l) => ["other_income", "exempt_income", "interest_income"].includes(l.category)).reduce((s, l) => s + l.amountFils, 0);
  return [
    { label: "Sales", amountFils: AED(revenue), category: "revenue" },
    { label: "Costs", amountFils: AED(revenue) - AED(profit) - extraCost + extraIncome, category: "expense" },
    ...extra,
  ];
}

function tax(input: Partial<CtInput> & { lines: CtLine[] }) {
  const r = computeCorporateTax({ ...base, ...input }, rules);
  if (!r.ok) throw new Error(r.error);
  return r;
}

describe("CT rate: 0% up to AED 375,000, 9% above", () => {
  it("taxable income AED 1,000,000 → tax AED 56,250", () => {
    const r = tax({ lines: pnl(1_000_000) });
    expect(r.taxableIncomeFils).toBe(AED(1_000_000));
    expect(r.taxFils).toBe(AED(56_250));
  });
  it("taxable income AED 300,000 → tax AED 0", () => {
    expect(tax({ lines: pnl(300_000) }).taxFils).toBe(0);
  });
  it("taxable income exactly AED 375,000 → tax 0; one fils more → 9% of that fils, rounded", () => {
    expect(tax({ lines: pnl(375_000) }).taxFils).toBe(0);
    const r = tax({ lines: [{ label: "Sales", amountFils: AED(375_000) + 6, category: "revenue" }] });
    expect(r.taxFils).toBe(1); // 6 fils × 9% = 0.54 fils → rounds half-up to 1
  });
  it("a loss gives no tax and is carried forward", () => {
    const r = tax({ lines: pnl(-50_000) });
    expect(r.taxFils).toBe(0);
    expect(r.lossesCarriedForwardFils).toBe(AED(50_000));
  });
});

describe("add-backs", () => {
  it("entertainment of AED 20,000 adds back AED 10,000", () => {
    const r = tax({ lines: pnl(500_000, 2_000_000, [{ label: "Client dinners", amountFils: AED(20_000), category: "entertainment" }]) });
    expect(r.steps.find((s) => s.key === "entertainment")?.amountFils).toBe(AED(10_000));
    expect(r.taxableIncomeFils).toBe(AED(510_000));
  });
  it("fines and penalties are added back in full; compensation for damages is not", () => {
    const r = tax({
      lines: pnl(500_000, 2_000_000, [
        { label: "Traffic fines", amountFils: AED(3_000), category: "fines_penalties" },
        { label: "Contract compensation", amountFils: AED(7_000), category: "compensation" },
      ]),
    });
    expect(r.steps.find((s) => s.key === "fines")?.amountFils).toBe(AED(3_000));
    expect(r.taxableIncomeFils).toBe(AED(503_000));
  });
  it("donations to non-qualifying bodies are added back; exempt income is removed", () => {
    const r = tax({
      lines: pnl(500_000, 2_000_000, [
        { label: "Donation", amountFils: AED(4_000), category: "donations_non_qualifying" },
        { label: "Dividends", amountFils: AED(50_000), category: "exempt_income" },
      ]),
    });
    expect(r.taxableIncomeFils).toBe(AED(500_000 + 4_000 - 50_000));
  });
});

describe("net interest cap: the greater of 30% of adjusted EBITDA or AED 12,000,000", () => {
  it("below AED 12,000,000 of net interest nothing is disallowed (the fixed cap is higher)", () => {
    const r = tax({ lines: pnl(1_000_000, 50_000_000, [{ label: "Loan interest", amountFils: AED(10_000_000), category: "interest_expense" }]) });
    expect(r.disallowedInterestCarriedForwardFils).toBe(0);
  });
  it("net interest above the cap is disallowed and carried forward", () => {
    // profit 10M after 20M interest and 5M depreciation → EBITDA 35M; 30% = 10.5M; cap = max(10.5M, 12M) = 12M; disallowed 8M
    const r = tax({
      lines: pnl(10_000_000, 200_000_000, [
        { label: "Interest", amountFils: AED(20_000_000), category: "interest_expense" },
        { label: "Depreciation", amountFils: AED(5_000_000), category: "depreciation" },
      ]),
    });
    expect(r.disallowedInterestCarriedForwardFils).toBe(AED(8_000_000));
    expect(r.disallowedInterestCarryForwardYears).toBe(10); // from the rule, up to 10 years
    expect(r.taxableIncomeFils).toBe(AED(18_000_000));
  });
  it("uses 30% of EBITDA when that is the greater figure", () => {
    // profit 60M after 30M interest → EBITDA 90M; 30% = 27M > 12M; disallowed 3M
    const r = tax({ lines: pnl(60_000_000, 500_000_000, [{ label: "Interest", amountFils: AED(30_000_000), category: "interest_expense" }]) });
    expect(r.disallowedInterestCarriedForwardFils).toBe(AED(3_000_000));
  });
});

describe("tax losses: up to 75% of taxable income", () => {
  it("losses can only cover 75% of taxable income", () => {
    const r = tax({ lines: pnl(1_000_000), lossesBroughtForwardFils: AED(5_000_000) });
    expect(r.lossesUsedFils).toBe(AED(750_000));
    expect(r.taxableIncomeFils).toBe(AED(250_000));
    expect(r.lossesCarriedForwardFils).toBe(AED(4_250_000));
  });
  it("losses exactly at the 75% cap are used in full", () => {
    const r = tax({ lines: pnl(1_000_000), lossesBroughtForwardFils: AED(750_000) });
    expect(r.lossesUsedFils).toBe(AED(750_000));
    expect(r.lossesCarriedForwardFils).toBe(0);
  });
  it("smaller losses are used in full", () => {
    expect(tax({ lines: pnl(1_000_000), lossesBroughtForwardFils: AED(100_000) }).taxableIncomeFils).toBe(AED(900_000));
  });
});

describe("Small Business Relief", () => {
  it("an SBR client with revenue AED 2.5M pays 0 tax", () => {
    const r = tax({ lines: pnl(1_200_000, 2_500_000), elections: { sbr: true } });
    expect(r.sbr.applied).toBe(true);
    expect(r.taxFils).toBe(0);
  });
  it("with revenue AED 3.2M SBR is not allowed and tax is due", () => {
    const r = tax({ lines: pnl(1_200_000, 3_200_000), elections: { sbr: true } });
    expect(r.sbr.applied).toBe(false);
    expect(r.sbr.reasons).toContain("Revenue is above the Small Business Relief limit.");
    expect(r.taxFils).toBe(AED(74_250));
  });
  it("revenue exactly AED 3,000,000 is allowed; AED 3,000,000.01 is not", () => {
    const at = (fils: number) => tax({ lines: [{ label: "Sales", amountFils: fils, category: "revenue" }], elections: { sbr: true } }).sbr.applied;
    expect(at(AED(3_000_000))).toBe(true);
    expect(at(AED(3_000_000) + 1)).toBe(false);
  });
  it("revenue AED 3,000,000 allowed vs AED 3,000,001 not allowed", () => {
    const at = (aed: number) => tax({ lines: [{ label: "Sales", amountFils: AED(aed), category: "revenue" }], elections: { sbr: true } }).sbr.applied;
    expect(at(3_000_000)).toBe(true);
    expect(at(3_000_001)).toBe(false);
  });
  it("a period ending 31 Dec 2029 is allowed; one ending 31 Dec 2030 is not", () => {
    const at = (start: string, end: string) => tax({ lines: pnl(500_000, 2_000_000), elections: { sbr: true }, periodStart: isoDate(start), periodEnd: isoDate(end) }).sbr;
    expect(at("2029-01-01", "2029-12-31").applied).toBe(true);
    const late = at("2030-01-01", "2030-12-31");
    expect(late.applied).toBe(false);
    expect(late.reasons).toContain("The tax period ends after the last date Small Business Relief is available.");
  });
  it("is refused for a Qualifying Free Zone Person, and for large multinational groups", () => {
    expect(tax({ lines: pnl(500_000, 2_000_000), elections: { sbr: true }, isQfzp: true }).sbr.reasons).toContain("Not available to a Qualifying Free Zone Person.");
    expect(tax({ lines: pnl(500_000, 2_000_000), elections: { sbr: true }, mneGroupRevenueFils: AED(3_150_000_000) }).sbr.applied).toBe(false);
    expect(tax({ lines: pnl(500_000, 2_000_000), elections: { sbr: true }, mneGroupRevenueFils: AED(3_149_999_999) }).sbr.applied).toBe(true);
  });
  it("needs every earlier period within the limit too, and is only applied when elected", () => {
    expect(tax({ lines: pnl(500_000, 2_000_000), elections: { sbr: true }, earlierPeriodsWithinSbrLimit: false }).sbr.applied).toBe(false);
    const notElected = tax({ lines: pnl(500_000, 2_000_000), elections: { sbr: false } });
    expect(notElected.sbr.eligible).toBe(true);
    expect(notElected.sbr.applied).toBe(false);
    expect(notElected.taxFils).toBe(AED(11_250));
  });
});

describe("Qualifying Free Zone Person", () => {
  it("0% on qualifying income, 9% on the rest, while it keeps QFZP status", () => {
    const r = tax({ lines: pnl(1_000_000, 10_000_000), isQfzp: true, qfzpQualifyingIncomeFils: AED(800_000), qfzpNonQualifyingRevenueFils: AED(400_000) });
    expect(r.qfzp.keepsStatus).toBe(true);
    expect(r.taxFils).toBe(AED(18_000)); // 9% of AED 200,000
  });
  it("loses QFZP status above the lower of 5% of revenue or AED 5,000,000, and the normal rates apply", () => {
    const r = tax({ lines: pnl(1_000_000, 10_000_000), isQfzp: true, qfzpQualifyingIncomeFils: AED(800_000), qfzpNonQualifyingRevenueFils: AED(500_001) });
    expect(r.qfzp.keepsStatus).toBe(false);
    expect(r.taxFils).toBe(AED(56_250));
  });
});

describe("rules", () => {
  it("never guesses: no rule in force for the period means an error, not a number", () => {
    const r = computeCorporateTax({ ...base, periodStart: isoDate("2022-01-01"), periodEnd: isoDate("2022-12-31"), lines: pnl(1_000_000) }, rules);
    expect(r.ok).toBe(false);
  });
  it("reports which rules used are not yet confirmed by the tax team", () => {
    expect(tax({ lines: pnl(1_000_000) }).unconfirmedRules).toContain("ct.rate.standard");
  });
});
