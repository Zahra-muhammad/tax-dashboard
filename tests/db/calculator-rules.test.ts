/**
 * Phase 8: the calculator's tax figures come from tax_rules. settings.ts stays only as the
 * fallback the calculator's own tests use, so it must never drift from the database:
 * every value in settings.ts equals the seeded tax_rules value it maps to.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { SETTING_DEFAULTS, settingKeys } from "@/lib/calculator/engine/settings";
import { CALCULATOR_RULE_MAP } from "@/lib/calculator/rules";
import { isoDate } from "@/lib/tax-rules/dates";
import type { ReferenceStatus, RuleUnit, TaxRule } from "@/lib/tax-rules/rules";
import { CALCULATOR_ONLY, EARLIER_VERSIONS } from "../legal/calculator-rules";
import { NAMED_REFERENCES, TAX_TEAM_REFERENCES } from "../legal/section-5a";
import { createTestDb } from "./harness";

let rules: TaxRule[];

beforeAll(async () => {
  const db = await createTestDb();
  const res = await db.query<{
    key: string;
    name: string;
    value: string;
    unit: RuleUnit;
    legal_reference: string;
    source_url: string | null;
    effective_from: string;
    effective_to: string | null;
    confirmed_by_tax_team: boolean;
    reference_status: ReferenceStatus;
  }>(`select key, name, value, unit, legal_reference, source_url, effective_from::text, effective_to::text, confirmed_by_tax_team, reference_status from public.tax_rules where archived_at is null`);
  rules = res.rows.map((r) => ({
    key: r.key,
    name: r.name,
    value: r.value,
    unit: r.unit,
    legalReference: r.legal_reference,
    sourceUrl: r.source_url,
    effectiveFrom: isoDate(r.effective_from),
    effectiveTo: r.effective_to ? isoDate(r.effective_to) : null,
    confirmedByTaxTeam: r.confirmed_by_tax_team,
    referenceStatus: r.reference_status,
  }));
  await db.close();
}, 180_000);

describe("settings.ts never drifts from tax_rules", () => {
  it("maps every engine setting to exactly one tax rule", () => {
    expect(CALCULATOR_RULE_MAP.map((m) => m.setting).sort()).toEqual(settingKeys().sort());
    expect(new Set(CALCULATOR_RULE_MAP.map((m) => m.ruleKey)).size).toBe(CALCULATOR_RULE_MAP.length);
  });

  for (const m of CALCULATOR_RULE_MAP) {
    it(`${m.setting} = ${[m.ruleKey, ...(m.olderKeys ?? [])].join(" / ")} (every version)`, () => {
      const keys = [m.ruleKey, ...(m.olderKeys ?? [])];
      for (const key of keys) expect(rules.some((r) => r.key === key), `${key} is seeded`).toBe(true);
      const versions = rules.filter((r) => keys.includes(r.key));
      for (const v of versions) expect(m.convert(v), `${m.ruleKey} from ${v.effectiveFrom}`).toBe(SETTING_DEFAULTS[m.setting]);
    });
  }
});

describe("the 16 calculator-only numbers", () => {
  it("carry the tax team's answers (8 Dec 2026): 15 references checked, the audit threshold still to check, none confirmed", () => {
    const calculatorKeys = new Set(CALCULATOR_ONLY.map((r) => r.key));
    const mine = rules.filter((r) => calculatorKeys.has(r.key));
    expect(mine).toHaveLength(16);
    expect(mine.filter((r) => r.referenceStatus !== "stated").map((r) => [r.key, r.referenceStatus])).toEqual([["ct.audit.revenue_threshold", "check_reference"]]);
    expect(mine.every((r) => !r.confirmedByTaxTeam && r.legalReference.length > 0)).toBe(true);
    // every other flagged rule is a reference still to be checked (named 28 Nov 2026, or from the tax team's answers)
    const stillToCheck = new Set([
      ...NAMED_REFERENCES.map((r) => r.key),
      ...[...EARLIER_VERSIONS, ...TAX_TEAM_REFERENCES].filter((r) => r.referenceStatus !== "stated").map((r) => r.key),
    ]);
    expect(rules.filter((r) => r.referenceStatus !== "stated" && !calculatorKeys.has(r.key) && !stillToCheck.has(r.key))).toEqual([]);
    // every one of them is a rule the calculator uses
    const used = new Set(CALCULATOR_RULE_MAP.map((m) => m.ruleKey));
    expect(mine.filter((r) => !used.has(r.key))).toEqual([]);
  });
});
