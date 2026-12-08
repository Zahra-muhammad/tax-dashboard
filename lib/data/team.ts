import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { loadTaskRows } from "@/lib/data/tasks";
import { awaitingSignOff, SIGN_OFF_STAGES, type Person } from "@/lib/team/model";
import { buildMonthlyReport, monthRange, type MonthlyReport, type Tax } from "@/lib/team/report";
import type { TaskRow } from "@/lib/tasks/model";
import { rowsOf } from "./must";

type One<T> = T | T[] | null;
const one = <T,>(v: One<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

export async function loadPeople(supabase: SupabaseClient): Promise<Person[]> {
  const { data, error: readError } = await supabase.from("profiles").select("id, full_name, role, active").order("full_name");
  if (readError) throw readError; // never show "nothing" because a read failed
  return z.array(z.object({ id: z.uuid(), full_name: z.string(), role: z.enum(["admin", "head", "staff"]), active: z.boolean() })).parse(data ?? []);
}

export interface ApprovalItem {
  kind: "proposal" | "calculation" | "sign_off";
  id: string;
  title: string;
  detail: string;
  href: string;
  since: string;
}

/** Proposals below the minimum fee, calculations waiting for review, filings waiting for sign-off. */
export async function loadApprovals(supabase: SupabaseClient, rows: TaskRow[], names: Map<string, string>): Promise<ApprovalItem[]> {
  const [proposals, calcs, unsigned] = await Promise.all([
    supabase.from("proposals").select("id, ref_no, total_fils, updated_at, client:clients(legal_name)").eq("status", "pending_approval").is("archived_at", null).order("updated_at"),
    supabase
      .from("calculations")
      .select("id, type, prepared_by, updated_at, task:tasks(id, period_label, client:clients!tasks_client_id_fkey(legal_name))")
      .eq("status", "in_review")
      .is("archived_at", null)
      .order("updated_at"),
    supabase.from("tasks").select("id").is("reviewer_signed_off_at", null).is("filed_at", null).in("stage", SIGN_OFF_STAGES).is("archived_at", null),
  ]);
  const who = (id: string | null) => (id ? (names.get(id) ?? "Former staff member") : "—");
  const items: ApprovalItem[] = [];

  for (const p of z.array(z.object({ id: z.uuid(), ref_no: z.string(), total_fils: z.coerce.number(), updated_at: z.string(), client: z.unknown() })).parse(rowsOf(proposals))) {
    const client = one(p.client as One<{ legal_name: string }>);
    items.push({ kind: "proposal", id: p.id, title: `${p.ref_no} · ${client?.legal_name ?? "Client"}`, detail: "A fee is below the minimum: needs approval before it’s sent.", href: `/proposals/${p.id}`, since: p.updated_at });
  }
  for (const c of z.array(z.object({ id: z.uuid(), type: z.enum(["ct", "vat"]), prepared_by: z.string().nullable(), updated_at: z.string(), task: z.unknown() })).parse(rowsOf(calcs))) {
    const task = one(c.task as One<{ id: string; period_label: string | null; client: One<{ legal_name: string }> }>);
    if (!task) continue;
    items.push({
      kind: "calculation",
      id: c.id,
      title: `${c.type === "ct" ? "CT" : "VAT"} calculation · ${one(task.client)?.legal_name ?? "Client"}${task.period_label ? ` · ${task.period_label}` : ""}`,
      detail: `Prepared by ${who(c.prepared_by)}. Waiting for review.`,
      href: `/tasks/${task.id}/calculator?calc=${c.id}`,
      since: c.updated_at,
    });
  }
  const unsignedIds = new Set(rowsOf(unsigned).map((t) => String(t.id)));
  for (const t of rows) {
    if (!awaitingSignOff({ ...t, reviewer_signed_off_at: unsignedIds.has(t.id) ? null : "signed" })) continue;
    items.push({
      kind: "sign_off",
      id: t.id,
      title: `${t.service_name} · ${t.client_name}${t.period_label ? ` · ${t.period_label}` : ""}`,
      detail: `At “${t.stage}”, ${t.assignee_name ?? "not assigned"}. Needs the reviewer’s sign-off before it can be filed.`,
      href: `/tasks/${t.id}`,
      since: t.last_update_at,
    });
  }
  return items;
}

export async function loadMonthlyReport(supabase: SupabaseClient, month: string, names: Map<string, string>): Promise<MonthlyReport> {
  const { from, to } = monthRange(month);
  // filed_at is a timestamp: take a day either side, the report keeps only the Dubai month
  const [filed, invoices, notes, payments] = await Promise.all([
    supabase
      .from("tasks")
      .select("filed_at, assignee_id, service:services!tasks_service_id_fkey(tax)")
      .not("filed_at", "is", null)
      .gte("filed_at", `${from}T00:00:00+04:00`)
      .lte("filed_at", `${to}T23:59:59.999+04:00`)
      .is("archived_at", null),
    supabase.from("invoices").select("invoice_no, issued_at, amount_fils, vat_fils, total_fils, customer_name, client:clients(legal_name)").gte("issued_at", from).lte("issued_at", to).is("archived_at", null),
    supabase.from("credit_notes").select("credit_note_no, issued_at, amount_fils, vat_fils, total_fils").gte("issued_at", from).lte("issued_at", to).is("archived_at", null),
    supabase.from("payments").select("paid_at, amount_fils, invoice:invoices(invoice_no, client:clients(legal_name))").gte("paid_at", from).lte("paid_at", to).is("archived_at", null),
  ]);
  for (const r of [filed, invoices, notes, payments]) if (r.error) throw r.error;
  const n = z.coerce.number();
  return buildMonthlyReport({
    month,
    names,
    filed: z
      .array(z.object({ filed_at: z.string(), assignee_id: z.string().nullable(), service: z.unknown() }))
      .parse(rowsOf(filed))
      .flatMap((t) => {
        const tax = one(t.service as One<{ tax: Tax }>)?.tax;
        return tax ? [{ filed_at: t.filed_at, assignee_id: t.assignee_id, tax }] : [];
      }),
    invoices: z
      .array(z.object({ invoice_no: z.string().nullable(), issued_at: z.string().nullable(), amount_fils: n, vat_fils: n, total_fils: n, customer_name: z.string().nullable(), client: z.unknown() }))
      .parse(rowsOf(invoices))
      // the client's name as on the issued invoice
      .map((i) => ({ ...i, client_name: i.customer_name ?? one(i.client as One<{ legal_name: string }>)?.legal_name ?? "" })),
    creditNotes: z.array(z.object({ credit_note_no: z.string(), issued_at: z.string(), amount_fils: n, vat_fils: n, total_fils: n })).parse(rowsOf(notes)),
    payments: z
      .array(z.object({ paid_at: z.string(), amount_fils: n, invoice: z.unknown() }))
      .parse(rowsOf(payments))
      .map((p) => {
        const inv = one(p.invoice as One<{ invoice_no: string | null; client: One<{ legal_name: string }> }>);
        return { paid_at: p.paid_at, amount_fils: p.amount_fils, invoice_no: inv?.invoice_no ?? null, client_name: one(inv?.client ?? null)?.legal_name ?? "" };
      }),
  });
}

export { loadTaskRows };
