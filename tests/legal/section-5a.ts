/**
 * Section 5A of the build brief, rule by rule, written out by hand from the
 * brief (NOT read from the database), so the test can prove the database holds
 * exactly these numbers. For each rule: where it lives in the code and which
 * tests prove it. `npm run legal:check` turns this into docs/LEGAL_CHECK.md.
 *
 * Every rule is also proven by its own "stored exactly" test in
 * section-5a.test.ts (value, unit, start date, legal reference, source link).
 */

export type Unit = "fils" | "basis_points" | "months" | "years" | "days" | "business_days" | "count" | "date" | "month_day" | "eur" | "boolean";

export interface LegalRule {
  key: string;
  section: string;
  /** the rule in the brief's words */
  rule: string;
  value: string;
  unit: Unit;
  from: string;
  /** files where it is applied (or shown) */
  code: string[];
  /** extra tests that prove the behaviour: "file :: describe > test" */
  tests: string[];
}

const SEED = "supabase/migrations/20261121000800_reference_data.sql";
const SETTINGS = "app/(app)/settings/rules/page.tsx";
const CT = "lib/tax-rules/ct.ts";
const DEADLINES = "lib/tax-rules/deadlines.ts";
const PENALTIES = "lib/tax-rules/penalties.ts";
const LEGAL = "tests/legal/section-5a.test.ts";

const ct = (name: string) => `lib/tax-rules/ct.test.ts :: ${name}`;
const RATE = "CT rate: 0% up to AED 375,000, 9% above";
const SBR = "Small Business Relief";
const INTEREST = "net interest cap: the greater of 30% of adjusted EBITDA or AED 12,000,000";
const LOSSES = "tax losses: up to 75% of taxable income";
const QFZP = "Qualifying Free Zone Person";
const deadline = (name: string) => `${LEGAL} :: section 5A deadlines > ${name}`;
const behaviour = (name: string) => `${LEGAL} :: section 5A behaviour > ${name}`;
const named = (key: string) => `${LEGAL} :: legal references named on 28 Nov 2026 (check reference) > ${key}`;
const cd129 = (key: string) => `${LEGAL} :: VAT penalties from 14 Apr 2026 cite Cabinet Decision No. 129 of 2025 > ${key}`;
const taxTeam = (key: string, from: string) => `${LEGAL} :: legal references from the tax team (8 Dec 2026) > ${key} from ${from}`;
const DASH_SLIP = "tests/db/dashboard.test.ts :: dashboard on the demo data > shows the other seeded warnings, with the penalty at risk";
const STORED_ONLY = [SEED, SETTINGS];

const CT_LAW = "Corporate Tax (Federal Decree-Law No. 47 of 2022)";
const VAT_LAW = "VAT (Federal Decree-Law No. 8 of 2017, as amended)";
const PROC = "Tax procedures (Federal Decree-Law No. 17 of 2025)";
const PEN = "Administrative penalties (Cabinet Decision No. 129 of 2025)";

