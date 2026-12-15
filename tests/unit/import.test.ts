import { existsSync, readFileSync } from "node:fs";
import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import { clientFormSchema } from "@/lib/clients/schema";
import { clientExportRows } from "@/lib/clients/export";
import {
  buildCandidates,
  checkAgainstExisting,
  defaultValueMaps,
  distinctEnumValues,
  parseFinancialYear,
  suggestEnumValue,
  suggestField,
  suggestMapping,
  type ColumnMapping,
} from "@/lib/import/clients";
import { parseLooseDate, readWorkbook, writeWorkbook } from "@/lib/import/excel";
import type { SheetData } from "@/lib/import/types";

/** A small workbook shaped like the team's tracker, plus TRN and licence columns. */
function fixtureWorkbook(): Uint8Array {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ["Sr. No", "CLIENT NAME", "CLIENT TYPE", "TAX TREATMENT", "TAX YEAR", "CT TRN", "Trade Licence No", "Licence Expiry", "Annual Rvenue 2024"],
    [1, "Falcon Test Trading LLC", "JURIDICAL PERSON", "SBR", "JAN - DEC", "101200000000001", "DED-1", "30/09/2027", 2485748],
    [2, "Harbour Test LLC", "JURIDICAL PERSON", "SRR", "APR - MAR", "101200000000002", "DED-2", "Dec 24, 2027", 5395518],
    [3, "Harbour Test L.L.C", "JURIDICAL PERSON", "SRR", "APR - MAR", "101200000000002", "", "", null], // same TRN, same company
    [4, "Other Name LLC", "NATURAL PERSON", "QFZP", "JAN - DEC", "101200000000003", "DED-3", "13-2-2028", 100],
    [5, "Clash Co LLC", "FOUNDATION", "SBR", "JAN - DEC", "101200000000003", "", "", null], // same TRN, different name
    [6, "Already Here LLC", "Forign Branch", "SBR", "JAN - DEC", "101200000000099", "", "", null], // TRN exists in the app
    [7, "", "", "", "", "123", "", "", null], // no name, bad TRN
  ]);
  XLSX.utils.book_append_sheet(wb, ws, "CTR TY 24");
  return XLSX.write(wb, { type: "array", bookType: "xlsx" }) as Uint8Array;
}

describe("reading the workbook", () => {
  it("finds the header row and the data rows", () => {
    const [sheet] = readWorkbook(fixtureWorkbook());
    expect(sheet?.headers.slice(0, 4)).toEqual(["Sr. No", "CLIENT NAME", "CLIENT TYPE", "TAX TREATMENT"]);
    expect(sheet?.rows.length).toBe(7);
    expect(sheet?.rows[0]?.rowNumber).toBe(2);
  });

  it("reads the date styles used in the tracker, day first", () => {
    expect(parseLooseDate("30/09/2026")).toBe("2026-09-30");
    expect(parseLooseDate("25/9/26")).toBe("2026-09-25");
    expect(parseLooseDate("13-2-2024")).toBe("2024-02-13");
    expect(parseLooseDate("Dec 24, 2025")).toBe("2025-12-24");
    expect(parseLooseDate("Jan 07, 2026.")).toBe("2026-01-07");
    expect(parseLooseDate("6\\/8/2026")).toBe("2026-08-06");
    expect(parseLooseDate("2026-09-30")).toBe("2026-09-30");
    expect(parseLooseDate("31/02/2026")).toBeNull();
    expect(parseLooseDate("next year")).toBeNull();
  });

  it("reads a tax year like JAN - DEC as a 31 December year end", () => {
    expect(parseFinancialYear("JAN - DEC")).toEqual({ month: 12, day: 31 });
    expect(parseFinancialYear("APR - MAR")).toEqual({ month: 3, day: 31 });
    expect(parseFinancialYear("MAR - FEB")).toEqual({ month: 2, day: 29 });
  });

  it("round-trips an export", () => {
    const bytes = writeWorkbook([{ name: "Clients", rows: [{ Name: "A", Revenue: 10.5 }] }]);
    const [sheet] = readWorkbook(bytes);
    expect(sheet?.headers).toEqual(["Name", "Revenue"]);
    expect(sheet?.rows[0]?.cells).toEqual(["A", 10.5]);
  });
});

