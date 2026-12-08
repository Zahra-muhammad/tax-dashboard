import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { keptParty, type Party } from "@/lib/payments/parties";
import { loadSettings } from "./rules";
import { rowsOf } from "./must";

const invoiceSchema = z.object({
  id: z.uuid(),
  invoice_no: z.string().nullable(),
  proposal_id: z.string().nullable(),
  task_id: z.string().nullable(),
  client_id: z.uuid(),
  description: z.string(),
  trigger_event: z.string(),
  raise_from: z.string().nullable(),
  date_of_supply: z.string().nullable(),
  vat_rate_bp: z.number(),
  amount_fils: z.number(),
  vat_fils: z.number(),
  total_fils: z.number(),
  issued_at: z.string().nullable(),
  due_at: z.string().nullable(),
  einvoice_status: z.string(),
  status: z.string(),
  no_charge_reason: z.string().nullable(),
  // FinApt's and the client's details as printed, kept when the invoice was issued
  supplier_name: z.string().nullable(),
  supplier_address: z.string().nullable(),
  supplier_trn: z.string().nullable(),
  customer_name: z.string().nullable(),
  customer_address: z.string().nullable(),
  customer_trn: z.string().nullable(),
  client: z.object({ legal_name: z.string(), address: z.string().nullable(), vat_trn: z.string().nullable() }),
  proposal: z.object({ ref_no: z.string() }).nullable(),
});

export type FullInvoice = z.infer<typeof invoiceSchema> & {
  payments: { id: string; amount_fils: number; paid_at: string; method: string; reference: string | null; receipt_path: string | null }[];
  creditNotes: {
    id: string;
    credit_note_no: string;
    reason: string;
    amount_fils: number;
    vat_fils: number;
    total_fils: number;
    issued_at: string;
    supplier: Party | null;
    customer: Party | null;
  }[];
  paid: number;
  credited: number;
  /** FinApt's details in Settings now (what a new invoice would show) */
  company: Party;
};

export async function loadInvoice(supabase: SupabaseClient, id: string): Promise<FullInvoice | null> {
  const { data, error } = await supabase
    .from("invoices")
    .select("*, client:clients(legal_name, address, vat_trn), proposal:proposals(ref_no)")
    .eq("id", id)
    .is("archived_at", null)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const inv = invoiceSchema.parse(data);
  const [payments, credits, settings] = await Promise.all([
    supabase.from("payments").select("id, amount_fils, paid_at, method, reference, receipt_path").eq("invoice_id", id).is("archived_at", null).order("paid_at"),
    supabase
      .from("credit_notes")
      .select("id, credit_note_no, reason, amount_fils, vat_fils, total_fils, issued_at, supplier_name, supplier_address, supplier_trn, customer_name, customer_address, customer_trn")
      .eq("invoice_id", id)
      .is("archived_at", null)
      .order("issued_at"),
    loadSettings(supabase, ["company_name", "company_address", "company_trn"]),
  ]);
  // never show "nothing paid" because a read failed
  if (payments.error) throw payments.error;
  if (credits.error) throw credits.error;
  const p = rowsOf(payments).map((x) => ({
    id: String(x.id),
    amount_fils: Number(x.amount_fils),
    paid_at: String(x.paid_at),
    method: String(x.method),
    reference: x.reference ? String(x.reference) : null,
    receipt_path: x.receipt_path ? String(x.receipt_path) : null,
  }));
  const c = rowsOf(credits).map((x) => ({
    id: String(x.id),
    credit_note_no: String(x.credit_note_no),
    reason: String(x.reason),
    amount_fils: Number(x.amount_fils),
    vat_fils: Number(x.vat_fils),
    total_fils: Number(x.total_fils),
    issued_at: String(x.issued_at),
    supplier: keptParty(x.supplier_name, x.supplier_address, x.supplier_trn),
    customer: keptParty(x.customer_name, x.customer_address, x.customer_trn),
  }));
  const str = (k: string) => (typeof settings[k] === "string" && (settings[k] as string).trim() ? (settings[k] as string).trim() : null);
  return {
    ...inv,
    payments: p,
    creditNotes: c,
    paid: p.reduce((s, x) => s + x.amount_fils, 0),
    credited: c.reduce((s, x) => s + x.total_fils, 0),
    company: { name: str("company_name") ?? "FinApt Group", address: str("company_address"), trn: str("company_trn") },
  };
}
