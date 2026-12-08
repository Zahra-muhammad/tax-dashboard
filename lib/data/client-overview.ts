import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  nextDeadline,
  onboardingSteps,
  sortActivity,
  waitingSummary,
  whatChanged,
  type ActivityItem,
  type AuditEntry,
  type ChangeEntry,
  type OnboardingStep,
  type OpenWork,
  type WaitingSummary,
} from "@/lib/clients/overview";
import { formatAed } from "@/lib/money";
import { OPEN_TASK_STATUSES } from "@/lib/tasks";
import type { IsoDate } from "@/lib/tax-rules/dates";
import { rowsOf } from "./must";

export interface StageBar {
  taskId: string;
  service: string;
  tax: string;
  period: string | null;
  stages: string[];
  stage: string;
}

export interface ClientOverview {
  steps: OnboardingStep[];
  waiting: WaitingSummary;
  next: { taskId: string; date: IsoDate; days: number; service: string } | null;
  openServices: number;
  outstandingFils: number;
  openInvoices: number;
  changes: ChangeEntry[];
  activity: ActivityItem[];
  stageBars: StageBar[];
}

const CHANNEL: Record<string, ActivityItem["kind"]> = { email: "email", call: "call", meeting: "meeting", whatsapp: "message" };
const CHANNEL_LABEL: Record<string, string> = { email: "Email", call: "Call", meeting: "Meeting", whatsapp: "WhatsApp" };

/** "missing_docs_day_7" → "Missing documents reminder (day 7)" */
function reminderLabel(kind: string): string {
  const m = /^(missing_docs_day|invoice_overdue)_(\d+)$/.exec(kind);
  if (m?.[1] === "missing_docs_day") return `Missing documents reminder (day ${m[2]})`;
  if (m?.[1] === "invoice_overdue") return `Overdue invoice reminder (${m[2]} days)`;
  if (kind === "licence_renewal") return "Licence renewal reminder";
  return kind.replace(/_/g, " ");
}

/**
 * Everything the client page's top part shows, read AS THE LOGGED-IN PERSON
 * (Row Level Security decides what they may see: e.g. only an Admin sees the
 * outbox, so Staff see emails through the reminder log instead).
 */
