"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/session";
import { listHtml } from "@/lib/email/render";
import { queueClientEmail } from "@/lib/email/queue";
import { fmtDate } from "@/lib/format";
import { friendlyError } from "@/lib/log-error";
import { emailNotificationsSoon } from "@/lib/notifications/deliver";
import { createClient } from "@/lib/supabase/server";
import { createTaskFrom } from "@/lib/tasks/create";
import { deadlineForService } from "@/lib/tasks/deadline";
import { dubaiToday, isIsoDate } from "@/lib/tax-rules/dates";

export interface TaskActionState {
  ok?: boolean;
  error?: string;
  message?: string;
  fieldErrors?: Record<string, string[] | undefined>;
}

const optDate = z.preprocess((v) => (v === "" || v == null ? undefined : v), z.string().refine(isIsoDate, "Use a real date.").optional());
const optUuid = z.preprocess((v) => (v === "" || v == null ? undefined : v), z.uuid().optional());

// ------------------------------------------------------------- deadline preview
export async function previewDeadlineAction(input: { serviceId: string; periodEnd?: string; eventDate?: string }) {
  await getCurrentUser();
  if (!z.uuid().safeParse(input.serviceId).success) return null;
  const supabase = await createClient();
  const d = await deadlineForService(supabase, input.serviceId, input);
  if (!d) return null;
  return {
    eventLabel: d.info.eventLabel,
    description: d.info.description,
    periodBased: d.info.ruleType === "months_after_year_end" || d.info.ruleType === "days_after_period_end",
    result: d.result,
    penalty: d.penalty.kind === "amount" || d.penalty.kind === "right_lost" ? d.penalty.text : null,
  };
}

// ------------------------------------------------------------------ create
const createSchema = z.object({
  client_id: z.uuid("Choose a client."),
  service_id: z.uuid("Choose a service."),
  period_end: optDate,
  event_date: optDate,
  manual_deadline: optDate,
  assignee_id: optUuid,
  reviewer_id: optUuid,
  notes: z.preprocess((v) => (v === "" ? undefined : v), z.string().max(4000).optional()),
  fta_reference: z.preprocess((v) => (v === "" ? undefined : v), z.string().max(80).optional()),
});

export async function createTaskAction(_prev: TaskActionState, formData: FormData): Promise<TaskActionState> {
  const user = await getCurrentUser();
  const parsed = createSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors, error: "Please check the highlighted fields." };
  const f = parsed.data;
  const created = await createTaskFrom(await createClient(), user, {
    clientId: f.client_id,
    serviceId: f.service_id,
    periodEnd: f.period_end,
    eventDate: f.event_date,
    manualDeadline: f.manual_deadline,
    assigneeId: f.assignee_id,
    reviewerId: f.reviewer_id,
    notes: f.notes,
    ftaReference: f.fta_reference,
  });
  if ("error" in created) return { error: created.error };
  emailNotificationsSoon();
  revalidatePath("/my-work");
  redirect(`/tasks/${created.id}?created=1`);
}

// --------------------------------------------------------------- stage moves
export async function moveStageAction(taskId: string, stage: string, reason?: string): Promise<TaskActionState> {
  await getCurrentUser();
  if (!z.uuid().safeParse(taskId).success) return { error: "Task not found." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("move_task_stage", { p_task_id: taskId, p_stage: stage, p_reason: reason ?? null });
  if (error) return { error: friendlyError(error) };
  emailNotificationsSoon();

  // finishing a filing or an approval: tell the client
  const { data: t } = await supabase
    .from("tasks")
    .select("client_id, status, period_label, fta_reference, service:services!tasks_service_id_fkey(short_name, tracker:tracker_types(code))")
    .eq("id", taskId)
    .single();
  const tracker = (t?.service as unknown as { short_name: string; tracker: { code: string } } | null) ?? null;
  if (t && t.status === "done" && tracker && ["return", "registration", "deregistration", "compliance"].includes(tracker.tracker.code)) {
    await queueClientEmail(supabase, {
      templateKey: "filed_approved",
      clientId: String(t.client_id),
      taskId,
      vars: { service_name: tracker.short_name, period_label: t.period_label ?? "", fta_reference: t.fta_reference ?? "to follow" },
      dedupeKey: `filed_approved:${taskId}`,
    });
  }
  revalidatePath(`/tasks/${taskId}`);
  revalidatePath("/my-work");
  return { ok: true };
}

export async function signOffAction(taskId: string): Promise<TaskActionState> {
  await getCurrentUser();
  const supabase = await createClient();
  const { error } = await supabase.rpc("sign_off_task", { p_task_id: z.uuid().parse(taskId) });
  if (error) return { error: friendlyError(error) };
  revalidatePath(`/tasks/${taskId}`);
  return { ok: true, message: "Signed off." };
}

// ------------------------------------------------------------------ details
const detailsSchema = z.object({
  id: z.uuid(),
  fta_reference: z.preprocess((v) => (v === "" ? null : v), z.string().max(80).nullable()),
  fta_query_reply_by: z.preprocess((v) => (v === "" ? null : v), z.string().refine(isIsoDate, "Use a real date.").nullable()),
  manual_deadline: optDate,
  reviewer_id: optUuid,
  notes: z.preprocess((v) => (v === "" ? null : v), z.string().max(4000).nullable()),
});

export async function updateTaskDetailsAction(_prev: TaskActionState, formData: FormData): Promise<TaskActionState> {
  const user = await getCurrentUser();
  const parsed = detailsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors, error: "Please check the highlighted fields." };
  const f = parsed.data;
  const changes: Record<string, string | null> = {
    fta_reference: f.fta_reference,
    fta_query_reply_by: f.fta_query_reply_by,
    notes: f.notes,
    last_update_at: new Date().toISOString(),
  };
  if (f.manual_deadline) {
    changes.legal_deadline = f.manual_deadline;
    changes.legal_deadline_source = "manual";
    changes.legal_deadline_rule_key = null;
  }
  if (user.role !== "staff") {
    // the assignee changes only through Assign / Reassign (app/(app)/team/actions.ts)
    if (f.reviewer_id) changes.reviewer_id = f.reviewer_id;
  }
  const supabase = await createClient();
  const { error } = await supabase.from("tasks").update(changes).eq("id", f.id);
  if (error) return { error: friendlyError(error) };
  revalidatePath(`/tasks/${f.id}`);
  return { ok: true, message: "Saved." };
}

