import { describe, expect, it } from "vitest";
import { clientForPath, expiryFromText, guessDocuments, isJunkFile, nameWords, typedExpiry, updateDocument } from "@/lib/import/documents";

const clients = [
  { key: "sunrise", name: "Demo Sunrise Bakery LLC", licenceExpiry: "2027-10-31" },
  { key: "atlas", name: "Demo Atlas Tech Solutions LLC" },
  { key: "pearl-h", name: "Demo Pearl Holdings LLC" },
  { key: "pearl-r", name: "Demo Pearl Retail LLC" },
  { key: "waha", name: "Demo Al Waha Trading L.L.C" },
  { key: "noor", name: "Noor FZE" },
];

describe("which client a dropped document is for", () => {
  it("a folder named after the client", () => {
    expect(clientForPath("Documents/Demo Sunrise Bakery LLC/Trade Licence.pdf", clients)).toBe("sunrise");
    expect(clientForPath("Demo Al Waha Trading LLC/bank.pdf", clients)).toBe("waha");
  });

  it("the start of the client's name in the file name", () => {
    expect(clientForPath("Demo Atlas Tech - Emirates ID (Hassan Rahimi).pdf", clients)).toBe("atlas");
    expect(clientForPath("Demo Al Waha Trading - Audited Financial Statements 2025.pdf", clients)).toBe("waha");
    expect(clientForPath("Noor FZE passport.pdf", clients)).toBe("noor");
  });

  it("the closest name wins; a tie or one shared word is left to a person", () => {
    expect(clientForPath("Demo Pearl Retail - VAT certificate.pdf", clients)).toBe("pearl-r");
    expect(clientForPath("Demo Pearl - VAT certificate.pdf", clients)).toBeNull();
    expect(clientForPath("Demo - scan 3.pdf", clients)).toBeNull();
    expect(clientForPath("scan_0001.pdf", clients)).toBeNull();
  });

  it("ignores LLC, FZE and dots in names", () => {
    expect(nameWords("Demo Al Waha Trading L.L.C")).toEqual(["demo", "al", "waha", "trading"]);
    expect(nameWords("Blue Lagoon Consultancy FZ-LLC.pdf")).toEqual(["blue", "lagoon", "consultancy"]);
  });
});

describe("first guesses for dropped files", () => {
  const files = [
    { id: "1", path: "Documents/Demo Sunrise Bakery LLC/Demo Sunrise Bakery - Trade Licence.pdf", name: "Demo Sunrise Bakery - Trade Licence.pdf" },
    { id: "2", path: "Documents/Demo Sunrise Bakery LLC/Demo Sunrise Bakery - Passport (Lina Farouk).pdf", name: "Demo Sunrise Bakery - Passport (Lina Farouk).pdf" },
    { id: "3", path: "Documents/scan_0001.pdf", name: "scan_0001.pdf" },
    { id: "4", path: "Documents/Thumbs.db", name: "Thumbs.db" },
    { id: "5", path: "Documents/~$draft.docx", name: "~$draft.docx" },
  ];

  it("the client, the type from the name, and the licence's expiry from the client's details", () => {
    expect(guessDocuments(files, clients)).toEqual([
      { id: "1", path: files[0]?.path, name: files[0]?.name, client: "sunrise", type: "Trade License", expiry: "2027-10-31", expiryFrom: "client", fileExpiry: null },
      { id: "2", path: files[1]?.path, name: files[1]?.name, client: "sunrise", type: "Passport", expiry: null, expiryFrom: null, fileExpiry: null },
      { id: "3", path: files[2]?.path, name: files[2]?.name, client: null, type: "Other", expiry: null, expiryFrom: null, fileExpiry: null },
    ]);
  });

  it("on a client's own page every file is for that client", () => {
    const only = { key: "noor", name: "Noor FZE", licenceExpiry: "2027-01-31" };
    expect(guessDocuments(files.slice(0, 3), null, only).map((d) => [d.client, d.type, d.expiry])).toEqual([
      ["noor", "Trade License", "2027-01-31"],
      ["noor", "Passport", null],
      ["noor", "Other", null],
    ]);
  });

  it("skips system files and Office's temporary copies", () => {
    expect(["Thumbs.db", "desktop.ini", ".DS_Store", "~$draft.docx"].every(isJunkFile)).toBe(true);
    expect(isJunkFile("Trade Licence.pdf")).toBe(false);
  });
});

describe("the expiry date printed in a document", () => {
  it("the date after Expires / Expiry date / Valid until, day first", () => {
    expect(expiryFromText("Trade Licence\nLicence no. DED-900104\nIssued: 01/11/2026   Expires: 31/10/2027", "Trade License")).toBe("2027-10-31");
    expect(expiryFromText("Name: Lina Farouk\nPassport no. X0000104\nExpires: 20/05/2031", "Passport")).toBe("2031-05-20");
    expect(expiryFromText("Issue Date 02/03/2023 Expiry Date 02/03/2028", "Emirates ID")).toBe("2028-03-02");
    expect(expiryFromText("Date of expiry: 11 February 2030", "Passport")).toBe("2030-02-11");
    expect(expiryFromText("This licence is valid until 31st Dec 2027.", "Trade License")).toBe("2027-12-31");
    expect(expiryFromText("EXPIRY DATE: 2028-07-01", "Emirates ID")).toBe("2028-07-01");
  });

  it("a lease's end date from its term", () => {
    expect(expiryFromText("Premises: Shop 7\nTerm: 01/11/2026 to 31/10/2027", "Lease Agreement / Ejari")).toBe("2027-10-31");
  });

  it("never guesses: no label, a document that doesn't expire, or a statement's period", () => {
    expect(expiryFromText("Issued: 01/11/2026", "Trade License")).toBeNull();
    expect(expiryFromText("Period: 01/07/2026 to 30/09/2026", "Bank Statement")).toBeNull();
    expect(expiryFromText("Period: 01/07/2026 to 30/09/2026", "Passport")).toBeNull();
    expect(expiryFromText("Expires: 31/02/2027", "Passport")).toBeNull(); // no such day
    expect(expiryFromText("", "Passport")).toBeNull();
  });
});

describe("changing a dropped document", () => {
  const row = guessDocuments([{ id: "1", path: "Noor FZE passport.pdf", name: "Noor FZE passport.pdf" }], clients)[0];
  if (!row) throw new Error("no row");

  it("the file's own date wins over the client's licence, and follows the type", () => {
    const read = updateDocument(row, { fileExpiry: "2030-02-11" }, null);
    expect([read.expiry, read.expiryFrom]).toEqual(["2030-02-11", "file"]);
    // now called a bank statement: statements don't expire
    expect(updateDocument(read, { type: "Bank Statement" }, null).expiry).toBeNull();
    // a trade licence with no date in the file: the client's licence expiry
    const licence = updateDocument({ ...row, fileExpiry: null }, { type: "Trade License" }, "2027-01-31");
    expect([licence.expiry, licence.expiryFrom]).toEqual(["2027-01-31", "client"]);
  });

  it("a date somebody typed is never replaced", () => {
    const typed = typedExpiry(row, "2029-09-09");
    expect(updateDocument(typed, { fileExpiry: "2030-02-11" }, "2027-01-31").expiry).toBe("2029-09-09");
    expect(updateDocument(typed, { type: "Trade License" }, "2027-01-31").expiry).toBe("2029-09-09");
    // cleared by hand: the automatic dates come back
    expect(updateDocument(typedExpiry(typed, null), { fileExpiry: "2030-02-11" }, null).expiry).toBe("2030-02-11");
  });
});
