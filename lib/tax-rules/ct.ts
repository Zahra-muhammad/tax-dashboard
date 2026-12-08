/**
 * UAE Corporate Tax calculation. Pure function: every number comes from the
 * tax rules (in force for the tax period), all money is whole fils, rates are
 * basis points, rounding is half-up and only at the end of each step.
 *
 * In plain words:
 *  1. Accounting profit = income − expenses (from the trial balance lines).
 *  2. Remove exempt income (e.g. qualifying dividends).
 *  3. Add back what the law doesn't allow as a deduction:
 *     - 50% of entertainment (only 50% is deductible),
 *     - fines and penalties (none deductible, except compensation for damages),
 *     - donations to non-qualifying bodies.
 *  4. Net interest cap: net interest expense is deductible only up to the
 *     GREATER of 30% of adjusted EBITDA or AED 12,000,000. The rest is added
 *     back (and can be carried forward for up to 10 years).
 *  5. Losses brought forward can reduce taxable income by up to 75% of it.
 *  6. Small Business Relief (an election): revenue ≤ AED 3,000,000 in this and
 *     every earlier period, for periods starting on/after 1 June 2023 and ending
 *     on/before 31 Dec 2029; not for QFZPs or big multinational group members.
 *     If it applies, no tax is due for the period.
 *  7. Tax = 0% on the first AED 375,000 of taxable income, 9% on the rest.
 *     (QFZP: 0% on qualifying income, 9% on the rest, while it keeps QFZP status.)
 */
import type { IsoDate } from "./dates";
import { booleanValue, dateValue, intValue, ruleInForce, type TaxRule } from "./rules";

export const CT_CATEGORIES = {
  revenue: "Revenue",
  other_income: "Other income",
  exempt_income: "Exempt income (e.g. qualifying dividends)",
  interest_income: "Interest income",
  expense: "Deductible expense",
  entertainment: "Entertainment",
  fines_penalties: "Fines and penalties",
  compensation: "Compensation for damages / breach of contract",
  donations_non_qualifying: "Donations to non-qualifying bodies",
  interest_expense: "Interest expense",
  depreciation: "Depreciation and amortisation",
  excluded: "Not in the P&L (balance sheet)",
} as const;

export type CtCategory = keyof typeof CT_CATEGORIES;

const INCOME: CtCategory[] = ["revenue", "other_income", "exempt_income", "interest_income"];
const EXPENSE: CtCategory[] = ["expense", "entertainment", "fines_penalties", "compensation", "donations_non_qualifying", "interest_expense", "depreciation"];

export interface CtLine {
  label: string;
  /** income lines: amount earned; expense lines: amount spent (both normally positive) */
  amountFils: number;
  category: CtCategory;
  excluded?: boolean;
}

export interface CtInput {
  periodStart: IsoDate;
  periodEnd: IsoDate;
  lines: CtLine[];
  elections: { sbr: boolean };
  /** revenue of every earlier tax period stayed within the SBR limit */
  earlierPeriodsWithinSbrLimit: boolean;
  isQfzp: boolean;
  /** consolidated revenue of the multinational group the business belongs to, if any */
  mneGroupRevenueFils: number | null;
  /** QFZP only: income that qualifies for 0%, and non-qualifying revenue */
  qfzpQualifyingIncomeFils?: number;
  qfzpNonQualifyingRevenueFils?: number;
  lossesBroughtForwardFils: number;
}

export interface CtStep {
  key: string;
  label: string;
  amountFils: number;
  rule?: string;
}

export type CtResult =
  | {
      ok: true;
      revenueFils: number;
      accountingProfitFils: number;
      steps: CtStep[];
      taxableIncomeBeforeLossesFils: number;
      lossesUsedFils: number;
      lossesCarriedForwardFils: number;
      disallowedInterestCarriedForwardFils: number;
      /** for how many years the disallowed interest can be carried forward (from the rules) */
      disallowedInterestCarryForwardYears: number | null;
      taxableIncomeFils: number;
      sbr: { elected: boolean; eligible: boolean; applied: boolean; reasons: string[] };
      qfzp: { claimed: boolean; keepsStatus: boolean; reason: string | null };
      taxFils: number;
      unconfirmedRules: string[];
    }
  | { ok: false; error: string };

