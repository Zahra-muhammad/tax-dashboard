import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { think, type Thought } from "@/lib/assistant/brain";
import { chat, type Earlier } from "@/lib/assistant/chat";
import { EARLIER, listChats, type ChatSummary } from "@/lib/assistant/chats";
import { claudeClient, claudeConfig, whyNot } from "@/lib/assistant/claude";
import { actionSchema, draftSchema, OUTCOMES, replySchema, type ChatTurn } from "@/lib/assistant/types";
import type { CurrentUser } from "@/lib/auth/session";
import { logError } from "@/lib/log-error";
import { dubaiToday } from "@/lib/tax-rules/dates";
import { assistantData, assistantEnabled, assistantModel } from "./assistant";
import { rowsOf } from "./must";

export const ASSISTANT_OFF = "The assistant is switched off. The Admin can switch it on in Settings → General.";
export const BROKEN = "Something went wrong. Please try again, and tell the Admin if it keeps happening.";
/** A card or a half-finished question is only good for an hour: the work may have changed since. */
export const FRESH_MS = 60 * 60 * 1000;

const undoSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("assign"), personId: z.uuid(), before: z.array(z.object({ id: z.uuid(), assignee_id: z.string().nullable(), due_on: z.string().nullable(), priority: z.string() })) }),
  z.object({ type: z.literal("remind"), ids: z.array(z.uuid()) }),
  z.object({ type: z.literal("create_task"), taskId: z.uuid() }),
]);
export type Undo = z.infer<typeof undoSchema>;
const resultSchema = z.object({ text: z.string(), href: z.string().nullable(), undo: undoSchema.nullable() });
export type Done = z.infer<typeof resultSchema>;

export const turnRow = z.object({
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
export const TURN = "id, question, reply, draft, action, outcome, result, created_at";

export const toTurn = (r: TurnRow): ChatTurn => ({
  id: r.id,
  chat: r.reply.chat ?? EARLIER,
  question: r.question,
  reply: r.reply,
  outcome: r.outcome,
  after: r.result ? { text: r.result.text, href: r.result.href, canUndo: r.outcome === "done" && r.result.undo !== null } : null,
  at: r.created_at,
});

/** Only the rows of this chat. A chat's id is inside its answers; the oldest rows have none. */
export function inChat<Q extends { is(column: string, value: null): Q; eq(column: string, value: string): Q }>(query: Q, chat: string): Q {
  return chat === EARLIER ? query.is("reply->>chat", null) : query.eq("reply->>chat", chat);
}

/** The last messages of one chat, oldest first. */
export async function myTurns(supabase: SupabaseClient, userId: string, chat: string, limit: number): Promise<TurnRow[]> {
  // the Admin may read everyone's (for the log), so a chat always asks for one's own
  const query = supabase.from("assistant_turns").select(TURN).eq("user_id", userId).is("cleared_at", null).is("archived_at", null).order("created_at", { ascending: false }).limit(limit);
  return z.array(turnRow).parse(rowsOf(await inChat(query, chat))).reverse();
}

const summaryRow = z.object({ chat: z.string().nullable(), question: z.string(), created_at: z.string() });
/** Enough for months of chats; older ones drop off the list (the Admin's log keeps them). */
const LISTED = 500;

export async function myChats(supabase: SupabaseClient, userId: string): Promise<ChatSummary[]> {
  const res = await supabase.from("assistant_turns").select("question, created_at, chat:reply->>chat").eq("user_id", userId).is("cleared_at", null).is("archived_at", null).order("created_at", { ascending: false }).limit(LISTED);
  return listChats(z.array(summaryRow).parse(rowsOf(res)));
}

/** How much of the chat Claude sees: enough for "and the other one?". */
const REMEMBERED = 8;
/** After a failure, leave Claude alone for a minute, so nobody waits for a service that is down. */
const PAUSE_MS = 60_000;
let paused: { until: number; why: string } | null = null;

/**
 * Claude when FinApt set a key for it. If it can't answer, the simple assistant (our own
 * commands) does, and the chat says so: nobody should wonder why it suddenly answers differently.
 */
async function answer(supabase: SupabaseClient, user: CurrentUser, text: string, path: string, turns: TurnRow[], onStep: (step: string) => void, signal: AbortSignal): Promise<Thought> {
  const data = assistantData(supabase, user, path);
  const last = turns.at(-1);
  const open = last && (last.outcome === "asked" || last.outcome === "proposed") && Date.now() - Date.parse(last.created_at) < FRESH_MS ? last : undefined;
  const config = claudeConfig();
  if (!config) return think(text, open?.draft ?? null, data, assistantModel());

  let why = paused && Date.now() < paused.until ? paused.why : null;
  if (why === null) {
    try {
      const earlier: Earlier[] = turns.map((t) => ({ question: t.question, reply: t.reply, outcome: t.outcome, result: t.result?.text ?? null, day: dubaiToday(new Date(t.created_at)) }));
      return await chat({ text, earlier, data, config, client: claudeClient(config), onStep, signal });
    } catch (error) {
      why = whyNot(error);
      paused = { until: Date.now() + PAUSE_MS, why };
      logError(new Error(`Claude gave no answer: ${why}`), { where: "assistant" }); // never the question
      if (why === "something unexpected went wrong") logError(error, { where: "assistant: conversation" });
    }
  }
  onStep("One moment…");
  const simple = await think(text, open?.draft ?? null, data, assistantModel());
  const note = `Claude couldn’t answer just now${user.role === "admin" ? ` (${why})` : ""}, so this is the simple assistant.`;
  return { ...simple, reply: { ...simple.reply, note } };
}

/** Reads, answers or asks back. It never changes anything in the app: a change is only offered on a card. */
export async function askAssistant(supabase: SupabaseClient, user: CurrentUser, q: { text: string; path: string; chat: string | null }, onStep: (step: string) => void, signal: AbortSignal): Promise<{ turn: ChatTurn } | { error: string }> {
  try {
    if (!(await assistantEnabled(supabase))) return { error: ASSISTANT_OFF };
    const chatId = q.chat ?? crypto.randomUUID();
    const turns = q.chat ? await myTurns(supabase, user.id, q.chat, REMEMBERED) : [];
    const thought = await answer(supabase, user, q.text, q.path, turns, onStep, signal);

    // a card that wasn't confirmed is off the table as soon as something else is asked in its chat
    if (turns.some((t) => t.outcome === "proposed")) {
      const old = await inChat(supabase.from("assistant_turns").update({ outcome: "cancelled", decided_at: new Date().toISOString() }).eq("user_id", user.id).eq("outcome", "proposed"), chatId);
      if (old.error) throw old.error;
    }
    const saved = await supabase
      .from("assistant_turns")
      .insert({ user_id: user.id, question: q.text, page: q.path, engine: thought.engine, understood: thought.understood, reply: chatId === EARLIER ? thought.reply : { ...thought.reply, chat: chatId }, draft: thought.draft, action: thought.action, outcome: thought.outcome })
      .select(TURN)
      .single();
    if (saved.error) throw saved.error;
    return { turn: toTurn(turnRow.parse(saved.data)) };
  } catch (error) {
    logError(error, { where: "assistant: ask" });
    return { error: BROKEN };
  }
}
