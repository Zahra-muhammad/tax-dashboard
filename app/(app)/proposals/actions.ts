"use server";

import { renderToBuffer } from "@react-pdf/renderer";
import { createElement } from "react";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { loadFullProposal, planLines } from "@/lib/data/proposals";
import { loadCalendar, loadSettings, loadTaxRules, numberSetting } from "@/lib/data/rules";
import { DOCUMENT_BUCKET } from "@/lib/documents";
import { listHtml } from "@/lib/email/render";
import { queueClientEmail } from "@/lib/email/queue";
import { fmtDate } from "@/lib/format";
import { friendlyError, logError } from "@/lib/log-error";
import { parseAedToFils } from "@/lib/money";
import { ProposalPdf } from "@/lib/pdf/ProposalPdf";
import { buildAcceptPlan, needsApproval } from "@/lib/proposals/plan";
import { createClient } from "@/lib/supabase/server";
import { addDays, dubaiToday, formatDate, isIsoDate } from "@/lib/tax-rules/dates";
import { intValue, ruleInForce } from "@/lib/tax-rules/rules";

export interface ProposalState {
  error?: string;
  ok?: boolean;
  message?: string;
}

const lineInput = z.object({
  service_id: z.uuid(),
  quantity: z.coerce.number().int().min(1).max(120),
  fee_aed: z.string(),
  description: z.string().trim().min(2).max(300),
});

const saveSchema = z.object({
  id: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.uuid().optional()),
  client_id: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.uuid().optional()),
  new_client_name: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.string().trim().min(2).max(200).optional()),
  new_client_email: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.email().optional()),
  new_client_trn: z.preprocess((v) => (v === "" || v == null ? undefined : String(v).replace(/[\s-]/g, "")), z.string().regex(/^\d{15}$/, "A TRN has 15 digits.").optional()),
  new_client_address: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.string().max(500).optional()),
  payment_term: z.enum(["advance_100", "on_submission", "on_completion", "split_50_50", "retainer"]),
  retainer_frequency: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.enum(["monthly", "quarterly"]).optional()),
  valid_until: z.string().refine(isIsoDate, "Choose until when the proposal is valid."),
  lines: z.string(),
});

/** Saves a draft proposal (steps 1-4 of the builder). */
export async function saveProposalAction(_prev: ProposalState, formData: FormData): Promise<ProposalState> {
  await getCurrentUser();
  const parsed = saveSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the proposal." };
  const f = parsed.data;
  if (f.payment_term === "retainer" && !f.retainer_frequency) return { error: "Choose how often the retainer is invoiced." };
  let rawLines: unknown;
  try {
    rawLines = JSON.parse(f.lines);
  } catch {
    return { error: "Add at least one service." };
  }
  const lines = z.array(lineInput).min(1, "Add at least one service.").safeParse(rawLines);
  if (!lines.success) return { error: lines.error.issues[0]?.message ?? "Check the services and fees." };
  const priced = [];
  for (const l of lines.data) {
    const fee = parseAedToFils(l.fee_aed);
    if (fee === null || fee < 0) return { error: `Enter a fee in AED for "${l.description}".` };
    priced.push({ ...l, unit_fee_fils: fee });
  }

  const supabase = await createClient();
  const today = dubaiToday();
  const rules = await loadTaxRules(supabase);
  const vatRule = ruleInForce(rules, "vat.rate.standard", today);
  if (!vatRule) return { error: "No VAT rate is in force today. Ask the Admin to check the tax rules." };
  const vatRateBp = intValue(vatRule, "basis_points");

  // step 1: an existing client, or a new one (saved to Clients)
  let clientId = f.client_id;
  if (!clientId) {
    if (!f.new_client_name) return { error: "Choose a client or add a new one." };
    const { data, error } = await supabase.rpc("create_client", {
      p_client: { legal_name: f.new_client_name, ct_trn: f.new_client_trn ?? null, address: f.new_client_address ?? null, status: "onboarding" },
      p_contacts: f.new_client_email ? [{ name: "Main contact", email: f.new_client_email, is_primary: true }] : [],
    });
    if (error || !data) return { error: error?.message.includes("duplicate") ? "A client with this TRN already exists. Choose it from the list." : friendlyError(error) };
    clientId = String(data);
  }

  const settings = await loadSettings(supabase, ["min_fee_for_approval_fils"]);
  const minFee = typeof settings.min_fee_for_approval_fils === "number" ? settings.min_fee_for_approval_fils : null;
  const fields = {
    client_id: clientId,
    payment_term: f.payment_term,
    retainer_frequency: f.payment_term === "retainer" ? (f.retainer_frequency ?? null) : null,
    valid_until: f.valid_until,
    vat_rate_bp: vatRateBp,
    needs_approval: needsApproval(priced, minFee),
  };

  let id = f.id;
  if (id) {
    const { data: cur } = await supabase.from("proposals").select("status").eq("id", id).single();
    if (!cur || !["draft", "pending_approval"].includes(String(cur.status))) return { error: "Only a draft can be changed." };
    const { error } = await supabase.from("proposals").update({ ...fields, status: "draft" }).eq("id", id);
    if (error) return { error: friendlyError(error) };
    await supabase.from("proposal_lines").update({ archived_at: new Date().toISOString() }).eq("proposal_id", id).is("archived_at", null);
  } else {
    const { data, error } = await supabase.from("proposals").insert(fields).select("id").single();
    if (error || !data) {
      logError(error, { where: "create proposal" });
      return { error: friendlyError(error) };
    }
    id = String(data.id);
  }
  const { error: lineErr } = await supabase.from("proposal_lines").insert(
    priced.map((l, i) => ({
      proposal_id: id,
      service_id: l.service_id,
      description: l.description,
      quantity: l.quantity,
      unit_fee_fils: l.unit_fee_fils,
      line_total_fils: l.quantity * l.unit_fee_fils,
      sort_order: i,
    })),
  );
  if (lineErr) return { error: friendlyError(lineErr) };
  revalidatePath("/proposals");
  redirect(`/proposals/${id}`);
}

