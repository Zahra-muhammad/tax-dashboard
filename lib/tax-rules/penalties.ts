/**
 * "Penalty at risk" for work that is about to miss its deadline, shown on the
 * slip board ("AED 10,000 if late"). Uses the penalty rule in force ON THE
 * DEADLINE DATE (a deadline before 14 April 2026 uses the older rules, which
 * are not loaded yet, so it says so instead of guessing). Pure function.
 */
import { formatAed } from "../money";
import type { IsoDate } from "./dates";
import { intValue, ruleInForce, type TaxRule } from "./rules";

export type PenaltyAtRisk =
  | { kind: "amount"; fils: number; text: string; ruleKey: string; confirmed: boolean }
  | { kind: "right_lost"; text: string }
  | { kind: "unknown"; text: string }
  | { kind: "none" };

/** Which penalty applies when each service misses its legal deadline. */
const PENALTY_FOR_SERVICE: Record<string, string> = {
  "CT-1.1": "ct.penalty.late_registration",
  "VAT-2.1": "vat.penalty.late_registration",
  "VAT-2.2": "vat.penalty.late_deregistration_per_month",
  "CT-1.3": "pen.tax_record_update.first",
  "VAT-2.3": "pen.tax_record_update.first",
  "CT-1.4": "pen.late_filing.first",
  "VAT-2.4": "pen.late_filing.first",
};

const RIGHT_LOST: Record<string, string> = {
  "CT-1.5": "Right to ask for reconsideration lost if late",
  "VAT-2.7": "Right to ask for reconsideration lost if late",
  "VAT-2.5": "Right to the refund expires if late",
};

export function penaltyAtRisk(serviceCode: string, deadline: IsoDate | null, rules: readonly TaxRule[]): PenaltyAtRisk {
  if (RIGHT_LOST[serviceCode]) return { kind: "right_lost", text: RIGHT_LOST[serviceCode] as string };
  const key = PENALTY_FOR_SERVICE[serviceCode];
  if (!key || !deadline) return { kind: "none" };
  const rule = ruleInForce(rules, key, deadline);
  if (!rule) return { kind: "unknown", text: "Penalty rule for this date not loaded" };
  const fils = intValue(rule, "fils");
  if (key === "vat.penalty.late_deregistration_per_month") {
    // AED 1,000 for each month late, capped (the cap is its own rule)
    const cap = ruleInForce(rules, "vat.penalty.late_deregistration_cap", deadline);
    const capText = cap ? `, up to ${formatAed(intValue(cap, "fils"))}` : "";
    return { kind: "amount", fils, text: `${formatAed(fils)} per month if late${capText}`, ruleKey: rule.key, confirmed: rule.confirmedByTaxTeam && (cap?.confirmedByTaxTeam ?? true) };
  }
  const suffix = key.endsWith(".first") ? " if late (more if repeated)" : " if late";
  return { kind: "amount", fils, text: `${formatAed(fils)}${suffix}`, ruleKey: rule.key, confirmed: rule.confirmedByTaxTeam };
}
