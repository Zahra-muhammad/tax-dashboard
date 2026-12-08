/**
 * The calculator's tax figures from FinApt's `tax_rules` table (section 5A).
 *
 * The engine (lib/calculator/engine, copied from the calculator) keeps its own values in
 * settings.ts. In the app they come from `tax_rules` instead: each engine setting maps to one
 * rule key, and the version IN FORCE on the right date is used:
 * - figures about the tax period (rates, thresholds, deadlines): the period end;
 * - late filing and late payment penalties: the first day the return or payment is late
 *   (the day after the return due date), so a return late from 14 April 2026 uses the
 *   rule in force then, and an earlier one the older rule.
 *
 * A setting with no version in force on its date keeps the engine's built-in value, and is
 * listed in `missing` so the screen can say so. Nothing is guessed. Pure functions.
 */
import { SETTING_DEFAULTS } from "@/lib/calculator/engine/settings";
import type { FixedLateFilingRule } from "@/lib/calculator/engine/deadlines";
import { addDays, addMonths, type IsoDate } from "@/lib/tax-rules/dates";
import { dateValue, intValue, ruleInForce, type ReferenceStatus, type TaxRule } from "@/lib/tax-rules/rules";

type Convert = (rule: TaxRule) => number | string;

/** fils → AED */
const aed: Convert = (r) => intValue(r, "fils") / 100;
/** basis points → a share (900 → the engine's rate) */
const share: Convert = (r) => intValue(r, "basis_points") / 10_000;
/** the share NOT deductible, from the deductible share */
const notDeductible: Convert = (r) => (10_000 - intValue(r, "basis_points")) / 10_000;
const whole: Convert = (r) => intValue(r, "months", "years", "count");
const date: Convert = (r) => dateValue(r);
const monthDay: Convert = (r) => {
  if (r.unit !== "month_day" || !/^\d{2}-\d{2}$/.test(r.value)) throw new Error(`Tax rule "${r.key}" is not a day of the year.`);
  return r.value;
};

export type RuleDate = "period" | "late";

export interface SettingMap {
  /** The engine setting (dot path in settings.ts). */
  setting: string;
  /** The tax_rules key. */
  ruleKey: string;
  /**
   * Older keys, tried in order when `ruleKey` has no version in force on the date (a rule that
   * replaced several older ones, e.g. one late-payment rule for all taxes from 14 April 2026).
   */
  olderKeys?: readonly string[];
  convert: Convert;
  /** Which date picks the version: the period end, or the first day late. */
  on: RuleDate;
}

