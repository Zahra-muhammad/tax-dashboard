import { beforeAll, describe, expect, it } from "vitest";
import { seededRules } from "../../tests/fixtures-rules";
import { isoDate } from "./dates";
import { einvoicingDates, suggestEinvoicingGroup } from "./einvoicing";
import type { TaxRule } from "./rules";

let rules: TaxRule[];
beforeAll(async () => {
  rules = await seededRules();
}, 60_000);

const TODAY = isoDate("2026-11-22");

describe("e-invoicing dates per group", () => {
  it("large (AED 50M or more): appoint an ASP by 30 Oct 2026, go live 1 Jan 2027", () => {
    expect(einvoicingDates("large", rules, TODAY)).toMatchObject({ kind: "dates", appointAspBy: "2026-10-30", goLive: "2027-01-01", confirmedByTaxTeam: false });
  });
  it("under AED 50M: appoint by 31 Mar 2027, go live 1 Jul 2027", () => {
    expect(einvoicingDates("small", rules, TODAY)).toMatchObject({ appointAspBy: "2027-03-31", goLive: "2027-07-01" });
  });
  it("government entities: appoint by 31 Mar 2027, go live 1 Oct 2027", () => {
    expect(einvoicingDates("government", rules, TODAY)).toMatchObject({ appointAspBy: "2027-03-31", goLive: "2027-10-01" });
  });
  it("never guesses: no group or no rule in force means no dates", () => {
    expect(einvoicingDates(null, rules, TODAY).kind).toBe("unknown");
    expect(einvoicingDates("large", rules, isoDate("2026-01-01")).kind).toBe("unknown");
  });
  it("suggests the group from revenue: exactly AED 50,000,000 is large", () => {
    expect(suggestEinvoicingGroup(5_000_000_000, rules, TODAY)).toBe("large");
    expect(suggestEinvoicingGroup(4_999_999_999, rules, TODAY)).toBe("small");
    expect(suggestEinvoicingGroup(null, rules, TODAY)).toBeNull();
  });
});