// --------------------------------------------------------- checklist, comments
export async function toggleChecklistAction(itemId: string, received: boolean, taskId: string): Promise<TaskActionState> {
  await getCurrentUser();
  const supabase = await createClient();
  const { error } = await supabase
    .from("task_checklist")
    .update({ received, received_at: received ? new Date().toISOString() : null })
    .eq("id", z.uuid().parse(itemId));
  if (error) return { error: friendlyError(error) };
  if (received) emailNotificationsSoon();

  // everything required now received? thank the client once
  if (received) {
    const { count } = await supabase.from("task_checklist").select("id", { count: "exact", head: true }).eq("task_id", taskId).eq("required", true).eq("received", false).is("archived_at", null);
    if ((count ?? 0) === 0) {
      const { data: t } = await supabase.from("tasks").select("client_id, period_label, service:services!tasks_service_id_fkey(short_name)").eq("id", taskId).single();
      if (t) {
        await queueClientEmail(supabase, {
          templateKey: "documents_received",
          clientId: String(t.client_id),
          taskId,
          vars: { service_name: (t.service as unknown as { short_name: string }).short_name, period_label: t.period_label ?? "" },
          dedupeKey: `documents_received:${taskId}`,
        });
      }
    }
  }
  revalidatePath(`/tasks/${taskId}`);
  return { ok: true };
}

export async function addChecklistItemAction(_prev: TaskActionState, formData: FormData): Promise<TaskActionState> {
  await getCurrentUser();
  const parsed = z
    .object({ task_id: z.uuid(), label: z.string().trim().min(2, "Write what is needed.").max(300), kind: z.enum(["document", "information"]) })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const supabase = await createClient();
  const { error } = await supabase.from("task_checklist").insert({ ...parsed.data, required: true, sort_order: 999 });
  if (error) return { error: friendlyError(error) };
  revalidatePath(`/tasks/${parsed.data.task_id}`);
  return { ok: true };
}

