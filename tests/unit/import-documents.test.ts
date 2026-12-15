import { describe, expect, it } from "vitest";
import { clientForPath, guessDocuments, isJunkFile, nameWords } from "@/lib/import/documents";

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
      { id: "1", path: files[0]?.path, name: files[0]?.name, client: "sunrise", type: "Trade License", expiry: "2027-10-31" },
      { id: "2", path: files[1]?.path, name: files[1]?.name, client: "sunrise", type: "Passport", expiry: null },
      { id: "3", path: files[2]?.path, name: files[2]?.name, client: null, type: "Other", expiry: null },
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
