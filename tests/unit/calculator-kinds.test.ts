/**
 * The corporate tax calculator and the VAT calculator (10 Dec 2026): one engine, two
 * calculators, each with its own sections, checks, settings and figure.
 */
import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { parseWorkbook } from "@/lib/calculator/engine/parse";
import type { Flag, Workspace } from "@/lib/calculator/engine/types";
import { applyParsedFiles, emptyWorkspace, evaluate } from "@/lib/calculator/engine/workspace";
import { CALC_KINDS, flagsFor, isCalcKind, settingIsFor, stepOf } from "@/lib/calculator/kinds";
import { calculatorSettings } from "@/lib/calculator/rules";
import { calculationResult, openItems } from "@/lib/calculator/result";
import { isoDate } from "@/lib/tax-rules/dates";

const ids = (kind: "ct" | "vat") => CALC_KINDS[kind].sections.map(([id]) => id);

describe("each calculator has its own sections", () => {
  it("corporate tax: the company's profile, accounts and computation; no VAT return", () => {
    expect(ids("ct")).toEqual(expect.arrayContaining(["upload", "profile", "accounts", "computation", "flags", "deadlines", "settings"]));
    expect(ids("ct")).not.toContain("vat");
    expect(ids("ct")).not.toContain("return-details");
  });

  it("VAT: the return period and the VAT return; no profile, accounts or computation", () => {
    expect(ids("vat")).toEqual(["upload", "return-details", "vat", "flags", "settings"]);
  });

  it("section ids are unique and steps count from 1 in each calculator", () => {
    for (const kind of ["ct", "vat"] as const) expect(new Set(ids(kind)).size).toBe(ids(kind).length);
    expect(stepOf("ct", "upload")).toBe("1");
    expect(stepOf("vat", "vat")).toBe("3");
    expect(stepOf("vat", "computation")).toBeUndefined();
  });

  it("only ct and vat are calculators", () => {
    expect(isCalcKind("ct")).toBe(true);
    expect(isCalcKind("vat")).toBe(true);
    expect(isCalcKind("p2")).toBe(false);
    expect(isCalcKind(undefined)).toBe(false);
  });
});

const flag = (id: string, key: string): Flag => ({ id, key, level: "HIGH", message: key, action: "" });
const FLAGS = [flag("VAT", "VAT:dup:P-1"), flag("CUR", "CUR"), flag("DOC", "DOC:clientName"), flag("DOC", "DOC:trn"), flag("DOC", "DOC:pbt"), flag("AB-06", "AB-06:fines"), flag("SBR", "SBR")];
const keys = (fs: Flag[]) => fs.map((f) => f.key);

describe("each calculator shows its own checks", () => {
  it("corporate tax: everything except the VAT register checks", () => {
    expect(keys(flagsFor("ct", FLAGS))).toEqual(["CUR", "DOC:clientName", "DOC:trn", "DOC:pbt", "AB-06:fines", "SBR"]);
  });

  it("VAT: the VAT checks, the currency check and files that look like another client's", () => {
    expect(keys(flagsFor("vat", FLAGS))).toEqual(["VAT:dup:P-1", "CUR", "DOC:clientName", "DOC:trn"]);
  });

  it("no check is lost: every one shows in at least one calculator", () => {
    const shown = new Set([...keys(flagsFor("ct", FLAGS)), ...keys(flagsFor("vat", FLAGS))]);
    expect(shown.size).toBe(FLAGS.length);
  });
});

describe("each calculator lists its own settings", () => {
  it("VAT: only VAT rules; corporate tax: all of them", () => {
    expect(settingIsFor("vat", "vat.rate.standard")).toBe(true);
    expect(settingIsFor("vat", "ct.rate.standard")).toBe(false);
    expect(settingIsFor("vat", "pen.late_payment.annual_rate")).toBe(false);
    expect(settingIsFor("ct", "ct.rate.standard")).toBe(true);
    expect(settingIsFor("ct", "vat.rate.standard")).toBe(true);
  });

  it("the VAT calculator has its rate among the calculator's settings", () => {
    const uses = calculatorSettings([], isoDate("2026-09-30")).uses.filter((u) => settingIsFor("vat", u.ruleKey));
    expect(uses.map((u) => u.ruleKey)).toEqual(["vat.rate.standard"]);
  });
});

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
// the same purchase invoice twice: a VAT check
const PURCHASES = [
  ["Invoice No", "Invoice Date", "Supplier", "Supplier TRN", "Description", "Net AED", "VAT Rate", "VAT AED", "Gross AED"],
  ["P-1", "2026-07-01", "Office Co", "100400000000022", "Stationery", 10_000, "5%", 500, 10_500],
  ["P-1", "2026-07-01", "Office Co", "100400000000022", "Stationery", 10_000, "5%", 500, 10_500],
];
const workspace = (): Workspace => applyParsedFiles(emptyWorkspace(), [parseWorkbook(book({ TB, "Purchase Invoices": PURCHASES }), "pack.xlsx")]);

describe("what is still open, and the saved result, by calculator", () => {
  const ws = workspace();
  const ev = evaluate(ws);
  const open = (fs: Flag[]) => fs.filter((f) => (f.level === "HIGH" || f.level === "MEDIUM") && !ws.resolved[f.key]).length;

  it("the file gives both corporate tax and VAT checks", () => {
    expect(ev.flags.some((f) => f.id === "VAT")).toBe(true);
    expect(ev.flags.some((f) => f.id !== "VAT")).toBe(true);
  });

  it("VAT counts only its own checks: no company profile or account questions", () => {
    expect(openItems(ws, ev, "vat")).toEqual({ profile: 0, lines: 0, flags: open(flagsFor("vat", ev.flags)) });
  });

  it("corporate tax leaves the VAT checks to the VAT return", () => {
    expect(openItems(ws, ev, "ct").flags).toBe(open(flagsFor("ct", ev.flags)));
  });

  it("the saved result's check counts follow the calculator", () => {
    const settings = calculatorSettings([], isoDate("2026-09-30"));
    for (const kind of ["ct", "vat"] as const) {
      const shown = flagsFor(kind, ev.flags);
      const r = calculationResult(ws, ev, settings, kind);
      expect(r.flags.high).toBe(shown.filter((f) => f.level === "HIGH").length);
      expect(r.final).toBe(r.open.profile + r.open.lines + r.open.flags === 0);
    }
  });
});
