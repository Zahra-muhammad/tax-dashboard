/** Phase 8: every staff change from the calculator's suggestion needs a reason; the client record fills the profile. */
import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { parseWorkbook } from "@/lib/calculator/engine/parse";
import type { Workspace } from "@/lib/calculator/engine/types";
import { applyParsedFiles, emptyWorkspace, evaluate } from "@/lib/calculator/engine/workspace";
import { calculationLines, missingReasons, staffEdits } from "@/lib/calculator/edits";
import { fieldsFromRecord, prefillWorkspace, recordPatch, type ClientRecordPrefill } from "@/lib/calculator/prefill";

function book(sheets: Record<string, unknown[][]>) {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  return wb;
}

const TB = [
  ["Code", "Particulars", "Debit", "Credit", "Comment"],
  [1001, "Cash at bank", 500_000, null, ""],
  [3000, "Share capital", null, 100_000, ""],
  [4000, "Revenue", null, 900_000, ""],
  [6000, "Salaries", 400_000, null, ""],
  [6100, "Consultancy fees", 100_000, null, ""],
];
const PURCHASES = [
  ["Invoice No", "Invoice Date", "Supplier", "Supplier TRN", "Description", "Net AED", "VAT Rate", "VAT AED", "Gross AED"],
  ["P-1", "2026-07-01", "Office Co", "100400000000022", "Stationery", 10_000, "5%", 500, 10_500],
  ["P-1", "2026-07-01", "Office Co", "100400000000022", "Stationery", 10_000, "5%", 500, 10_500],
];

const workspace = (): Workspace => applyParsedFiles(emptyWorkspace(), [parseWorkbook(book({ TB, "Purchase Invoices": PURCHASES }), "pack.xlsx")]);
const keyOf = (ws: Workspace, account: string) => ws.tbLines.find((l) => l.account === account)?.key as string;

describe("staff edits need a reason", () => {
  it("a file read as it is has no edits", () => {
    const ws = workspace();
    expect(staffEdits(ws, evaluate(ws))).toEqual([]);
  });

  it("moving a line to another category without a reason is refused; with a reason it's kept", () => {
    const ws = workspace();
    const key = keyOf(ws, "Consultancy fees");
    const moved: Workspace = { ...ws, mappings: { [key]: "entertainment_client" } };
    const edits = staffEdits(moved, evaluate(moved));
    expect(edits).toHaveLength(1);
    expect(edits[0]).toMatchObject({ kind: "category", section: "accounts" });
    expect(missingReasons(edits)).toHaveLength(1);

    const withReason: Workspace = { ...moved, answers: { [key]: { note: "These were client dinners (invoices seen)" } } };
    const ev = evaluate(withReason);
    expect(missingReasons(staffEdits(withReason, ev))).toEqual([]);
    const row = calculationLines(withReason, ev).find((r) => r.details.key === key);
    expect(row).toMatchObject({ final_treatment: "entertainment_client", edit_reason: "These were client dinners (invoices seen)" });
    expect(row?.suggested_treatment).not.toBe("entertainment_client");
  });

  it("a changed input VAT treatment, a repeated invoice counted after all, and a figure typed by hand all need a reason", () => {
    const ws = workspace();
    const ev0 = evaluate(ws);
    const [first, repeat] = ev0.vat.purchases;
    expect(repeat?.excluded).toBe(true);
    const changed: Workspace = {
      ...ws,
      vatChoices: { [first!.key]: { treatment: "blocked" }, [repeat!.key]: { include: true } },
      headline: { ...ws.headline, pbt: { value: 123_000, byHand: true } },
    };
    const kinds = missingReasons(staffEdits(changed, evaluate(changed))).map((e) => e.kind).sort();
    expect(kinds).toEqual(["by_hand", "count_repeat", "vat_treatment"]);

    const explained: Workspace = {
      ...changed,
      vatChoices: { [first!.key]: { treatment: "blocked", reason: "Gift for a client" }, [repeat!.key]: { include: true, reason: "Two real orders the same day" } },
      headline: { ...changed.headline, pbt: { value: 123_000, byHand: true, note: "From the signed accounts, page 4" } },
    };
    const ev = evaluate(explained);
    expect(missingReasons(staffEdits(explained, ev))).toEqual([]);
    // every row that differs from the suggestion carries its reason (the database refuses it otherwise)
    for (const r of calculationLines(explained, ev)) {
      if (r.final_treatment !== r.suggested_treatment || r.source === "manual") expect(r.edit_reason, r.label).toBeTruthy();
    }
  });
});

describe("the client record fills the profile", () => {
  const rec: ClientRecordPrefill = {
    legalName: "Al Noor Trading LLC",
    ctTrn: "100111222333444",
    vatTrn: "100999888777666",
    clientType: "mainland",
    legalForm: "juridical_person",
    taxTreatment: "sbr",
    periodStart: "2025-01-01",
    periodEnd: "2025-12-31",
  };

  it("fills name, TRN, legal form, SBR election and the period, marked 'from client record'", () => {
    const ws = prefillWorkspace(emptyWorkspace(), rec, "ct");
    expect(ws.clientName).toBe("Al Noor Trading LLC");
    expect(ws.trn).toBe("100111222333444");
    expect(ws.profile).toMatchObject({ legalForm: "mainland", electSBR: true, periodStart: "2025-01-01", periodEnd: "2025-12-31" });
    expect([...fieldsFromRecord(ws, rec, "ct")].sort()).toEqual(["clientName", "electSBR", "legalForm", "periodEnd", "periodStart", "trn"]);
    // the VAT calculator uses the VAT TRN
    expect(recordPatch(rec, "vat").trn).toBe("100999888777666");
  });

  it("a changed answer no longer shows 'from client record'; a group member's legal form is left for staff", () => {
    const ws = prefillWorkspace(emptyWorkspace(), rec, "ct");
    const edited: Workspace = { ...ws, clientName: "Something else" };
    expect(fieldsFromRecord(edited, rec, "ct").has("clientName")).toBe(false);
    expect(recordPatch({ ...rec, clientType: "group_member", taxTreatment: null }, "ct").legalForm).toBeUndefined();
  });

  it("a company name found in a file is still never filled in by itself", () => {
    const ws: Workspace = { ...emptyWorkspace(), suggestedClientName: "Name From The File LLC" };
    const filled = prefillWorkspace(ws, { ...rec, legalName: "" }, "ct");
    expect(filled.clientName).toBe("");
    expect(filled.suggestedClientName).toBe("Name From The File LLC");
  });
});
