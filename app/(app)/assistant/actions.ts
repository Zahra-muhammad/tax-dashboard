"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { sendReminderAction } from "@/app/(app)/tasks/actions";
import { assignTasksAction } from "@/app/(app)/team/actions";
import { think } from "@/lib/assistant/brain";
import { actionSchema, draftSchema, OUTCOMES, replySchema, type AssistantAction, type ChatTurn } from "@/lib/assistant/types";
import { getCurrentUser, type CurrentUser } from "@/lib/auth/session";
import { assistantData, assistantEnabled, assistantModel, usesOutsideAi, warmUpAssistant } from "@/lib/data/assistant";
import { rowsOf } from "@/lib/data/must";
import { friendlyError, logError } from "@/lib/log-error";
import { emailNotificationsSoon } from "@/lib/notifications/deliver";
import { createClient } from "@/lib/supabase/server";
import { viaAssistant } from "@/lib/supabase/via";
import { createTaskFrom } from "@/lib/tasks/create";

const OFF = "The assistant is switched off. The Admin can switch it on in Settings → General.";
const BROKEN = "Something went wrong. Please try again, and tell the Admin if it keeps happening.";
/** A card or a half-finished question is only good for an hour: the work may have changed since. */
const FRESH_MS = 60 * 60 * 1000;
const CHAT_LENGTH = 30;

const undoSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("assign"), personId: z.uuid(), before: z.array(z.object({ id: z.uuid(), assignee_id: z.string().nullable(), due_on: z.string().nullable(), priority: z.string() })) }),
  z.object({ type: z.literal("remind"), ids: z.array(z.uuid()) }),
  z.object({ type: z.literal("create_task"), taskId: z.uuid() }),
]);
type Undo = z.infer<typeof undoSchema>;
const resultSchema = z.object({ text: z.string(), href: z.string().nullable(), undo: undoSchema.nullable() });
type Done = z.infer<typeof resultSchema>;

const turnRow = z.object({
  id: z.uuid(),
  question: z.string(),
  reply: replySchema,
  draft: draftSchema.nullable().catch(null),
  action: actionSchema.nullable().catch(null),
  outcome: z.enum(OUTCOMES),
  result: resultSchema.nullable().catch(null),
  created_at: z.string(),
});
type TurnRow = z.infer<typeof turnRow>;
const TURN = "id, question, reply, draft, action, outcome, result, created_at";

const toTurn = (r: TurnRow): ChatTurn => ({
  id: r.id,
  question: r.question,
  reply: r.reply,
  outcome: r.outcome,
  after: r.result ? { text: r.result.text, href: r.result.href, canUndo: r.outcome === "done" && r.result.undo !== null } : null,
  at: r.created_at,
});

async function start(): Promise<{ user: CurrentUser; supabase: SupabaseClient; on: boolean }> {
  const user = await getCurrentUser();
  const supabase = await createClient();
  return { user, supabase, on: await assistantEnabled(supabase) };
}

async function myTurns(supabase: SupabaseClient, userId: string, limit: number): Promise<TurnRow[]> {
  // the Admin may read everyone's (for the log), so a chat always asks for one's own
  const res = await supabase.from("assistant_turns").select(TURN).eq("user_id", userId).is("cleared_at", null).is("archived_at", null).order("created_at", { ascending: false }).limit(limit);
  return z.array(turnRow).parse(rowsOf(res)).reverse();
}

export async function loadChatAction(): Promise<{ turns: ChatTurn[]; outsideAi: boolean } | { error: string }> {
  const { user, supabase, on } = await start();
  if (!on) return { error: OFF };
  after(warmUpAssistant);
  try {
    return { turns: (await myTurns(supabase, user.id, CHAT_LENGTH)).map(toTurn), outsideAi: usesOutsideAi() };
  } catch (error) {
    logError(error, { where: "assistant: load chat" });
    return { error: "Your chat couldn't be loaded. Please try again." };
  }
}

const askSchema = z.object({
  text: z.string().trim().min(1, "Type a question first.").max(1000, "Please keep it under 1,000 characters."),
  path: z.string().max(500).refine((p) => p.startsWith("/") && !p.startsWith("//")).catch("/dashboard"),
});

/** Reads, answers or asks back. It never changes anything in the app: a change is only offered on a card. */
export async function askAssistantAction(input: z.input<typeof askSchema>): Promise<{ turn: ChatTurn } | { error: string }> {
  const p = askSchema.safeParse(input);
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Type a question first." };
  const { user, supabase, on } = await start();
  if (!on) return { error: OFF };
  try {
    const last = (await myTurns(supabase, user.id, 1))[0];
    const open = last && (last.outcome === "asked" || last.outcome === "proposed") && Date.now() - Date.parse(last.created_at) < FRESH_MS ? last : undefined;
    const thought = await think(p.data.text, open?.draft ?? null, assistantData(supabase, user, p.data.path), assistantModel());

    // a card that wasn't confirmed is off the table as soon as something else is asked
    const old = await supabase.from("assistant_turns").update({ outcome: "cancelled", decided_at: new Date().toISOString() }).eq("user_id", user.id).eq("outcome", "proposed");
    if (old.error) throw old.error;
    const saved = await supabase
      .from("assistant_turns")
      .insert({ user_id: user.id, question: p.data.text, page: p.data.path, engine: thought.engine, understood: thought.understood, reply: thought.reply, draft: thought.draft, action: thought.action, outcome: thought.outcome })
      .select(TURN)
      .single();
    if (saved.error) throw saved.error;
    return { turn: toTurn(turnRow.parse(saved.data)) };
  } catch (error) {
    logError(error, { where: "assistant: ask" });
    return { error: BROKEN };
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

/** "Clear chat": gone from the panel. The Admin's log keeps it. */
export async function clearChatAction(): Promise<{ ok: true } | { error: string }> {
  const { user, supabase } = await start();
  const now = new Date().toISOString();
  const cancel = await supabase.from("assistant_turns").update({ outcome: "cancelled", decided_at: now }).eq("user_id", user.id).eq("outcome", "proposed");
  const clear = await supabase.from("assistant_turns").update({ cleared_at: now }).eq("user_id", user.id).is("cleared_at", null);
  const error = cancel.error ?? clear.error;
  return error ? { error: friendlyError(error) } : { ok: true };
}
