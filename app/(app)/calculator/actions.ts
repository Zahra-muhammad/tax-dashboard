"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Workspace } from "@/lib/calculator/engine/types";
import { periodEndFor, recompute, type Recomputed } from "@/lib/calculator/recompute";
import type { StaffEdit } from "@/lib/calculator/edits";
import type { OpenItems } from "@/lib/calculator/result";
import { getCurrentUser } from "@/lib/auth/session";
import { CALC_FOR_SERVICE, loadCalculation, loadCalculatorRules, loadCalculatorTask } from "@/lib/data/calculator";
import { friendlyError, logError } from "@/lib/log-error";
import { emailNotificationsSoon } from "@/lib/notifications/deliver";
import { createClient } from "@/lib/supabase/server";
import { likePattern } from "@/lib/search/query";
import { OPEN_TASK_STATUSES } from "@/lib/tasks";
import { dubaiToday } from "@/lib/tax-rules/dates";

export type CalcActionResult =
  | { ok: true; message: string; id?: string; version?: number }
  | { ok: false; error: string; missing?: StaffEdit[]; open?: OpenItems };

const id = z.uuid();

/** The calculator's workspace as sent by the browser: checked for shape, then worked out again here. */
const workspaceSchema = z
  .object({
    clientName: z.string().max(300),
    trn: z.string().max(40),
    profile: z.record(z.string(), z.unknown()),
    headline: z.record(z.string(), z.unknown()),
    tbLines: z.array(z.record(z.string(), z.unknown())).max(5_000),
    mappings: z.record(z.string(), z.string()),
    answers: z.record(z.string(), z.unknown()),
    subLines: z.array(z.unknown()).max(5_000),
    salesInvoices: z.array(z.unknown()).max(20_000),
    purchaseInvoices: z.array(z.unknown()).max(20_000),
    vatChoices: z.record(z.string(), z.unknown()),
    resolved: z.record(z.string(), z.unknown()),
    deadlines: z.record(z.string(), z.unknown()),
  })
  .loose();

function refresh(taskId: string | null) {
  if (!taskId) return;
  revalidatePath(`/tasks/${taskId}/calculator`);
  revalidatePath(`/tasks/${taskId}`);
}

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

function openText(open: OpenItems): string {
  const parts = [
    open.profile ? plural(open.profile, "profile answer", "profile answers") : "",
    open.lines ? plural(open.lines, "account line", "account lines") : "",
    open.flags ? plural(open.flags, "HIGH or MEDIUM flag", "HIGH or MEDIUM flags") : "",
  ].filter(Boolean);
  return parts.join(", ");
}

/** Works a saved version out again with the rules for its period. */
async function recomputeSaved(calcId: string): Promise<{ calc: NonNullable<Awaited<ReturnType<typeof loadCalculation>>>; done: Recomputed } | { error: string }> {
  const supabase = await createClient();
  const calc = await loadCalculation(supabase, calcId);
  if (!calc) return { error: "Calculation not found." };
  const rules = await loadCalculatorRules(supabase);
  return { calc, done: recompute(calc.workspace, rules, periodEndFor(calc.workspace, calc.periodEnd, dubaiToday()), calc.type) };
}

/** Save: a new version of the task's calculation. Refused while any change has no reason. */
export async function saveCalculationAction(input: { taskId: string; workspace: unknown; documentIds: string[] }): Promise<CalcActionResult> {
  await getCurrentUser();
  const taskId = id.safeParse(input.taskId);
  const ws = workspaceSchema.safeParse(input.workspace);
  const docs = z.array(id).max(200).safeParse(input.documentIds ?? []);
  if (!taskId.success || !docs.success) return { ok: false, error: "Something went wrong. Reload the page and try again." };
  if (!ws.success) return { ok: false, error: "The calculation couldn't be read. Reload the page and try again." };

  const supabase = await createClient();
  const task = await loadCalculatorTask(supabase, taskId.data);
  if (!task) return { ok: false, error: "Task not found." };
  const type = CALC_FOR_SERVICE[task.service.code];
  if (!type) return { ok: false, error: "This task has no calculator." };

  const workspace = ws.data as unknown as Workspace;
  let done: Recomputed;
  try {
    done = recompute(workspace, await loadCalculatorRules(supabase), periodEndFor(workspace, task.period_end, dubaiToday()), type);
  } catch (error) {
    logError(error, { where: "calculator save: recompute" });
    return { ok: false, error: "The calculation couldn't be worked out. Check the uploaded files and try again." };
  }
  if (done.missing.length) {
    return {
      ok: false,
      error: `Not saved: ${plural(done.missing.length, "change needs", "changes need")} a reason. Give the reason next to each one, then save again.`,
      missing: done.missing,
    };
  }

  const { data, error } = await supabase.rpc("save_calculation_version", {
    p_task_id: task.id,
    p_type: type,
    p_workspace: workspace,
    p_result: done.result,
    p_lines: done.lines,
    p_document_ids: docs.data,
  });
  if (error) return { ok: false, error: friendlyError(error) };
  const saved = await supabase.from("calculations").select("version").eq("id", String(data)).single();
  refresh(task.id);
  const version = Number(saved.data?.version ?? 0);
  return { ok: true, id: String(data), version, message: `Saved as version ${version}.` };
}

