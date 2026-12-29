/** The approved proposal design: the values that change per client (lib/proposals/document/data.ts). */
import { describe, expect, it } from "vitest";
import {
  DEFAULT_TIMELINE,
  attachmentHeader,
  coverMonthText,
  defaultLetterRef,
  defaultPaymentTerms,
  defaultTaxYear,
  documentFileBase,
  isCtFilingProposal,
  letterDateText,
  proposalDocData,
  proposalFileBase,
  resolveDocFields,
  type ProposalDocSource,
} from "@/lib/proposals/document/data";
import { isoDate } from "@/lib/tax-rules/dates";

const TODAY = isoDate("2026-12-29");

/** A fake CT filing proposal with nothing saved yet. */
function source(patch: Partial<ProposalDocSource> = {}): ProposalDocSource {
  return {
    ref_no: "FA-TAX-2026-0082",
    payment_term: "advance_100",
    vat_rate_bp: 500,
    vat_fils: 15_000,
    total_fils: 315_000,
    letter_ref: null,
    letter_date: null,
    licence_authority: null,
    licence_no: null,
    business_activities: null,
    tax_year: null,
    payment_terms_text: null,
    timeline: null,
    signatory_name: null,
    signatory_title: null,
    client: { legal_name: "Test Trading LLC", trade_license_no: "12345", financial_year_end_month: 12, financial_year_end_day: 31 },
    lines: [{ description: "CIT Filing of Test Trading LLC for TY 2026", line_total_fils: 300_000, service: { code: "CT-1.4" } }],
    signatoryDefaults: { name: "Test Signatory", title: "Partner" },
    ...patch,
  };
}

describe("dates and reference on the letter", () => {
  it("the letter date reads like the approved one, and the cover shows its month", () => {
    expect(letterDateText(isoDate("2026-12-24"))).toBe("Dec 24, 2026");
    expect(letterDateText(isoDate("2027-01-05"))).toBe("Jan 5, 2027");
    expect(coverMonthText(isoDate("2026-12-24"))).toBe("December 2026");
    expect(coverMonthText(isoDate("2027-09-01"))).toBe("September 2027");
  });

  it("the ready-made reference is the letter's year and month, then the proposal's own number", () => {
    expect(defaultLetterRef("FA-TAX-2026-0082", isoDate("2026-12-24"))).toBe("FinApt/Tax/2612/0082");
    expect(defaultLetterRef("FA-TAX-2027-0001", isoDate("2027-01-03"))).toBe("FinApt/Tax/2701/0001");
  });

  it("the tax year is the client's financial year the letter falls in, named by the year it ends", () => {
    // 31 December year end
    expect(defaultTaxYear(isoDate("2026-12-24"), 12, 31)).toBe(2026);
    expect(defaultTaxYear(isoDate("2027-01-05"), 12, 31)).toBe(2027);
    // 31 March year end: April 2026 to March 2027 is the year ending 2027
    expect(defaultTaxYear(isoDate("2026-03-31"), 3, 31)).toBe(2026);
    expect(defaultTaxYear(isoDate("2026-04-01"), 3, 31)).toBe(2027);
    expect(defaultTaxYear(isoDate("2026-12-24"), 3, 31)).toBe(2027);
    // a 29 February year end ends on the 28th in other years
    expect(defaultTaxYear(isoDate("2027-02-28"), 2, 29)).toBe(2027);
    expect(defaultTaxYear(isoDate("2027-03-01"), 2, 29)).toBe(2028);
    // no year end on file: the letter's own year
    expect(defaultTaxYear(isoDate("2026-12-24"), null, null)).toBe(2026);
  });

  it("paying everything up front is written as in the approved proposal; other terms use the app's words", () => {
    expect(defaultPaymentTerms("advance_100")).toBe("100% advance");
    expect(defaultPaymentTerms("split_50_50")).toBe("50% in advance, 50% on draft");
  });
});

describe("which proposals get the CT filing pages", () => {
  it("only CT return filing (CT-1.4) proposals", () => {
    expect(isCtFilingProposal([{ service: { code: "CT-1.4" } }])).toBe(true);
    expect(isCtFilingProposal([{ service: { code: "CT-1.4" } }, { service: { code: "CT-1.4" } }])).toBe(true);
    expect(isCtFilingProposal([{ service: { code: "CT-1.4" } }, { service: { code: "VAT-2.4" } }])).toBe(false);
    expect(isCtFilingProposal([])).toBe(false);
  });
});

