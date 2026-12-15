"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { buildClientPlan, planOptions } from "@/lib/clients/plan";
import { clientFormSchema, contactsFrom, contactSchema, formObject, toClientRecord, type ClientForm } from "@/lib/clients/schema";
import { getCurrentUser } from "@/lib/auth/session";
import { DOCUMENT_BUCKET } from "@/lib/documents";
import { adminClientForRoles } from "@/lib/supabase/admin";
import { loadPlanContext } from "@/lib/data/client-plan";
import { friendlyError, logError } from "@/lib/log-error";
import { emailNotificationsSoon } from "@/lib/notifications/deliver";
import { createClient } from "@/lib/supabase/server";
import { isIsoDate, isoDate } from "@/lib/tax-rules/dates";

export interface ClientFormState {
  clientId?: string;
  /** where the form goes once the attached copies are uploaded (default: the client page) */
  next?: string;
  error?: string;
  fieldErrors?: Record<string, string[] | undefined>;
}

// ------------------------------------------------------------ "Services & plan" tab
const optDate = z.preprocess((v) => (v === "" || v == null ? undefined : v), z.string().refine(isIsoDate, "Use a real date.").optional());
const planChoiceSchema = z.object({
  service_id: z.uuid(),
  event_date: optDate,
  manual_deadline: optDate,
  include_last: z.boolean().nullable().optional(),
});
const planFormSchema = z.object({
  // none = no services ticked; start = "Work is agreed: start it now"; proposal = "Send a proposal first"
  plan_mode: z.preprocess((v) => (v === "" || v == null ? "none" : v), z.enum(["none", "start", "proposal"])),
  plan_services: z.preprocess((v) => {
    if (typeof v !== "string" || v.trim() === "") return [];
    try {
      return JSON.parse(v) as unknown;
    } catch {
      return null;
    }
  }, z.array(planChoiceSchema, "The services couldn't be read. Tick them again.").max(40)),
  plan_reviewer_id: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.uuid().optional()),
});

/** The client's own periods, as the plan needs them (from the validated form). */
function planClient(f: ClientForm) {
  return {
    vat_tax_period: f.vat_tax_period ?? null,
    vat_period_start_month: f.vat_tax_period ? (f.vat_period_start_month ?? null) : null,
    financial_year_end_month: f.financial_year_end_month ?? null,
    financial_year_end_day: f.financial_year_end_day ?? null,
  };
}

const duplicateMessage = "Another client already has this TRN or trade licence number.";

export async function createClientAction(_prev: ClientFormState, formData: FormData): Promise<ClientFormState> {
  await getCurrentUser();
  const parsed = clientFormSchema.safeParse(formObject(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors, error: "Please check the highlighted fields." };
  const contacts = contactsFrom(formData);
  if ("error" in contacts) return { error: contacts.error, fieldErrors: { contacts: [contacts.error] } };
  const planForm = planFormSchema.safeParse(formObject(formData));
  if (!planForm.success) {
    const message = planForm.error.issues[0]?.message ?? "Check the Services & plan tab.";
    return { error: message, fieldErrors: { plan: [message] } };
  }
  const { plan_mode: mode, plan_services: ticked, plan_reviewer_id: reviewerId } = planForm.data;

  const supabase = await createClient();
  const client = {
    p_client: toClientRecord(parsed.data),
    p_emirates_id_no: parsed.data.emirates_id_no ?? null,
    p_passport_no: parsed.data.passport_no ?? null,
    p_contacts: contacts.contacts,
  };

  // "Work is agreed: start it now": the client, its repeating returns and its first tasks, in one go
  if (mode === "start" && ticked.length > 0) {
    const ctx = await loadPlanContext(supabase);
    const plan = buildClientPlan({
      choices: ticked.map((c) => ({
        serviceId: c.service_id,
        eventDate: c.event_date ? isoDate(c.event_date) : null,
        manualDeadline: c.manual_deadline ? isoDate(c.manual_deadline) : null,
        includeLast: c.include_last ?? null,
      })),
      services: ctx.services,
      client: planClient(parsed.data),
      today: ctx.today,
      rules: ctx.rules,
      options: planOptions(ctx),
      reviewerId: reviewerId ?? null,
    });
    if (plan.problems.length > 0) {
      const messages = plan.problems.map((p) => p.message);
      return { error: `The plan can't start yet: ${messages.join(" ")}`, fieldErrors: { plan: messages } };
    }
    const { data, error } = await supabase.rpc("create_client_with_plan", { ...client, p_plan: { tasks: plan.tasks, recurrences: plan.recurrences } });
    const saved = data as { client_id: string; tasks: string[]; repeats: number } | null;
    if (error || !saved) {
      logError(error, { where: "create client with plan" });
      return { error: error?.message.includes("duplicate key") ? duplicateMessage : friendlyError(error) };
    }
    emailNotificationsSoon();
    revalidatePath("/clients");
    revalidatePath("/my-work");
    return { clientId: saved.client_id, next: `/clients/${saved.client_id}?created=1&plan_tasks=${saved.tasks.length}&plan_repeats=${saved.repeats}` };
  }

  const { data, error } = await supabase.rpc("create_client", client);
  if (error || !data) {
    logError(error, { where: "create client" });
    if (error?.message.includes("duplicate key")) return { error: duplicateMessage };
    return { error: friendlyError(error) };
  }
  revalidatePath("/clients");
  const clientId = String(data);
  // "Send a proposal first": the proposal builder opens with these services ticked
  if (mode === "proposal" && ticked.length > 0) {
    const services = [...new Set(ticked.map((c) => c.service_id))].join(",");
    return { clientId, next: `/proposals/new?client=${clientId}&services=${services}&from=new_client` };
  }
  // the form then uploads any attached copies (Emirates ID, passport, MOA, AOA) and opens the client
  return { clientId };
}

export async function updateClientAction(_prev: ClientFormState, formData: FormData): Promise<ClientFormState> {
  await getCurrentUser();
  const id = z.uuid().parse(formData.get("id"));
  const parsed = clientFormSchema.safeParse(formObject(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors, error: "Please check the highlighted fields." };
  const identityChanged = formData.get("identity_changed") === "true";
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_client", {
    p_id: id,
    p_client: toClientRecord(parsed.data),
    p_identity_changed: identityChanged,
    p_emirates_id_no: parsed.data.emirates_id_no ?? null,
    p_passport_no: parsed.data.passport_no ?? null,
  });
  if (error) {
    logError(error, { where: "update client" });
    if (error.message.includes("duplicate key")) return { error: duplicateMessage };
    return { error: friendlyError(error) };
  }
  revalidatePath(`/clients/${id}`);
  redirect(`/clients/${id}?saved=1`);
}