/** Step 6: edit any sentence of the proposal before sending. */
export async function saveWordingAction(_prev: ProposalState, formData: FormData): Promise<ProposalState> {
  await getCurrentUser();
  const id = z.uuid().parse(formData.get("id"));
  const overrides: Record<string, unknown> = { scope: {} };
  for (const [k, v] of formData.entries()) {
    if (typeof v !== "string") continue;
    if (k.startsWith("scope:")) (overrides.scope as Record<string, string>)[k.slice(6)] = v.slice(0, 8000);
    else if (["intro", "assumptions", "exclusions", "payment_terms", "closing"].includes(k)) overrides[k] = v.slice(0, 8000);
  }
  const supabase = await createClient();
  const { error } = await supabase.from("proposals").update({ body_overrides: overrides }).eq("id", id).in("status", ["draft", "pending_approval"]);
  if (error) return { error: friendlyError(error) };
  revalidatePath(`/proposals/${id}`);
  return { ok: true, message: "Wording saved. Preview the PDF to check it." };
}

async function notifyHeads(supabase: Awaited<ReturnType<typeof createClient>>, title: string, link: string) {
  const { data: heads } = await supabase.from("profiles").select("id").eq("role", "head").eq("active", true);
  for (const h of heads ?? []) await supabase.from("notifications").insert({ user_id: h.id, kind: "approval_needed", title, link });
}

export async function sendForApprovalAction(id: string): Promise<ProposalState> {
  await getCurrentUser();
  const supabase = await createClient();
  const { data: p, error } = await supabase.from("proposals").update({ status: "pending_approval" }).eq("id", z.uuid().parse(id)).eq("status", "draft").select("ref_no").single();
  if (error || !p) return { error: "Only a draft can be sent for approval." };
  await notifyHeads(supabase, `Approve proposal ${String(p.ref_no)} (fee below the minimum)`, `/proposals/${id}`);
  revalidatePath(`/proposals/${id}`);
  return { ok: true, message: "Sent to the Head of department for approval." };
}

export async function approveProposalAction(id: string): Promise<ProposalState> {
  await getCurrentUser();
  const supabase = await createClient();
  const { error } = await supabase.rpc("approve_proposal", { p_proposal_id: z.uuid().parse(id) });
  if (error) return { error: friendlyError(error) };
  const { data: p } = await supabase.from("proposals").select("ref_no, created_by").eq("id", id).single();
  if (p?.created_by) await supabase.from("notifications").insert({ user_id: p.created_by, kind: "approved", title: `Proposal ${String(p.ref_no)} approved`, body: "You can now send it to the client.", link: `/proposals/${id}` });
  revalidatePath(`/proposals/${id}`);
  return { ok: true, message: "Approved. The proposal can now be sent." };
}

