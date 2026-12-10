"use server";

import { renderToBuffer } from "@react-pdf/renderer";
import { createElement } from "react";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { loadInvoice } from "@/lib/data/invoices";
import { DOCUMENT_BUCKET } from "@/lib/documents";
import { queueClientEmail } from "@/lib/email/queue";
import { fmtDate } from "@/lib/format";
import { friendlyError, logError } from "@/lib/log-error";
import { formatAed, parseAedToFils, vatHalfUp } from "@/lib/money";
import { invoiceDocument } from "@/lib/pdf/invoice-doc";
import { TaxInvoicePdf } from "@/lib/pdf/TaxInvoicePdf";
import { createClient } from "@/lib/supabase/server";
import { isIsoDate } from "@/lib/tax-rules/dates";

export interface PayState {
  ok?: boolean;
  error?: string;
  message?: string;
  /** Raising: the invoice was issued but its email couldn't be prepared. */
  emailFailed?: boolean;
}

/** Raises the tax invoice (next number), then emails it with the PDF (outbox). */
export async function raiseInvoiceAction(id: string, dateOfSupply: string | null): Promise<PayState> {
  await getCurrentUser();
  const invId = z.uuid().parse(id);
  if (dateOfSupply && !isIsoDate(dateOfSupply)) return { error: "Use a real date of supply." };
  const supabase = await createClient();
  const { data: no, error } = await supabase.rpc("raise_invoice", { p_invoice_id: invId, p_date_of_supply: dateOfSupply || null });
  if (error) return { error: friendlyError(error) };

  try {
    const inv = await loadInvoice(supabase, invId);
    const doc = inv ? invoiceDocument(inv) : null;
    if (inv && doc) {
      const pdf = await renderToBuffer(createElement(TaxInvoicePdf, { doc }) as Parameters<typeof renderToBuffer>[0]);
      const path = `invoices/${invId}/${doc.number}.pdf`;
      await supabase.storage.from(DOCUMENT_BUCKET).upload(path, new Uint8Array(pdf), { contentType: "application/pdf", upsert: false });
      await queueClientEmail(supabase, {
        templateKey: "invoice",
        clientId: inv.client_id,
        invoiceId: invId,
        vars: { invoice_no: doc.number, amount: formatAed(inv.total_fils), due_date: fmtDate(inv.due_at) },
        dedupeKey: `invoice:${invId}`,
        attachments: [{ filename: `${doc.number}.pdf`, path }],
      });
    }
  } catch (e) {
    logError(e, { where: "invoice email" });
    return { ok: true, emailFailed: true, message: `Invoice ${String(no)} raised, but the email couldn't be prepared. Send the PDF by hand.` };
  }
  revalidatePath(`/payments/${invId}`);
  revalidatePath("/payments");
  return { ok: true, message: `Invoice ${String(no)} raised. The email with the PDF is in the outbox.` };
}

export async function noChargeAction(_prev: PayState, formData: FormData): Promise<PayState> {
  await getCurrentUser();
  const id = z.uuid().parse(formData.get("id"));
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_invoice_no_charge", { p_invoice_id: id, p_reason: String(formData.get("reason") ?? "") });
  if (error) return { error: friendlyError(error) };
  revalidatePath(`/payments/${id}`);
  return { ok: true, message: "Marked as no charge." };
}

const paymentSchema = z.object({
  invoice_id: z.uuid(),
  amount: z.string(),
  paid_at: z.string().refine(isIsoDate, "Use a real date."),
  method: z.enum(["bank_transfer", "cheque", "cash", "card", "other"]),
  reference: z.preprocess((v) => (v === "" ? null : v), z.string().max(120).nullable()),
  receipt_document_id: z.preprocess((v) => (v === "" || v == null ? null : v), z.uuid().nullable()),
});

/** Records a payment (partial payments are fine). The invoice status follows. */
export async function recordPaymentAction(_prev: PayState, formData: FormData): Promise<PayState> {
  await getCurrentUser();
  const parsed = paymentSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the payment." };
  const fils = parseAedToFils(parsed.data.amount);
  if (fils === null || fils <= 0) return { error: "Enter the amount received in AED." };
  const supabase = await createClient();
  let receiptPath: string | null = null;
  if (parsed.data.receipt_document_id) {
    const { data: d } = await supabase.from("client_documents").select("file_path").eq("id", parsed.data.receipt_document_id).single();
    receiptPath = d?.file_path ? String(d.file_path) : null;
  }
  const { error } = await supabase.from("payments").insert({
    invoice_id: parsed.data.invoice_id,
    amount_fils: fils,
    paid_at: parsed.data.paid_at,
    method: parsed.data.method,
    reference: parsed.data.reference,
    receipt_path: receiptPath,
  });
  if (error) return { error: friendlyError(error) };
  revalidatePath(`/payments/${parsed.data.invoice_id}`);
  return { ok: true, message: `Payment of ${formatAed(fils)} recorded.` };
}

/** Head of department / Admin: a tax credit note corrects an issued invoice. */
export async function creditNoteAction(_prev: PayState, formData: FormData): Promise<PayState> {
  const user = await getCurrentUser();
  if (user.role === "staff") return { error: "Only the Head of department or an Admin can issue credit notes." };
  const parsed = z
    .object({ invoice_id: z.uuid(), amount: z.string(), reason: z.string().trim().min(3, "Give the reason.").max(500) })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the credit note." };
  const amount = parseAedToFils(parsed.data.amount);
  if (amount === null || amount <= 0) return { error: "Enter the amount before VAT, in AED." };
  const supabase = await createClient();
  const { data: inv } = await supabase.from("invoices").select("vat_rate_bp").eq("id", parsed.data.invoice_id).single();
  if (!inv) return { error: "Invoice not found." };
  const vat = vatHalfUp(amount, Number(inv.vat_rate_bp));
  const { error } = await supabase.from("credit_notes").insert({
    invoice_id: parsed.data.invoice_id,
    credit_note_no: "assigned-by-database",
    reason: parsed.data.reason,
    vat_rate_bp: inv.vat_rate_bp,
    amount_fils: amount,
    vat_fils: vat,
    total_fils: amount + vat,
  });
  if (error) return { error: friendlyError(error) };
  revalidatePath(`/payments/${parsed.data.invoice_id}`);
  return { ok: true, message: "Credit note issued." };
}

/** The fee an e-invoicing provider owed FinApt has been received. */
export async function einvoiceFeeReceivedAction(formData: FormData): Promise<void> {
  await getCurrentUser();
  const id = z.uuid().parse(formData.get("id"));
  const supabase = await createClient();
  const { error } = await supabase
    .from("einvoicing_engagements")
    .update({ status: "payment_received", fee_received_on: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" }).format(new Date()) })
    .eq("id", id);
  if (error) throw new Error(friendlyError(error));
  revalidatePath("/payments");
}
