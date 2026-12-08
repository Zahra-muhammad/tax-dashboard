import { beforeAll, describe, expect, it } from "vitest";
import { seededRules } from "../../tests/fixtures-rules";
import { isoDate } from "./dates";
import type { TaxRule } from "./rules";
import { computeVatReturn, type VatLine } from "./vat";

let rules: TaxRule[];
beforeAll(async () => {
  rules = await seededRules();
}, 60_000);

const AED = (n: number) => Math.round(n * 100);
const line = (p: Partial<VatLine> & Pick<VatLine, "row" | "side">): VatLine => ({
  invoiceNo: `INV-${p.row}`,
  date: "2026-09-15",
  counterparty: "Supplier LLC",
  trn: "100400000000001",
  category: "standard",
  netFils: AED(1_000),
  vatFils: AED(50),
  ...p,
});
const END = isoDate("2026-09-30");

describe("VAT return checks", () => {
  it("flags a 4% line, a missing TRN and a duplicate invoice", () => {
    const r = computeVatReturn(
      [
        line({ row: 2, side: "sales", invoiceNo: "S-1", trn: null }),
        line({ row: 3, side: "purchases", netFils: AED(1_000), vatFils: AED(40) }), // 4%
        line({ row: 4, side: "purchases", trn: null, invoiceNo: "P-9", counterparty: "No TRN Trading" }), // missing TRN on input VAT
        line({ row: 5, side: "purchases", invoiceNo: "P-7" }),
        line({ row: 6, side: "purchases", invoiceNo: "p-7 " }), // same supplier, same invoice number
      ],
      END,
      rules,
    );
    if (!r.ok) throw new Error(r.error);
    const kinds = r.flags.map((f) => `${f.row}:${f.kind}`);
    expect(kinds).toContain("3:rate_not_standard");
    expect(kinds).toContain("4:trn_missing");
    expect(kinds).toContain("6:duplicate_invoice");
    expect(kinds).not.toContain("2:trn_missing"); // a customer without a TRN is fine on a sale
    expect(r.flags.find((f) => f.row === 3)?.message).toMatch(/4\.00% of the net amount, not 5%/);
  });

  it("flags a TRN that isn't 15 digits", () => {
    const r = computeVatReturn([line({ row: 2, side: "purchases", trn: "12345" })], END, rules);
    expect(r.ok && r.flags.map((f) => f.kind)).toEqual(["trn_invalid"]);
  });

  it("accepts VAT within one fils of 5% (the supplier's own rounding)", () => {
    const r = computeVatReturn([line({ row: 2, side: "purchases", netFils: 1001, vatFils: 51 })], END, rules);
    expect(r.ok && r.flags).toEqual([]);
  });
});

describe("VAT return boxes", () => {
  it("adds up sales and purchases into the boxes", () => {
    const r = computeVatReturn(
      [
        line({ row: 2, side: "sales", netFils: AED(100_000), vatFils: AED(5_000) }),
        line({ row: 3, side: "sales", category: "zero", netFils: AED(20_000), vatFils: 0 }),
        line({ row: 4, side: "sales", category: "exempt", netFils: AED(5_000), vatFils: 0 }),
        line({ row: 5, side: "purchases", netFils: AED(40_000), vatFils: AED(2_000) }),
        line({ row: 6, side: "purchases", category: "reverse_charge", netFils: AED(10_000), vatFils: 0 }),
        line({ row: 7, side: "purchases", category: "standard", netFils: AED(1_000), vatFils: AED(50), excluded: true }),
      ],
      END,
      rules,
    );
    if (!r.ok) throw new Error(r.error);
    expect(r.boxes.box1_standard_sales).toEqual({ amount: AED(100_000), vat: AED(5_000) });
    expect(r.boxes.box3_reverse_charge_sales).toEqual({ amount: AED(10_000), vat: AED(500) });
    expect(r.boxes.box8_total_sales).toEqual({ amount: AED(135_000), vat: AED(5_500) });
    expect(r.boxes.box11_total_expenses).toEqual({ amount: AED(50_000), vat: AED(2_500) });
    expect(r.boxes.box14_payable).toBe(AED(3_000));
  });

  it("never guesses the rate: no rule in force means an error", () => {
    // VAT started on 1 January 2018: no rate is loaded before that
    expect(computeVatReturn([], isoDate("2017-12-31"), rules).ok).toBe(false);
    expect(computeVatReturn([], isoDate("2025-12-31"), rules).ok).toBe(true);
  });
});
