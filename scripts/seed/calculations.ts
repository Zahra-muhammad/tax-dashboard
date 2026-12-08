/**
 * Demo calculations: a made-up trial balance and made-up VAT registers, read by the real
 * calculator engine exactly as if staff had uploaded them, so the calculator pages open on
 * something real. Every name and figure here is fake.
 */
import * as XLSX from "xlsx";
import { parseWorkbook } from "../../lib/calculator/engine/parse";
import type { Workspace } from "../../lib/calculator/engine/types";
import { applyParsedFiles, emptyWorkspace } from "../../lib/calculator/engine/workspace";
import { prefillWorkspace, type CalcType, type ClientRecordPrefill } from "../../lib/calculator/prefill";

function book(sheets: Record<string, unknown[][]>): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  return wb;
}

const TRIAL_BALANCE = [
  ["Code", "Particulars", "Debit", "Credit", "Comment"],
  [1100, "Bank - current account", 425_000, null, ""],
  [1200, "Trade receivables", 310_000, null, ""],
  [2100, "Trade payables", null, 184_000, ""],
  [3000, "Share capital", null, 300_000, ""],
  [4000, "Consulting revenue", null, 1_850_000, ""],
  [4100, "Interest received", null, 12_000, ""],
  [6000, "Salaries", 920_000, null, ""],
  [6100, "Office rent", 180_000, null, ""],
  [6200, "Client entertainment", 24_000, null, ""],
  [6300, "Traffic fines", 3_500, null, ""],
  [6400, "Depreciation", 41_000, null, ""],
  [6500, "Bank charges", 4_500, null, ""],
  [null, "Total", 1_908_000, 2_346_000, ""],
];

const VAT_REGISTERS = {
  "Sales Invoices": [
    ["Invoice No", "Invoice Date", "Customer", "Customer TRN", "Description", "Net AED", "VAT Rate", "VAT AED", "Gross AED"],
    ["S-101", "2026-07-08", "Demo Retail LLC", "100400000000011", "Consulting services", 120_000, "5%", 6_000, 126_000],
    ["S-102", "2026-08-14", "Demo Export FZE", "", "Services to a client abroad", 45_000, "0%", 0, 45_000],
  ],
  "Purchase Invoices": [
    ["Invoice No", "Invoice Date", "Supplier", "Supplier TRN", "Description", "Net AED", "VAT Rate", "VAT AED", "Gross AED"],
    ["P-501", "2026-07-20", "Demo Office Supplies", "100400000000022", "Stationery", 10_000, "5%", 500, 10_500],
    ["P-502", "2026-08-02", "Demo IT Services", "", "Laptop repairs", 25_000, "5%", 1_250, 26_250],
  ],
};

/** A demo workspace for a CT or VAT return, with the client record filled in. */
export function demoWorkspace(type: CalcType, record: ClientRecordPrefill): Workspace {
  const wb = type === "ct" ? book({ TB: TRIAL_BALANCE }) : book(VAT_REGISTERS);
  const parsed = parseWorkbook(wb, type === "ct" ? "Demo_Trial_Balance.xlsx" : "Demo_VAT_Registers.xlsx");
  return prefillWorkspace(applyParsedFiles(emptyWorkspace(), [parsed]), record, type);
}
