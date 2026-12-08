/**
 * VAT return from a sales and purchases list. Pure function.
 *
 * The standard rate (5%) comes from the tax rules in force at the end of the
 * period. Checks flag: invalid or missing TRNs, VAT that isn't 5% on a
 * standard-rated line, and duplicate invoice numbers. The boxes follow the
 * FTA VAT return layout (VAT 201): the tax team should confirm the mapping.
 */
import { vatHalfUp } from "../money";
import type { IsoDate } from "./dates";
import { intValue, ruleInForce, type TaxRule } from "./rules";

export type VatCategory = "standard" | "zero" | "exempt" | "reverse_charge" | "import" | "out_of_scope";

export interface VatLine {
  row: number;
  side: "sales" | "purchases";
  invoiceNo: string;
  date: string | null;
  counterparty: string;
  trn: string | null;
  category: VatCategory;
  netFils: number;
  vatFils: number;
  excluded?: boolean;
}

export interface VatFlag {
  row: number;
  kind: "trn_missing" | "trn_invalid" | "rate_not_standard" | "duplicate_invoice";
  message: string;
}

export interface VatBoxes {
  box1_standard_sales: { amount: number; vat: number };
  box3_reverse_charge_sales: { amount: number; vat: number };
  box4_zero_rated: { amount: number };
  box5_exempt: { amount: number };
  box6_imports: { amount: number; vat: number };
  box8_total_sales: { amount: number; vat: number };
  box9_standard_expenses: { amount: number; vat: number };
  box10_reverse_charge_expenses: { amount: number; vat: number };
  box11_total_expenses: { amount: number; vat: number };
  box12_total_due: number;
  box13_recoverable: number;
  box14_payable: number;
}

export type VatResult = { ok: true; rateBp: number; boxes: VatBoxes; flags: VatFlag[]; ruleConfirmed: boolean } | { ok: false; error: string };

const TRN_RE = /^\d{15}$/;
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export function computeVatReturn(lines: VatLine[], periodEnd: IsoDate, rules: readonly TaxRule[]): VatResult {
  const rule = ruleInForce(rules, "vat.rate.standard", periodEnd);
  if (!rule) return { ok: false, error: `No VAT rate is in force for a period ending ${periodEnd}.` };
  const rateBp = intValue(rule, "basis_points");
  const flags: VatFlag[] = [];
  const used = lines.filter((l) => !l.excluded);

  // checks
  const seen = new Map<string, number>();
  for (const l of used) {
    const trn = l.trn ? l.trn.replace(/[\s-]/g, "") : "";
    // input VAT is only recoverable on a tax invoice showing the supplier's TRN
    const trnNeeded = (l.side === "purchases" && l.category === "standard" && l.vatFils > 0) || (l.side === "sales" && l.category === "reverse_charge");
    if (!trn && trnNeeded) flags.push({ row: l.row, kind: "trn_missing", message: `Row ${l.row}: no TRN for ${l.counterparty || "the counterparty"}.` });
    else if (trn && !TRN_RE.test(trn)) flags.push({ row: l.row, kind: "trn_invalid", message: `Row ${l.row}: "${l.trn}" is not a valid TRN (15 digits).` });

    if (l.category === "standard" && l.netFils > 0) {
      const expected = vatHalfUp(l.netFils, rateBp);
      // one fils either way allows for the supplier's own rounding
      if (Math.abs(l.vatFils - expected) > 1) {
        const pct = l.netFils ? ((l.vatFils / l.netFils) * 100).toFixed(2) : "?";
        flags.push({ row: l.row, kind: "rate_not_standard", message: `Row ${l.row}: VAT is ${pct}% of the net amount, not ${rateBp / 100}%.` });
      }
    }

    const key = `${l.side}|${trn || norm(l.counterparty)}|${norm(l.invoiceNo)}`;
    if (l.invoiceNo.trim()) {
      const first = seen.get(key);
      if (first !== undefined) flags.push({ row: l.row, kind: "duplicate_invoice", message: `Row ${l.row}: invoice ${l.invoiceNo} also appears on row ${first}.` });
      else seen.set(key, l.row);
    }
  }

  const add = (side: VatLine["side"], cat: VatCategory, field: "netFils" | "vatFils") =>
    used.filter((l) => l.side === side && l.category === cat).reduce((s, l) => s + l[field], 0);

  // reverse charge: the business accounts for the VAT itself (output) and recovers it (input)
  const rcPurchasesNet = add("purchases", "reverse_charge", "netFils");
  const rcVat = vatHalfUp(Math.max(0, rcPurchasesNet), rateBp);
  const importsNet = add("purchases", "import", "netFils");
  const importsVat = vatHalfUp(Math.max(0, importsNet), rateBp);

  const box1 = { amount: add("sales", "standard", "netFils"), vat: add("sales", "standard", "vatFils") };
  const box3 = { amount: rcPurchasesNet, vat: rcVat };
  const box4 = { amount: add("sales", "zero", "netFils") };
  const box5 = { amount: add("sales", "exempt", "netFils") };
  const box6 = { amount: importsNet, vat: importsVat };
  const box8 = { amount: box1.amount + box3.amount + box4.amount + box5.amount + box6.amount, vat: box1.vat + box3.vat + box6.vat };
  const box9 = { amount: add("purchases", "standard", "netFils"), vat: add("purchases", "standard", "vatFils") };
  const box10 = { amount: rcPurchasesNet + importsNet, vat: rcVat + importsVat };
  const box11 = { amount: box9.amount + box10.amount, vat: box9.vat + box10.vat };

  return {
    ok: true,
    rateBp,
    flags,
    ruleConfirmed: rule.confirmedByTaxTeam,
    boxes: {
      box1_standard_sales: box1,
      box3_reverse_charge_sales: box3,
      box4_zero_rated: box4,
      box5_exempt: box5,
      box6_imports: box6,
      box8_total_sales: box8,
      box9_standard_expenses: box9,
      box10_reverse_charge_expenses: box10,
      box11_total_expenses: box11,
      box12_total_due: box8.vat,
      box13_recoverable: box11.vat,
      box14_payable: box8.vat - box11.vat,
    },
  };
}
