/**
 * E-invoicing dates for a client, so the team can warn them. FinApt doesn't run
 * e-invoicing for clients; these are the dates the client must meet. Pure function.
 *
 * Groups (Ministerial Decisions No. 243 and 244 of 2025, as amended May 2026):
 *  - large: revenue of AED 50,000,000 or more
 *  - small: revenue under AED 50,000,000
 *  - government: government entities
 * Each group has a date to appoint an Accredited Service Provider (ASP) and a
 * go-live date, both read from the tax rules (never typed into the code).
 */
import type { IsoDate } from "./dates";
import { dateValue, intValue, ruleInForce, type TaxRule } from "./rules";

export type EinvoicingGroup = "large" | "small" | "government";

export const EINVOICING_GROUP_LABELS: Record<EinvoicingGroup, string> = {
  large: "Revenue AED 50M or more",
  small: "Revenue under AED 50M",
  government: "Government entity",
};

export type EinvoicingDates =
  | { kind: "dates"; group: EinvoicingGroup; appointAspBy: IsoDate; goLive: IsoDate; confirmedByTaxTeam: boolean }
  | { kind: "unknown"; reason: string };

/** The client's dates, using the rules in force on `on` (normally today). */
export function einvoicingDates(group: EinvoicingGroup | null, rules: readonly TaxRule[], on: IsoDate): EinvoicingDates {
  if (!group) return { kind: "unknown", reason: "Choose the client’s e-invoicing group first." };
  const appoint = ruleInForce(rules, `einv.${group}.appoint_asp_by`, on);
  const live = ruleInForce(rules, `einv.${group}.go_live`, on);
  if (!appoint || !live) return { kind: "unknown", reason: "No e-invoicing dates are loaded for this group." };
  return { kind: "dates", group, appointAspBy: dateValue(appoint), goLive: dateValue(live), confirmedByTaxTeam: appoint.confirmedByTaxTeam && live.confirmedByTaxTeam };
}

/** A suggestion from the client's revenue (a government entity is chosen by hand). */
export function suggestEinvoicingGroup(revenueFils: number | null, rules: readonly TaxRule[], on: IsoDate): EinvoicingGroup | null {
  if (revenueFils === null) return null;
  const rule = ruleInForce(rules, "einv.large.revenue_threshold", on);
  if (!rule) return null;
  return revenueFils >= intValue(rule, "fils") ? "large" : "small";
}
