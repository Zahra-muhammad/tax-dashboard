import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { loadSettings, numberSetting } from "@/lib/data/rules";
import type { FilterContext, TaskRow, TaxCode } from "@/lib/tasks/model";
import { dubaiToday } from "@/lib/tax-rules/dates";
import { rowsOf } from "./must";

const rowSchema = z.object({
  id: z.uuid(),
  client_id: z.uuid(),
  service_id: z.uuid(),
  stage: z.string(),
  status: z.string(),
  assignee_id: z.string().nullable(),
  reviewer_id: z.string().nullable(),
  period_label: z.string().nullable(),
  period_end: z.string().nullable(),
  legal_deadline: z.string().nullable(),
  legal_deadline_source: z.string(),
  legal_deadline_rule_key: z.string().nullable(),
  expected_end: z.string().nullable(),
  due_on: z.string().nullable(),
  priority: z.enum(["normal", "high", "urgent"]),
  started_at: z.string(),
  last_update_at: z.string(),
  fta_query_reply_by: z.string().nullable(),
  filed_at: z.string().nullable(),
  closed_at: z.string().nullable(),
  client: z.object({ legal_name: z.string(), status: z.string() }),
  assignee: z.object({ full_name: z.string() }).nullable(),
  service: z.object({
    code: z.string(),
    short_name: z.string(),
    tax: z.enum(["CT", "VAT", "TP", "EINV", "P2"]),
    tracker: z.object({ code: z.string(), stages: z.array(z.string()), expected_days: z.number().nullable(), warn_day: z.number().nullable(), escalate_day: z.number().nullable() }),
  }),
});

const SELECT =
  "id, client_id, service_id, stage, status, assignee_id, reviewer_id, period_label, period_end, legal_deadline, legal_deadline_source, legal_deadline_rule_key, expected_end, due_on, priority, started_at, last_update_at, fta_query_reply_by, filed_at, closed_at, " +
  "client:clients!tasks_client_id_fkey(legal_name, status), assignee:profiles!tasks_assignee_id_fkey(full_name), " +
  "service:services!tasks_service_id_fkey(code, short_name, tax, tracker:tracker_types(code, stages, expected_days, warn_day, escalate_day))";

/** Tasks as flat rows for lists, boards and the dashboard (RLS applies). */
export async function loadTaskRows(
  supabase: SupabaseClient,
  scope: { assigneeId?: string; clientId?: string; tax?: TaxCode } = {},
): Promise<TaskRow[]> {
  let query = supabase.from("tasks").select(SELECT).is("archived_at", null).neq("status", "skipped").limit(5000);
  if (scope.assigneeId) query = query.eq("assignee_id", scope.assigneeId);
  if (scope.clientId) query = query.eq("client_id", scope.clientId);
  const [{ data, error }, invoices] = await Promise.all([
    query,
    supabase.from("invoices").select("task_id, status, amount_fils").not("task_id", "is", null).is("archived_at", null),
  ]);
  if (error) throw error;

  // "done but not billed": invoices for the task still waiting to be raised
  const unbilled = new Map<string, number>();
  for (const inv of rowsOf(invoices)) {
    if (inv.status === "to_raise") unbilled.set(String(inv.task_id), (unbilled.get(String(inv.task_id)) ?? 0) + Number(inv.amount_fils));
  }

  return z
    .array(rowSchema)
    .parse(data ?? [])
    .filter((r) => !scope.tax || r.service.tax === scope.tax)
    .map((r) => ({
      id: r.id,
      client_id: r.client_id,
      client_name: r.client.legal_name,
      client_status: r.client.status,
      service_id: r.service_id,
      service_code: r.service.code,
      service_name: r.service.short_name,
      tax: r.service.tax,
      tracker_code: r.service.tracker.code,
      stages: r.service.tracker.stages,
      expected_days: r.service.tracker.expected_days,
      warn_day: r.service.tracker.warn_day,
      escalate_day: r.service.tracker.escalate_day,
      stage: r.stage,
      status: r.status,
      assignee_id: r.assignee_id,
      assignee_name: r.assignee?.full_name ?? null,
      reviewer_id: r.reviewer_id,
      period_label: r.period_label,
      period_end: r.period_end,
      legal_deadline: r.legal_deadline,
      legal_deadline_source: r.legal_deadline_source,
      legal_deadline_rule_key: r.legal_deadline_rule_key,
      expected_end: r.expected_end,
      due_on: r.due_on,
      priority: r.priority,
      started_at: r.started_at,
      last_update_at: r.last_update_at,
      fta_query_reply_by: r.fta_query_reply_by,
      filed_at: r.filed_at,
      closed_at: r.closed_at,
      unbilled_fils: unbilled.get(r.id) ?? 0,
    }));
}

export async function filterContext(supabase: SupabaseClient): Promise<FilterContext> {
  const s = await loadSettings(supabase, ["due_soon_days", "no_update_alert_days"]);
  const today = dubaiToday();
  return { today, dueSoonDays: numberSetting(s, "due_soon_days", 14), noUpdateDays: numberSetting(s, "no_update_alert_days", 14), month: today.slice(0, 7) };
}

/** Rule keys not yet confirmed (for the yellow "Not yet confirmed" tag). */
export async function unconfirmedRuleKeys(supabase: SupabaseClient): Promise<Set<string>> {
  const { data, error: readError } = await supabase.from("tax_rules").select("key").eq("confirmed_by_tax_team", false).is("archived_at", null);
  if (readError) throw readError; // never show "nothing" because a read failed
  return new Set((data ?? []).map((r) => String(r.key)));
}
