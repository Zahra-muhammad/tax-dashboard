/**
 * Tax rules as plain data, picked by date. Pure functions, no database.
 *
 * The numbers come from the `tax_rules` table (section 5A). A deadline or
 * calculation always uses the version IN FORCE on the relevant date (for
 * example the end of the tax period, or the date of the event) and never
 * "the latest". If no version covers that date, the answer is `null`, and the
 * app shows "Enter deadline manually" instead of guessing.
 */
import { compareDates, isIsoDate, type IsoDate } from "./dates";

export type RuleUnit =
  | "fils"
  | "basis_points"
  | "months"
  | "years"
  | "days"
  | "business_days"
  | "count"
  | "date"
  | "month_day"
  | "eur"
  | "boolean";

/**
 * How far the legal reference has been checked:
 * - stated: as given by FinApt (section 5A of the brief, or the user's own instruction); the default
 * - check_reference: added for the calculator; the tax team still has to check the article
 * - source_missing: no legal reference yet; the tax team supplies it before go-live
 */
export type ReferenceStatus = "stated" | "check_reference" | "source_missing";

export const REFERENCE_STATUS_LABEL: Record<ReferenceStatus, string | null> = {
  stated: null,
  check_reference: "Check reference",
  source_missing: "Source missing",
};

export interface TaxRule {
  id?: string;
  key: string;
  name: string;
  value: string;
  unit: RuleUnit;
  legalReference: string;
  sourceUrl: string | null;
  effectiveFrom: IsoDate;
  effectiveTo: IsoDate | null;
  confirmedByTaxTeam: boolean;
  referenceStatus?: ReferenceStatus;
}

/** The version of `key` in force on `onDate`, or null when there is none. */
export function ruleInForce(rules: readonly TaxRule[], key: string, onDate: IsoDate): TaxRule | null {
  const matches = rules.filter(
    (r) =>
      r.key === key &&
      compareDates(r.effectiveFrom, onDate) <= 0 &&
      (r.effectiveTo === null || compareDates(onDate, r.effectiveTo) <= 0),
  );
  if (matches.length > 1) {
    // The database forbids overlapping versions; if it ever happens, refuse to guess.
    throw new Error(`More than one version of tax rule "${key}" is in force on ${onDate}.`);
  }
  return matches[0] ?? null;
}

function wrongUnit(rule: TaxRule, expected: string): never {
  throw new Error(`Tax rule "${rule.key}" is in ${rule.unit}, expected ${expected}.`);
}

/** A whole-number rule value (fils, basis points, months, days ...). */
export function intValue(rule: TaxRule, ...units: RuleUnit[]): number {
  if (!units.includes(rule.unit)) wrongUnit(rule, units.join(" or "));
  if (!/^-?\d+$/.test(rule.value)) throw new Error(`Tax rule "${rule.key}" has a non-integer value.`);
  const n = Number(rule.value);
  if (!Number.isSafeInteger(n)) throw new Error(`Tax rule "${rule.key}" is too large.`);
  return n;
}

export function dateValue(rule: TaxRule): IsoDate {
  if (rule.unit !== "date") wrongUnit(rule, "date");
  if (!isIsoDate(rule.value)) throw new Error(`Tax rule "${rule.key}" has an invalid date.`);
  return rule.value;
}

export function booleanValue(rule: TaxRule): boolean {
  if (rule.unit !== "boolean") wrongUnit(rule, "boolean");
  return rule.value === "true";
}