describe("mapping columns and values", () => {
  it("suggests fields from the tracker's headers", () => {
    expect(suggestField("CLIENT NAME")).toBe("legal_name");
    expect(suggestField("Clinet Name")).toBe("legal_name");
    expect(suggestField("Company Name")).toBe("legal_name");
    expect(suggestField("CLIENT TYPE")).toBe("legal_form");
    expect(suggestField("TAX TREATMENT")).toBe("tax_treatment");
    expect(suggestField("Filing Status / Tax Treatment")).toBe("tax_treatment");
    expect(suggestField("TAX YEAR")).toBe("financial_year");
    expect(suggestField("CT TRN")).toBe("ct_trn");
    expect(suggestField("VAT TRN")).toBe("vat_trn");
    expect(suggestField("Annual Rvenue 2024")).toBe("revenue_aed");
    expect(suggestField("Remarks")).toBe("notes");
    expect(suggestField("Sr. No")).toBe("skip");
    expect(suggestField("WORK STATUS")).toBe("work_status");
    // an invoice's status is never taken for the work's status
    expect(suggestField("Invoice Status")).toBe("skip");
    expect(suggestField("PAYMENT STATUS")).toBe("skip");
  });

  it("maps known values and leaves unknown ones (like SRR) for staff to choose", () => {
    expect(suggestEnumValue("legal_form", "JURIDICAL PERSON")).toBe("juridical_person");
    expect(suggestEnumValue("legal_form", "NATURAL")).toBe("natural_person");
    expect(suggestEnumValue("legal_form", "Forign Branch")).toBe("foreign_branch");
    expect(suggestEnumValue("tax_treatment", "SBR")).toBe("sbr");
    expect(suggestEnumValue("tax_treatment", "QFZP")).toBe("qfzp");
    expect(suggestEnumValue("tax_treatment", "SRR")).toBeNull();
    expect(suggestEnumValue("tax_treatment", "SRR (Tax Liab)")).toBeNull();
  });
});