export const SECTION_5A: LegalRule[] = [
  // ---------------------------------------------------------------- Corporate Tax
  { key: "ct.rate.zero_band_limit", section: CT_LAW, rule: "0% on taxable income up to AED 375,000", value: "37500000", unit: "fils", from: "2023-06-01", code: [CT],
    tests: [ct(`${RATE} > taxable income AED 1,000,000 → tax AED 56,250`), ct(`${RATE} > taxable income exactly AED 375,000 → tax 0; one fils more → 9% of that fils, rounded`)] },
  { key: "ct.rate.zero_band", section: CT_LAW, rule: "0% on taxable income up to AED 375,000", value: "0", unit: "basis_points", from: "2023-06-01", code: [CT],
    tests: [ct(`${RATE} > taxable income AED 300,000 → tax AED 0`)] },
  { key: "ct.rate.standard", section: CT_LAW, rule: "9% on the amount above AED 375,000", value: "900", unit: "basis_points", from: "2023-06-01", code: [CT],
    tests: [ct(`${RATE} > taxable income AED 1,000,000 → tax AED 56,250`)] },
  { key: "ct.registration.resident_company.months_after_incorporation", section: CT_LAW, rule: "CT registration: resident or free zone company incorporated on or after 1 March 2024, within 3 months of incorporation (FTA Decision No. 3 of 2024)", value: "3", unit: "months", from: "2024-03-01", code: [DEADLINES, SEED],
    tests: [deadline("ct.registration.resident_company.months_after_incorporation: incorporated 15 Jan 2026 → 15 Apr 2026")] },
  { key: "ct.registration.foreign_company_managed_in_uae.months_after_year_end", section: CT_LAW, rule: "CT registration: foreign company managed and controlled in the UAE, within 3 months of the end of its financial year", value: "3", unit: "months", from: "2024-03-01", code: STORED_ONLY,
    tests: [behaviour("other CT registration cases ask for the deadline to be entered by hand (never guessed)")] },
  { key: "ct.registration.natural_person.turnover_threshold", section: CT_LAW, rule: "CT registration: resident natural person with business turnover > AED 1,000,000 in a calendar year", value: "100000000", unit: "fils", from: "2024-03-01", code: STORED_ONLY,
    tests: [behaviour("other CT registration cases ask for the deadline to be entered by hand (never guessed)")] },
  { key: "ct.registration.natural_person.deadline", section: CT_LAW, rule: "… by 31 March of the following year", value: "03-31", unit: "month_day", from: "2024-03-01", code: STORED_ONLY,
    tests: [behaviour("other CT registration cases ask for the deadline to be entered by hand (never guessed)")] },
  { key: "ct.registration.non_resident_pe.months", section: CT_LAW, rule: "CT registration: non-resident with a permanent establishment, within 6 months of the PE existing", value: "6", unit: "months", from: "2024-03-01", code: STORED_ONLY,
    tests: [behaviour("other CT registration cases ask for the deadline to be entered by hand (never guessed)")] },
  { key: "ct.registration.non_resident_nexus.months", section: CT_LAW, rule: "CT registration: non-resident with nexus (UAE immovable property income), within 3 months", value: "3", unit: "months", from: "2024-03-01", code: STORED_ONLY,
    tests: [behaviour("other CT registration cases ask for the deadline to be entered by hand (never guessed)")] },
  { key: "ct.penalty.late_registration", section: CT_LAW, rule: "Late registration penalty AED 10,000", value: "1000000", unit: "fils", from: "2024-03-01", code: [PENALTIES, "lib/dashboard/model.ts"],
    tests: ["lib/tax-rules/timeline.test.ts :: penaltyAtRisk > shows the late registration penalty", DASH_SLIP, taxTeam("ct.penalty.late_registration", "2024-03-01")] },
  { key: "ct.return.months_after_period_end", section: CT_LAW, rule: "CT return and payment within 9 months of the end of the tax period", value: "9", unit: "months", from: "2023-06-01", code: [DEADLINES, "lib/proposals/plan.ts", SEED],
    tests: [
      "lib/tax-rules/deadlines.test.ts :: computeLegalDeadline > CT return for FYE 31 Dec 2025 is due 30 Sep 2026",
      "lib/tax-rules/deadlines.test.ts :: computeLegalDeadline > CT return for FYE 31 Mar 2026 is due 31 Dec 2026",
      "tests/db/seed.test.ts :: npm run seed > works out legal deadlines from the rules (CT return FYE 31 Dec 2025 -> 30 Sep 2026)",
    ] },
  { key: "ct.deregistration.months_after_cessation", section: CT_LAW, rule: "CT deregistration within 3 months of cessation", value: "3", unit: "months", from: "2023-06-01", code: [DEADLINES, SEED],
    tests: [deadline("ct.deregistration.months_after_cessation: ceased 31 May 2026 → 31 Aug 2026"), taxTeam("ct.deregistration.months_after_cessation", "2023-06-01")] },
  { key: "ct.sbr.revenue_limit", section: CT_LAW, rule: "Small Business Relief: revenue ≤ AED 3,000,000 in the tax period and every earlier one", value: "300000000", unit: "fils", from: "2023-06-01", code: [CT, "lib/dashboard/model.ts"],
    tests: [ct(`${SBR} > revenue exactly AED 3,000,000 is allowed; AED 3,000,000.01 is not`), ct(`${SBR} > revenue AED 3,000,000 allowed vs AED 3,000,001 not allowed`), ct(`${SBR} > needs every earlier period within the limit too, and is only applied when elected`)] },
  { key: "ct.sbr.period_start_on_or_after", section: CT_LAW, rule: "SBR: tax periods starting on or after 1 June 2023", value: "2023-06-01", unit: "date", from: "2023-06-01", code: [CT],
    tests: [behaviour("SBR: a period starting 1 June 2023 can use it; one starting 31 May 2023 can't")] },
  { key: "ct.sbr.period_end_on_or_before", section: CT_LAW, rule: "SBR: tax periods ending on or before 31 December 2029 (Ministerial Decision No. 131 of 2026)", value: "2029-12-31", unit: "date", from: "2023-06-01", code: [CT],
    tests: [ct(`${SBR} > a period ending 31 Dec 2029 is allowed; one ending 31 Dec 2030 is not`)] },
  { key: "ct.sbr.mne_group_revenue_limit", section: CT_LAW, rule: "SBR not available to members of multinational groups with consolidated revenue ≥ AED 3.15 billion (nor to QFZPs)", value: "315000000000", unit: "fils", from: "2023-06-01", code: [CT],
    tests: [ct(`${SBR} > is refused for a Qualifying Free Zone Person, and for large multinational groups`), behaviour("SBR: group revenue of exactly AED 3.15 billion rules it out; one fils less doesn't")] },
  { key: "ct.deduction.entertainment_share", section: CT_LAW, rule: "Entertainment expenses: only 50% deductible", value: "5000", unit: "basis_points", from: "2023-06-01", code: [CT],
    tests: [ct("add-backs > entertainment of AED 20,000 adds back AED 10,000")] },
  { key: "ct.deduction.fines_and_penalties", section: CT_LAW, rule: "Fines and penalties not deductible (except compensation for damages or breach of contract)", value: "false", unit: "boolean", from: "2023-06-01", code: [CT],
    tests: [ct("add-backs > fines and penalties are added back in full; compensation for damages is not")] },
  { key: "ct.deduction.non_qualifying_donations", section: CT_LAW, rule: "Donations to non-qualifying bodies not deductible", value: "false", unit: "boolean", from: "2023-06-01", code: [CT],
    tests: [ct("add-backs > donations to non-qualifying bodies are added back; exempt income is removed")] },
  { key: "ct.interest.ebitda_share", section: CT_LAW, rule: "Net interest cap: 30% of adjusted EBITDA (or AED 12M, whichever is greater)", value: "3000", unit: "basis_points", from: "2023-06-01", code: [CT],
    tests: [ct(`${INTEREST} > uses 30% of EBITDA when that is the greater figure`)] },
  { key: "ct.interest.fixed_cap", section: CT_LAW, rule: "Net interest cap: AED 12,000,000 (or 30% of EBITDA, whichever is greater)", value: "1200000000", unit: "fils", from: "2023-06-01", code: [CT],
    tests: [ct(`${INTEREST} > below AED 12,000,000 of net interest nothing is disallowed (the fixed cap is higher)`), ct(`${INTEREST} > net interest above the cap is disallowed and carried forward`)] },
  { key: "ct.interest.carry_forward_years", section: CT_LAW, rule: "Disallowed interest carried forward up to 10 years", value: "10", unit: "years", from: "2023-06-01", code: [CT, "app/(app)/tasks/[id]/calculator/page.tsx"],
    tests: [ct(`${INTEREST} > net interest above the cap is disallowed and carried forward`)] },
  { key: "ct.losses.offset_share", section: CT_LAW, rule: "Tax losses offset up to 75% of taxable income, before relief", value: "7500", unit: "basis_points", from: "2023-06-01", code: [CT],
    tests: [ct(`${LOSSES} > losses can only cover 75% of taxable income`), ct(`${LOSSES} > losses exactly at the 75% cap are used in full`)] },
  { key: "ct.qfzp.qualifying_rate", section: CT_LAW, rule: "QFZP: 0% on qualifying income", value: "0", unit: "basis_points", from: "2023-06-01", code: [CT],
    tests: [ct(`${QFZP} > 0% on qualifying income, 9% on the rest, while it keeps QFZP status`)] },
  { key: "ct.qfzp.non_qualifying_rate", section: CT_LAW, rule: "QFZP: 9% on non-qualifying income", value: "900", unit: "basis_points", from: "2023-06-01", code: [CT],
    tests: [ct(`${QFZP} > 0% on qualifying income, 9% on the rest, while it keeps QFZP status`)] },
  { key: "ct.qfzp.de_minimis_share", section: CT_LAW, rule: "QFZP status lost if non-qualifying revenue exceeds 5% of total revenue (or AED 5M, whichever is lower)", value: "500", unit: "basis_points", from: "2023-06-01", code: [CT],
    tests: [ct(`${QFZP} > loses QFZP status above the lower of 5% of revenue or AED 5,000,000, and the normal rates apply`)] },
  { key: "ct.qfzp.de_minimis_amount", section: CT_LAW, rule: "… or AED 5,000,000, whichever is lower", value: "500000000", unit: "fils", from: "2023-06-01", code: [CT],
    tests: [ct(`${QFZP} > loses QFZP status above the lower of 5% of revenue or AED 5,000,000, and the normal rates apply`)] },
  { key: "ct.records.retention_years", section: CT_LAW, rule: "Record keeping: 7 years from the end of the tax period (never auto-delete)", value: "7", unit: "years", from: "2023-06-01", code: [...STORED_ONLY, "README.md"],
    tests: ["tests/db/rls.test.ts :: Everyone, including Admin: rules nobody can break > records can't be hard-deleted even with a direct database connection", "tests/db/security-sweep.test.ts :: every table > with data has a no-delete trigger, even for the service role"] },

  // ---------------------------------------------------------------- VAT
  { key: "vat.rate.standard", section: VAT_LAW, rule: "Standard rate 5%", value: "500", unit: "basis_points", from: "2026-01-01", code: ["lib/tax-rules/vat.ts", "lib/data/proposal-builder.ts", "app/(app)/proposals/actions.ts"],
    tests: ["lib/tax-rules/vat.test.ts :: VAT return checks > flags a 4% line, a missing TRN and a duplicate invoice", "lib/tax-rules/vat.test.ts :: VAT return boxes > adds up sales and purchases into the boxes", "tests/db/proposals.test.ts :: building a proposal > CT return 5,000 + 4 × VAT returns 1,500: subtotal 11,000, VAT 550, total 11,550"] },
  { key: "vat.registration.mandatory_threshold", section: VAT_LAW, rule: "Mandatory registration: taxable supplies and imports > AED 375,000", value: "37500000", unit: "fils", from: "2026-01-01", code: ["lib/dashboard/model.ts"],
    tests: ["tests/db/dashboard.test.ts :: dashboard on the demo data > shows the near-threshold clients from the seed on the slip board"] },
  { key: "vat.registration.lookback_months", section: VAT_LAW, rule: "… in the past 12 months", value: "12", unit: "months", from: "2026-01-01", code: STORED_ONLY, tests: [] },
  { key: "vat.registration.lookahead_days", section: VAT_LAW, rule: "… or expected in the next 30 days", value: "30", unit: "days", from: "2026-01-01", code: STORED_ONLY, tests: [] },
  { key: "vat.registration.days_to_apply", section: VAT_LAW, rule: "Mandatory registration: apply within 30 days", value: "30", unit: "days", from: "2026-01-01", code: [DEADLINES, SEED],
    tests: [deadline("vat.registration.days_to_apply: threshold passed 10 Mar 2026 → 9 Apr 2026")] },
  { key: "vat.registration.voluntary_threshold", section: VAT_LAW, rule: "Voluntary registration > AED 187,500 (supplies or expenses)", value: "18750000", unit: "fils", from: "2026-01-01", code: STORED_ONLY, tests: [] },
  // The 3 VAT penalties (the user, 28 Nov 2026): from 14 Apr 2026, citing Cabinet Decision No. 129 of 2025.
  // Their versions from 1 Jan 2026 are archived; the earlier versions are in EARLIER_VERSIONS.
  { key: "vat.penalty.late_registration", section: PEN, rule: "VAT late registration penalty AED 10,000", value: "1000000", unit: "fils", from: "2026-04-14", code: [PENALTIES],
    tests: [behaviour("penalty at risk: late VAT registration AED 10,000"), cd129("vat.penalty.late_registration")] },
  { key: "vat.return.days_after_period_end", section: VAT_LAW, rule: "Return and payment by the 28th day after the end of the tax period", value: "28", unit: "days", from: "2026-01-01", code: [DEADLINES, "lib/proposals/plan.ts", SEED],
    tests: ["lib/tax-rules/deadlines.test.ts :: computeLegalDeadline > VAT return is due 28 days after the period ends", deadline("vat.return.days_after_period_end: quarter ending 31 Mar 2026 → 28 Apr 2026"), taxTeam("vat.return.days_after_period_end", "2026-01-01")] },
  { key: "vat.deregistration.business_days_after_event", section: VAT_LAW, rule: "Deregistration: apply within 20 business days of the event", value: "20", unit: "business_days", from: "2026-01-01", code: [DEADLINES, SEED],
    tests: [deadline("vat.deregistration.business_days_after_event: event Fri 20 Nov 2026 → Fri 18 Dec 2026")] },
  { key: "vat.penalty.late_deregistration_per_month", section: PEN, rule: "VAT late deregistration penalty AED 1,000 per month late", value: "100000", unit: "fils", from: "2026-04-14", code: [PENALTIES],
    tests: ["lib/tax-rules/timeline.test.ts :: penaltyAtRisk > late VAT deregistration: AED 1,000 per month late, capped at AED 10,000 (both from the rules)", cd129("vat.penalty.late_deregistration_per_month")] },
  { key: "vat.penalty.late_deregistration_cap", section: PEN, rule: "… capped at AED 10,000", value: "1000000", unit: "fils", from: "2026-04-14", code: [PENALTIES],
    tests: ["lib/tax-rules/timeline.test.ts :: penaltyAtRisk > late VAT deregistration: AED 1,000 per month late, capped at AED 10,000 (both from the rules)", cd129("vat.penalty.late_deregistration_cap")] },
  { key: "vat.reverse_charge.self_invoicing_required", section: VAT_LAW, rule: "From 1 January 2026, self-invoicing for reverse-charge supplies is no longer required", value: "false", unit: "boolean", from: "2026-01-01", code: ["lib/tax-rules/vat.ts", SETTINGS],
    tests: ["lib/tax-rules/vat.test.ts :: VAT return boxes > adds up sales and purchases into the boxes"] },
  { key: "vat.excess_input_tax.expiry_years", section: VAT_LAW, rule: "Excess recoverable input tax: carried forward or refunded for 5 years from the end of the period, then expires", value: "5", unit: "years", from: "2026-01-01", code: STORED_ONLY, tests: [] },
  { key: "vat.tax_invoice.days_after_supply", section: VAT_LAW, rule: "Tax invoice must be issued within 14 days of the date of supply", value: "14", unit: "days", from: "2026-01-01", code: ["app/(app)/payments/page.tsx", "app/(app)/payments/[id]/page.tsx", "lib/payments/status.ts", "lib/dashboard/model.ts"],
    tests: [
      "lib/payments/status.test.ts :: \"Raise invoice\" appears at the right moment > shows how long it has waited and the last day to issue it (14 days from supply)",
      "tests/db/payments.test.ts :: every invoice is a complete UAE tax invoice, kept exactly as issued > anything still to raise after more than 10 days goes on the slip board",
    ] },

  // ---------------------------------------------------------------- Tax procedures
  { key: "proc.tax_record_update.business_days", section: PROC, rule: "Update tax record (EmaraTax amendment) within 20 business days of the change", value: "20", unit: "business_days", from: "2026-01-01", code: [DEADLINES, SEED],
    tests: ["lib/tax-rules/deadlines.test.ts :: computeLegalDeadline > an EmaraTax amendment on Fri 20 Nov 2026 is due 20 business days later", "tests/db/tasks.test.ts :: legal deadlines from the rules and the holiday table > a VAT amendment on Fri 20 Nov 2026 is due 20 business days later, skipping weekends and holidays"] },
  { key: "proc.reconsideration.business_days", section: PROC, rule: "Reconsideration request within 40 business days of the FTA decision", value: "40", unit: "business_days", from: "2026-01-01", code: [DEADLINES, PENALTIES, SEED],
    tests: ["tests/db/tasks.test.ts :: legal deadlines from the rules and the holiday table > a reconsideration of an FTA decision dated 1 Dec 2026 counts 40 business days, skipping weekends and the holidays in the table", deadline("proc.reconsideration.business_days: decision Tue 1 Dec 2026 → Tue 26 Jan 2027 (no holidays loaded)")] },
  { key: "proc.reconsideration.fta_reply_business_days", section: PROC, rule: "The FTA has up to 45 business days to reply (it can extend)", value: "45", unit: "business_days", from: "2026-01-01", code: STORED_ONLY, tests: [] },
  { key: "proc.refund.claim_years", section: PROC, rule: "Refund claim within 5 years from the end of the relevant tax period", value: "5", unit: "years", from: "2026-01-01", code: [DEADLINES, PENALTIES, SEED],
    tests: ["lib/tax-rules/deadlines.test.ts :: computeLegalDeadline > a refund claim (5 years) counts years as 60 months from the period end"] },
  { key: "proc.refund.transitional_deadline", section: PROC, rule: "Transitional refunds: can be filed until 31 December 2026", value: "2026-12-31", unit: "date", from: "2026-01-01", code: [DEADLINES, "lib/dashboard/model.ts"],
    tests: [
      "lib/tax-rules/deadlines.test.ts :: computeLegalDeadline > transitional refunds: a claim whose 5 years have ended, or end by 31 Dec 2026, can be filed until 31 Dec 2026",
      "tests/db/dashboard.test.ts :: dashboard on the demo data > shows the other seeded warnings, with the penalty at risk",
    ] },
  { key: "proc.refund.fta_decision_business_days", section: PROC, rule: "FTA refund decision within 20 business days of the application", value: "20", unit: "business_days", from: "2026-01-01", code: STORED_ONLY, tests: [] },
  { key: "proc.refund.repayment_business_days", section: PROC, rule: "Repayment starts within 5 business days of approval", value: "5", unit: "business_days", from: "2026-01-01", code: STORED_ONLY, tests: [] },
  { key: "proc.voluntary_disclosure.over_claimed_refund_business_days", section: PROC, rule: "Voluntary disclosure for an over-claimed refund within 20 business days of becoming aware", value: "20", unit: "business_days", from: "2026-01-01", code: STORED_ONLY, tests: [] },
  { key: "proc.voluntary_disclosure.small_excess_limit", section: PROC, rule: "If the excess is AED 10,000 or less, the next return can be used instead", value: "1000000", unit: "fils", from: "2026-01-01", code: STORED_ONLY, tests: [] },
  { key: "proc.audit.window_years", section: PROC, rule: "FTA audit and assessment window: 5 years from the end of the tax period", value: "5", unit: "years", from: "2026-01-01", code: STORED_ONLY, tests: [] },

  // ---------------------------------------------------------------- Administrative penalties
  { key: "pen.late_payment.annual_rate", section: PEN, rule: "Late payment of payable tax: 14% per year (about 1.167% per month)", value: "1400", unit: "basis_points", from: "2026-04-14", code: STORED_ONLY, tests: [] },
  { key: "pen.late_filing.first", section: PEN, rule: "Late return filing AED 1,000 first time", value: "100000", unit: "fils", from: "2026-04-14", code: [PENALTIES, "lib/dashboard/model.ts"],
    tests: ["lib/tax-rules/timeline.test.ts :: penaltyAtRisk > uses the rule in force on the deadline date: before 14 April 2026 the new penalties don't apply", DASH_SLIP] },
  { key: "pen.late_filing.repeat", section: PEN, rule: "… AED 2,000 if repeated within 24 months", value: "200000", unit: "fils", from: "2026-04-14", code: STORED_ONLY, tests: [] },
  { key: "pen.tax_record_update.first", section: PEN, rule: "Failure to update the tax record AED 1,000", value: "100000", unit: "fils", from: "2026-04-14", code: [PENALTIES],
    tests: [behaviour("penalty at risk: a late tax record update AED 1,000 (more if repeated)")] },
  { key: "pen.tax_record_update.repeat", section: PEN, rule: "… AED 5,000 if repeated within 24 months", value: "500000", unit: "fils", from: "2026-04-14", code: STORED_ONLY, tests: [] },
  { key: "pen.repeat_window_months", section: PEN, rule: "Repeat window: 24 months", value: "24", unit: "months", from: "2026-04-14", code: STORED_ONLY, tests: [] },
  { key: "pen.incorrect_return", section: PEN, rule: "Incorrect tax return AED 500 (waived if corrected before the due date, or by voluntary disclosure with no tax difference)", value: "50000", unit: "fils", from: "2026-04-14", code: STORED_ONLY, tests: [] },
  { key: "pen.voluntary_disclosure.monthly_rate", section: PEN, rule: "Voluntary disclosure: 1% per month on the tax difference", value: "100", unit: "basis_points", from: "2026-04-14", code: STORED_ONLY, tests: [] },
  { key: "pen.post_audit_disclosure.fixed_rate", section: PEN, rule: "Disclosure after an audit notice: 15% fixed", value: "1500", unit: "basis_points", from: "2026-04-14", code: STORED_ONLY, tests: [] },
  { key: "pen.post_audit_disclosure.monthly_rate", section: PEN, rule: "… plus 1% per month", value: "100", unit: "basis_points", from: "2026-04-14", code: STORED_ONLY, tests: [] },
  { key: "pen.record_keeping.first", section: PEN, rule: "Record keeping failure AED 10,000", value: "1000000", unit: "fils", from: "2026-04-14", code: STORED_ONLY, tests: [] },
  { key: "pen.record_keeping.repeat", section: PEN, rule: "… AED 20,000 if repeated within 24 months", value: "2000000", unit: "fils", from: "2026-04-14", code: STORED_ONLY, tests: [] },
  { key: "pen.einvoice_failure.per_case", section: PEN, rule: "E-invoice or e-credit note procedure failure AED 2,500 per case", value: "250000", unit: "fils", from: "2026-04-14", code: STORED_ONLY, tests: [] },

  // ---------------------------------------------------------------- Transfer Pricing
  { key: "tp.master_local_file.revenue_threshold", section: "Transfer Pricing", rule: "Master file and local file required if revenue ≥ AED 200,000,000", value: "20000000000", unit: "fils", from: "2023-06-01", code: STORED_ONLY, tests: [taxTeam("tp.master_local_file.revenue_threshold", "2023-06-01")] },
  { key: "tp.master_local_file.group_revenue_threshold", section: "Transfer Pricing", rule: "… or part of a group with consolidated revenue ≥ AED 3,150,000,000", value: "315000000000", unit: "fils", from: "2023-06-01", code: STORED_ONLY, tests: [taxTeam("tp.master_local_file.group_revenue_threshold", "2023-06-01")] },
  { key: "tp.master_local_file.days_to_provide", section: "Transfer Pricing", rule: "Given to the FTA within 30 days of a request", value: "30", unit: "days", from: "2023-06-01", code: STORED_ONLY, tests: [taxTeam("tp.master_local_file.days_to_provide", "2023-06-01")] },

  // ---------------------------------------------------------------- E-invoicing
  { key: "einv.large.revenue_threshold", section: "E-invoicing (Ministerial Decisions No. 243 and 244 of 2025)", rule: "Large group: revenue ≥ AED 50,000,000", value: "5000000000", unit: "fils", from: "2026-05-01", code: ["lib/tax-rules/einvoicing.ts"],
    tests: ["lib/tax-rules/einvoicing.test.ts :: e-invoicing dates per group > suggests the group from revenue: exactly AED 50,000,000 is large", taxTeam("einv.large.revenue_threshold", "2026-05-01")] },
  { key: "einv.large.appoint_asp_by", section: "E-invoicing (Ministerial Decisions No. 243 and 244 of 2025)", rule: "Revenue ≥ AED 50M: appoint an ASP by 30 October 2026", value: "2026-10-30", unit: "date", from: "2026-05-01", code: ["lib/tax-rules/einvoicing.ts", "lib/dashboard/model.ts", "components/clients/EinvoicingCard.tsx"],
    tests: ["lib/tax-rules/einvoicing.test.ts :: e-invoicing dates per group > large (AED 50M or more): appoint an ASP by 30 Oct 2026, go live 1 Jan 2027", taxTeam("einv.large.appoint_asp_by", "2026-05-01")] },
  { key: "einv.large.go_live", section: "E-invoicing (Ministerial Decisions No. 243 and 244 of 2025)", rule: "Revenue ≥ AED 50M: go-live 1 January 2027", value: "2027-01-01", unit: "date", from: "2026-05-01", code: ["lib/tax-rules/einvoicing.ts", "components/clients/EinvoicingCard.tsx"],
    tests: ["lib/tax-rules/einvoicing.test.ts :: e-invoicing dates per group > large (AED 50M or more): appoint an ASP by 30 Oct 2026, go live 1 Jan 2027", taxTeam("einv.large.go_live", "2026-05-01")] },
  { key: "einv.small.appoint_asp_by", section: "E-invoicing (Ministerial Decisions No. 243 and 244 of 2025)", rule: "Revenue < AED 50M: appoint an ASP by 31 March 2027", value: "2027-03-31", unit: "date", from: "2026-05-01", code: ["lib/tax-rules/einvoicing.ts", "lib/dashboard/model.ts", "components/clients/EinvoicingCard.tsx"],
    tests: ["lib/tax-rules/einvoicing.test.ts :: e-invoicing dates per group > under AED 50M: appoint by 31 Mar 2027, go live 1 Jul 2027", taxTeam("einv.small.appoint_asp_by", "2026-05-01")] },
  { key: "einv.small.go_live", section: "E-invoicing (Ministerial Decisions No. 243 and 244 of 2025)", rule: "Revenue < AED 50M: go-live 1 July 2027", value: "2027-07-01", unit: "date", from: "2026-05-01", code: ["lib/tax-rules/einvoicing.ts", "components/clients/EinvoicingCard.tsx"],
    tests: ["lib/tax-rules/einvoicing.test.ts :: e-invoicing dates per group > under AED 50M: appoint by 31 Mar 2027, go live 1 Jul 2027", taxTeam("einv.small.go_live", "2026-05-01")] },
  { key: "einv.government.appoint_asp_by", section: "E-invoicing (Ministerial Decisions No. 243 and 244 of 2025)", rule: "Government entities: appoint an ASP by 31 March 2027", value: "2027-03-31", unit: "date", from: "2026-05-01", code: ["lib/tax-rules/einvoicing.ts", "lib/dashboard/model.ts", "components/clients/EinvoicingCard.tsx"],
    tests: ["lib/tax-rules/einvoicing.test.ts :: e-invoicing dates per group > government entities: appoint by 31 Mar 2027, go live 1 Oct 2027", taxTeam("einv.government.appoint_asp_by", "2026-05-01")] },
  { key: "einv.government.go_live", section: "E-invoicing (Ministerial Decisions No. 243 and 244 of 2025)", rule: "Government entities: go-live 1 October 2027", value: "2027-10-01", unit: "date", from: "2026-05-01", code: ["lib/tax-rules/einvoicing.ts", "components/clients/EinvoicingCard.tsx"],
    tests: ["lib/tax-rules/einvoicing.test.ts :: e-invoicing dates per group > government entities: appoint by 31 Mar 2027, go live 1 Oct 2027", taxTeam("einv.government.go_live", "2026-05-01")] },

  // ---------------------------------------------------------------- Pillar Two (on hold: stored only, nothing built)
  ...(
    [
      ["p2.group_revenue_threshold", "In scope: consolidated revenue ≥ EUR 750 million", "750000000", "eur"],
      ["p2.years_over_threshold", "… in at least 2 …", "2", "count"],
      ["p2.lookback_years", "… of the 4 previous years", "4", "years"],
      ["p2.minimum_etr", "15% minimum effective tax rate", "1500", "basis_points"],
      ["p2.registration.months_after_first_year_end", "Registration: 7 months after the end of the first in-scope year", "7", "months"],
      ["p2.registration.transitional_deadline", "Transitional registration deadline: 30 November 2026 (FTA Decision No. 12 of 2026)", "2026-11-30", "date"],
      ["p2.return.months_after_year_end", "Return and payment: 15 months after year end", "15", "months"],
      ["p2.return.first_year_months", "… 18 months for the first year", "18", "months"],
    ] as const
  ).map(([key, rule, value, unit]): LegalRule => ({
    key,
    section: "Pillar Two / DMTT (on hold: store the rules only, build nothing)",
    rule,
    value,
    unit,
    from: "2025-01-01",
    code: STORED_ONLY,
    tests: ["tests/db/migrations.test.ts :: reference data > seeds all six Pillar Two services switched off", "tests/db/rls.test.ts :: Everyone, including Admin: rules nobody can break > no work can be created for Pillar Two (on hold)", named(key)],
  })),
];

