/**
 * The 16 numbers only the calculator used (they are not in section 5A), written out by hand
 * from the user's decisions of 26 Nov 2026, so the legal check can prove the database holds
 * exactly these: the calculator's values unchanged and NOT confirmed (only the Head of
 * department confirms, in the app). Late filing keeps the older monthly rule up to 13 April
 * 2026; from 14 April 2026 the section 5A rule (Cabinet Decision 129/2025) applies.
 * 8 Dec 2026 (the tax team's answers, the user's decisions): 15 references are checked
 * ("stated"), 4 of them corrected and the waiver period's supplied; the audit threshold cites
 * both decisions and stays "check reference".
 */
import type { Unit } from "./section-5a";

export interface CalculatorRule {
  key: string;
  /** the calculator's name for it (settings.ts) */
  setting: string;
  value: string;
  unit: Unit;
  from: string;
  to: string | null;
  legalReference: string;
  referenceStatus: "stated" | "check_reference" | "source_missing";
}

const FDL = "Federal Decree-Law No. 47 of 2022";
const GUIDE = "FTA Corporate Tax Returns Guide (Nov 2024)";

export const CALCULATOR_ONLY: CalculatorRule[] = [
  { key: "ct.losses.valid_from_period_start", setting: "lossesValidFrom", value: "2023-06-01", unit: "date", from: "2023-06-01", to: null, legalReference: `${FDL}, Chapter Eleven – Tax Loss Provisions, Article 37 – Tax Loss Relief`, referenceStatus: "stated" },
  { key: "ct.losses.ownership_continuity_share", setting: "lossOwnershipContinuity", value: "5000", unit: "basis_points", from: "2023-06-01", to: null, legalReference: `${FDL}, Art. 39`, referenceStatus: "stated" },
  { key: "tp.connected_person.disclosure_threshold", setting: "connectedPersonDisclosure", value: "50000000", unit: "fils", from: "2023-06-01", to: null, legalReference: `${FDL}, Art. 36; Ministerial Decision No. 97 of 2023; ${GUIDE}`, referenceStatus: "stated" },
  { key: "tp.related_party_schedule.total_threshold", setting: "relatedPartyScheduleTotal", value: "4000000000", unit: "fils", from: "2023-06-01", to: null, legalReference: GUIDE, referenceStatus: "stated" },
  { key: "tp.related_party_schedule.category_threshold", setting: "relatedPartyScheduleCategory", value: "400000000", unit: "fils", from: "2023-06-01", to: null, legalReference: GUIDE, referenceStatus: "stated" },
  // 28 Nov 2026 the user changed "Ministerial Decision No. 84 of 2025" (looked wrong) to MD 82/2023; 8 Dec 2026 the
  // tax team said MD 84 of 2025 (effective 25 March 2025), so it cites both (the user's decision), still to check
  { key: "ct.audit.revenue_threshold", setting: "auditRevenueThreshold", value: "5000000000", unit: "fils", from: "2023-06-01", to: null, legalReference: "Ministerial Decision No. 82 of 2023; Ministerial Decision No. 84 of 2025 (from 25 March 2025)", referenceStatus: "check_reference" },
  { key: "ct.participation.min_ownership", setting: "participation.minOwnership", value: "500", unit: "basis_points", from: "2023-06-01", to: null, legalReference: `${FDL}, Art. 23`, referenceStatus: "stated" },
  { key: "ct.participation.min_acquisition_cost", setting: "participation.minAcquisitionCost", value: "400000000", unit: "fils", from: "2023-06-01", to: null, legalReference: `${FDL}, Art. 23; Ministerial Decision No. 302 of 2024`, referenceStatus: "stated" },
  { key: "ct.participation.min_holding_months", setting: "participation.minHoldingMonths", value: "12", unit: "months", from: "2023-06-01", to: null, legalReference: `${FDL}, Art. 23`, referenceStatus: "stated" },
  { key: "ct.participation.min_investee_tax_rate", setting: "participation.minInvesteeTaxRate", value: "900", unit: "basis_points", from: "2023-06-01", to: null, legalReference: `${FDL}, Art. 23`, referenceStatus: "stated" },
  { key: "ct.participation.max_non_qualifying_assets", setting: "participation.maxNonQualifyingAssets", value: "5000", unit: "basis_points", from: "2023-06-01", to: null, legalReference: `${FDL}, Art. 23`, referenceStatus: "stated" },
  { key: "ct.participation.restructuring_block_years", setting: "participation.restructuringBlockYears", value: "2", unit: "years", from: "2023-06-01", to: null, legalReference: `${FDL}, Art. 23`, referenceStatus: "stated" },
  { key: "ct.qfzp.failure_penalty_periods", setting: "qfzp.failurePenaltyPeriods", value: "5", unit: "count", from: "2023-06-01", to: null, legalReference: `${FDL}, Art. 18`, referenceStatus: "stated" },
  { key: "ct.penalty.late_registration_waiver.months", setting: "deadlines.waiverMonths", value: "7", unit: "months", from: "2023-06-01", to: null, legalReference: "FTA Public Clarification CTP006 – Late Registration Penalty Waiver", referenceStatus: "stated" },
  { key: "pen.late_filing.per_month_first_12", setting: "penalties.lateFilingMonth1to12", value: "50000", unit: "fils", from: "2023-06-01", to: "2026-04-13", legalReference: "Cabinet Decision No. 75 of 2023 as amended", referenceStatus: "stated" },
  { key: "pen.late_filing.per_month_after_12", setting: "penalties.lateFilingAfter12", value: "100000", unit: "fils", from: "2023-06-01", to: "2026-04-13", legalReference: "Cabinet Decision No. 75 of 2023 as amended", referenceStatus: "stated" },
];

