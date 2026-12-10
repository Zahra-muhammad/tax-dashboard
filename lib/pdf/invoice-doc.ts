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

/** An invoice that still waits to be raised, to check or show before it gets its number. */
export function draftInvoiceDocument(inv: FullInvoice): TaxDocument | null {
  if (inv.status !== "to_raise" || inv.issued_at) return null;
  return {
    kind: "draft",
    number: "",
    issuedOn: null,
    dateOfSupply: inv.date_of_supply ? fmtDate(inv.date_of_supply) : null,
    dueOn: null,
    ...invoiceParties(inv),
    description: inv.description,
    amountFils: inv.amount_fils,
    vatRateBp: inv.vat_rate_bp,
    vatFils: inv.vat_fils,
    totalFils: inv.total_fils,
  };
}

/** "FA-INV-2026-0007 Al Noor Trading LLC.pdf": plain letters only, so every browser and Windows accept it. */
export function documentFileName(doc: TaxDocument): string {
  const client = doc.customer.name.replace(/[^A-Za-z0-9 &().-]+/g, " ").replace(/\s+/g, " ").slice(0, 80).replace(/[ .]+$/, "").trim();
  return `${[doc.number || "Draft invoice", client].filter(Boolean).join(" ")}.pdf`;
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