export async function submitCalculationAction(calcId: string): Promise<CalcActionResult> {
  await getCurrentUser();
  if (!id.safeParse(calcId).success) return { ok: false, error: "Something went wrong. Reload the page and try again." };
  const r = await recomputeSaved(calcId);
  if ("error" in r) return { ok: false, error: r.error };
  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_calculation", { p_calculation_id: calcId, p_result: r.done.result });
  if (error) return { ok: false, error: friendlyError(error) };
  emailNotificationsSoon();
  refresh(r.calc.taskId);
  return {
    ok: true,
    message: r.done.result.final ? "Sent for review." : `Sent for review. Still open: ${openText(r.done.result.open)}. The reviewer can't approve it until they're answered.`,
  };
}

export async function takeBackCalculationAction(calcId: string): Promise<CalcActionResult> {
  await getCurrentUser();
  if (!id.safeParse(calcId).success) return { ok: false, error: "Something went wrong. Reload the page and try again." };
  const supabase = await createClient();
  const calc = await loadCalculation(supabase, calcId);
  const { error } = await supabase.rpc("reopen_calculation", { p_calculation_id: calcId });
  if (error) return { ok: false, error: friendlyError(error) };
  refresh(calc?.taskId ?? null);
  return { ok: true, message: "Taken back from review. Change it and save a new version." };
}

export async function returnCalculationAction(calcId: string, comment: string): Promise<CalcActionResult> {
  await getCurrentUser();
  if (!id.safeParse(calcId).success) return { ok: false, error: "Something went wrong. Reload the page and try again." };
  const text = String(comment ?? "").trim().slice(0, 2000);
  if (!text) return { ok: false, error: "Say what needs changing." };
  const supabase = await createClient();
  const calc = await loadCalculation(supabase, calcId);
  const { error } = await supabase.rpc("return_calculation", { p_calculation_id: calcId, p_comment: text });
  if (error) return { ok: false, error: friendlyError(error) };
  emailNotificationsSoon();
  refresh(calc?.taskId ?? null);
  return { ok: true, message: "Sent back to the preparer with your comment." };
}

