import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Workspace } from "@/lib/calculator/engine/types";
import type { CalcType, ClientRecordPrefill } from "@/lib/calculator/prefill";
import type { CalculationResult } from "@/lib/calculator/result";
import { calculatorRuleKeys } from "@/lib/calculator/rules";
import { loadTaxRules } from "@/lib/data/rules";
import type { TaxRule } from "@/lib/tax-rules/rules";
import { rowsOf } from "./must";

export const CALC_FOR_SERVICE: Record<string, CalcType> = { "CT-1.4": "ct", "VAT-2.4": "vat" };

const taskSchema = z.object({
  id: z.uuid(),
  client_id: z.uuid(),
  period_label: z.string().nullable(),
  period_start: z.string().nullable(),
  period_end: z.string().nullable(),
  assignee_id: z.string().nullable(),
  reviewer_id: z.string().nullable(),
  filed_at: z.string().nullable(),
  client: z.object({
    legal_name: z.string(),
    ct_trn: z.string().nullable(),
    vat_trn: z.string().nullable(),
    client_type: z.string().nullable(),
    legal_form: z.string().nullable(),
    tax_treatment: z.string().nullable(),
    vat_tax_period: z.string().nullable(),
    last_12m_revenue_fils: z.union([z.number(), z.string()]).nullable(),
    last_12m_taxable_sales_fils: z.union([z.number(), z.string()]).nullable(),
  }),
  service: z.object({ code: z.string(), short_name: z.string() }),
});
export type CalculatorTask = z.infer<typeof taskSchema>;

const versionSchema = z.object({
  id: z.uuid(),
  version: z.number(),
  type: z.enum(["ct", "vat"]),
  status: z.enum(["draft", "in_review", "approved", "superseded"]),
  prepared_by: z.string().nullable(),
  reviewed_by: z.string().nullable(),
  reviewed_at: z.string().nullable(),
  review_comment: z.string().nullable(),
  created_at: z.string(),
  result_json: z.unknown(),
  input_document_ids: z.array(z.string()).nullable(),
});
export type CalculationVersion = z.infer<typeof versionSchema> & { preparedByName: string | null; reviewedByName: string | null };

export interface InputDocument {
  id: string;
  fileName: string;
}

export interface CalculatorPageData {
  task: CalculatorTask;
  type: CalcType;
  record: ClientRecordPrefill;
  versions: CalculationVersion[];
  /** The latest version, with its saved workspace. */
  current: (CalculationVersion & { workspace: Workspace }) | null;
  documents: InputDocument[];
  rules: TaxRule[];
}

/** Only the tax rules the calculator reads (all their versions). */
export async function loadCalculatorRules(supabase: SupabaseClient): Promise<TaxRule[]> {
  const keys = new Set(calculatorRuleKeys());
  return (await loadTaxRules(supabase)).filter((r) => keys.has(r.key));
}

export async function loadCalculatorTask(supabase: SupabaseClient, taskId: string): Promise<CalculatorTask | null> {
  const { data, error } = await supabase
    .from("tasks")
    .select(
      "id, client_id, period_label, period_start, period_end, assignee_id, reviewer_id, filed_at, " +
        "client:clients!tasks_client_id_fkey(legal_name, ct_trn, vat_trn, client_type, legal_form, tax_treatment, vat_tax_period, last_12m_revenue_fils, last_12m_taxable_sales_fils), " +
        "service:services!tasks_service_id_fkey(code, short_name)",
    )
    .eq("id", taskId)
    .is("archived_at", null)
    .maybeSingle();
  if (error) throw error;
  return data ? taskSchema.parse(data) : null;
}

export function recordFor(task: CalculatorTask): ClientRecordPrefill {
  return {
    legalName: task.client.legal_name,
    ctTrn: task.client.ct_trn,
    vatTrn: task.client.vat_trn,
    clientType: task.client.client_type,
    legalForm: task.client.legal_form,
    taxTreatment: task.client.tax_treatment,
    periodStart: task.period_start,
    periodEnd: task.period_end,
  };
}

export async function loadCalculatorPage(supabase: SupabaseClient, taskId: string): Promise<CalculatorPageData | null> {
  const task = await loadCalculatorTask(supabase, taskId);
  if (!task) return null;
  const type = CALC_FOR_SERVICE[task.service.code];
  if (!type) return null;

  const [calcs, people, rules] = await Promise.all([
    supabase
      .from("calculations")
      .select("id, version, type, status, prepared_by, reviewed_by, reviewed_at, review_comment, created_at, result_json, input_document_ids")
      .eq("task_id", taskId)
      .eq("type", type)
      .is("archived_at", null)
      .order("version", { ascending: false }),
    supabase.from("profiles").select("id, full_name"),
    loadCalculatorRules(supabase),
  ]);
  if (calcs.error) throw calcs.error;
  const names = new Map(rowsOf(people).map((p) => [String(p.id), String(p.full_name)]));
  const versions: CalculationVersion[] = rowsOf(calcs).map((row) => {
    const v = versionSchema.parse(row);
    return { ...v, preparedByName: v.prepared_by ? (names.get(v.prepared_by) ?? "Former staff member") : null, reviewedByName: v.reviewed_by ? (names.get(v.reviewed_by) ?? "Former staff member") : null };
  });

  let current: CalculatorPageData["current"] = null;
  let documents: InputDocument[] = [];
  const latest = versions[0];
  if (latest) {
    const { data, error } = await supabase.from("calculations").select("workspace_json").eq("id", latest.id).single();
    if (error) throw error;
    // a calculation saved before the calculator moved in has no workspace: start a new one from the client record
    if (data.workspace_json) current = { ...latest, workspace: data.workspace_json as Workspace };
    const ids = latest.input_document_ids ?? [];
    if (ids.length) {
      const docs = await supabase.from("client_documents").select("id, file_name").in("id", ids);
      documents = rowsOf(docs).map((d) => ({ id: String(d.id), fileName: String(d.file_name ?? "Document") }));
    }
  }
  return { task, type, record: recordFor(task), versions, current, documents, rules };
}

/** One saved version with its workspace and its task's period (for the server actions and exports). */
export async function loadCalculation(
  supabase: SupabaseClient,
  id: string,
): Promise<{ id: string; type: CalcType; status: string; version: number; taskId: string | null; clientId: string; workspace: Workspace; result: CalculationResult | null; periodEnd: string | null; clientName: string } | null> {
  const { data, error } = await supabase
    .from("calculations")
    .select("id, type, status, version, task_id, client_id, workspace_json, result_json, task:tasks!calculations_task_id_fkey(period_end), client:clients!calculations_client_id_fkey(legal_name)")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!data || !data.workspace_json) return null;
  const task = data.task as unknown as { period_end: string | null } | null;
  const client = data.client as unknown as { legal_name: string } | null;
  return {
    id: String(data.id),
    type: data.type as CalcType,
    status: String(data.status),
    version: Number(data.version),
    taskId: data.task_id ? String(data.task_id) : null,
    clientId: String(data.client_id),
    workspace: data.workspace_json as Workspace,
    result: (data.result_json ?? null) as CalculationResult | null,
    periodEnd: task?.period_end ?? null,
    clientName: client?.legal_name ?? "",
  };
}