/**
 * VAT penalties that cite Cabinet Decision No. 129 of 2025 from 14 Apr 2026 (the user, 28 Nov 2026).
 * Their exact wording since 8 Dec 2026 is in TAX_TEAM_REFERENCES.
 */
export const VAT_PENALTIES_CD_129 = ["vat.penalty.late_registration", "vat.penalty.late_deregistration_per_month", "vat.penalty.late_deregistration_cap"];

/**
 * Legal references the user named on 28 Nov 2026, replacing vague ones. Each is marked
 * "check reference" until the tax team confirms it. The tax team hasn't answered for Pillar
 * Two yet (8 Dec 2026); the CT late registration penalty, answered "Yes", moved to
 * TAX_TEAM_REFERENCES. The 3 Pillar Two rows that cited FTA Decision No. 12 of 2026 keep it.
 */
const P2_LAW = "Federal Decree-Law No. 60 of 2023; Cabinet Decision No. 142 of 2024";
const P2_FTA = `${P2_LAW}; FTA Decision No. 12 of 2026`;
export const NAMED_REFERENCES: { key: string; legalReference: string }[] = [
  { key: "p2.group_revenue_threshold", legalReference: P2_FTA },
  { key: "p2.years_over_threshold", legalReference: P2_LAW },
  { key: "p2.lookback_years", legalReference: P2_LAW },
  { key: "p2.minimum_etr", legalReference: P2_LAW },
  { key: "p2.registration.months_after_first_year_end", legalReference: P2_FTA },
  { key: "p2.registration.transitional_deadline", legalReference: P2_FTA },
  { key: "p2.return.months_after_year_end", legalReference: P2_LAW },
  { key: "p2.return.first_year_months", legalReference: P2_LAW },
];

