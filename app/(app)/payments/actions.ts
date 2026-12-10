"use server";

import { renderToBuffer } from "@react-pdf/renderer";
import { createElement } from "react";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { loadInvoice } from "@/lib/data/invoices";
import { rowsOf } from "@/lib/data/must";
import { loadTaxRules } from "@/lib/data/rules";
import { DOCUMENT_BUCKET } from "@/lib/documents";
import { emailNote } from "@/lib/email/note";
import { queueClientEmail } from "@/lib/email/queue";
import { fmtDate } from "@/lib/format";
import { friendlyError, logError } from "@/lib/log-error";
import { formatAed, parseAedToFils, vatHalfUp } from "@/lib/money";
import { manualInvoice, type ManualInvoiceErrors } from "@/lib/payments/manual";
import { invoiceDocument } from "@/lib/pdf/invoice-doc";
import { TaxInvoicePdf } from "@/lib/pdf/TaxInvoicePdf";
import { createClient } from "@/lib/supabase/server";
import { dubaiToday, isIsoDate } from "@/lib/tax-rules/dates";
import { intValue, ruleInForce } from "@/lib/tax-rules/rules";

export interface PayState {
  ok?: boolean;
  error?: string;
  message?: string;
  /** Raising: the invoice was issued but its email couldn't be prepared. */
  emailFailed?: boolean;
}

/** Raises the tax invoice (next number), then emails it with the PDF. */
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
      const email = await queueClientEmail(supabase, {
        templateKey: "invoice",
        clientId: inv.client_id,
        invoiceId: invId,
        vars: { invoice_no: doc.number, amount: formatAed(inv.total_fils), due_date: fmtDate(inv.due_at) },
        dedupeKey: `invoice:${invId}`,
        attachments: [{ filename: `${doc.number}.pdf`, path }],
      });
      if (!email.queued) {
        revalidatePath(`/payments/${invId}`);
        revalidatePath("/payments");
        return { ok: true, emailFailed: true, message: `Invoice ${String(no)} raised, but no email was made: ${email.reason} Save the PDF and send it yourself.` };
      }
    }
  } catch (e) {
    logError(e, { where: "invoice email" });
    return { ok: true, emailFailed: true, message: `Invoice ${String(no)} raised, but the email couldn't be prepared. Send the PDF by hand.` };
  }
  revalidatePath(`/payments/${invId}`);
  revalidatePath("/payments");
  return { ok: true, message: `Invoice ${String(no)} raised. ${emailNote("The email with the PDF is on its way to the client.", "save the PDF and send it yourself")}` };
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

export interface InvoiceFormState {
  error?: string;
  fieldErrors?: ManualInvoiceErrors;
}

/** The VAT rate in force today, from the tax rules (never a number in code). */
async function vatRateToday(supabase: Awaited<ReturnType<typeof createClient>>): Promise<number | null> {
  const rule = ruleInForce(await loadTaxRules(supabase), "vat.rate.standard", dubaiToday());
  return rule ? intValue(rule, "basis_points") : null;
}

/**
 * Saves an invoice a person makes themselves (new, or a change before it is raised). It is
 * not a tax invoice yet: it gets its number only with "Raise invoice", on the page this opens.
 */
export async function saveManualInvoiceAction(_prev: InvoiceFormState, formData: FormData): Promise<InvoiceFormState> {
  await getCurrentUser();
  const id = z.uuid().nullable().safeParse(formData.get("id") || null);
  if (!id.success) return { error: "This invoice can't be found." };
  const supabase = await createClient();
  const rate = await vatRateToday(supabase);
  if (rate === null) return { error: "No VAT rate is in force today. Ask the Admin to check the tax rules." };
  const made = manualInvoice(Object.fromEntries(formData), rate, dubaiToday());
  if ("errors" in made) return { fieldErrors: made.errors };
  const row = made.row;

  if (row.task_id) {
    const { data: task, error } = await supabase.from("tasks").select("client_id").eq("id", row.task_id).maybeSingle();
    if (error) return { error: friendlyError(error) };
    if (!task || task.client_id !== row.client_id) return { fieldErrors: { task_id: "This work belongs to another client. Choose it again." } };
  }

  let savedId = id.data;
  if (savedId) {
    // only while it is still one made by hand and not raised (the same test the Edit button uses)
    const { data, error } = await supabase.from("invoices").update(row).eq("id", savedId).eq("status", "to_raise").eq("trigger_event", "manual").is("proposal_id", null).select("id");
    if (error) return { error: friendlyError(error) };
    if (!data?.length) return { error: "This invoice can't be changed any more: it has been raised, or it follows a proposal." };
  } else {
    const { data, error } = await supabase.from("invoices").insert(row).select("id").single();
    if (error || !data) {
      logError(error, { where: "create invoice" });
      return { error: friendlyError(error) };
    }
    savedId = String(data.id);
  }
  revalidatePath("/payments");
  revalidatePath(`/clients/${row.client_id}`);
  redirect(`/payments/${savedId}?saved=1`);
}

export interface InvoiceContext {
  tasks: { id: string; label: string; billed: boolean }[];
  /** not raised yet: shown so the same work isn't invoiced twice */
  waiting: { id: string; description: string; total: string }[];
}

/** For the New invoice form: the client's work, and the invoices already waiting to be raised. */
export async function invoiceContextAction(clientId: string): Promise<InvoiceContext> {
  await getCurrentUser();
  const id = z.uuid().parse(clientId);
  const supabase = await createClient();
  const [tasks, invoices] = await Promise.all([
    supabase.from("tasks").select("id, period_label, service:services(code, short_name)").eq("client_id", id).is("archived_at", null).order("created_at", { ascending: false }).limit(200),
    supabase.from("invoices").select("id, description, total_fils, status, task_id").eq("client_id", id).is("archived_at", null),
  ]);
  const billed = new Set(rowsOf(invoices).flatMap((i) => (i.task_id && i.status !== "no_charge" ? [String(i.task_id)] : [])));
  return {
    tasks: rowsOf(tasks).map((t) => {
      const s = (Array.isArray(t.service) ? t.service[0] : t.service) as { code: string; short_name: string } | null;
      return { id: String(t.id), label: [s ? `${s.code} ${s.short_name}` : "Task", t.period_label].filter(Boolean).join(" · "), billed: billed.has(String(t.id)) };
    }),
    waiting: rowsOf(invoices)
      .filter((i) => i.status === "to_raise")
      .map((i) => ({ id: String(i.id), description: String(i.description), total: formatAed(Number(i.total_fils)) })),
  };
}
