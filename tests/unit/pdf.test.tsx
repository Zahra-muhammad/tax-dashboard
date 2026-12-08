import { renderToBuffer } from "@react-pdf/renderer";
import { describe, expect, it } from "vitest";
import type { FullProposal } from "@/lib/data/proposals";
import { ProposalPdf } from "@/lib/pdf/ProposalPdf";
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
  sent_at: null,
  accepted_at: null,
  rejected_at: null,
  approved_by: null,
  approved_at: null,
  renewed_from_id: null,
  created_by: null,
  created_at: "2026-11-22T08:00:00Z",
  client: { legal_name: "Al Noor Trading LLC", ct_trn: "101200000000001", vat_trn: null, address: "Dubai", financial_year_end_month: 12, financial_year_end_day: 31, vat_tax_period: "quarterly", vat_period_start_month: 1 },
  lines: [
    { id: "l1", service_id: "s1", description: "Corporate Tax return", quantity: 1, unit_fee_fils: 500_000, line_total_fils: 500_000, sort_order: 0, service: { code: "CT-1.4", name: "Corporate Tax Return Preparation & Filing", short_name: "CT Return", tax: "CT", scope_text: null, assumptions_text: null, exclusions_text: null, recurrence_frequency: "yearly" } },
    { id: "l2", service_id: "s2", description: "Quarterly VAT returns", quantity: 4, unit_fee_fils: 150_000, line_total_fils: 600_000, sort_order: 1, service: { code: "VAT-2.4", name: "VAT Return Preparation & Filing", short_name: "VAT Return", tax: "VAT", scope_text: null, assumptions_text: null, exclusions_text: null, recurrence_frequency: "per_vat_period" } },
  ],
  checklists: { s1: ["Audited Financial Statements"], s2: ["Sales invoices", "Purchase invoices"] },
  wording: defaultWording("Al Noor Trading LLC", "on_submission", []),
  company: { name: "FinApt Group", address: "Dubai, UAE", trn: null, email: null, phone: null },
};

describe("proposal PDF", () => {
  it("renders an A4 PDF", async () => {
    const pdf = await renderToBuffer(<ProposalPdf p={proposal} issuedOn="22 Nov 2026" />);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(2000);
  }, 30_000);
});