describe("filled in for you: a company list with its own headings", () => {
  // the shape of a list the team was given (11 Dec 2026): "Company" and "Client" side by side
  const [sheet] = readWorkbook(
    writeWorkbook([
      {
        name: "Companies",
        rows: [
          { "Sr. No": 1, Company: "Atlasine Beauty Salon LLC", Client: "Fatima Benali", Industry: "Beauty & Wellness", Emirate: "Ajman", TRN: "100000000000011", "Licence expiry": "31 May 2027", "Assigned to": "Daniel Mensah", Status: "Active", "Invoice status": "Paid" },
          { "Sr. No": 2, Company: "Blue Harbour Trading FZE", Client: "Omar Haddad", Industry: "Trading", Emirate: "Dubai", TRN: "100000000000012", "Licence expiry": "1 Jan 2027", "Assigned to": "Daniel Mensah", Status: "Pending information", "Invoice status": "" },
          { "Sr. No": 3, Company: "Sana Clinic", Client: "Sana Malik", Industry: "Health", Emirate: "Sharjah", TRN: "", "Licence expiry": "", "Assigned to": "", Status: "Inactive", "Invoice status": "" },
        ],
      },
    ]),
  ) as SheetData[];
  const mapping = suggestMapping(sheet as SheetData);
  const field = (h: string) => mapping[(sheet as SheetData).headers.indexOf(h)];

  it("takes the companies as the clients and the people next to them as the contact", () => {
    expect(field("Company")).toBe("legal_name");
    expect(field("Client")).toBe("contact_name");
  });

  it("reads a Status of Active / Inactive / Pending information as the client's status, with no question", () => {
    expect(field("Status")).toBe("status");
    const words = distinctEnumValues(sheet as SheetData, mapping);
    expect(Object.values(defaultValueMaps(words).status ?? {})).toEqual(["active", "inactive", "waiting_on_client"]);
  });

  it("keeps columns the app has no box for in the client's notes, under their heading", () => {
    expect(field("Industry")).toBe("extra");
    expect(field("Emirate")).toBe("extra");
    expect(field("Sr. No")).toBe("skip");
    expect(field("Invoice status")).toBe("skip");
    const [atlasine] = buildCandidates(sheet as SheetData, mapping, defaultValueMaps(distinctEnumValues(sheet as SheetData, mapping)));
    expect(atlasine?.client.legal_name).toBe("Atlasine Beauty Salon LLC");
    expect(atlasine?.contacts).toEqual([{ name: "Fatima Benali", email: null, phone: null, is_primary: true }]);
    expect(atlasine?.client.notes).toBe("Industry: Beauty & Wellness · Emirate: Ajman");
    expect(atlasine?.client.ct_trn).toBe("100000000000011");
  });

  it("one name column called Client stays the client, whatever it holds", () => {
    const [only] = readWorkbook(writeWorkbook([{ name: "S", rows: [{ Client: "Atlasine Beauty Salon LLC", Notes: "x" }] }])) as SheetData[];
    expect(suggestMapping(only as SheetData)).toEqual(["legal_name", "notes"]);
  });

  it("a Client type of industries (Trading, Services) goes to the notes instead of asking", () => {
    const [s] = readWorkbook(writeWorkbook([{ name: "S", rows: [{ "Company Name": "A LLC", "Client Type": "Trading" }, { "Company Name": "B LLC", "Client Type": "Services" }] }])) as SheetData[];
    expect(suggestMapping(s as SheetData)).toEqual(["legal_name", "extra"]);
    const [t] = readWorkbook(writeWorkbook([{ name: "S", rows: [{ "Company Name": "A LLC", "Client Type": "Juridical person" }] }])) as SheetData[];
    expect(suggestMapping(t as SheetData)).toEqual(["legal_name", "legal_form"]);
  });

  it("a template-style list: every column lands somewhere, with no question", () => {
    const [s] = readWorkbook(
      writeWorkbook([
        {
          name: "Clients",
          rows: [
            { "Company Name *": "Gulf Pearl FZE", "Legal Form": "FZE", "Trade Licence No.": "JAFZA-11893", "Licence Expiry": "30/05/2027", "Incorporation Date": "21/08/2020", "VAT Period": "Quarterly", "VAT Stagger": "Feb/May/Aug/Nov", Services: "CT Return; TP Benchmarking", "Staff Owner": "Priya" },
            { "Company Name *": "Rashid Sole Est", "Legal Form": "Sole Establishment", "Trade Licence No.": "CN-1", "Licence Expiry": "", "Incorporation Date": "", "VAT Period": "Monthly", "VAT Stagger": "Monthly", Services: "VAT Returns", "Staff Owner": "" },
            { "Company Name *": "Kestrel Branch", "Legal Form": "Branch of foreign company", "Trade Licence No.": "", "Licence Expiry": "", "Incorporation Date": "", "VAT Period": "", "VAT Stagger": "", Services: "", "Staff Owner": "" },
          ],
        },
      ]),
    ) as SheetData[];
    const m = suggestMapping(s as SheetData);
    expect(m).toEqual(["legal_name", "legal_form", "trade_license_no", "trade_license_expiry", "event_date", "vat_period", "vat_period", "services", "owner"]);
    const services = [
      { code: "CT-1.4", name: "Corporate Tax Return Preparation & Filing", shortName: "CT Return Preparation & Filing" },
      { code: "VAT-2.4", name: "VAT Return Preparation & Filing", shortName: "VAT Return Preparation & Filing" },
      { code: "TP-3.1", name: "TP Benchmarking Report", shortName: "TP Benchmarking Report" },
    ];
    const lookups = { services, staff: [{ value: "priya-id", label: "Priya Nair" }] };
    const [pearl, sole, branch] = buildCandidates(s as SheetData, m, defaultValueMaps(distinctEnumValues(s as SheetData, m), lookups));
    expect(pearl?.client).toMatchObject({ legal_form: "juridical_person", trade_license_no: "JAFZA-11893", trade_license_expiry: "2027-05-30", vat_tax_period: "quarterly", vat_period_start_month: 2, owner_id: "priya-id" });
    expect(pearl?.client.notes).toBe("Incorporation Date: 21 Aug 2020");
    expect(pearl?.work.map((w) => w.code)).toEqual(["CT-1.4", "TP-3.1"]);
    expect(pearl?.messages).toEqual([]);
    expect(sole?.client).toMatchObject({ legal_form: "natural_person", vat_tax_period: "monthly" });
    expect(branch?.client.legal_form).toBe("foreign_branch");
  });

  it("the team's tracker sheets keep their work status", () => {
    const [s] = readWorkbook(writeWorkbook([{ name: "Deregistration", rows: [{ "Client Name": "A LLC", Status: "Submitted" }, { "Client Name": "B LLC", Status: "In process" }] }])) as SheetData[];
    expect(suggestMapping(s as SheetData)).toEqual(["legal_name", "work_status"]);
  });
});

