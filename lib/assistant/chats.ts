/**
 * Each person can have several chats. A chat has no table of its own: every answer carries its
 * chat's id (reply.chat), and the list is made from a person's own questions. Pure.
 */
import { z } from "zod";

/** Questions from before there were separate chats: together they are one chat. */
export const EARLIER = "earlier";
export const chatIdSchema = z.union([z.uuid(), z.literal(EARLIER)]);

export interface ChatSummary {
  id: string;
  title: string;
  /** when something was last asked in it */
  at: string;
}

const TITLE = 60;

/** A chat is called after its first question. */
export function chatTitle(question: string): string {
  const line = question.replace(/\s+/g, " ").trim();
  const short = line.length > TITLE ? `${line.slice(0, TITLE).replace(/\s\S*$/, "")}…` : line;
  return short.charAt(0).toUpperCase() + short.slice(1);
}

/** The chats of one person, the latest first. `rows` in any order. */
export function listChats(rows: readonly { chat: string | null; question: string; created_at: string }[]): ChatSummary[] {
  const chats = new Map<string, { first: string; title: string; at: string }>();
  for (const r of rows) {
    const id = r.chat ?? EARLIER;
    const c = chats.get(id);
    if (!c) chats.set(id, { first: r.created_at, title: r.question, at: r.created_at });
    else {
      if (r.created_at < c.first) Object.assign(c, { first: r.created_at, title: r.question });
      if (r.created_at > c.at) c.at = r.created_at;
    }
  }
  return [...chats].map(([id, c]) => ({ id, title: id === EARLIER ? "Earlier messages" : chatTitle(c.title), at: c.at })).sort((a, b) => b.at.localeCompare(a.at));
}

/** "sadaf malik" → "Sadaf", for the greeting. */
export function firstName(fullName: string): string {
  const first = fullName.trim().split(/\s+/)[0] ?? "";
  return first.charAt(0).toUpperCase() + first.slice(1);
}
