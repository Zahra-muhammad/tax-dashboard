/** Bringing in the company's clients: their services, open work and the Excel template. Today is Thu 10 Dec 2026. */
import { describe, expect, it } from "vitest";
import type { PlanContext, PlanService } from "@/lib/clients/plan";
import { buildCandidates, checkAgainstExisting, defaultValueMaps, distinctEnumValues, mergeCandidates, suggestField, suggestSheetService, type ColumnMapping } from "@/lib/import/clients";
import { readWorkbook, writeGrids } from "@/lib/import/excel";
import type { SheetData } from "@/lib/import/types";
import { buildImportPlan, mergeWork, parseVatPeriod, splitServices, suggestOwner, suggestService, suggestWorkState, templateSheets, type ImportWork } from "@/lib/import/work";
import { isoDate, UAE_WEEKEND } from "@/lib/tax-rules/dates";
import type { TaxRule } from "@/lib/tax-rules/rules";

const d = isoDate;
const rule = (key: string, value: string, unit: TaxRule["unit"]): TaxRule => ({ key, name: key, value, unit, legalReference: "t", sourceUrl: null, effectiveFrom: d("2023-06-01"), effectiveTo: null, confirmedByTaxTeam: false });
const base: Omit<PlanService, "id" | "code" | "name" | "shortName" | "tax"> = {
  enabled: true, onHoldReason: null, repeats: null, ruleType: "manual", taxRuleKey: null, eventLabel: null, ruleDescription: null, trackerCode: "advisory", expectedDays: null, checklist: [],
};
const services: PlanService[] = [
  { ...base, id: "reg", code: "CT-1.1", name: "Corporate Tax Registration", shortName: "CT Registration", tax: "CT", ruleType: "months_after_event", taxRuleKey: "ct.registration.resident_company.months_after_incorporation", eventLabel: "Date of incorporation", trackerCode: "registration" },
  { ...base, id: "dereg", code: "CT-1.2", name: "Corporate Tax Deregistration", shortName: "CT Deregistration", tax: "CT" },
  { ...base, id: "ct", code: "CT-1.4", name: "Corporate Tax Return Preparation & Filing", shortName: "CT Return", tax: "CT", repeats: "yearly", ruleType: "months_after_year_end", taxRuleKey: "ct.return.months_after_period_end", trackerCode: "return" },
  { ...base, id: "vat", code: "VAT-2.4", name: "VAT Return Preparation & Filing", shortName: "VAT Return", tax: "VAT", repeats: "per_vat_period", ruleType: "days_after_period_end", taxRuleKey: "vat.return.days_after_period_end", trackerCode: "return" },
  { ...base, id: "p2", code: "P2-4.1", name: "Pillar Two Applicability Assessment", shortName: "Pillar Two", tax: "P2", enabled: false, onHoldReason: "On hold" },
];
const ctx: PlanContext = {
  services, rules: [rule("ct.registration.resident_company.months_after_incorporation", "3", "months"), rule("ct.return.months_after_period_end", "9", "months"), rule("vat.return.days_after_period_end", "28", "days")],
  holidays: [], weekend: [...UAE_WEEKEND], shiftOnNonWorkingDay: false, today: d("2026-12-10"),
};
const staff = [{ value: "u1", label: "Priya Nair" }, { value: "u2", label: "Daniel Cruz" }, { value: "u3", label: "Daniel Haddad" }];
const lookups = { services, staff };
const work = (w: Partial<ImportWork> & { code: string }): ImportWork => ({ state: "open", event_date: null, deadline: null, ...w });
const decYear = { financial_year_end_month: 12, financial_year_end_day: 31, vat_tax_period: null, vat_period_start_month: null };

describe("the words in the file", () => {
  it("knows services by code, by name and by the tracker's own words; anything else is left to a person", () => {
    expect(suggestService("CT-1.4", services)).toBe("CT-1.4");
    expect(suggestService("vat-2.4 VAT return", services)).toBe("VAT-2.4");
    expect(suggestService("CTR TY 25", services)).toBe("CT-1.4");
    expect(suggestService("CT DEREGISTRATION", services)).toBe("CT-1.2");
    expect(suggestService("RETAINERS", services)).toBeNull();
    expect(splitServices("CTR Filing/ CT DEREGISTRATION")).toEqual(["CTR Filing", "CT DEREGISTRATION"]);
  });

  it("reads a status as open or finished, and never guesses an unclear one", () => {
    expect(suggestWorkState("CTR SUBMITTED")).toBe("finished");
    expect(suggestWorkState("In process")).toBe("open");
    expect(suggestWorkState("Partially submitted")).toBe("open");
    expect(suggestWorkState("No client response")).toBeNull();
    expect(suggestWorkState("???")).toBeNull();
  });

  it("finds the account owner by full name, or by a first name only one person has", () => {
    expect(suggestOwner("priya", staff)).toBe("u1");
    expect(suggestOwner("Daniel", staff)).toBeNull(); // there are two
    expect(suggestOwner("Daniel Cruz", staff)).toBe("u2");
  });

  it("reads VAT periods, and says when it can't", () => {
    expect(parseVatPeriod("Quarterly, Feb")).toEqual({ period: "quarterly", startMonth: 2 });
    expect(parseVatPeriod("Quarterly (Jan - Mar)")).toEqual({ period: "quarterly", startMonth: 1 });
    expect(parseVatPeriod("Monthly")).toEqual({ period: "monthly", startMonth: 1 });
    expect(parseVatPeriod("Quarterly")).toEqual({ unclear: "Quarterly" });
    expect(parseVatPeriod("")).toBeNull();
  });
});