describe("candidates and duplicates", () => {
  const [sheet] = readWorkbook(fixtureWorkbook());
  if (!sheet) throw new Error("no sheet");
  const mapping = sheet.headers.map(suggestField) as ColumnMapping;
  mapping[6] = "trade_license_no";
  mapping[7] = "trade_license_expiry";
  const valueMaps = defaultValueMaps(distinctEnumValues(sheet, mapping));
  valueMaps.tax_treatment = { ...valueMaps.tax_treatment, SRR: "standard" }; // staff's choice in the value step
  const candidates = buildCandidates(sheet, mapping, valueMaps);

  it("merges rows of the same client (same TRN, same company)", () => {
    const harbour = candidates.find((c) => c.client.ct_trn === "101200000000002");
    expect(harbour?.rowNumbers).toEqual([3, 4]);
    expect(harbour?.status).toBe("new");
    expect(harbour?.client.tax_treatment).toBe("standard");
    expect(harbour?.client.financial_year_end_month).toBe(3);
    expect(harbour?.client.trade_license_expiry).toBe("2027-12-24");
    expect(harbour?.client.last_12m_revenue_fils).toBe(539_551_800);
  });

  it("catches a duplicate TRN inside the file (different names)", () => {
    const clash = candidates.find((c) => c.client.ct_trn === "101200000000003");
    expect(clash?.status).toBe("duplicate");
    expect(clash?.messages.join(" ")).toMatch(/same TRN but have different names/);
  });

  it("catches a TRN that already belongs to a client in the app", () => {
    const checked = checkAgainstExisting(candidates, [
      { id: "x", legal_name: "Existing Holdings LLC", ct_trn: "101200000000099", vat_trn: null, trade_license_no: null },
      { id: "y", legal_name: "Falcon Test Trading", ct_trn: null, vat_trn: null, trade_license_no: null },
    ]);
    const already = checked.find((c) => c.client.ct_trn === "101200000000099");
    expect(already?.status).toBe("duplicate");
    expect(already?.messages.join(" ")).toMatch(/already belongs to "Existing Holdings LLC"/);
    // same name, different (or no) TRN: a warning, not a block
    expect(checked.find((c) => c.client.legal_name === "Falcon Test Trading LLC")?.status).toBe("possible_duplicate");
  });

  it("marks rows without a name as invalid and drops a bad TRN with a message", () => {
    const invalid = candidates.filter((c) => c.status === "invalid");
    expect(invalid.length).toBe(1);
    expect(invalid[0]?.messages.join(" ")).toMatch(/not a valid CT TRN/);
  });
});

describe("the team's real tracker (docs/Client_Record.xlsx, local only)", () => {
  const file = "docs/Client_Record.xlsx";
  it.skipIf(!existsSync(file))("reads every sheet, including the two-row headers", () => {
    const sheets = readWorkbook(readFileSync(file));
    expect(sheets.map((s) => s.name)).toEqual([
      "CTR TY 24",
      "CTR TY 25",
      "Amendments 2026",
      "Deregistration",
      "CT Registration",
      "Complaints & Reconsiderations",
    ]);
    const ty25 = sheets[1];
    expect(ty25?.headers.slice(0, 4)).toEqual(["Sr. no.", "Client Name", "Status / Submission", "Filing Status / Tax Treatment"]);
    const mapping = (ty25?.headers ?? []).map(suggestField);
    expect(mapping[1]).toBe("legal_name");
    expect(mapping[3]).toBe("tax_treatment");
  });
});

describe("client form validation (server side)", () => {
  it("accepts a client with Emirates ID and passport and normalises TRNs", () => {
    const r = clientFormSchema.safeParse({
      legal_name: "Test LLC",
      emirates_id_no: "784-1990-1234567-1",
      passport_no: "n1234567",
      ct_trn: "1012 0000 0000 001",
      financial_year_end_month: "12",
      financial_year_end_day: "31",
      status: "active",
    });
    expect(r.success).toBe(true);
    expect(r.success && r.data.ct_trn).toBe("101200000000001");
    expect(r.success && r.data.passport_no).toBe("N1234567");
  });
  it("refuses bad identity numbers, TRNs and impossible year ends", () => {
    const r = clientFormSchema.safeParse({
      legal_name: "Test LLC",
      emirates_id_no: "123",
      ct_trn: "12345",
      financial_year_end_month: "2",
      financial_year_end_day: "30",
      vat_tax_period: "quarterly",
    });
    expect(r.success).toBe(false);
    const fields = r.success ? [] : r.error.issues.map((i) => i.path[0]);
    expect(fields).toEqual(expect.arrayContaining(["emirates_id_no", "ct_trn", "financial_year_end_day", "vat_period_start_month", "vat_trn"]));
  });
});

describe("client export", () => {
  it("keeps identity numbers masked and shows money in AED", () => {
    const [row] = clientExportRows([
      {
        legal_name: "A LLC",
        trade_name: null,
        client_type: "mainland",
        legal_form: "juridical_person",
        trade_license_no: "DED-1",
        trade_license_expiry: "2027-01-31",
        emirates_id_masked: "784-****-****-12",
        emirates_id_expiry: null,
        passport_masked: null,
        passport_expiry: null,
        ct_trn: "101200000000001",
        vat_trn: null,
        financial_year_end_month: 12,
        financial_year_end_day: 31,
        tax_treatment: "sbr",
        vat_tax_period: null,
        status: "active",
        owner_name: "Priya",
        last_12m_revenue_fils: 250_000_000,
        last_12m_taxable_sales_fils: null,
      },
    ]);
    expect(row?.["Emirates ID"]).toBe("784-****-****-12");
    expect(row?.["Year end"]).toBe("31 December");
    expect(row?.["Revenue, last 12 months (AED)"]).toBe(2_500_000);
    expect(row?.["Licence expiry"]).toBe("31 Jan 2027");
  });
});
