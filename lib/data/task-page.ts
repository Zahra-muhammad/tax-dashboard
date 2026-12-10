import "server-only";
import { z } from "zod";
import type { createClient } from "@/lib/supabase/server";
import { rowsOf } from "@/lib/data/must";

type Db = Awaited<ReturnType<typeof createClient>>;

const taskSchema = z.object({
  id: z.uuid(),
  client_id: z.uuid(),
  stage: z.string(),
  status: z.string(),
  period_label: z.string().nullable(),
  period_start: z.string().nullable(),
  period_end: z.string().nullable(),
  event_date: z.string().nullable(),
  legal_deadline: z.string().nullable(),
  legal_deadline_source: z.string(),
  legal_deadline_rule_key: z.string().nullable(),
  expected_end: z.string().nullable(),
  due_on: z.string().nullable(),
  priority: z.enum(["normal", "high", "urgent"]),
  started_at: z.string(),
  fta_reference: z.string().nullable(),
  fta_query_reply_by: z.string().nullable(),
  notes: z.string().nullable(),
  assignee_id: z.string().nullable(),
  reviewer_id: z.string().nullable(),
  recurrence_id: z.string().nullable(),
  filed_at: z.string().nullable(),
  reviewer_signed_off_at: z.string().nullable(),
  hold_until_paid: z.boolean(),
  skip_reason: z.string().nullable(),
  draft_sent_at: z.string().nullable(),
  client: z.object({
    legal_name: z.string(),
    trade_name: z.string().nullable(),
    status: z.string(),
    ct_trn: z.string().nullable(),
    vat_trn: z.string().nullable(),
    owner: z.object({ full_name: z.string() }).nullable(),
  }),
  service: z.object({
    code: z.string(),
    short_name: z.string(),
    tax: z.enum(["CT", "VAT", "TP", "EINV", "P2"]),
    tracker: z.object({ code: z.string(), stages: z.array(z.string()), expected_days: z.number().nullable(), warn_day: z.number().nullable(), escalate_day: z.number().nullable() }),
  }),
  assignee: z.object({ full_name: z.string() }).nullable(),
  reviewer: z.object({ full_name: z.string() }).nullable(),
  signer: z.object({ full_name: z.string() }).nullable(),
});

export type TaskPageTask = z.infer<typeof taskSchema>;

/** One piece of work with its client and service, for its own page and the client's Services tab. Null: no such task. */
export async function loadTask(supabase: Db, id: string): Promise<TaskPageTask | null> {
  const { data: raw, error: taskError } = await supabase
    .from("tasks")
    .select(
      "*, client:clients!tasks_client_id_fkey(legal_name, trade_name, status, ct_trn, vat_trn, owner:profiles!clients_owner_id_fkey(full_name)), " +
        "service:services!tasks_service_id_fkey(code, short_name, tax, tracker:tracker_types(code, stages, expected_days, warn_day, escalate_day)), " +
        "assignee:profiles!tasks_assignee_id_fkey(full_name), reviewer:profiles!tasks_reviewer_id_fkey(full_name), signer:profiles!tasks_reviewer_signed_off_by_fkey(full_name)",
    )
    .eq("id", id)
    .is("archived_at", null)
    .maybeSingle();
  if (taskError) throw taskError;
  return raw ? taskSchema.parse(raw) : null;
}

const workSchema = z.object({
  id: z.uuid(),
  stage: z.string(),
  status: z.string(),
  period_label: z.string().nullable(),
  legal_deadline: z.string().nullable(),
  due_on: z.string().nullable(),
  service: z.object({ short_name: z.string(), tax: z.enum(["CT", "VAT", "TP", "EINV", "P2"]) }),
});

export type WorkItem = z.infer<typeof workSchema>;

/** Every piece of work the client has, newest first: the list the Services tab picks from. */
export async function loadClientWork(supabase: Db, clientId: string): Promise<WorkItem[]> {
  const res = await supabase
    .from("tasks")
    .select("id, stage, status, period_label, legal_deadline, due_on, service:services!tasks_service_id_fkey(short_name, tax)")
    .eq("client_id", clientId)
    .is("archived_at", null)
    .order("created_at", { ascending: false });
  return z.array(workSchema).parse(rowsOf(res));
}