describe("the same service twice", () => {
  it("keeps the later return and remembers an older one that is still open", () => {
    expect(mergeWork([work({ code: "CT-1.4", deadline: d("2025-09-30") }), work({ code: "CT-1.4", deadline: d("2026-09-30"), state: "finished" })])).toEqual([
      { code: "CT-1.4", state: "finished", event_date: null, deadline: "2026-09-30", also_open: ["2025-09-30"] },
    ]);
  });
  it("lets open work win over finished work without mixing their dates", () => {
    expect(mergeWork([work({ code: "CT-1.2", state: "finished", event_date: d("2024-01-01") }), work({ code: "CT-1.2" })])).toEqual([work({ code: "CT-1.2" })]);
  });
});

describe("what gets set up", () => {
  it("a CT return repeats; last year's return isn't created again once its deadline has passed", () => {
    const r = buildImportPlan([work({ code: "CT-1.4" })], decYear, ctx);
    expect(r.plan.recurrences).toHaveLength(1);
    expect(r.plan.tasks).toHaveLength(0);
  });

  it("but it IS created when the file says that very return is still open (it is overdue)", () => {
    const r = buildImportPlan([work({ code: "CT-1.4", deadline: d("2026-09-30") })], decYear, ctx);
    expect(r.plan.tasks).toHaveLength(1);
    expect(r.plan.rows.some((x) => x.deadline?.date === "2026-09-30")).toBe(true);
  });

  it("other work becomes a task only when it is open; finished work and on-hold services don't", () => {
    const r = buildImportPlan(
      [work({ code: "CT-1.1", event_date: d("2026-11-15") }), work({ code: "CT-1.2", state: "finished" }), work({ code: "P2-4.1" })], decYear, ctx);
    expect(r.plan.tasks).toHaveLength(1);
    expect(r.plan.rows.map((x) => x.deadline?.date)).toEqual(["2027-02-15"]); // 3 months after incorporation
    expect(r.notes).toEqual(["Pillar Two is on hold, so it isn't set up."]);
  });

  it("a return that can't repeat yet is left out with the reason, and the rest is still set up", () => {
    const r = buildImportPlan([work({ code: "VAT-2.4" }), work({ code: "CT-1.2" })], decYear, ctx);
    expect(r.plan.recurrences).toHaveLength(0);
    expect(r.plan.tasks).toHaveLength(1);
    expect(r.notes.join(" ")).toMatch(/VAT/);
  });

  it("an older open return is pointed out, never dropped without a word", () => {
    const r = buildImportPlan([{ ...work({ code: "CT-1.4", state: "finished" }), also_open: [d("2025-09-30")] }], decYear, ctx);
    expect(r.notes.join(" ")).toContain("30 Sep 2025");
  });
});

describe("the template and several sheets", () => {
  const sheets = (): SheetData[] => readWorkbook(writeGrids(templateSheets(services, staff)));
  const mapOf = (s: SheetData) => s.headers.map(suggestField) as ColumnMapping;

  it("every column of the template is understood by itself", () => {
    const [clients, openWork] = sheets();
    expect(mapOf(clients as SheetData)).not.toContain("skip");
    expect(new Set(mapOf(clients as SheetData)).size).toBe(clients?.headers.length);
    expect(mapOf(openWork as SheetData)).toEqual(["legal_name", "services", "work_status", "event_date", "work_deadline"]);
  });

  it("the help sheets are never read as clients, and Pillar Two isn't offered", () => {
    const [, , help, lists] = sheets();
    expect(mapOf(help as SheetData)).not.toContain("legal_name");
    expect(mapOf(lists as SheetData)).not.toContain("legal_name");
    expect(JSON.stringify(lists?.rows)).not.toContain("P2-4.1");
  });

  it("a client on both sheets becomes one, with its services, work and owner", () => {
    const [clients, openWork] = readWorkbook(
      writeGrids([
        { name: "Clients", rows: [["Client name", "Corporate Tax TRN", "Tax year", "Account owner", "Services"], ["Demo Trading LLC", "101200000000001", "JAN - DEC", "Priya", "CT-1.4"], ["Second LLC", null, null, null, null]] },
        { name: "Open work", rows: [["Client name", "Service", "Work status", "Legal deadline"], ["DEMO TRADING L.L.C", "CT-1.2", "Open", "31/01/2027"]] },
      ]),
    ) as [SheetData, SheetData];
    const lists = [clients, openWork].map((s) => {
      const m = mapOf(s);
      return buildCandidates(s, m, defaultValueMaps(distinctEnumValues(s, m), lookups), suggestSheetService(s, m, lookups));
    });
    const merged = mergeCandidates(lists);
    expect(merged.map((c) => c.client.legal_name)).toEqual(["Demo Trading LLC", "Second LLC"]);
    expect(merged[0]?.client.owner_id).toBe("u1");
    expect(merged[0]?.from).toEqual(["Clients: row 2", "Open work: row 2"]);
    expect(merged[0]?.work).toEqual([work({ code: "CT-1.4" }), work({ code: "CT-1.2", deadline: d("2027-01-31") })]);

    // imported once already: the second time the same file can't add it again
    const again = checkAgainstExisting(merged, [{ id: "x", legal_name: "Demo Trading LLC", ct_trn: "101200000000001", vat_trn: null, trade_license_no: null }]);
    expect(again.map((c) => c.status)).toEqual(["duplicate", "new"]);
  });

  it("two clients with the same name and different TRNs stay two clients", () => {
    const list = (trn: string, name: string) =>
      buildCandidates({ name, headerRow: 0, headers: [], rows: [{ rowNumber: 2, cells: ["Same Name LLC", trn] }] }, ["legal_name", "ct_trn"], {});
    expect(mergeCandidates([list("101200000000001", "A"), list("101200000000002", "B")])).toHaveLength(2);
  });
});
