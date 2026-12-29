import { renderToBuffer } from "@react-pdf/renderer";
import { describe, expect, it } from "vitest";
import type { FullInvoice } from "@/lib/data/invoices";
import type { FullProposal } from "@/lib/data/proposals";
import { documentFileName, draftInvoiceDocument, invoiceDocument } from "@/lib/pdf/invoice-doc";
import { ProposalPdf } from "@/lib/pdf/ProposalPdf";
import { TaxInvoicePdf } from "@/lib/pdf/TaxInvoicePdf";
import { readPdfText } from "@/lib/calculator/engine/pdftext";
import { defaultWording } from "@/lib/proposals/wording";

const proposal: FullProposal = {
  id: "00000000-0000-4000-8000-000000000001",
  ref_no: "FA-TAX-2026-0142",
  client_id: "00000000-0000-4000-8000-000000000002",
  status: "draft",
  payment_term: "on_submission",
  retainer_frequency: null,
  valid_until: "2026-12-22",
  vat_rate_bp: 500,
  subtotal_fils: 1_100_000,
  vat_fils: 55_000,
  total_fils: 1_155_000,
  body_overrides: {},
  needs_approval: false,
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
  sent_at: null,
  accepted_at: null,
  rejected_at: null,
  approved_by: null,
  approved_at: null,
  renewed_from_id: null,
  created_by: null,
  created_at: "2026-11-22T08:00:00Z",
  client: { legal_name: "Al Noor Trading LLC", trade_license_no: null, ct_trn: "101200000000001", vat_trn: null, address: "Dubai", financial_year_end_month: 12, financial_year_end_day: 31, vat_tax_period: "quarterly", vat_period_start_month: 1 },
  lines: [
    { id: "l1", service_id: "s1", description: "Corporate Tax return", quantity: 1, unit_fee_fils: 500_000, line_total_fils: 500_000, sort_order: 0, service: { code: "CT-1.4", name: "Corporate Tax Return Preparation & Filing", short_name: "CT Return", tax: "CT", scope_text: null, assumptions_text: null, exclusions_text: null, recurrence_frequency: "yearly" } },
    { id: "l2", service_id: "s2", description: "Quarterly VAT returns", quantity: 4, unit_fee_fils: 150_000, line_total_fils: 600_000, sort_order: 1, service: { code: "VAT-2.4", name: "VAT Return Preparation & Filing", short_name: "VAT Return", tax: "VAT", scope_text: null, assumptions_text: null, exclusions_text: null, recurrence_frequency: "per_vat_period" } },
  ],
  checklists: { s1: ["Audited Financial Statements"], s2: ["Sales invoices", "Purchase invoices"] },
  wording: defaultWording("Al Noor Trading LLC", "on_submission", []),
  company: { name: "FinApt Group", address: "Dubai, UAE", trn: null, email: null, phone: null },
  signatoryDefaults: { name: null, title: null },
};

describe("proposal PDF", () => {
  it("renders an A4 PDF", async () => {
    const pdf = await renderToBuffer(<ProposalPdf p={proposal} issuedOn="22 Nov 2026" />);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(2000);
  }, 30_000);
});

describe("invoice PDF", () => {
  // only the fields the PDF reads
  const waiting = {
    status: "to_raise", invoice_no: null, issued_at: null, date_of_supply: "2026-12-08", due_at: null,
    company: { name: "FinApt Group", address: "Dubai, UAE", trn: "100000000000003" },
    client: { legal_name: "Al Noor / شركة Trading LLC", address: "Deira, Dubai", vat_trn: null },
    description: "VAT advice for November", amount_fils: 350_000, vat_rate_bp: 500, vat_fils: 17_500, total_fils: 367_500,
  } as unknown as FullInvoice;
  const textOf = async (doc: NonNullable<ReturnType<typeof invoiceDocument>>) => {
    const pages = await readPdfText(new Uint8Array(await renderToBuffer(<TaxInvoicePdf doc={doc} />)));
    return JSON.stringify(pages);
  };

  it("an invoice that isn't raised yet is saved as a draft: never called a tax invoice, no number", async () => {
    expect(invoiceDocument(waiting)).toBeNull();
    const draft = draftInvoiceDocument(waiting);
    if (!draft) throw new Error("no draft");
    const text = await textOf(draft);
    expect(text).toContain("Draft Invoice");
    expect(text).toContain("DRAFT: not a tax invoice");
    expect(text).not.toContain("Tax Invoice");
    expect(text).toContain("3,675");
    expect(documentFileName(draft)).toBe("Draft invoice Al Noor Trading LLC.pdf");
  }, 30_000);

  it("a raised one is the tax invoice itself, with its number in the file name; no draft of it, or of work that wasn't charged", async () => {
    const raised = { ...waiting, status: "raised", invoice_no: "FA-INV-2026-0007", issued_at: "2026-12-10" } as unknown as FullInvoice;
    const doc = invoiceDocument(raised);
    if (!doc) throw new Error("no document");
    const text = await textOf(doc);
    expect(text).toContain("Tax Invoice");
    expect(text).not.toContain("DRAFT");
    expect(documentFileName(doc)).toBe("FA-INV-2026-0007 Al Noor Trading LLC.pdf");
    expect(documentFileName({ ...doc, customer: { ...doc.customer, name: "Rashid Trading Est." } })).toBe("FA-INV-2026-0007 Rashid Trading Est.pdf");
    expect(draftInvoiceDocument(raised)).toBeNull();
    expect(draftInvoiceDocument({ ...waiting, status: "no_charge" } as unknown as FullInvoice)).toBeNull();
  }, 30_000);
});
