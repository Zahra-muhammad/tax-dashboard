import { describe, expect, it } from "vitest";
import { guessChecklistItem, guessDocType } from "@/lib/documents";

describe("what a file is, from its name", () => {
  it.each([
    ["Trade Licence 2026.pdf", "Trade License"],
    ["AlNoor_TradeLicense.pdf", "Trade License"],
    ["Trade License Cancellation Certificate.pdf", "Other"],
    ["owner passport copy.jpg", "Passport"],
    ["EID-front.png", "Emirates ID"],
    ["MOA signed.pdf", "MOA"],
    ["VAT certificate.pdf", "Tax Registration Certificate"],
    ["Audited Financial Statements FY2025.pdf", "Financial Statements"],
    ["bank statement Nov.csv", "Bank Statement"],
    ["Ejari 2026.pdf", "Lease Agreement / Ejari"],
    ["scan0001.pdf", null],
    ["FinApt_Client_List_Import_Test.xlsx", null],
  ])("%s", (name, type) => expect(guessDocType(name)).toBe(type));

  const items = [
    { id: "1", label: "Proof of business cessation (Signed Board resolution)" },
    { id: "2", label: "Sales invoices and credit notes" },
    { id: "3", label: "Purchase invoices and debit notes" },
    { id: "4", label: "Supporting Documents" },
  ];
  it("picks the checklist line it is clearly about, and nothing when it isn't clear", () => {
    expect(guessChecklistItem("Board-Resolution_signed.pdf", items)?.id).toBe("1");
    expect(guessChecklistItem("SalesInvoices Q3.xlsx", items)?.id).toBe("2");
    expect(guessChecklistItem("invoices and notes.xlsx", items)).toBeNull(); // both fit
    expect(guessChecklistItem("scan0001.pdf", items)).toBeNull();
  });
});