describe("building the document's data", () => {
  it("says what is missing instead of printing an empty box", () => {
    const r = proposalDocData(source(), TODAY);
    expect(r).toEqual({ ok: false, problems: ["Fill in: Licence authority, Business activities."] });
    const noSignatory = proposalDocData(source({ licence_authority: "X", business_activities: "Y", signatoryDefaults: { name: null, title: " " } }), TODAY);
    expect(noSignatory).toEqual({ ok: false, problems: ["Fill in: Signatory name, Signatory title."] });
  });

  it("refuses more fee lines than the page holds, no lines at all, and a timeline it can't read", () => {
    const filled = { licence_authority: "X", business_activities: "Y" };
    const line = { description: "CIT Filing", line_total_fils: 100_000, service: { code: "CT-1.4" } };
    const four = proposalDocData(source({ ...filled, lines: [line, line, line, line] }), TODAY);
    expect(four.ok ? [] : four.problems).toEqual(["The fees page has room for 3 fee lines; this proposal has 4."]);
    const three = proposalDocData(source({ ...filled, lines: [line, line, line] }), TODAY);
    expect(three.ok).toBe(true);
    const none = proposalDocData(source({ ...filled, lines: [] }), TODAY);
    expect(none.ok ? [] : none.problems).toEqual(["Add a service first."]);
    const badTimeline = proposalDocData(source({ ...filled, timeline: { days: "8 - 10" } }), TODAY);
    expect(badTimeline.ok ? [] : badTimeline.problems).toEqual(["The saved timeline can't be read. Save the timeline again."]);
  });

  it("other services get the same design, with up to 8 fee lines and each service's own scope", () => {
    const filled = { licence_authority: "X", business_activities: "Y" };
    const vatLine = { description: "VAT return filing (quarterly)", line_total_fils: 100_000, service: { code: "VAT-2.4", name: "VAT Return Filing", tax: "VAT" } };
    const vat = proposalDocData(
      source({ ...filled, lines: [vatLine], wording: { scope: { "VAT-2.4": "- Preparing the return.\n\n• Filing it on EmaraTax." }, assumptions: "Figures are final.", exclusions: "Audits." } }),
      TODAY,
    );
    if (!vat.ok) throw new Error(vat.problems.join(" "));
    expect(vat.data).toMatchObject({
      kind: "services",
      taxLabel: "VAT",
      services: [{ name: "VAT Return Filing", scope: ["Preparing the return.", "Filing it on EmaraTax."] }],
      assumptions: ["Figures are final.", "Audits."],
    });
    // no scope written yet: the service's name stands in
    const bare = proposalDocData(source({ ...filled, lines: [vatLine] }), TODAY);
    expect(bare.ok && bare.data.services).toEqual([{ name: "VAT Return Filing", scope: ["VAT Return Filing"] }]);
    // CT and VAT together are "Tax"
    const mixed = proposalDocData(source({ ...filled, lines: [vatLine, { ...vatLine, service: { code: "CT-1.1", name: "Corporate Tax Registration", tax: "CT" } }] }), TODAY);
    expect(mixed.ok && mixed.data.taxLabel).toBe("Tax");
    const eight = proposalDocData(source({ ...filled, lines: Array.from({ length: 8 }, () => vatLine) }), TODAY);
    expect(eight.ok).toBe(true);
    const nine = proposalDocData(source({ ...filled, lines: Array.from({ length: 9 }, () => vatLine) }), TODAY);
    expect(nine.ok ? [] : nine.problems).toEqual(["The fees page has room for 8 fee lines; this proposal has 9."]);
  });

  it("fills the rest with ready-made values: today, the client's licence, the settings' signatory, the sample's timeline", () => {
    const r = proposalDocData(source({ licence_authority: "Dubai Development Authority", business_activities: "Software Consultancy." }), TODAY);
    if (!r.ok) throw new Error(r.problems.join(" "));
    expect(r.data).toEqual({
      kind: "ct_filing",
      taxLabel: "Corporate Tax",
      services: [],
      assumptions: [],
      clientName: "Test Trading LLC",
      referenceNo: "FinApt/Tax/2612/0082",
      letterDate: "Dec 29, 2026",
      coverMonth: "December 2026",
      licenceAuthority: "Dubai Development Authority",
      licenceNo: "12345",
      // the sentence adds its own full stop
      businessActivities: "Software Consultancy",
      taxYear: "2026",
      fees: { lines: [{ service: "CIT Filing of Test Trading LLC for TY 2026", amount: "3,000" }], vatRate: "5%", vatAmount: "150", totalAmount: "3,150", paymentTerms: "100% advance" },
      timeline: DEFAULT_TIMELINE,
      signatory: { name: "Test Signatory", title: "Partner" },
    });
    // "Send to client" saves exactly these
    expect(r.fields).toEqual({
      letter_ref: "FinApt/Tax/2612/0082",
      letter_date: "2026-12-29",
      licence_authority: "Dubai Development Authority",
      licence_no: "12345",
      business_activities: "Software Consultancy.",
      tax_year: 2026,
      payment_terms_text: "100% advance",
      timeline: DEFAULT_TIMELINE,
      signatory_name: "Test Signatory",
      signatory_title: "Partner",
    });
  });

  it("saved values win over the ready-made ones", () => {
    const timeline = { ...DEFAULT_TIMELINE, days: "5 - 7" };
    const f = resolveDocFields(
      source({ letter_date: "2027-01-05", letter_ref: "FinApt/Tax/OWN/1", licence_no: "999", tax_year: 2025, payment_terms_text: "On signing", timeline, signatory_name: "Other", signatory_title: "Director" }),
      TODAY,
    );
    expect(f).toMatchObject({ letter_date: "2027-01-05", letter_ref: "FinApt/Tax/OWN/1", licence_no: "999", tax_year: 2025, payment_terms_text: "On signing", timeline, signatory_name: "Other", signatory_title: "Director" });
    // the ready-made reference follows the saved letter date
    expect(resolveDocFields(source({ letter_date: "2027-01-05" }), TODAY).letter_ref).toBe("FinApt/Tax/2701/0082");
  });

  it("amounts show fils only when there are some", () => {
    const r = proposalDocData(
      source({ licence_authority: "X", business_activities: "Y", vat_fils: 15_003, total_fils: 315_053, lines: [{ description: "CIT", line_total_fils: 300_050, service: { code: "CT-1.4" } }] }),
      TODAY,
    );
    if (!r.ok) throw new Error(r.problems.join(" "));
    expect(r.data.fees).toMatchObject({ lines: [{ amount: "3,000.50" }], vatAmount: "150.03", totalAmount: "3,150.53" });
  });
});