/**
 * Section 5A versions changed by the tax team's answers (docs/review/Tax_Rules_For_Review (2).xlsx,
 * 8 Dec 2026), written out by hand from the user's decisions that day. Only references, their
 * status and the e-invoicing names changed: no value or date. None is confirmed: the Head of
 * department confirms rules in the app. (The calculator's numbers are in CALCULATOR_ONLY, the
 * earlier VAT deregistration version in EARLIER_VERSIONS.)
 * - VAT late registration from 14 Apr 2026 stays "check reference": the tax team wrote
 *   "..., Table No." without the number.
 * - The VAT late deregistration "Table 1, Item 4" reference is on the versions from 14 Apr 2026
 *   (the tax team wrote it on the 2021 to 2026 one, which keeps Cabinet Decision No. 49 of 2021).
 */
export interface TaxTeamReference {
  key: string;
  from: string;
  legalReference: string;
  referenceStatus: "stated" | "check_reference";
  name?: string;
}
const CD_40_129 = "Cabinet Decision No. 40 of 2017, as amended by Cabinet Decision No. 129 of 2025";
const MD_97 = "Ministerial Decision No. 97 of 2023 (Transfer Pricing Documentation), under Article 55 of Federal Decree-Law No. 47 of 2022";
const MD_244 = "Ministerial Decision No. 244 of 2025";
const EINV_1 = `Article 5(1)(a), ${MD_244}, as amended by Ministerial Decision No. 66 of 2026`;
export const TAX_TEAM_REFERENCES: TaxTeamReference[] = [
  { key: "ct.penalty.late_registration", from: "2024-03-01", legalReference: "Cabinet Decision No. 10 of 2024", referenceStatus: "stated" },
  { key: "ct.deregistration.months_after_cessation", from: "2023-06-01", legalReference: "FTA Decision No. 6 of 2023 (issued 7 April 2023, effective 1 June 2023)", referenceStatus: "stated" },
  { key: "vat.penalty.late_registration", from: "2026-04-14", legalReference: CD_40_129, referenceStatus: "check_reference" },
  { key: "vat.return.days_after_period_end", from: "2026-01-01", legalReference: "Article 64, Cabinet Decision No. 52 of 2017 (Executive Regulation of Federal Decree-Law No. 8 of 2017 on VAT), as amended", referenceStatus: "stated" },
  { key: "vat.penalty.late_deregistration_per_month", from: "2026-04-14", legalReference: `${CD_40_129}, Table 1, Item 4`, referenceStatus: "stated" },
  { key: "vat.penalty.late_deregistration_cap", from: "2026-04-14", legalReference: `${CD_40_129}, Table 1, Item 4`, referenceStatus: "stated" },
  { key: "tp.master_local_file.revenue_threshold", from: "2023-06-01", legalReference: "Ministerial Decision No. 97 of 2023, issued under Article 55 of Federal Decree-Law No. 47 of 2022", referenceStatus: "stated" },
  { key: "tp.master_local_file.group_revenue_threshold", from: "2023-06-01", legalReference: MD_97, referenceStatus: "stated" },
  { key: "tp.master_local_file.days_to_provide", from: "2023-06-01", legalReference: MD_97, referenceStatus: "stated" },
  { key: "einv.large.revenue_threshold", from: "2026-05-01", legalReference: EINV_1, referenceStatus: "stated", name: "E-invoicing large group (Phase 1): revenue of at least" },
  { key: "einv.large.appoint_asp_by", from: "2026-05-01", legalReference: EINV_1, referenceStatus: "stated", name: "E-invoicing large group (Phase 1): appoint an Accredited Service Provider by" },
  { key: "einv.large.go_live", from: "2026-05-01", legalReference: EINV_1, referenceStatus: "stated", name: "E-invoicing large group (Phase 1): go-live" },
  { key: "einv.small.appoint_asp_by", from: "2026-05-01", legalReference: `Article 5(1)(b), ${MD_244}`, referenceStatus: "stated", name: "E-invoicing revenue under AED 50M (Phase 2): appoint an Accredited Service Provider by" },
  { key: "einv.small.go_live", from: "2026-05-01", legalReference: `Article 5(1)(b), ${MD_244}`, referenceStatus: "stated", name: "E-invoicing revenue under AED 50M (Phase 2): go-live" },
  { key: "einv.government.appoint_asp_by", from: "2026-05-01", legalReference: `Article 5(1)(c), ${MD_244}`, referenceStatus: "stated", name: "E-invoicing government entities (Phase 3): appoint an Accredited Service Provider by" },
  { key: "einv.government.go_live", from: "2026-05-01", legalReference: `Article 5(1)(c), ${MD_244}`, referenceStatus: "stated", name: "E-invoicing government entities (Phase 3): go-live" },
];

