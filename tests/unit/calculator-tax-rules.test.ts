/**
 * Phase 8 tax-rule tests, run through the REAL calculator engine with its figures taken from
 * the seeded tax_rules table (never from a hand-typed copy and never from settings.ts):
 * the CT rate and 0% band, entertainment, the 75% loss cap, the interest cap, Small Business
 * Relief, the VAT checks, and the late-filing rule chosen by the date the return became late.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { compute, interestLimitation } from "@/lib/calculator/engine/compute";
import { deadlines, lateFilingPenalty } from "@/lib/calculator/engine/deadlines";
import { computeWithFlags } from "@/lib/calculator/engine/flags";
import { SETTING_DEFAULTS, SETTINGS, applySettings, settingValue } from "@/lib/calculator/engine/settings";
import type { ComputeInput, InvoiceLine, TaxLine } from "@/lib/calculator/engine/types";
import { computeVat } from "@/lib/calculator/engine/vat";
import { applyCalculatorSettings, withCalculatorSettings } from "@/lib/calculator/apply";
import { calculatorSettings, type CalculatorSettings } from "@/lib/calculator/rules";
import { isoDate } from "@/lib/tax-rules/dates";
import type { TaxRule } from "@/lib/tax-rules/rules";
import { seededRules } from "../fixtures-rules";

let rules: TaxRule[];
let fy2025: CalculatorSettings;
let fy2026: CalculatorSettings;

beforeAll(async () => {
  rules = await seededRules();
  fy2025 = calculatorSettings(rules, isoDate("2025-12-31"));
  fy2026 = calculatorSettings(rules, isoDate("2026-12-31"));
}, 180_000);

let n = 0;
const exp = (category: TaxLine["category"], amount: number): TaxLine => ({ key: `l${++n}`, account: category, category, balance: amount });
const inv = (p: Partial<InvoiceLine> & { number: string; net: number; vat: number }): InvoiceLine => ({
  key: `R!${++n}`,
  sheet: "R",
  row: n,
  party: "Supplier LLC",
  trnColumn: true,
  trn: "100200300400500",
  description: "",
  gross: p.net + p.vat,
  ...p,
});
const run = <T>(fn: () => T, s: CalculatorSettings = fy2026) => withCalculatorSettings(s, fn);

describe("the figures come from tax_rules", () => {
  it("uses the rule versions in force for the period, and puts the engine back afterwards", () => {
    expect(fy2026.missing).toEqual([]);
    expect(fy2026.values.rate).toBe(SETTING_DEFAULTS.rate);
    applySettings({ rate: 0.5 });
    run(() => expect(SETTINGS.rate).toBe(fy2026.values.rate));
    expect(settingValue("rate")).toBe(SETTING_DEFAULTS.rate); // reset, not the 0.5 set before
  });

  it("FY 2025 and FY 2024 use a rule for every figure, and say which version", () => {
    const fy2024 = calculatorSettings(rules, isoDate("2024-12-31"));
    expect(fy2025.missing).toEqual([]);
    expect(fy2024.missing).toEqual([]);
    const use = (s: CalculatorSettings, setting: string) => s.uses.find((u) => u.setting === setting);
    // VAT: the version from 1 Jan 2018 to 31 Dec 2025
    expect(use(fy2025, "vatRate")?.rule).toMatchObject({ key: "vat.rate.standard", effectiveFrom: "2018-01-01", effectiveTo: "2025-12-31", confirmed: false });
    expect(use(fy2026, "vatRate")?.rule).toMatchObject({ effectiveFrom: "2026-01-01", effectiveTo: null });
    // late payment, by the first day late: FY 2024 → 1 Oct 2025 (Cabinet Decision 75/2023, CT only);
    // FY 2025 → 1 Oct 2026 (Cabinet Decision 129/2025, all taxes)
    expect(use(fy2024, "penalties.latePaymentAnnualRate")).toMatchObject({ ruleKey: "ct.penalty.late_payment.annual_rate", onDate: "2025-10-01", value: SETTING_DEFAULTS["penalties.latePaymentAnnualRate"] });
    expect(use(fy2024, "penalties.latePaymentAnnualRate")?.rule?.legalReference).toBe("Cabinet Decision No. 75 of 2023");
    expect(use(fy2025, "penalties.latePaymentAnnualRate")).toMatchObject({ ruleKey: "pen.late_payment.annual_rate", onDate: "2026-10-01" });
    expect(use(fy2025, "penalties.latePaymentAnnualRate")?.rule?.legalReference).toBe("Cabinet Decision No. 129 of 2025");
  });

  it("before any rule is in force it says so, and never guesses (the built-in value is used)", () => {
    const early = calculatorSettings(rules, isoDate("2022-12-31"));
    expect(early.missing.map((m) => m.setting)).toContain("rate");
    expect(early.values.rate).toBeUndefined();
    expect(early.missing.find((m) => m.setting === "rate")?.value).toBe(SETTING_DEFAULTS.rate);
    // the VAT rate has been 5% since 2018
    expect(early.missing.map((m) => m.setting)).not.toContain("vatRate");
  });

  it("a refused value type is an error, not a silent change", () => {
    expect(() => applySettings({ rate: "nine" })).toThrow(/must be a number/);
    expect(() => applySettings({ "no.such": 1 })).toThrow(/Unknown setting/);
    applyCalculatorSettings(null);
  });
});

describe("corporate tax", () => {
  it("taxable income 1,000,000 → tax 56,250; 300,000 → 0", () => {
    run(() => {
      expect(compute({ pbt: 1_000_000, lines: [] }).tax).toBe(56_250);
      expect(compute({ pbt: 300_000, lines: [] }).tax).toBe(0);
    });
  });

  it("client entertainment of 20,000 adds back 10,000", () => {
    run(() => {
      const r = compute({ pbt: 500_000, lines: [exp("entertainment_client", 20_000)] });
      expect(r.addBacks.find((a) => a.ruleId === "AB-01")?.amount).toBe(10_000);
    });
  });

  it("losses offset at most 75% of taxable income", () => {
    run(() => {
      const r = compute({ pbt: 1_000_000, lines: [], lossesBF: [{ periodStart: "2024-01-01", amount: 1_500_000 }] });
      expect(r.loss.used).toBe(750_000);
      expect(r.taxableAfterLoss).toBe(250_000);
    });
  });

  it("net interest is capped at the greater of 30% of adjusted EBITDA or AED 12,000,000", () => {
    run(() => {
      expect(interestLimitation({ net: 20_000_000, adjustedEbitda: 40_000_000, periodYear: 2025 }).excess).toBe(8_000_000);
      expect(interestLimitation({ net: 11_000_000, adjustedEbitda: 1_000_000, periodYear: 2025 }).excess).toBe(0);
    });
  });

  const sbr = (periodEnd: string, revenue: number, legalForm: "mainland" | "qfzp" = "mainland"): ComputeInput => ({
    pbt: 800_000,
    revenue,
    lines: [],
    profile: { electSBR: true, periodEnd, priorPeriodsUnder3M: true, groupRevenue: 0, legalForm },
  });

  it("Small Business Relief: revenue 2.5M → tax 0; 3.2M → not allowed", () => {
    run(() => {
      expect(computeWithFlags(sbr("2026-12-31", 2_500_000)).result.tax).toBe(0);
      const over = computeWithFlags(sbr("2026-12-31", 3_200_000)).result;
      expect(over.sbr.eligible).toBe(false);
      expect(over.tax).toBeGreaterThan(0);
    });
  });

  it("Small Business Relief is refused for a period ending after 31 Dec 2029, and for a QFZP", () => {
    run(() => {
      const late = computeWithFlags(sbr("2030-12-31", 2_500_000));
      expect(late.result.sbr.eligible).toBe(false);
      expect(late.flags.some((f) => f.id === "SBR" && f.level === "HIGH")).toBe(true);
      expect(computeWithFlags(sbr("2026-12-31", 2_500_000, "qfzp")).result.sbr.applied).toBe(false);
    });
  });
});

describe("VAT checks", () => {
  it("flags a line at 4%, a missing supplier TRN and a duplicate invoice", () => {
    run(() => {
      const sales = [inv({ number: "S-1", net: 10_000, vat: 400, rate: 0.04 }), inv({ number: "S-2", net: 20_000, vat: 1_000, rate: 0.05 }), inv({ number: "S-2", net: 20_000, vat: 1_000, rate: 0.05 })];
      const purchases = [inv({ number: "P-1", party: "No TRN LLC", trn: undefined, net: 2_000, vat: 100, rate: 0.05 })];
      const v = computeVat(sales, purchases, {}, 50_000);
      const keys = v.flags.map((f) => f.key);
      expect(v.flags.find((f) => f.key === "VAT:rate-sales")?.message).toContain("S-1");
      expect(keys).toContain("VAT:trn");
      expect(keys).toContain("VAT:duplicates-sales");
      expect(v.inputHeld).toBe(100);
    });
  });
});

describe("late filing: the rule in force on the day the return became late", () => {
  it("late from 1 Oct 2026 (FY 2025): Cabinet Decision 129/2025, AED 1,000 the first time", () => {
    expect(fy2025.lateFilingRule).toMatchObject({ from: "2026-04-14", first: 1_000, repeat: 2_000, repeatWindowMonths: 24 });
    expect(fy2025.uses.filter((u) => u.status === "replaced").map((u) => u.ruleKey).sort()).toEqual(["pen.late_filing.per_month_after_12", "pen.late_filing.per_month_first_12"]);
    run(() => {
      const d = deadlines({ periodEnd: "2025-12-31", returnFiledDate: "2027-12-15", today: "2027-12-20" });
      expect(d.monthsLateFiling).toBe(15);
      expect(d.penalties.lateFiling).toBe(1_000);
      expect(d.notes.join(" ")).toMatch(/AED 2,000 if another return was filed late in the last 24 months/);
    }, fy2025);
  });

  it("late from 1 Oct 2025 (FY 2024): the older monthly rule, AED 500 a month then AED 1,000", () => {
    const fy2024 = calculatorSettings(rules, isoDate("2024-12-31"));
    expect(fy2024.lateFilingRule).toBeUndefined();
    expect(fy2024.values["penalties.lateFilingMonth1to12"]).toBe(500);
    run(() => expect(lateFilingPenalty(14, "2025-10-01")).toBe(12 * 500 + 2 * 1_000), fy2024);
  });
});
