/**
 * A fake trial balance (demo data only: the company and every figure are made up) with normal
 * accounts plus the VAT and tax lines that confused the calculator (10 Dec 2026):
 * Input VAT recoverable, Output VAT payable, VAT control account, Corporate tax expense,
 * Provision for corporate tax, Excise tax expense, Non-recoverable VAT (expensed).
 * FY ending 31 Dec 2025, AED. Debits = credits = 3,404,500.
 */
import * as XLSX from "xlsx";

export const TB_ROWS: (string | number | null)[][] = [
  ["Demo Gulf Trading LLC"],
  ["Trial balance as at 31 December 2025 (AED)"],
  [],
  ["Code", "Account", "Debit", "Credit"],
  [1000, "Cash at bank", 1_185_000, null],
  [1100, "Trade receivables", 350_000, null],
  [1300, "Input VAT recoverable", 42_500, null],
  [2000, "Trade payables", null, 210_000],
  [2100, "Output VAT payable", null, 61_250],
  [2110, "VAT control account", null, 18_750],
  [2200, "Provision for corporate tax", null, 60_000],
  [3000, "Share capital", null, 300_000],
  [3100, "Retained earnings", null, 254_500],
  [4000, "Sales revenue", null, 2_500_000],
  [5000, "Cost of sales", 1_200_000, null],
  [6000, "Salaries and wages", 400_000, null],
  [6100, "Office rent", 120_000, null],
  [6200, "Excise tax expense", 15_000, null],
  [6300, "Non-recoverable VAT (expensed)", 12_000, null],
  [6400, "Client entertainment", 20_000, null],
  [7000, "Corporate tax expense", 60_000, null],
];

export function tbWorkbook(rows: (string | number | null)[][] = TB_ROWS, sheet = "Trial Balance"): XLSX.WorkBook {
  const body = rows.slice(4);
  const debit = body.reduce((a, r) => a + Number(r[2] ?? 0), 0);
  const credit = body.reduce((a, r) => a + Number(r[3] ?? 0), 0);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([...rows, ["", "Total", debit, credit]]), sheet);
  return wb;
}