export async function addCommentAction(_prev: TaskActionState, formData: FormData): Promise<TaskActionState> {
  const user = await getCurrentUser();
  const parsed = z.object({ task_id: z.uuid(), body: z.string().trim().min(1, "Write a comment.").max(4000) }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const supabase = await createClient();
  const { error } = await supabase.from("task_comments").insert({ ...parsed.data, user_id: user.id });
  if (error) return { error: friendlyError(error) };
  revalidatePath(`/tasks/${parsed.data.task_id}`);
  return { ok: true };
}

// ------------------------------------------------- remind a colleague (never a client)
const reminderSchema = z.object({
  taskIds: z.array(z.uuid()).min(1).max(10, "Remind about at most 10 tasks at a time."),
  personId: z.uuid("Choose who to remind."),
  note: z.string().trim().max(500, "Keep the message under 500 characters.").nullable(),
});

/**
 * Puts a reminder about a task in a colleague's notifications (and by email when they chose that),
 * and a comment on the task. Any staff member may do it; nothing goes to the client.
 */
export async function sendReminderAction(input: z.input<typeof reminderSchema>): Promise<TaskActionState & { ids?: string[] }> {
  await getCurrentUser();
  const p = reminderSchema.safeParse(input);
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Check the form." };
  const supabase = await createClient();
  const ids: string[] = [];
  const problems: string[] = [];
  let sent = 0;
  for (const taskId of p.data.taskIds) {
    const { data, error } = await supabase.rpc("send_internal_reminder", { p_task_id: taskId, p_person: p.data.personId, p_note: p.data.note });
    if (error) problems.push(friendlyError(error));
    else {
      sent += 1;
      if (data) ids.push(String(data)); // none when that person switched these off: the comment is still there
      revalidatePath(`/tasks/${taskId}`);
    }
  }
  if (sent === 0) return { error: problems[0] ?? "The reminder couldn't be sent." };
  emailNotificationsSoon();
  const off = ids.length === 0 ? " They have switched this kind of notification off, so it is only in the task’s comments." : "";
  return { ok: true, ids, message: `${sent === 1 ? "Reminder sent." : `${sent} reminders sent.`}${off}${problems.length ? ` Not sent: ${[...new Set(problems)].join(" ")}` : ""}` };
}

// ------------------------------------------------------- skip / stop repeat
export async function skipTaskAction(_prev: TaskActionState, formData: FormData): Promise<TaskActionState> {
  await getCurrentUser();
  const id = z.uuid().parse(formData.get("task_id"));
  const supabase = await createClient();
  const { error } = await supabase.rpc("skip_task", { p_task_id: id, p_reason: String(formData.get("reason") ?? "") });
  if (error) return { error: friendlyError(error) };
  revalidatePath(`/tasks/${id}`);
  return { ok: true, message: "Period skipped." };
}

export async function stopRecurrenceAction(_prev: TaskActionState, formData: FormData): Promise<TaskActionState> {
  await getCurrentUser();
  const id = z.uuid().parse(formData.get("recurrence_id"));
  const supabase = await createClient();
  const { error } = await supabase.rpc("stop_recurrence", { p_recurrence_id: id, p_reason: String(formData.get("reason") ?? "") });
  if (error) return { error: friendlyError(error) };
  revalidatePath("/my-work");
  return { ok: true, message: "Repeat stopped. No new periods will be created." };
}

// ------------------------------------------------------------- client emails
async function taskForEmail(taskId: string) {
  const supabase = await createClient();
  const { data: t } = await supabase
    .from("tasks")
    .select("id, client_id, period_label, legal_deadline, service:services!tasks_service_id_fkey(short_name)")
    .eq("id", z.uuid().parse(taskId))
    .single();
  return { supabase, t };
}

/** "Request missing documents": emails the client the list of what is still missing. */
export async function requestMissingDocumentsAction(taskId: string): Promise<TaskActionState> {
  await getCurrentUser();
  const { supabase, t } = await taskForEmail(taskId);
  if (!t) return { error: "Task not found." };
  const { data: missing } = await supabase.from("task_checklist").select("label").eq("task_id", taskId).eq("received", false).is("archived_at", null).order("sort_order");
  if (!missing?.length) return { error: "Nothing is missing on the checklist." };
  const result = await queueClientEmail(supabase, {
    templateKey: "document_checklist",
    clientId: String(t.client_id),
    taskId,
    vars: {
      service_name: (t.service as unknown as { short_name: string }).short_name,
      period_label: t.period_label ?? "",
      deadline: t.legal_deadline ? fmtDate(String(t.legal_deadline)) : "",
      checklist_html: listHtml(missing.map((m) => String(m.label))),
    },
    dedupeKey: `request_docs:${taskId}:${dubaiToday()}`,
  });
  if (!result.queued) return { error: result.reason };
  await supabase.from("communications").insert({ client_id: t.client_id, task_id: taskId, channel: "email", direction: "outgoing", summary: `Requested ${missing.length} missing documents/items.` });
  await supabase.from("tasks").update({ status: "waiting_on_client", last_update_at: new Date().toISOString() }).eq("id", taskId).eq("status", "open");
  revalidatePath(`/tasks/${taskId}`);
  return { ok: true, message: "Request added to the outbox." };
}

/** "Send draft for client approval". Also starts the second half of a 50/50 fee. */
export async function sendDraftForApprovalAction(taskId: string): Promise<TaskActionState> {
  await getCurrentUser();
  const { supabase, t } = await taskForEmail(taskId);
  if (!t) return { error: "Task not found." };
  const result = await queueClientEmail(supabase, {
    templateKey: "draft_for_approval",
    clientId: String(t.client_id),
    taskId,
    vars: { service_name: (t.service as unknown as { short_name: string }).short_name, period_label: t.period_label ?? "" },
    dedupeKey: `draft:${taskId}:${dubaiToday()}`,
  });
  if (!result.queued) return { error: result.reason };
  // draft_sent_at is what makes a 50/50 proposal's second invoice ready to raise: never lose it quietly
  const { error } = await supabase.from("tasks").update({ draft_sent_at: new Date().toISOString(), last_update_at: new Date().toISOString() }).eq("id", taskId);
  if (error) return { error: friendlyError(error) };
  await supabase.from("communications").insert({ client_id: t.client_id, task_id: taskId, channel: "email", direction: "outgoing", summary: "Sent the draft for the client's approval." });
  revalidatePath(`/tasks/${taskId}`);
  return { ok: true, message: "Draft email added to the outbox." };
}