export async function approveCalculationAction(calcId: string): Promise<CalcActionResult> {
  await getCurrentUser();
  if (!id.safeParse(calcId).success) return { ok: false, error: "Something went wrong. Reload the page and try again." };
  const r = await recomputeSaved(calcId);
  if ("error" in r) return { ok: false, error: r.error };
  if (!r.done.result.final) {
    return { ok: false, error: `Not approved: still open: ${openText(r.done.result.open)}. Send it back with a comment, or answer them first.`, open: r.done.result.open };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("approve_calculation", { p_calculation_id: calcId, p_result: r.done.result });
  if (error) return { ok: false, error: friendlyError(error) };
  emailNotificationsSoon();
  refresh(r.calc.taskId);
  return { ok: true, message: "Approved. The figures are on the task, and it can now be marked Filed." };
}

const RECORD_FIELDS = ["revenue", "taxable_sales", "sbr"] as const;
export type RecordField = (typeof RECORD_FIELDS)[number];

/** The values this calculation would write to the client record (worked out on the server). */
function recordValues(done: Recomputed): Partial<Record<RecordField, number | string>> {
  const out: Partial<Record<RecordField, number | string>> = {};
  if (done.result.hasCt && done.evaluation.result.sbr.revenue > 0) out.revenue = Math.round(done.evaluation.result.sbr.revenue * 100);
  const standard = done.evaluation.vat.sales.filter((l) => !l.excluded && l.supply === "standard");
  if (standard.length) out.taxable_sales = Math.round(standard.reduce((s, l) => s + l.net, 0) * 100);
  if (done.result.hasCt && done.evaluation.profile.electSBR !== undefined) out.sbr = done.evaluation.result.sbr.applied ? "sbr" : "standard";
  return out;
}

/** "Save to client record": only what staff tick, and only when they click. */
export async function saveToClientRecordAction(calcId: string, fields: string[]): Promise<CalcActionResult> {
  await getCurrentUser();
  const chosen = z.array(z.enum(RECORD_FIELDS)).min(1).safeParse(fields);
  if (!id.safeParse(calcId).success) return { ok: false, error: "Something went wrong. Reload the page and try again." };
  if (!chosen.success) return { ok: false, error: "Tick at least one figure to save to the client record." };
  const r = await recomputeSaved(calcId);
  if ("error" in r) return { ok: false, error: r.error };
  const values = recordValues(r.done);
  const update: Record<string, number | string> = {};
  for (const f of chosen.data) {
    const v = values[f];
    if (v === undefined) return { ok: false, error: "That figure isn't in this calculation." };
    if (f === "revenue") update.last_12m_revenue_fils = v;
    if (f === "taxable_sales") update.last_12m_taxable_sales_fils = v;
    if (f === "sbr") update.tax_treatment = v;
  }
  const supabase = await createClient();
  const { error } = await supabase.from("clients").update(update).eq("id", r.calc.clientId);
  if (error) return { ok: false, error: friendlyError(error) };
  revalidatePath(`/clients/${r.calc.clientId}`);
  refresh(r.calc.taskId);
  return { ok: true, message: "Saved to the client record." };
}

/** What "Save to client record" offers for a version (for the dialog). */
export async function clientRecordOffer(calcId: string): Promise<{ field: RecordField; value: number | string }[]> {
  await getCurrentUser();
  if (!id.safeParse(calcId).success) return [];
  const r = await recomputeSaved(calcId);
  if ("error" in r) return [];
  return Object.entries(recordValues(r.done)).map(([field, value]) => ({ field: field as RecordField, value: value as number | string }));
}

/** A CT or VAT return a quick calculation can be saved to. */
export interface ReturnChoice {
  taskId: string;
  /** "Corporate Tax return · FY 2025" */
  label: string;
  type: "ct" | "vat";
  deadline: string | null;
  /** the latest saved version's status, or null when nothing is saved yet */
  calcStatus: string | null;
}

export interface ClientChoice {
  id: string;
  name: string;
  trns: string;
  returns: ReturnChoice[];
}

const returnTaskRow = z.object({
  id: z.string(),
  client_id: z.string(),
  period_label: z.string().nullable(),
  legal_deadline: z.string().nullable(),
  service: z.object({ code: z.string(), short_name: z.string() }).nullable(),
});

/**
 * "Save to a client" in the quick calculator (user, 9 Dec 2026): clients whose name or
 * TRN matches, each with its CT and VAT returns that are not filed yet. Reads as the
 * logged-in person, so they only see what they may see.
 */
export async function findReturnsForCalculator(input: string): Promise<{ ok: true; clients: ClientChoice[] } | { ok: false; error: string }> {
  await getCurrentUser();
  const q = z.string().trim().max(100).safeParse(input);
  const like = q.success ? likePattern(q.data) : null;
  if (!like) return { ok: true, clients: [] };
  const supabase = await createClient();
  const [clientsRes, servicesRes] = await Promise.all([
    supabase
      .from("clients")
      .select("id, legal_name, ct_trn, vat_trn")
      .is("archived_at", null)
      .or(`legal_name.ilike.${like},trade_name.ilike.${like},ct_trn.ilike.${like},vat_trn.ilike.${like}`)
      .order("legal_name")
      .limit(8),
    supabase.from("services").select("id, code").in("code", Object.keys(CALC_FOR_SERVICE)),
  ]);
  if (clientsRes.error || servicesRes.error) return { ok: false, error: "The clients couldn't be read. Please try again." };
  const clients = z.array(z.object({ id: z.string(), legal_name: z.string(), ct_trn: z.string().nullable(), vat_trn: z.string().nullable() })).parse(clientsRes.data ?? []);
  const serviceIds = (servicesRes.data ?? []).map((s) => String(s.id));
  if (!clients.length || !serviceIds.length) return { ok: true, clients: clients.map((c) => ({ id: c.id, name: c.legal_name, trns: trnText(c), returns: [] })) };

  const tasksRes = await supabase
    .from("tasks")
    .select("id, client_id, period_label, legal_deadline, service:services!tasks_service_id_fkey(code, short_name)")
    .in("client_id", clients.map((c) => c.id))
    .in("service_id", serviceIds)
    .in("status", [...OPEN_TASK_STATUSES])
    .is("filed_at", null)
    .is("archived_at", null)
    .order("legal_deadline", { ascending: true, nullsFirst: false });
  if (tasksRes.error) return { ok: false, error: "The returns couldn't be read. Please try again." };
  const tasks = z.array(returnTaskRow).parse(tasksRes.data ?? []);
  const calcsRes = tasks.length
    ? await supabase.from("calculations").select("task_id, status, version").in("task_id", tasks.map((t) => t.id)).is("archived_at", null).order("version", { ascending: false })
    : { data: [], error: null };
  if (calcsRes.error) return { ok: false, error: "The returns couldn't be read. Please try again." };
  const latest = new Map<string, string>();
  for (const c of calcsRes.data ?? []) if (!latest.has(String(c.task_id))) latest.set(String(c.task_id), String(c.status));

  return {
    ok: true,
    clients: clients.map((c) => ({
      id: c.id,
      name: c.legal_name,
      trns: trnText(c),
      returns: tasks
        .filter((t) => t.client_id === c.id && t.service && CALC_FOR_SERVICE[t.service.code])
        .map((t) => ({
          taskId: t.id,
          label: t.period_label ? `${t.service?.short_name} · ${t.period_label}` : (t.service?.short_name ?? "Return"),
          type: CALC_FOR_SERVICE[t.service?.code ?? ""] ?? "ct",
          deadline: t.legal_deadline,
          calcStatus: latest.get(t.id) ?? null,
        })),
    })),
  };
}

function trnText(c: { ct_trn: string | null; vat_trn: string | null }): string {
  return [c.ct_trn ? `CT TRN ${c.ct_trn}` : null, c.vat_trn ? `VAT TRN ${c.vat_trn}` : null].filter(Boolean).join(" · ");
}