describe("the downloaded file's name", () => {
  it("names the tax for other proposals", () => {
    expect(documentFileBase({ kind: "ct_filing", taxLabel: "Corporate Tax", clientName: "ABC LLC" })).toBe("CT Filing Proposal - ABC LLC");
    expect(documentFileBase({ kind: "services", taxLabel: "VAT", clientName: "ABC LLC" })).toBe("VAT Proposal - ABC LLC");
    expect(documentFileBase({ kind: "services", taxLabel: "Tax", clientName: "ABC LLC" })).toBe("Tax Proposal - ABC LLC");
  });

  it("is \"CT Filing Proposal - <client>\", without characters Windows refuses", () => {
    expect(proposalFileBase("ABC LLC")).toBe("CT Filing Proposal - ABC LLC");
    expect(proposalFileBase('A/B: "C" Co.')).toBe("CT Filing Proposal - A B C Co");
    expect(proposalFileBase("  ")).toBe("CT Filing Proposal - Client");
  });

  it("keeps non-English letters for browsers that read them, and a plain name for the rest", () => {
    const h = attachmentHeader("CT Filing Proposal - مؤسسة.pdf");
    expect(h).toBe(`attachment; filename="CT Filing Proposal - _____.pdf"; filename*=UTF-8''${encodeURIComponent("CT Filing Proposal - مؤسسة.pdf")}`);
  });
});
