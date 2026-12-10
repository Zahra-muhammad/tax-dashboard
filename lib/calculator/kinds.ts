/**
 * The corporate tax calculator and the VAT calculator (user, 10 Dec 2026: "they both are
 * different things"). One engine works both out, unchanged; this says what each one SHOWS:
 * its own sections, its own checks, its own settings and its own figure at the top. Pure,
 * tested in tests/unit/calculator-kinds.test.ts.
 *
 * In plain words:
 * - Corporate tax (CT) is a yearly tax on profit: it needs the accounts (trial balance,
 *   financial statements), the company's profile, and adjustments to get taxable income.
 * - VAT is a tax on sales, filed every quarter or month: it needs the sales and purchase
 *   lists (registers) for the period, and comes to "VAT payable" or "VAT refundable".
 */
import type { Flag } from "@/lib/calculator/engine/types";
import type { CalcType } from "./prefill";

export type CalcKind = CalcType;

export function isCalcKind(v: unknown): v is CalcKind {
  return v === "ct" || v === "vat";
}

export interface CalcKindInfo {
  badge: string;
  title: string;
  /** In a sentence: "Switch to the VAT calculator". */
  name: string;
  /** One line under the title on the choice page. */
  pitch: string;
  /** What to upload, in the files section. */
  files: string;
  /** The sections, in order: [element id, menu label]. */
  sections: [string, string][];
}

export const CALC_KINDS: Record<CalcKind, CalcKindInfo> = {
  ct: {
    badge: "CT",
    title: "Corporate tax calculator",
    name: "corporate tax calculator",
    pitch: "Taxable income and corporate tax for a financial year, from the accounts.",
    files: "the trial balance, financial statements, general ledger, the auditor’s report and other company records",
    sections: [
      ["upload", "Upload"],
      ["profile", "Profile"],
      ["numbers", "Numbers"],
      ["accounts", "Accounts"],
      ["ledger", "Ledger"],
      ["computation", "Computation"],
      ["flags", "Flags"],
      ["deadlines", "Deadlines"],
      ["settings", "Settings"],
    ],
  },
  vat: {
    badge: "VAT",
    title: "VAT return calculator",
    name: "VAT calculator",
    pitch: "VAT payable or refundable for a quarter or month, from the sales and purchase lists.",
    files: "the sales register, purchase register and imports list for the period (they can be sheets in one workbook)",
    sections: [
      ["upload", "Upload"],
      ["return-details", "Period"],
      ["vat", "VAT return"],
      ["flags", "Checks"],
      ["settings", "Settings"],
    ],
  },
};

/** The step number a section shows ("1", "2" …), from its place in that calculator. */
export function stepOf(kind: CalcKind, id: string): string | undefined {
  const i = CALC_KINDS[kind].sections.findIndex(([s]) => s === id);
  return i === -1 ? undefined : String(i + 1);
}

/** Uploaded documents disagree on who the client is: that matters to both calculators. */
const IDENTITY_DOC_FLAGS = new Set(["DOC:clientName", "DOC:trn"]);

/**
 * The checks each calculator shows (and that must be cleared before approval):
 * - CT: everything except the VAT register checks (those belong to the VAT return);
 * - VAT: the VAT register checks, the currency check, and files that look like another
 *   client's. Corporate tax checks (accounts, profit, profile) are not VAT's business.
 */
export function flagsFor(kind: CalcKind, flags: readonly Flag[]): Flag[] {
  if (kind === "ct") return flags.filter((f) => f.id !== "VAT");
  return flags.filter((f) => f.id === "VAT" || f.id === "CUR" || (f.id === "DOC" && IDENTITY_DOC_FLAGS.has(f.key)));
}

/** The tax rule settings each calculator lists (VAT uses only the VAT rate). */
export function settingIsFor(kind: CalcKind, ruleKey: string): boolean {
  return kind === "vat" ? ruleKey.startsWith("vat.") : true;
}