/** The rest of section 5A: how rules, dates, invoices and personal data must be handled. */
export interface Principle {
  area: string;
  rule: string;
  code: string[];
  tests: string[];
}

const dates = (name: string) => `lib/tax-rules/dates.test.ts :: ${name}`;
const dl = (name: string) => `lib/tax-rules/deadlines.test.ts :: computeLegalDeadline > ${name}`;
const rls = (name: string) => `tests/db/rls.test.ts :: ${name}`;
const KEPT = "every invoice is a complete UAE tax invoice, kept exactly as issued";
const pay = (name: string) => `tests/db/payments.test.ts :: ${name}`;
const INVOICE_DETAILS = "supabase/migrations/20261127000700_tax_invoice_details.sql";
const NUMBERS = rls("Documents and money > takes each proposal and invoice number in one locked step, so two at once can't share one, and a cancelled attempt gives it back");
const NO_NUMBER_USED = pay(`${KEPT} > can't be issued until FinApt's address and VAT TRN are in Settings, and a refused attempt uses no number`);

export const PRINCIPLES: Principle[] = [
  { area: "Storing rules", rule: "Rules are versioned by date; a calculation or deadline uses the rule in force for that period or event date", code: ["lib/tax-rules/rules.ts"],
    tests: ["lib/tax-rules/rules.test.ts :: ruleInForce > uses the version in force on the date, not the latest one (period straddling 14 April 2026)", "lib/tax-rules/timeline.test.ts :: penaltyAtRisk > uses the rule in force on the deadline date: before 14 April 2026 the new penalties don't apply"] },
  { area: "Storing rules", rule: "Only Admin changes a rule; a change creates a new version and never overwrites; every change is audited", code: ["supabase/migrations/20261121000100_foundation.sql", "app/(app)/settings/actions.ts"],
    tests: [rls("Admin > creates a new rule version: the old one is closed, never overwritten, and the new one starts unconfirmed"), rls("Staff: forbidden actions are refused > can't change, add or confirm tax rules"), rls("Head of department > can't change a rule's value"), rls("Admin > can't create overlapping versions of a rule")] },
  { area: "Storing rules", rule: "Unconfirmed rules show “Not yet confirmed by the tax team”; the Head confirms each rule once", code: ["components/ui/basics.tsx", SETTINGS],
    tests: ["tests/db/migrations.test.ts :: reference data > starts every tax rule as not yet confirmed by the tax team", rls("Head of department > confirms a tax rule; the database records who and when"), rls("Admin > can't confirm tax rules (that is the Head of department's job)"), ct("rules > reports which rules used are not yet confirmed by the tax team")] },
  {
    area: "Storing rules",
    rule: "Every rule has a Source link and a legal reference (the calculator's waiver period is flagged \"source missing\" until the tax team supplies it)",
    code: [SEED, SETTINGS, "supabase/migrations/20261127000100_calculator_port.sql"],
    tests: [behaviour("every rule has a legal reference and a source link (unless flagged 'source missing')")],
  },
  { area: "Storing rules", rule: "No rule for a case → “Enter deadline manually”. Never guess a legal deadline", code: [DEADLINES],
    tests: [dl("never guesses: no rule in force on the date means 'enter manually'"), dl("manual services say so"), dl("asks for the missing date instead of guessing"), ct("rules > never guesses: no rule in force for the period means an error, not a number")] },
  { area: "Counting days", rule: "Business days = Monday to Friday minus public holidays in the table; Saturday and Sunday are the weekend", code: ["lib/tax-rules/dates.ts", "lib/data/rules.ts"],
    tests: [dates("business days > knows the UAE weekend is Saturday and Sunday"), dates("business days > skips public holidays, including ones right before the deadline"), "tests/db/tasks.test.ts :: legal deadlines from the rules and the holiday table > an archived holiday no longer counts"] },
  { area: "Counting days", rule: "Calendar days count every day", code: ["lib/tax-rules/dates.ts"], tests: [dates("daysBetween > counts whole calendar days")] },
  { area: "Counting days", rule: "“Within N of an event” starts counting the day after the event", code: ["lib/tax-rules/dates.ts"],
    tests: [dates("addDays (counting starts the day after the event) > 28 days after the end of Q1 = 28 April"), dates("business days > an event on a weekend starts counting on the next working day")] },
  { area: "Counting days", rule: "Month arithmetic is end-of-month aware (9 months after 31 Mar = 31 Dec; after 30 Jun = 31 Mar; 3 months after 30 Nov = 28/29 Feb)", code: ["lib/tax-rules/dates.ts"],
    tests: [dates("addMonths (end-of-month aware) > 9 months after 31 March = 31 December"), dates("addMonths (end-of-month aware) > 9 months after 30 June = 31 March (30 June is a month end)"), dates("addMonths (end-of-month aware) > 3 months after 30 November = 28 February, or 29 in a leap year")] },
  { area: "Counting days", rule: "A deadline on a weekend or holiday shows the legal date with “falls on a non-working day”; not moved unless shift_deadline_on_holiday is on (default off)", code: [DEADLINES, SEED],
    tests: [dl("flags a legal date on a weekend without moving it (default)"), dl("moves it to the next working day only when the tax team switches that setting on")] },
  { area: "Counting days", rule: "All dates in Asia/Dubai time, stored as date", code: ["lib/tax-rules/dates.ts", "lib/db/pg.ts"], tests: [dates("dubaiToday > is already tomorrow in Dubai at 21:00 UTC")] },
  { area: "Counting days", rule: "Dashboard warning if next year's holidays aren't entered by 1 December", code: ["lib/dashboard/model.ts"], tests: [behaviour("warns the Admin from 1 December if next year's public holidays are missing")] },
  { area: "Penalties", rule: "Slip board shows the penalty at risk using the rule in force on the deadline date", code: [PENALTIES, "lib/dashboard/model.ts"],
    tests: ["lib/tax-rules/timeline.test.ts :: penaltyAtRisk > uses the rule in force on the deadline date: before 14 April 2026 the new penalties don't apply", DASH_SLIP] },
  { area: "FinApt's tax invoices", rule: "Every required field: “Tax Invoice”, FinApt name, address, TRN, number, issue date, date of supply, client name/address/TRN, description, amount, VAT 5%, VAT, total", code: ["lib/pdf/TaxInvoicePdf.tsx", "lib/pdf/invoice-doc.ts", "lib/payments/parties.ts", INVOICE_DETAILS],
    tests: [
      behaviour("a tax invoice carries every field the law requires"),
      "tests/db/payments.test.ts :: raising, paying and chasing invoices > raises a valid tax invoice: next number, issue date today, due date from Settings",
      NO_NUMBER_USED,
      pay(`${KEPT} > can't be issued without the client's address`),
    ] },
  { area: "FinApt's tax invoices", rule: "Sequential numbers with no gaps and no reuse, generated by the database", code: ["supabase/migrations/20261121000400_money.sql"],
    tests: [rls("Documents and money > gives an invoice its number only when it is issued, then makes it read-only"), "tests/db/seed.test.ts :: npm run seed > has invoices in every status, numbered without gaps, and payments that add up", NO_NUMBER_USED, NUMBERS] },
  { area: "FinApt's tax invoices", rule: "Mistakes are fixed with a tax credit note; an issued invoice is never edited or deleted (FinApt's and the client's details stay as they were when it was issued)", code: ["supabase/migrations/20261121000400_money.sql", INVOICE_DETAILS],
    tests: [
      "tests/db/payments.test.ts :: raising, paying and chasing invoices > a credit note corrects an issued invoice (Head only) and the invoice itself never changes",
      pay(`${KEPT} > keeps FinApt's and the client's name, address and TRN as they were when issued`),
      behaviour("a tax invoice carries every field the law requires"),
    ] },
  { area: "FinApt's tax invoices", rule: "VAT rounded to 2 decimals per invoice (half-up), not per line", code: ["lib/money.ts", "supabase/migrations/20261121000400_money.sql"],
    tests: ["lib/money.test.ts :: vatHalfUp > is worked out once on the total, not per line", "lib/money.test.ts :: vatHalfUp > rounds half up to the fils", rls("Documents and money > rejects a document whose VAT is not 5% rounded half-up on the total")] },
  { area: "Proposals", rule: "Fees before VAT, then VAT 5%, then the total; numbers generated by the database in a transaction", code: ["lib/proposals/plan.ts", "lib/pdf/ProposalPdf.tsx", "supabase/migrations/20261121000400_money.sql"],
    tests: ["tests/db/proposals.test.ts :: building a proposal > CT return 5,000 + 4 × VAT returns 1,500: subtotal 11,000, VAT 550, total 11,550", rls("Documents and money > numbers proposals FA-TAX-YYYY-NNNN in order, ignoring any number sent by the browser"), NUMBERS] },
  { area: "Client data protection", rule: "Documents in a private bucket; links expire after 10 minutes", code: ["supabase/migrations/20261121000700_storage.sql", "app/api/documents/[id]/route.ts"],
    tests: [behaviour("documents are kept in a private bucket and links expire after 10 minutes")] },
  { area: "Client data protection", rule: "Emirates ID and passport numbers masked in lists; full number only on the client page, and every view is logged", code: ["lib/mask.ts", "supabase/migrations/20261121000200_clients.sql"],
    tests: ["lib/mask.test.ts :: masking identity numbers > masks an Emirates ID as 784-****-****-NN", rls("Staff: forbidden actions are refused > can't read full Emirates ID / passport numbers directly"), rls("Staff: forbidden actions are refused > can see a full number through reveal_client_identity, and the view is logged"), rls("Staff: forbidden actions are refused > never sees full identity numbers in the audit log")] },
  { area: "Client data protection", rule: "Admin can export a client's data on request: every kind of record, and never a file that silently leaves something out", code: ["lib/clients/data-request.ts", "app/api/clients/[id]/export/route.ts"],
    tests: [
      "tests/unit/client-data-request.test.ts :: a client's data request > has one sheet for every kind of record FinApt holds about the client",
      "tests/unit/client-data-request.test.ts :: a client's data request > makes no file at all if any part couldn't be read (never an export that silently leaves something out)",
    ] },
  { area: "Client data protection", rule: "Backups (point-in-time recovery) documented with how to restore; the hosting region is a question for FinApt management in the README", code: ["README.md"],
    tests: ["tests/legal/docs.test.ts :: the README > says how to turn on point-in-time backups and how to restore", "tests/legal/docs.test.ts :: the README > asks FinApt management where client data may be hosted (the Supabase region)"] },
  { area: "Client data protection", rule: "Never auto-delete; records kept at least the legal period", code: ["supabase/migrations/20261121000100_foundation.sql", "supabase/migrations/20261121001600_security_sweep.sql"],
    tests: [rls("Everyone, including Admin: rules nobody can break > records can't be hard-deleted even with a direct database connection"), "tests/db/security-sweep.test.ts :: every table > with data has a no-delete trigger, even for the service role"] },
];
