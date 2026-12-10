"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { sendReminderAction } from "@/app/(app)/tasks/actions";
import { assignTasksAction } from "@/app/(app)/team/actions";
import { chatIdSchema, type ChatSummary } from "@/lib/assistant/chats";
import type { AssistantAction, ChatTurn } from "@/lib/assistant/types";
import { getCurrentUser, type CurrentUser } from "@/lib/auth/session";
import { assistantEnabled, warmUpAssistant } from "@/lib/data/assistant";
import { ASSISTANT_OFF as OFF, BROKEN, FRESH_MS, inChat, myChats, myTurns, toTurn, TURN, turnRow, type Done, type Undo } from "@/lib/data/assistant-chat";
import { friendlyError, logError } from "@/lib/log-error";
import { emailNotificationsSoon } from "@/lib/notifications/deliver";
import { createClient } from "@/lib/supabase/server";
import { viaAssistant } from "@/lib/supabase/via";
import { createTaskFrom } from "@/lib/tasks/create";

/** how much of a chat is shown when it is opened again */
const CHAT_LENGTH = 40;

async function start(): Promise<{ user: CurrentUser; supabase: SupabaseClient; on: boolean }> {
  const user = await getCurrentUser();
  const supabase = await createClient();
  return { user, supabase, on: await assistantEnabled(supabase) };
}

/** The person's own chats, the latest first. Asked for when the assistant is opened. */
export async function myChatsAction(): Promise<{ chats: ChatSummary[] } | { error: string }> {
  const { user, supabase, on } = await start();
  if (!on) return { error: OFF };
  after(warmUpAssistant);
  try {
    return { chats: await myChats(supabase, user.id) };
  } catch (error) {
    logError(error, { where: "assistant: list chats" });
    return { error: "Your chats couldn't be loaded. Please try again." };
  }
}

export async function openChatAction(chat: string): Promise<{ turns: ChatTurn[] } | { error: string }> {
  const id = chatIdSchema.safeParse(chat);
  if (!id.success) return { error: "That chat doesn't exist." };
  const { user, supabase, on } = await start();
  if (!on) return { error: OFF };
  try {
    return { turns: (await myTurns(supabase, user.id, id.data, CHAT_LENGTH)).map(toTurn) };
  } catch (error) {
    logError(error, { where: "assistant: open chat" });
    return { error: "This chat couldn't be loaded. Please try again." };
  }
}

/** The change on the card, through the same server actions (and database rules) as the screens. */
async function carryOut(a: AssistantAction, user: CurrentUser, supabase: SupabaseClient): Promise<Done | { error: string }> {
  if (a.type === "assign") {
    const was = await supabase.from("tasks").select("id, assignee_id, due_on, priority").in("id", a.taskIds);
    if (was.error) throw was.error;
    const r = await assignTasksAction({ taskIds: a.taskIds, assigneeId: a.personId, dueOn: a.dueOn ?? undefined, priority: a.priority ?? undefined, note: a.note ?? undefined });
    if (r.error) return { error: r.error };
    const undo: Undo = { type: "assign", personId: a.personId, before: was.data.map((t) => ({ id: String(t.id), assignee_id: t.assignee_id === null ? null : String(t.assignee_id), due_on: t.due_on === null ? null : String(t.due_on), priority: String(t.priority) })) };
    return { text: r.message ?? "Done.", href: a.taskIds.length === 1 ? `/tasks/${a.taskIds[0]}` : `/tasks?filter=open&assignee=${a.personId}`, undo };
  }
  if (a.type === "remind") {
    const r = await sendReminderAction({ taskIds: a.taskIds, personId: a.personId, note: a.note });
    if (r.error) return { error: r.error };
    return { text: r.message ?? "Reminder sent.", href: `/tasks/${a.taskIds[0]}`, undo: r.ids?.length ? { type: "remind", ids: r.ids } : null };
  }
  const r = await createTaskFrom(supabase, user, { clientId: a.clientId, serviceId: a.serviceId, periodEnd: a.periodEnd ?? undefined, eventDate: a.eventDate ?? undefined, assigneeId: a.personId });
  if ("error" in r) return r;
  emailNotificationsSoon();
  for (const path of ["/my-work", "/tasks", "/dashboard"]) revalidatePath(path);
  return { text: "Task created. The checklist was copied from the service.", href: `/tasks/${r.id}`, undo: { type: "create_task", taskId: r.id } };
}

const idSchema = z.uuid();

