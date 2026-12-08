/**
 * Phase 8: the calculator's screens and working papers in the app.
 * - The calculator's own rule "no tax numbers hard-coded outside settings.ts" (its test
 *   checks the engine) also holds for the screens moved into components/calculator and the
 *   app's calculator code.
 * - Working papers use the tax rules for the period, and say which version each figure used.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { parseFile } from "@/lib/calculator/engine/parse";
import { applyParsedFiles, emptyWorkspace } from "@/lib/calculator/engine/workspace";
import { clientReportFile, workingPaperFile } from "@/lib/calculator/papers";
import { isoDate } from "@/lib/tax-rules/dates";
import type { TaxRule } from "@/lib/tax-rules/rules";
import { seededRules } from "../fixtures-rules";

const ROOT = join(__dirname, "..", "..");
const LAW =
  /(?<![\w.])(0\.09|0\.75|0\.14|375[_,]?000|12[_,]?000[_,]?000|3[_,]?000[_,]?000|3[_,]?150[_,]?000[_,]?000|40[_,]?000[_,]?000|200[_,]?000[_,]?000|50[_,]?000[_,]?000|2029-12-31|2023-06-01|2026-04-14)(?![\w.])/;

function files(dir: string): string[] {
  const out: string[] = [];
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (/\.(ts|tsx)$/.test(f)) out.push(p);
  }
  return out;
}

describe("no tax numbers hard-coded in the calculator screens", () => {
  it("components/calculator and the calculator pages and actions", () => {
    const list = [
      ...files(join(ROOT, "components", "calculator")),
      join(ROOT, "app", "(app)", "calculator", "page.tsx"),
      join(ROOT, "app", "(app)", "calculator", "actions.ts"),
      join(ROOT, "app", "(app)", "tasks", "[id]", "calculator", "page.tsx"),
    ];
    expect(list.length).toBeGreaterThan(10);
    expect(list.filter((f) => LAW.test(readFileSync(f, "utf-8")))).toEqual([]);
  });

  it("the client's name is never filled in from a file in the moved screens (the 'Use … from the file' button stays)", () => {
    const profile = readFileSync(join(ROOT, "components", "calculator", "Profile.tsx"), "utf-8");
    expect(profile).toContain("from the file");
    expect(profile).toContain("suggestedClientName");
  });
});

describe("working papers", () => {
  let rules: TaxRule[];
  beforeAll(async () => {
    rules = await seededRules();
  }, 180_000);

  const alNoor = () => {
    const bytes = readFileSync(join(ROOT, "tests", "calculator", "fixtures", "Test_Al_Noor_Trading_FY2025.xlsx"));
    const { parsed } = parseFile(new Uint8Array(bytes), "Test_Al_Noor_Trading_FY2025.xlsx");
    return applyParsedFiles(emptyWorkspace(), [parsed]);
  };

  it("the Excel file shows the tax_rules version behind every figure, and keeps the calculator's CT-… name", () => {
    const file = workingPaperFile(alNoor(), rules, isoDate("2025-12-31"));
    expect(file.fileName).toMatch(/^CT-/);
    const wb = XLSX.read(file.bytes, { type: "array" });
    const rows = XLSX.utils.sheet_to_json<string[]>(wb.Sheets["Settings used"]!, { header: 1 });
    expect(rows[0]).toEqual(["Setting", "What it is", "Value used", "Tax rule", "Legal reference", "In force from", "In force to", "Status"]);
    const rate = rows.find((r) => r[0] === "rate");
    expect(rate?.[3]).toBe("ct.rate.standard");
    const waiver = rows.find((r) => r[0] === "deadlines.waiverMonths");
    // the tax team gave its reference on 8 Dec 2026 (before that: "Source missing")
    expect(waiver?.[4]).toBe("FTA Public Clarification CTP006 – Late Registration Penalty Waiver");
    // the rule version used for FY 2025: the VAT rate from 1 Jan 2018 to 31 Dec 2025
    const vat = rows.find((r) => r[0] === "vatRate");
    expect(vat?.slice(3, 8)).toEqual(["vat.rate.standard", "Federal Decree-Law No. 8 of 2017, Art. 3", "2018-01-01", "2025-12-31", "Not yet confirmed by the tax team"]);
    const late = rows.find((r) => r[0] === "penalties.latePaymentAnnualRate");
    expect(late?.[3]).toBe("pen.late_payment.annual_rate");
  });

  it("the PDF report is made with the same rules", () => {
    const file = clientReportFile(alNoor(), rules, isoDate("2025-12-31"));
    expect(file.fileName).toMatch(/^CT-.*\.pdf$/);
    expect(Buffer.from(file.bytes.subarray(0, 4)).toString()).toBe("%PDF");
  });
});