/** amount × rate, rounded half-up to the fils, exact for any safe integer (BigInt maths). */
function mulBp(amount: number, bp: number): number {
  if (amount < 0) throw new Error("A rate is only applied to amounts of 0 or more.");
  return Number((BigInt(amount) * BigInt(bp) + 5000n) / 10000n);
}

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

export function computeCorporateTax(input: CtInput, rules: readonly TaxRule[]): CtResult {
  const at = input.periodEnd;
  const used = new Map<string, TaxRule>();
  const rule = (key: string) => {
    const r = ruleInForce(rules, key, at);
    if (!r) throw new Error(`No version of tax rule "${key}" is in force for a period ending ${at}.`);
    used.set(key, r);
    return r;
  };

  try {
    const lines = input.lines.filter((l) => !l.excluded && l.category !== "excluded");
    const total = (cats: CtCategory[]) => sum(lines.filter((l) => cats.includes(l.category)).map((l) => l.amountFils));
    const by = (c: CtCategory) => total([c]);

    const revenue = by("revenue");
    const accountingProfit = total(INCOME) - total(EXPENSE);
    const steps: CtStep[] = [{ key: "accounting_profit", label: "Accounting profit (income − expenses)", amountFils: accountingProfit }];

    // 2. exempt income removed
    const exempt = by("exempt_income");
    if (exempt) steps.push({ key: "exempt_income", label: "Exempt income removed", amountFils: -exempt });

    // 3. add-backs
    const entertainmentShare = intValue(rule("ct.deduction.entertainment_share"), "basis_points");
    const entertainment = by("entertainment");
    const entertainmentAddBack = entertainment - mulBp(entertainment, entertainmentShare);
    if (entertainmentAddBack) steps.push({ key: "entertainment", label: "Entertainment not deductible", amountFils: entertainmentAddBack, rule: "ct.deduction.entertainment_share" });

    const finesDeductible = booleanValue(rule("ct.deduction.fines_and_penalties"));
    const fines = by("fines_penalties");
    if (fines && !finesDeductible) steps.push({ key: "fines", label: "Fines and penalties added back", amountFils: fines, rule: "ct.deduction.fines_and_penalties" });

    const donationsDeductible = booleanValue(rule("ct.deduction.non_qualifying_donations"));
    const donations = by("donations_non_qualifying");
    if (donations && !donationsDeductible) steps.push({ key: "donations", label: "Donations to non-qualifying bodies added back", amountFils: donations, rule: "ct.deduction.non_qualifying_donations" });

    let taxable = sum(steps.map((s) => s.amountFils));

    // 4. net interest cap
    const netInterest = by("interest_expense") - by("interest_income");
    let disallowedInterest = 0;
    let carryYears: number | null = null;
    if (netInterest > 0) {
      const ebitdaShare = intValue(rule("ct.interest.ebitda_share"), "basis_points");
      const fixedCap = intValue(rule("ct.interest.fixed_cap"), "fils");
      // adjusted EBITDA = taxable income so far + net interest + depreciation/amortisation
      const ebitda = Math.max(0, taxable + netInterest + by("depreciation"));
      const cap = Math.max(mulBp(ebitda, ebitdaShare), fixedCap);
      disallowedInterest = Math.max(0, netInterest - cap);
      if (disallowedInterest) {
        carryYears = intValue(rule("ct.interest.carry_forward_years"), "years");
        steps.push({ key: "interest_cap", label: "Net interest above the cap added back", amountFils: disallowedInterest, rule: "ct.interest.ebitda_share" });
        taxable += disallowedInterest;
      }
    }

    // 5. losses (up to 75% of taxable income)
    const taxableBeforeLosses = taxable;
    let lossesUsed = 0;
    let lossesCarried = input.lossesBroughtForwardFils;
    if (taxable > 0 && input.lossesBroughtForwardFils > 0) {
      const share = intValue(rule("ct.losses.offset_share"), "basis_points");
      const maxOffset = Number((BigInt(taxable) * BigInt(share)) / 10000n); // never more than 75%: round down
      lossesUsed = Math.min(input.lossesBroughtForwardFils, maxOffset);
      lossesCarried = input.lossesBroughtForwardFils - lossesUsed;
      steps.push({ key: "losses", label: "Tax losses used (up to 75%)", amountFils: -lossesUsed, rule: "ct.losses.offset_share" });
      taxable -= lossesUsed;
    } else if (taxable < 0) {
      lossesCarried = input.lossesBroughtForwardFils - taxable; // this period's loss is added
    }

    // 6. Small Business Relief
    const sbrReasons: string[] = [];
    const sbrLimit = intValue(rule("ct.sbr.revenue_limit"), "fils");
    const sbrFrom = dateValue(rule("ct.sbr.period_start_on_or_after"));
    const sbrTo = dateValue(rule("ct.sbr.period_end_on_or_before"));
    const mneLimit = intValue(rule("ct.sbr.mne_group_revenue_limit"), "fils");
    if (revenue > sbrLimit) sbrReasons.push("Revenue is above the Small Business Relief limit.");
    if (!input.earlierPeriodsWithinSbrLimit) sbrReasons.push("Revenue was above the limit in an earlier tax period.");
    if (input.periodStart < sbrFrom) sbrReasons.push("The tax period started before Small Business Relief was available.");
    if (input.periodEnd > sbrTo) sbrReasons.push("The tax period ends after the last date Small Business Relief is available.");
    if (input.isQfzp) sbrReasons.push("Not available to a Qualifying Free Zone Person.");
    if (input.mneGroupRevenueFils !== null && input.mneGroupRevenueFils >= mneLimit) sbrReasons.push("Not available to members of large multinational groups.");
    const sbrEligible = sbrReasons.length === 0;
    const sbrApplied = input.elections.sbr && sbrEligible;

    // QFZP status: lost if non-qualifying revenue exceeds the lower of 5% of revenue or AED 5,000,000
    let qfzpKeeps = false;
    let qfzpReason: string | null = null;
    if (input.isQfzp) {
      const share = intValue(rule("ct.qfzp.de_minimis_share"), "basis_points");
      const amount = intValue(rule("ct.qfzp.de_minimis_amount"), "fils");
      const limit = Math.min(mulBp(total(INCOME) - by("exempt_income"), share), amount);
      const nonQualifying = input.qfzpNonQualifyingRevenueFils ?? 0;
      qfzpKeeps = nonQualifying <= limit;
      if (!qfzpKeeps) qfzpReason = "Non-qualifying revenue is above the de minimis limit, so QFZP status is lost and the standard rates apply.";
    }

    // 7. tax
    let tax = 0;
    const finalTaxable = Math.max(0, taxable);
    if (sbrApplied) {
      tax = 0;
    } else if (input.isQfzp && qfzpKeeps) {
      const qualifyingRate = intValue(rule("ct.qfzp.qualifying_rate"), "basis_points");
      const otherRate = intValue(rule("ct.qfzp.non_qualifying_rate"), "basis_points");
      const qualifying = Math.min(finalTaxable, Math.max(0, input.qfzpQualifyingIncomeFils ?? 0));
      tax = mulBp(qualifying, qualifyingRate) + mulBp(finalTaxable - qualifying, otherRate);
    } else {
      const band = intValue(rule("ct.rate.zero_band_limit"), "fils");
      const lowRate = intValue(rule("ct.rate.zero_band"), "basis_points");
      const rate = intValue(rule("ct.rate.standard"), "basis_points");
      tax = mulBp(Math.min(finalTaxable, band), lowRate) + mulBp(Math.max(0, finalTaxable - band), rate);
    }

    return {
      ok: true,
      revenueFils: revenue,
      accountingProfitFils: accountingProfit,
      steps,
      taxableIncomeBeforeLossesFils: taxableBeforeLosses,
      lossesUsedFils: lossesUsed,
      lossesCarriedForwardFils: lossesCarried,
      disallowedInterestCarriedForwardFils: disallowedInterest,
      disallowedInterestCarryForwardYears: carryYears,
      taxableIncomeFils: sbrApplied ? 0 : finalTaxable,
      sbr: { elected: input.elections.sbr, eligible: sbrEligible, applied: sbrApplied, reasons: sbrReasons },
      qfzp: { claimed: input.isQfzp, keepsStatus: qfzpKeeps, reason: qfzpReason },
      taxFils: tax,
      unconfirmedRules: [...used.values()].filter((r) => !r.confirmedByTaxTeam).map((r) => r.key),
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
