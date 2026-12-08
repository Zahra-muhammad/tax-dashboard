import { NextResponse } from "next/server";
import { xlsxResponse } from "@/lib/http";
import { writeWorkbook } from "@/lib/import/excel";
import { logError } from "@/lib/log-error";
import { createClient } from "@/lib/supabase/server";

type One<T> = T | T[] | null;
const one = <T,>(v: One<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

/**
 * Invoices and payments as a simple workbook (one row per document), shaped
 * so it can be imported into accounting software later.
 */
export async function GET() {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return new NextResponse("Please log in", { status: 401 });
  const [invoices, payments, credits, engagements] = await Promise.all([
    supabase.from("invoices").select("invoice_no, status, description, issued_at, date_of_supply, due_at, amount_fils, vat_rate_bp, vat_fils, total_fils, no_charge_reason, customer_name, customer_trn, client:clients(legal_name, vat_trn)").is("archived_at", null).order("issued_at"),
    supabase.from("payments").select("paid_at, amount_fils, method, reference, invoice:invoices(invoice_no, client:clients(legal_name))").is("archived_at", null).order("paid_at"),
    supabase.from("credit_notes").select("credit_note_no, issued_at, reason, amount_fils, vat_fils, total_fils, invoice:invoices(invoice_no)").order("issued_at"),
    supabase.from("einvoicing_engagements").select("provider_name, status, fee_owed_to_finapt_fils, fee_received_on, client:clients(legal_name)").is("archived_at", null),
  ]);
  // a failed read must never produce a workbook that looks complete
  const failed = [invoices, payments, credits, engagements].find((r) => r.error);
  if (failed?.error) {
    logError(failed.error, { where: "payments export" });
    return new NextResponse("The export couldn't be made. Please try again.", { status: 500 });
  }
  const aed = (f: unknown) => Number(f) / 100;
  const bytes = writeWorkbook([
    {
      name: "Invoices",
      rows: (invoices.data ?? []).map((i) => ({
        "Invoice no.": i.invoice_no ?? "",
        Status: String(i.status),
        // as on the issued invoice; the client record for one not raised yet
        Client: i.customer_name ?? one(i.client as One<{ legal_name: string }>)?.legal_name ?? "",
        "Client TRN": i.customer_name ? (i.customer_trn ?? "") : (one(i.client as One<{ vat_trn: string | null }>)?.vat_trn ?? ""),
        Description: String(i.description),
        "Issue date": i.issued_at ? String(i.issued_at) : "",
        "Date of supply": i.date_of_supply ? String(i.date_of_supply) : "",
        "Due date": i.due_at ? String(i.due_at) : "",
        "Amount before VAT (AED)": aed(i.amount_fils),
        "VAT rate (%)": Number(i.vat_rate_bp) / 100,
        "VAT (AED)": aed(i.vat_fils),
        "Total (AED)": aed(i.total_fils),
        "No charge reason": i.no_charge_reason ?? "",
      })),
    },
    {
      name: "Payments",
      rows: (payments.data ?? []).map((p) => {
        const inv = one(p.invoice as One<{ invoice_no: string | null; client: One<{ legal_name: string }> }>);
        return {
          Date: String(p.paid_at),
          "Invoice no.": inv?.invoice_no ?? "",
          Client: one(inv?.client ?? null)?.legal_name ?? "",
          "Amount (AED)": aed(p.amount_fils),
          Method: String(p.method),
          Reference: p.reference ?? "",
        };
      }),
    },
    {
      name: "Credit notes",
      rows: (credits.data ?? []).map((c) => ({
        "Credit note no.": String(c.credit_note_no),
        "Invoice no.": one(c.invoice as One<{ invoice_no: string | null }>)?.invoice_no ?? "",
        Date: String(c.issued_at),
        Reason: String(c.reason),
        "Amount before VAT (AED)": aed(c.amount_fils),
        "VAT (AED)": aed(c.vat_fils),
        "Total (AED)": aed(c.total_fils),
      })),
    },
    {
      name: "E-invoicing fees",
      rows: (engagements.data ?? []).map((e) => ({
        Client: one(e.client as One<{ legal_name: string }>)?.legal_name ?? "",
        Provider: String(e.provider_name),
        Status: String(e.status),
        "Fee owed to FinApt (AED)": aed(e.fee_owed_to_finapt_fils),
        "Received on": e.fee_received_on ? String(e.fee_received_on) : "",
      })),
    },
  ]);
  return xlsxResponse(bytes, "finapt-payments");
}