/** Shows the full Emirates ID / passport numbers. Every view is logged. */
export async function revealIdentityAction(clientId: string): Promise<{ emirates_id_no: string | null; passport_no: string | null } | { error: string }> {
  await getCurrentUser();
  const id = z.uuid().parse(clientId);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("reveal_client_identity", { p_client_id: id });
  if (error) return { error: friendlyError(error) };
  const row = (data as { emirates_id_no: string | null; passport_no: string | null }[] | null)?.[0];
  return { emirates_id_no: row?.emirates_id_no ?? null, passport_no: row?.passport_no ?? null };
}

export interface SimpleState {
  ok?: boolean;
  error?: string;
}

export async function addContactAction(_prev: SimpleState, formData: FormData): Promise<SimpleState> {
  await getCurrentUser();
  const clientId = z.uuid().parse(formData.get("client_id"));
  const parsed = contactSchema.safeParse({
    name: formData.get("name"),
    role: formData.get("role"),
    email: formData.get("email"),
    phone: formData.get("phone"),
    is_primary: formData.get("is_primary"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the contact details." };
  const supabase = await createClient();
  if (parsed.data.is_primary) {
    await supabase.from("client_contacts").update({ is_primary: false }).eq("client_id", clientId).is("archived_at", null);
  }
  const { error } = await supabase.from("client_contacts").insert({ client_id: clientId, ...parsed.data });
  if (error) return { error: friendlyError(error) };
  revalidatePath(`/clients/${clientId}`);
  return { ok: true };
}

const commSchema = z.object({
  client_id: z.uuid(),
  task_id: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.uuid().optional()),
  channel: z.enum(["email", "call", "whatsapp", "meeting"]),
  direction: z.enum(["incoming", "outgoing"]),
  summary: z.string().trim().min(3, "Write a short summary.").max(2000),
});

export async function addCommunicationAction(_prev: SimpleState, formData: FormData): Promise<SimpleState> {
  await getCurrentUser();
  const parsed = commSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the details." };
  const supabase = await createClient();
  const { error } = await supabase.from("communications").insert({ ...parsed.data, task_id: parsed.data.task_id ?? null });
  if (error) return { error: friendlyError(error) };
  if (parsed.data.task_id) {
    await supabase.from("tasks").update({ last_update_at: new Date().toISOString() }).eq("id", parsed.data.task_id);
    revalidatePath(`/tasks/${parsed.data.task_id}`);
  }
  revalidatePath(`/clients/${parsed.data.client_id}`);
  return { ok: true };
}

/** Archive (never delete) a contact or document: Head of department or Admin. */
export async function archiveRowAction(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (user.role === "staff") throw new Error("Only the Head of department or an Admin can archive.");
  const table = z.enum(["client_contacts", "client_documents", "clients"]).parse(formData.get("table"));
  const id = z.uuid().parse(formData.get("id"));
  const clientId = z.uuid().parse(formData.get("client_id"));
  const supabase = await createClient();
  const { error } = await supabase.from(table).update({ archived_at: new Date().toISOString() }).eq("id", id);
  if (error) throw new Error(friendlyError(error));
  revalidatePath(`/clients/${clientId}`);
  if (table === "clients") redirect("/clients?archived=1");
}

/**
 * Deletes clients for good: the Admin only, and only clients without tax records (the database
 * decides, in delete_clients). Then their stored files are removed: nobody else can remove files.
 */
export async function deleteClientsAction(ids: string[]): Promise<{ error?: string; deleted?: number }> {
  const user = await getCurrentUser();
  if (user.role !== "admin") return { error: "Only an Admin can delete clients." };
  const parsed = z.array(z.uuid()).min(1).max(500).safeParse(ids);
  if (!parsed.success) return { error: "Tick the clients to delete first." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("delete_clients", { p_client_ids: parsed.data });
  if (error) {
    logError(error, { where: "delete clients", count: parsed.data.length });
    return { error: friendlyError(error) };
  }
  const files = z.array(z.string()).parse(data ?? []);
  if (files.length > 0) {
    const admin = await adminClientForRoles(["admin"]);
    for (let i = 0; i < files.length; i += 100) {
      const { error: removeError } = await admin.storage.from(DOCUMENT_BUCKET).remove(files.slice(i, i + 100));
      // the clients are gone already; a file left behind can't be opened from the app
      if (removeError) logError(removeError, { where: "delete clients: stored files", files: Math.min(100, files.length - i) });
    }
  }
  revalidatePath("/clients");
  return { deleted: parsed.data.length };
}