const FDL_8 = "Federal Decree-Law No. 8 of 2017";
const VAT_BEFORE_2026 = { from: "2018-01-01", to: "2025-12-31", legalReference: FDL_8, referenceStatus: "stated" } as const;
const CD_49 = "Cabinet Decision No. 49 of 2021 (amending Cabinet Decision No. 40 of 2017)";
/** for an earlier version the calculator doesn't use */
const NOT_IN_CALCULATOR = "—";

/**
 * Earlier versions, not confirmed by the tax team.
 * 27 Nov 2026 (the user): the first two, so FY 2025 and earlier calculations use a rule from
 * the table (not the calculator's built-in value).
 * 28 Nov 2026 (the user): the VAT rules that already applied before 2026, from 1 Jan 2018
 * (Federal Decree-Law No. 8 of 2017) with the same figures; and the VAT late registration
 * penalty before 14 Apr 2026 (AED 20,000, then AED 10,000 from 28 Jun 2021, per EY and PwC
 * alerts on Cabinet Decision No. 49 of 2021), both "check reference"; and the two VAT late
 * deregistration penalties from 28 Jun 2021 to 13 Apr 2026, same figures as today, citing
 * Cabinet Decision No. 49 of 2021, "check reference" (nothing before 28 Jun 2021).
 * NOT here: the earlier VAT late-payment penalty and every other earlier VAT figure (the
 * 5-year excess input tax limit and the reverse-charge change are new from 2026). Nothing
 * was guessed.
 */
export const EARLIER_VERSIONS: CalculatorRule[] = [
  { key: "vat.rate.standard", setting: "vatRate", value: "500", unit: "basis_points", from: "2018-01-01", to: "2025-12-31", legalReference: "Federal Decree-Law No. 8 of 2017, Art. 3", referenceStatus: "stated" },
  { key: "ct.penalty.late_payment.annual_rate", setting: "penalties.latePaymentAnnualRate", value: "1400", unit: "basis_points", from: "2023-06-01", to: "2026-04-13", legalReference: "Cabinet Decision No. 75 of 2023", referenceStatus: "stated" },
  { key: "vat.registration.mandatory_threshold", setting: NOT_IN_CALCULATOR, value: "37500000", unit: "fils", ...VAT_BEFORE_2026 },
  { key: "vat.registration.lookback_months", setting: NOT_IN_CALCULATOR, value: "12", unit: "months", ...VAT_BEFORE_2026 },
  { key: "vat.registration.lookahead_days", setting: NOT_IN_CALCULATOR, value: "30", unit: "days", ...VAT_BEFORE_2026 },
  { key: "vat.registration.days_to_apply", setting: NOT_IN_CALCULATOR, value: "30", unit: "days", ...VAT_BEFORE_2026 },
  { key: "vat.registration.voluntary_threshold", setting: NOT_IN_CALCULATOR, value: "18750000", unit: "fils", ...VAT_BEFORE_2026 },
  { key: "vat.return.days_after_period_end", setting: NOT_IN_CALCULATOR, value: "28", unit: "days", ...VAT_BEFORE_2026 },
  // 8 Dec 2026: the tax team's reference, written on this version
  { key: "vat.deregistration.business_days_after_event", setting: NOT_IN_CALCULATOR, value: "20", unit: "business_days", ...VAT_BEFORE_2026, legalReference: "Article 21 of Federal Decree-Law No. 8 of 2017 on VAT, as amended, together with Article 14(1) of Cabinet Decision No. 52 of 2017 (the Executive Regulation)" },
  { key: "vat.tax_invoice.days_after_supply", setting: NOT_IN_CALCULATOR, value: "14", unit: "days", ...VAT_BEFORE_2026 },
  { key: "vat.penalty.late_registration", setting: NOT_IN_CALCULATOR, value: "2000000", unit: "fils", from: "2018-01-01", to: "2021-06-27", legalReference: "Cabinet Decision No. 40 of 2017", referenceStatus: "check_reference" },
  { key: "vat.penalty.late_registration", setting: NOT_IN_CALCULATOR, value: "1000000", unit: "fils", from: "2021-06-28", to: "2026-04-13", legalReference: CD_49, referenceStatus: "check_reference" },
  { key: "vat.penalty.late_deregistration_per_month", setting: NOT_IN_CALCULATOR, value: "100000", unit: "fils", from: "2021-06-28", to: "2026-04-13", legalReference: CD_49, referenceStatus: "check_reference" },
  { key: "vat.penalty.late_deregistration_cap", setting: NOT_IN_CALCULATOR, value: "1000000", unit: "fils", from: "2021-06-28", to: "2026-04-13", legalReference: CD_49, referenceStatus: "check_reference" },
];