/** Every engine setting and the tax rule it comes from (40 settings). */
export const CALCULATOR_RULE_MAP: readonly SettingMap[] = [
  { setting: "rate", ruleKey: "ct.rate.standard", convert: share, on: "period" },
  { setting: "zeroBand", ruleKey: "ct.rate.zero_band_limit", convert: aed, on: "period" },
  { setting: "lossOffsetCap", ruleKey: "ct.losses.offset_share", convert: share, on: "period" },
  { setting: "lossesValidFrom", ruleKey: "ct.losses.valid_from_period_start", convert: date, on: "period" },
  { setting: "lossOwnershipContinuity", ruleKey: "ct.losses.ownership_continuity_share", convert: share, on: "period" },
  { setting: "interest.deMinimis", ruleKey: "ct.interest.fixed_cap", convert: aed, on: "period" },
  { setting: "interest.ebitdaShare", ruleKey: "ct.interest.ebitda_share", convert: share, on: "period" },
  { setting: "interest.carryForwardYears", ruleKey: "ct.interest.carry_forward_years", convert: whole, on: "period" },
  { setting: "entertainmentDisallowed", ruleKey: "ct.deduction.entertainment_share", convert: notDeductible, on: "period" },
  { setting: "connectedPersonDisclosure", ruleKey: "tp.connected_person.disclosure_threshold", convert: aed, on: "period" },
  { setting: "relatedPartyScheduleTotal", ruleKey: "tp.related_party_schedule.total_threshold", convert: aed, on: "period" },
  { setting: "relatedPartyScheduleCategory", ruleKey: "tp.related_party_schedule.category_threshold", convert: aed, on: "period" },
  { setting: "masterLocalFileRevenue", ruleKey: "tp.master_local_file.revenue_threshold", convert: aed, on: "period" },
  { setting: "masterLocalFileGroupRevenue", ruleKey: "tp.master_local_file.group_revenue_threshold", convert: aed, on: "period" },
  { setting: "auditRevenueThreshold", ruleKey: "ct.audit.revenue_threshold", convert: aed, on: "period" },
  { setting: "sbr.revenueLimit", ruleKey: "ct.sbr.revenue_limit", convert: aed, on: "period" },
  { setting: "sbr.lastPeriodEnd", ruleKey: "ct.sbr.period_end_on_or_before", convert: date, on: "period" },
  { setting: "sbr.excludedGroupRevenue", ruleKey: "ct.sbr.mne_group_revenue_limit", convert: aed, on: "period" },
  { setting: "participation.minOwnership", ruleKey: "ct.participation.min_ownership", convert: share, on: "period" },
  { setting: "participation.minAcquisitionCost", ruleKey: "ct.participation.min_acquisition_cost", convert: aed, on: "period" },
  { setting: "participation.minHoldingMonths", ruleKey: "ct.participation.min_holding_months", convert: whole, on: "period" },
  { setting: "participation.minInvesteeTaxRate", ruleKey: "ct.participation.min_investee_tax_rate", convert: share, on: "period" },
  { setting: "participation.maxNonQualifyingAssets", ruleKey: "ct.participation.max_non_qualifying_assets", convert: share, on: "period" },
  { setting: "participation.restructuringBlockYears", ruleKey: "ct.participation.restructuring_block_years", convert: whole, on: "period" },
  { setting: "qfzp.deMinimisShare", ruleKey: "ct.qfzp.de_minimis_share", convert: share, on: "period" },
  { setting: "qfzp.deMinimisCap", ruleKey: "ct.qfzp.de_minimis_amount", convert: aed, on: "period" },
  { setting: "qfzp.failurePenaltyPeriods", ruleKey: "ct.qfzp.failure_penalty_periods", convert: whole, on: "period" },
  { setting: "vatRate", ruleKey: "vat.rate.standard", convert: share, on: "period" },
  { setting: "naturalPersonTurnover", ruleKey: "ct.registration.natural_person.turnover_threshold", convert: aed, on: "period" },
  { setting: "deadlines.registrationMonths", ruleKey: "ct.registration.resident_company.months_after_incorporation", convert: whole, on: "period" },
  { setting: "deadlines.naturalPersonRegistrationBy", ruleKey: "ct.registration.natural_person.deadline", convert: monthDay, on: "period" },
  { setting: "deadlines.peRegistrationMonths", ruleKey: "ct.registration.non_resident_pe.months", convert: whole, on: "period" },
  { setting: "deadlines.nexusRegistrationMonths", ruleKey: "ct.registration.non_resident_nexus.months", convert: whole, on: "period" },
  { setting: "deadlines.returnMonths", ruleKey: "ct.return.months_after_period_end", convert: whole, on: "period" },
  { setting: "deadlines.waiverMonths", ruleKey: "ct.penalty.late_registration_waiver.months", convert: whole, on: "period" },
  { setting: "penalties.lateRegistration", ruleKey: "ct.penalty.late_registration", convert: aed, on: "period" },
  { setting: "penalties.lateFilingMonth1to12", ruleKey: "pen.late_filing.per_month_first_12", convert: aed, on: "late" },
  { setting: "penalties.lateFilingAfter12", ruleKey: "pen.late_filing.per_month_after_12", convert: aed, on: "late" },
  { setting: "penalties.latePaymentAnnualRate", ruleKey: "pen.late_payment.annual_rate", olderKeys: ["ct.penalty.late_payment.annual_rate"], convert: share, on: "late" },
  { setting: "recordKeepingYears", ruleKey: "ct.records.retention_years", convert: whole, on: "period" },
];

/** The newer late-filing rule (a fixed amount, more if repeated) and its repeat window. */
const FIXED_LATE_FILING = { first: "pen.late_filing.first", repeat: "pen.late_filing.repeat", window: "pen.repeat_window_months" } as const;

export interface RuleShown {
  id?: string;
  key: string;
  name: string;
  legalReference: string;
  sourceUrl: string | null;
  effectiveFrom: IsoDate;
  effectiveTo: IsoDate | null;
  confirmed: boolean;
  referenceStatus: ReferenceStatus;
}