/** The Confirm button: the only way the assistant changes anything. Each card works once. */
export async function confirmAssistantAction(turnId: string): Promise<{ turn: ChatTurn } | { error: string }> {
  const id = idSchema.safeParse(turnId);
  if (!id.success) return { error: "That card doesn't exist." };
  const { user, supabase, on } = await start();
  if (!on) return { error: OFF };
  const mine = () => supabase.from("assistant_turns");
  try {
    // taking the card first means two quick clicks can't do it twice
    const taken = await mine()
      .update({ outcome: "confirmed", decided_at: new Date().toISOString() })
      .eq("id", id.data)
      .eq("user_id", user.id)
      .eq("outcome", "proposed")
      .gt("created_at", new Date(Date.now() - FRESH_MS).toISOString())
      .select(TURN)
      .maybeSingle();
    if (taken.error) throw taken.error;
    const action = taken.data ? turnRow.parse(taken.data).action : null;
    if (!action) return { error: "This card is no longer active. Nothing was changed. Please ask again." };

    const done = await viaAssistant(async () => carryOut(action, user, await createClient())).catch((error: unknown) => {
      logError(error, { where: `assistant: ${action.type}` });
      return { error: friendlyError(error) };
    });
    const failed = "error" in done;
    const saved = await mine()
      .update({ outcome: failed ? "failed" : "done", result: failed ? { text: `Not done. ${done.error}`, href: null, undo: null } : done })
      .eq("id", id.data)
      .select(TURN)
      .single();
    if (saved.error) throw saved.error;
    return { turn: toTurn(turnRow.parse(saved.data)) };
  } catch (error) {
    logError(error, { where: "assistant: confirm" });
    return { error: "Something went wrong while saving. Please check the task before you try again." };
  }
}

export async function cancelAssistantAction(turnId: string): Promise<{ turn: ChatTurn } | { error: string }> {
  const id = idSchema.safeParse(turnId);
  if (!id.success) return { error: "That card doesn't exist." };
  const { user, supabase } = await start();
  const res = await supabase.from("assistant_turns").update({ outcome: "cancelled", decided_at: new Date().toISOString() }).eq("id", id.data).eq("user_id", user.id).eq("outcome", "proposed").select(TURN).maybeSingle();
  if (res.error) return { error: friendlyError(res.error) };
  return res.data ? { turn: toTurn(turnRow.parse(res.data)) } : { error: "This card is no longer active." };
}

async function takeBack(u: Undo, supabase: SupabaseClient): Promise<string> {
  if (u.type === "assign") {
    const { data, error } = await supabase.rpc("undo_assign_tasks", { p_before: u.before, p_assignee: u.personId });
    if (error) throw error;
    const n = Number(data ?? 0);
    const left = u.before.length - n;
    if (n === 0) return "Nothing could be undone: the work was changed since, or is finished.";
    return `Undone: ${n} ${n === 1 ? "task is" : "tasks are"} back as before.${left ? ` ${left} ${left === 1 ? "was" : "were"} changed since and left as ${left === 1 ? "it is" : "they are"}.` : ""}`;
  }
  if (u.type === "remind") {
    const { data, error } = await supabase.rpc("undo_internal_reminder", { p_ids: u.ids });
    if (error) throw error;
    return Number(data ?? 0) > 0 ? "Undone: the reminder was taken back. The comment on the task stays in its history." : "Too late to undo: the reminder was already read.";
  }
  const { error } = await supabase.rpc("skip_task", { p_task_id: u.taskId, p_reason: "Created by mistake in the assistant (undone)" });
  if (error) throw error;
  return "Undone: the new task is marked as skipped. Nothing is ever deleted.";
}

export async function undoAssistantAction(turnId: string): Promise<{ turn: ChatTurn } | { error: string }> {
  const id = idSchema.safeParse(turnId);
  if (!id.success) return { error: "That card doesn't exist." };
  const { user, supabase, on } = await start();
  if (!on) return { error: OFF };
  try {
    const taken = await supabase.from("assistant_turns").update({ outcome: "undone" }).eq("id", id.data).eq("user_id", user.id).eq("outcome", "done").select(TURN).maybeSingle();
    if (taken.error) throw taken.error;
    const row = taken.data ? turnRow.parse(taken.data) : null;
    const undo = row?.result?.undo;
    if (!row?.result || !undo) return { error: "This can't be undone here." };
    let text: string;
    try {
      text = await viaAssistant(async () => takeBack(undo, await createClient()));
    } catch (error) {
      await supabase.from("assistant_turns").update({ outcome: "done" }).eq("id", id.data); // nothing was undone
      return { error: friendlyError(error) };
    }
    emailNotificationsSoon();
    for (const path of ["/my-work", "/tasks", "/dashboard", "/team"]) revalidatePath(path);
    const saved = await supabase.from("assistant_turns").update({ result: { ...row.result, text, undo: null } satisfies Done }).eq("id", id.data).select(TURN).single();
    if (saved.error) throw saved.error;
    return { turn: toTurn(turnRow.parse(saved.data)) };
  } catch (error) {
    logError(error, { where: "assistant: undo" });
    return { error: BROKEN };
  }
}

/** "Remove" on a chat: gone from the person's list. The Admin's log keeps it. */
export async function removeChatAction(chat: string): Promise<{ ok: true } | { error: string }> {
  const id = chatIdSchema.safeParse(chat);
  if (!id.success) return { error: "That chat doesn't exist." };
  const { user, supabase } = await start();
  const now = new Date().toISOString();
  const cancel = await inChat(supabase.from("assistant_turns").update({ outcome: "cancelled", decided_at: now }).eq("user_id", user.id).eq("outcome", "proposed"), id.data);
  const clear = await inChat(supabase.from("assistant_turns").update({ cleared_at: now }).eq("user_id", user.id).is("cleared_at", null), id.data);
  const error = cancel.error ?? clear.error;
  return error ? { error: friendlyError(error) } : { ok: true };
}