export async function loadClientOverview(
  supabase: SupabaseClient,
  client: { id: string; legal_name: string; status: string; ct_trn: string | null; vat_trn: string | null },
  today: IsoDate,
  notRespondingAfterDays: number,
): Promise<ClientOverview> {
  const id = client.id;
  const [proposalRes, tasksRes, historyRes, peopleRes, invoicesRes, commsRes, docsRes, remindersRes, outboxRes] = await Promise.all([
    supabase.from("proposals").select("accepted_at").eq("client_id", id).eq("status", "accepted").not("accepted_at", "is", null).is("archived_at", null).order("accepted_at").limit(1),
    supabase
      .from("tasks")
      .select("id, stage, status, period_label, legal_deadline, started_at, last_update_at, fta_query_reply_by, created_at, service:services!tasks_service_id_fkey(short_name, tax, tracker:tracker_types(stages))")
      .eq("client_id", id)
      .is("archived_at", null)
      .order("created_at"),
    supabase.rpc("client_history", { p_client_id: id }),
    supabase.from("profiles").select("id, full_name"),
    supabase.from("invoices").select("id, invoice_no, status, total_fils").eq("client_id", id).is("archived_at", null),
    supabase.from("communications").select("id, channel, direction, summary, at, by:profiles!communications_by_user_fkey(full_name)").eq("client_id", id).is("archived_at", null).order("at", { ascending: false }).limit(20),
    supabase.from("client_documents").select("id, doc_type, received_at").eq("client_id", id).is("archived_at", null).order("received_at", { ascending: false }).limit(20),
    supabase.from("reminders").select("id, kind, sent_at, email_outbox_id").eq("client_id", id).eq("audience", "client").not("sent_at", "is", null).limit(30),
    // only an Admin can read the outbox: for anyone else this comes back empty
    supabase.from("email_outbox").select("id, subject, status, created_at, sent_at").eq("client_id", id).is("archived_at", null).order("created_at", { ascending: false }).limit(20),
  ]);

  const names = new Map(rowsOf(peopleRes).map((p) => [String(p.id), String(p.full_name)]));
  type TaskRaw = {
    id: string;
    stage: string;
    status: string;
    period_label: string | null;
    legal_deadline: string | null;
    started_at: string;
    last_update_at: string;
    fta_query_reply_by: string | null;
    created_at: string;
    service: { short_name: string; tax: string; tracker: { stages: string[] } | null } | null;
  };
  const tasks = rowsOf(tasksRes) as unknown as TaskRaw[];
  const taskIds = tasks.map((t) => t.id);
  const open = tasks.filter((t) => (OPEN_TASK_STATUSES as readonly string[]).includes(t.status));
  const serviceOf = (t: TaskRaw) => `${t.service?.short_name ?? "Work"}${t.period_label ? ` (${t.period_label})` : ""}`;

  const [checklistRes, stageRes, paymentsRes] = await Promise.all([
    taskIds.length
      ? supabase.from("task_checklist").select("task_id, kind, label, required, received, received_at").in("task_id", taskIds).is("archived_at", null)
      : Promise.resolve({ data: [] as unknown[] }),
    taskIds.length
      ? supabase.from("audit_log").select("entity_id, at, user_id, before, after").eq("entity", "tasks").eq("action", "stage_change").in("entity_id", taskIds).order("at", { ascending: false }).limit(20)
      : Promise.resolve({ data: [] as unknown[] }),
    rowsOf(invoicesRes).length
      ? supabase.from("payments").select("id, invoice_id, amount_fils, paid_at, method").in("invoice_id", rowsOf(invoicesRes).map((i) => String(i.id))).is("archived_at", null)
      : Promise.resolve({ data: [] as unknown[] }),
  ]);
  const checklist = rowsOf(checklistRes) as { task_id: string; kind: string; label: string; required: boolean; received: boolean; received_at: string | null }[];

  // ---- onboarding: every REQUIRED checklist item (documents and information; optional ones
  // don't count) on the client's FIRST task, by when it was created
  const first = tasks[0];
  const firstDocs = first ? checklist.filter((c) => c.task_id === first.id && c.required) : [];
  const audit: AuditEntry[] = (rowsOf(historyRes) as { at: string; action: string; entity: string; user_id: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null }[]).map((r) => ({
    at: r.at,
    action: r.action,
    entity: r.entity,
    user_name: r.user_id ? (names.get(r.user_id) ?? "Former staff member") : null,
    before: r.before,
    after: r.after,
  }));
  const steps = onboardingSteps({
    proposalAcceptedAt: (proposalRes.data?.[0]?.accepted_at as string | undefined) ?? null,
    firstWorkDocs: first
      ? {
          required: firstDocs.length,
          received: firstDocs.filter((c) => c.received).length,
          lastReceivedAt: firstDocs.map((c) => c.received_at).filter((d): d is string => Boolean(d)).sort().at(-1) ?? null,
        }
      : null,
    hasTrn: Boolean(client.ct_trn || client.vat_trn),
    status: client.status,
    audit,
  });

  // ---- waiting for / next deadline
  const openWork: OpenWork[] = open.map((t) => ({
    id: t.id,
    service: serviceOf(t),
    status: t.status,
    started_at: t.started_at,
    last_update_at: t.last_update_at,
    fta_query_reply_by: t.fta_query_reply_by,
    missing: checklist.filter((c) => c.task_id === t.id && c.required && !c.received).map((c) => c.label),
  }));
  const waiting = waitingSummary(client.legal_name, openWork, today, notRespondingAfterDays);
  const next = nextDeadline(open.map((t) => ({ id: t.id, service: serviceOf(t), legal_deadline: t.legal_deadline })), today);

  // ---- money: what is still owed on raised invoices
  const payments = rowsOf(paymentsRes) as { id: string; invoice_id: string; amount_fils: number; paid_at: string; method: string | null }[];
  const paidBy = new Map<string, number>();
  for (const p of payments) paidBy.set(p.invoice_id, (paidBy.get(p.invoice_id) ?? 0) + Number(p.amount_fils));
  const owing = rowsOf(invoicesRes).filter((i) => ["raised", "partly_paid", "overdue"].includes(String(i.status)));
  const outstandingFils = owing.reduce((s, i) => s + Math.max(0, Number(i.total_fils) - (paidBy.get(String(i.id)) ?? 0)), 0);
  const invoiceNo = new Map(rowsOf(invoicesRes).map((i) => [String(i.id), i.invoice_no ? String(i.invoice_no) : "invoice"]));

  // ---- activity, newest first
  const taskName = new Map(tasks.map((t) => [t.id, serviceOf(t)]));
  const items: (ActivityItem & { key?: string })[] = [];
  for (const c of rowsOf(commsRes) as { id: string; channel: string; direction: string | null; summary: string; at: string; by: { full_name?: string } | null }[]) {
    items.push({
      at: c.at,
      kind: CHANNEL[c.channel] ?? "message",
      title: `${CHANNEL_LABEL[c.channel] ?? "Contact"} ${c.direction === "incoming" ? "from the client" : "with the client"}`,
      detail: [c.summary, c.by?.full_name].filter(Boolean).join(" · "),
      href: `/clients/${id}?tab=communication`,
    });
  }
  for (const d of rowsOf(docsRes) as { id: string; doc_type: string; received_at: string }[]) {
    items.push({ at: d.received_at, kind: "document", title: "Document received", detail: d.doc_type, href: `/clients/${id}?tab=documents` });
  }
  for (const s of rowsOf(stageRes) as { entity_id: string; at: string; user_id: string | null; before: { stage?: string } | null; after: { stage?: string } | null }[]) {
    items.push({
      at: s.at,
      kind: "stage",
      title: `${taskName.get(s.entity_id) ?? "Work"} moved to ${s.after?.stage ?? "a new stage"}`,
      detail: [s.before?.stage ? `from ${s.before.stage}` : null, s.user_id ? names.get(s.user_id) : null].filter(Boolean).join(" · ") || null,
      href: `/tasks/${s.entity_id}`,
    });
  }
  for (const p of payments) {
    items.push({ at: p.paid_at, kind: "payment", title: `Payment received: ${formatAed(Number(p.amount_fils))}`, detail: [invoiceNo.get(p.invoice_id), p.method].filter(Boolean).join(" · "), href: `/payments/${p.invoice_id}` });
  }
  for (const r of rowsOf(remindersRes) as { id: string; kind: string; sent_at: string; email_outbox_id: string | null }[]) {
    items.push({ at: r.sent_at, kind: "email", title: "Email to the client", detail: reminderLabel(r.kind), href: null, key: r.email_outbox_id ? `email:${r.email_outbox_id}` : `reminder:${r.id}` });
  }
  for (const e of rowsOf(outboxRes) as { id: string; subject: string; status: string; created_at: string; sent_at: string | null }[]) {
    items.push({ at: e.sent_at ?? e.created_at, kind: "email", title: "Email to the client", detail: `${e.subject}${e.status === "held" ? " · held (emails are off)" : ""}`, href: "/outbox", key: `email:${e.id}` });
  }

  return {
    steps,
    waiting,
    next,
    openServices: open.length,
    outstandingFils,
    openInvoices: owing.length,
    changes: whatChanged(audit, 4),
    activity: sortActivity(items, 15),
    stageBars: open.map((t) => ({ taskId: t.id, service: t.service?.short_name ?? "Work", tax: t.service?.tax ?? "CT", period: t.period_label, stages: t.service?.tracker?.stages ?? [t.stage], stage: t.stage })),
  };
}