/** "Send to client": the PDF goes with the email (outbox; held while EMAIL_LIVE is off). */
export async function sendToClientAction(id: string): Promise<ProposalState> {
  await getCurrentUser();
  const supabase = await createClient();
  const pid = z.uuid().parse(id);
  const { error } = await supabase.from("proposals").update({ status: "sent" }).eq("id", pid).in("status", ["draft"]);
  if (error) return { error: friendlyError(error) };
  const p = await loadFullProposal(supabase, pid);
  if (!p || p.status !== "sent") return { error: "The proposal couldn't be sent. Is it approved?" };
  try {
    const pdf = await renderToBuffer(createElement(ProposalPdf, { p, issuedOn: formatDate(dubaiToday()) }) as Parameters<typeof renderToBuffer>[0]);
    const path = `proposals/${pid}/${p.ref_no}.pdf`;
    await supabase.storage.from(DOCUMENT_BUCKET).upload(path, new Uint8Array(pdf), { contentType: "application/pdf", upsert: false });
    const result = await queueClientEmail(supabase, {
      templateKey: "proposal",
      clientId: p.client_id,
      proposalId: pid,
      vars: { ref_no: p.ref_no, valid_until: fmtDate(p.valid_until) },
      dedupeKey: `proposal:${pid}`,
      attachments: [{ filename: `${p.ref_no}.pdf`, path }],
    });
    if (!result.queued) return { ok: true, message: `Marked as sent, but the email wasn't created: ${result.reason}` };
  } catch (e) {
    logError(e, { where: "send proposal" });
    return { ok: true, message: "Marked as sent, but the PDF email couldn't be prepared. Send the PDF by hand." };
  }
  revalidatePath(`/proposals/${pid}`);
  return { ok: true, message: "Sent. The email with the PDF is in the outbox." };
}

/** Records the client's answer. Accepting sets up the tasks, repeats and invoice records. */
export async function recordDecisionAction(id: string, decision: "accepted" | "rejected"): Promise<ProposalState> {
  await getCurrentUser();
  const supabase = await createClient();
  const pid = z.uuid().parse(id);
  if (decision === "rejected") {
    const { error } = await supabase.from("proposals").update({ status: "rejected", rejected_at: new Date().toISOString() }).eq("id", pid).eq("status", "sent");
    if (error) return { error: friendlyError(error) };
    revalidatePath(`/proposals/${pid}`);
    return { ok: true, message: "Marked as rejected." };
  }

  const p = await loadFullProposal(supabase, pid);
  if (!p) return { error: "Proposal not found." };
  const [rules, { calendar }] = await Promise.all([loadTaxRules(supabase), loadCalendar(supabase)]);
  const plan = buildAcceptPlan({
    term: p.payment_term,
    retainerFrequency: p.retainer_frequency,
    refNo: p.ref_no,
    lines: planLines(p),
    client: p.client,
    today: dubaiToday(),
    rules,
    calendar,
  });
  if ("error" in plan) return { error: plan.error };
  const { error } = await supabase.rpc("accept_proposal", { p_proposal_id: pid, p_plan: plan });
  if (error) {
    logError(error, { where: "accept proposal" });
    return { error: friendlyError(error) };
  }
  // email the client the checklist for everything they accepted
  const items = [...new Set(p.lines.flatMap((l) => p.checklists[l.service_id] ?? []))];
  await queueClientEmail(supabase, {
    templateKey: "document_checklist",
    clientId: p.client_id,
    proposalId: pid,
    vars: { service_name: p.lines.map((l) => l.service.short_name).join(", "), period_label: `proposal ${p.ref_no}`, checklist_html: listHtml(items) },
    dedupeKey: `accepted_checklist:${pid}`,
  });
  revalidatePath(`/proposals/${pid}`);
  revalidatePath("/my-work");
  return { ok: true, message: "Accepted: tasks, repeats and invoice records are set up, and the checklist email is in the outbox." };
}

export async function renewProposalAction(id: string): Promise<ProposalState> {
  await getCurrentUser();
  const supabase = await createClient();
  const settings = await loadSettings(supabase, ["proposal_validity_days"]);
  const validUntil = addDays(dubaiToday(), numberSetting(settings, "proposal_validity_days", 30));
  const { data, error } = await supabase.rpc("renew_proposal", { p_proposal_id: z.uuid().parse(id), p_valid_until: validUntil });
  if (error || !data) return { error: friendlyError(error) };
  redirect(`/proposals/${String(data)}?renewed=1`);
}
