import type { FullInvoice } from "@/lib/data/invoices";
import { fmtDate } from "@/lib/format";
import { invoiceParties } from "@/lib/payments/parties";
import type { TaxDocument } from "./TaxInvoicePdf";

export function invoiceDocument(inv: FullInvoice): TaxDocument | null {
  if (!inv.invoice_no || !inv.issued_at) return null;
  return {
    kind: "invoice",
    number: inv.invoice_no,
    issuedOn: fmtDate(inv.issued_at),
    dateOfSupply: inv.date_of_supply ? fmtDate(inv.date_of_supply) : null,
    dueOn: inv.due_at ? fmtDate(inv.due_at) : null,
    // as kept when the invoice was issued: a later change to Settings or the client record never changes it
    ...invoiceParties(inv),
    description: inv.description,
    amountFils: inv.amount_fils,
    vatRateBp: inv.vat_rate_bp,
    vatFils: inv.vat_fils,
    totalFils: inv.total_fils,
  };
}

export function creditNoteDocument(inv: FullInvoice, cn: FullInvoice["creditNotes"][number]): TaxDocument {
  return {
    kind: "credit_note",
    number: cn.credit_note_no,
    issuedOn: fmtDate(cn.issued_at),
    dateOfSupply: inv.date_of_supply ? fmtDate(inv.date_of_supply) : null,
    dueOn: null,
    // FinApt as it was when the credit note was issued; the client as on the invoice
    supplier: cn.supplier ?? invoiceParties(inv).supplier,
    customer: cn.customer ?? invoiceParties(inv).customer,
    description: inv.description,
    amountFils: cn.amount_fils,
    vatRateBp: inv.vat_rate_bp,
    vatFils: cn.vat_fils,
    totalFils: cn.total_fils,
    reference: inv.invoice_no,
    reason: cn.reason,
  };
}