export interface SettingUse {
  setting: string;
  ruleKey: string;
  /** The date that picked the version. */
  onDate: IsoDate;
  /**
   * rule: the tax_rules version in force; missing: no version in force on that date, so the
   * engine's built-in value is used; replaced: not used, because the fixed late-filing rule
   * is in force on that date.
   */
  status: "rule" | "missing" | "replaced";
  value: number | string;
  rule: RuleShown | null;
}

export interface CalculatorSettings {
  periodEnd: IsoDate;
  /** The first day late (the day after the return due date). */
  lateFrom: IsoDate;
  /** Values for the engine (applySettings); settings with no rule are left out. */
  values: Record<string, number | string>;
  /** The fixed late-filing rule in force on `lateFrom`, if any. */
  lateFilingRule?: FixedLateFilingRule;
  uses: SettingUse[];
  missing: SettingUse[];
}

function shown(r: TaxRule): RuleShown {
  return {
    id: r.id,
    key: r.key,
    name: r.name,
    legalReference: r.legalReference,
    sourceUrl: r.sourceUrl,
    effectiveFrom: r.effectiveFrom,
    effectiveTo: r.effectiveTo,
    confirmed: r.confirmedByTaxTeam,
    referenceStatus: r.referenceStatus ?? "stated",
  };
}

/** The keys this module reads, so callers can load only these rules. */
export function calculatorRuleKeys(): string[] {
  return [...CALCULATOR_RULE_MAP.flatMap((m) => [m.ruleKey, ...(m.olderKeys ?? [])]), ...Object.values(FIXED_LATE_FILING)];
}

/**
 * The engine settings for a tax period ending on `periodEnd`, from the tax rules in force.
 * The return is due `ct.return.months_after_period_end` months after the period end; the
 * day after that picks the penalty versions.
 */
export function calculatorSettings(rules: readonly TaxRule[], periodEnd: IsoDate): CalculatorSettings {
  const returnRule = ruleInForce(rules, "ct.return.months_after_period_end", periodEnd);
  const returnMonths = returnRule ? intValue(returnRule, "months") : Number(SETTING_DEFAULTS["deadlines.returnMonths"]);
  const lateFrom = addDays(addMonths(periodEnd, returnMonths), 1);

  const first = ruleInForce(rules, FIXED_LATE_FILING.first, lateFrom);
  const repeat = ruleInForce(rules, FIXED_LATE_FILING.repeat, lateFrom);
  const window = ruleInForce(rules, FIXED_LATE_FILING.window, lateFrom);
  const lateFilingRule: FixedLateFilingRule | undefined =
    first && repeat && window
      ? { from: first.effectiveFrom, first: intValue(first, "fils") / 100, repeat: intValue(repeat, "fils") / 100, repeatWindowMonths: intValue(window, "months") }
      : undefined;

  const values: Record<string, number | string> = {};
  const uses: SettingUse[] = CALCULATOR_RULE_MAP.map((m) => {
    const onDate = m.on === "late" ? lateFrom : periodEnd;
    const fallback = SETTING_DEFAULTS[m.setting];
    if (fallback === undefined) throw new Error(`The engine has no setting "${m.setting}".`);
    const perMonth = m.setting === "penalties.lateFilingMonth1to12" || m.setting === "penalties.lateFilingAfter12";
    if (perMonth && lateFilingRule) return { setting: m.setting, ruleKey: m.ruleKey, onDate, status: "replaced", value: fallback, rule: first ? shown(first) : null };
    // the first key with a version in force on the date (shown on screen as the rule used)
    let rule: TaxRule | null = null;
    for (const key of [m.ruleKey, ...(m.olderKeys ?? [])]) {
      rule = ruleInForce(rules, key, onDate);
      if (rule) break;
    }
    if (!rule) return { setting: m.setting, ruleKey: m.ruleKey, onDate, status: "missing", value: fallback, rule: null };
    const value = m.convert(rule);
    if (typeof value !== typeof fallback) throw new Error(`Tax rule "${rule.key}" does not fit the setting "${m.setting}".`);
    values[m.setting] = value;
    return { setting: m.setting, ruleKey: rule.key, onDate, status: "rule", value, rule: shown(rule) };
  });

  return { periodEnd, lateFrom, values, lateFilingRule, uses, missing: uses.filter((u) => u.status === "missing") };
}
