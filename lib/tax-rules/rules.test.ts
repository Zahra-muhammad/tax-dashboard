import { describe, expect, it } from "vitest";
import { isoDate } from "./dates";
import { booleanValue, dateValue, intValue, ruleInForce, type TaxRule } from "./rules";

function rule(partial: Partial<TaxRule> & Pick<TaxRule, "key" | "value" | "unit" | "effectiveFrom">): TaxRule {
  return {
    name: partial.key,
    legalReference: "test",
    sourceUrl: null,
    effectiveTo: null,
    confirmedByTaxTeam: false,
    ...partial,
  };
}

// Test-only figures to check version picking (not real penalty amounts).
const rules: TaxRule[] = [
  rule({ key: "pen.example", value: "200", unit: "fils", effectiveFrom: isoDate("2020-01-01"), effectiveTo: isoDate("2026-04-13") }),
  rule({ key: "pen.example", value: "100", unit: "fils", effectiveFrom: isoDate("2026-04-14") }),
  rule({ key: "ct.sbr.period_end_on_or_before", value: "2029-12-31", unit: "date", effectiveFrom: isoDate("2023-06-01") }),
  rule({ key: "vat.reverse_charge.self_invoicing_required", value: "false", unit: "boolean", effectiveFrom: isoDate("2026-01-01") }),
];

describe("ruleInForce", () => {
  it("uses the version in force on the date, not the latest one (period straddling 14 April 2026)", () => {
    expect(ruleInForce(rules, "pen.example", isoDate("2026-04-13"))?.value).toBe("200");
    expect(ruleInForce(rules, "pen.example", isoDate("2026-04-14"))?.value).toBe("100");
    expect(ruleInForce(rules, "pen.example", isoDate("2027-01-01"))?.value).toBe("100");
  });

  it("returns null (never a guess) when no version covers the date", () => {
    expect(ruleInForce(rules, "pen.example", isoDate("2019-12-31"))).toBeNull();
    expect(ruleInForce(rules, "vat.reverse_charge.self_invoicing_required", isoDate("2025-12-31"))).toBeNull();
    expect(ruleInForce(rules, "does.not.exist", isoDate("2026-01-01"))).toBeNull();
  });

  it("refuses to choose between overlapping versions", () => {
    const overlapping = [
      rule({ key: "x", value: "1", unit: "count", effectiveFrom: isoDate("2026-01-01") }),
      rule({ key: "x", value: "2", unit: "count", effectiveFrom: isoDate("2026-06-01") }),
    ];
    expect(() => ruleInForce(overlapping, "x", isoDate("2026-07-01"))).toThrow(/More than one version/);
  });
});

describe("typed values", () => {
  it("reads integers, dates and booleans and checks the unit", () => {
    const pen = ruleInForce(rules, "pen.example", isoDate("2026-05-01"));
    const sbr = ruleInForce(rules, "ct.sbr.period_end_on_or_before", isoDate("2026-05-01"));
    const rc = ruleInForce(rules, "vat.reverse_charge.self_invoicing_required", isoDate("2026-05-01"));
    if (!pen || !sbr || !rc) throw new Error("missing test rule");
    expect(intValue(pen, "fils")).toBe(100);
    expect(dateValue(sbr)).toBe("2029-12-31");
    expect(booleanValue(rc)).toBe(false);
    expect(() => intValue(pen, "months")).toThrow(/expected months/);
    expect(() => dateValue(pen)).toThrow(/expected date/);
  });
});
