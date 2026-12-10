/**
 * The assistant's data shapes. Pure; shared by the server and the chat panel.
 * Everything read back from the database (the chat, a saved action) is checked against these.
 */
import { z } from "zod";
import { isIsoDate } from "../tax-rules/dates";
import { PRIORITIES } from "../team/assign";

const date = z.string().refine((s): boolean => isIsoDate(s));

/** The only changes the assistant can make, and only after Confirm. */
export const actionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("assign"),
    taskIds: z.array(z.uuid()).min(1).max(100),
    personId: z.uuid(),
    personName: z.string(),
    dueOn: date.nullable(), // null = leave each task's own date
    priority: z.enum(PRIORITIES).nullable(),
    note: z.string().max(500).nullable(),
  }),
  z.object({
    type: z.literal("remind"),
    taskIds: z.array(z.uuid()).min(1).max(10),
    personId: z.uuid(),
    personName: z.string(),
    note: z.string().max(500).nullable(),
  }),
  z.object({
    type: z.literal("create_task"),
    clientId: z.uuid(),
    serviceId: z.uuid(),
    periodEnd: date.nullable(),
    eventDate: date.nullable(),
    personId: z.uuid(),
    personName: z.string(),
  }),
]);
export type AssistantAction = z.infer<typeof actionSchema>;

const link = z.object({ label: z.string(), href: z.string() });
export const replySchema = z.object({
  text: z.string(),
  /** a numbered list (choose by number) or a plain one */
  list: z.array(z.object({ label: z.string(), detail: z.string().nullable(), href: z.string().nullable() })).optional(),
  numbered: z.boolean().optional(),
  /** quick answers: pressing one sends its text */
  options: z.array(z.object({ label: z.string(), send: z.string() })).optional(),
  links: z.array(link).optional(),
  /** where the answer comes from, so staff can check it */
  sources: z.array(z.object({ label: z.string(), href: z.string().nullable() })).optional(),
  /** tax rules the answer uses, word for word as in Settings */
  quotes: z.array(z.object({ label: z.string(), text: z.string(), href: z.string().nullable() })).optional(),
  card: z.object({ title: z.string(), lines: z.array(z.string()), warnings: z.array(z.string()) }).optional(),
  /** who wrote it; left out = our own commands */
  by: z.literal("claude").optional(),
  /** something to know about the answer, e.g. that Claude couldn't be reached */
  note: z.string().optional(),
  /** which of the person's chats it belongs to (chats.ts); left out = before there were several */
  chat: z.uuid().optional(),
});
export type AssistantReply = z.infer<typeof replySchema>;

/** A half-finished request: what is known so far and what was asked last. */
export const draftSchema = z.object({
  intent: z.enum(["assign", "remind", "create_task", "show_client", "find_task"]),
  asking: z.enum(["what", "who", "person", "tasks", "due", "client", "service", "date", "confirm"]).nullable(),
  what: z.string().nullable(),
  who: z.string().nullable(),
  personId: z.string().nullable(),
  personName: z.string().nullable(),
  /** the matching tasks, in the order they were numbered */
  taskIds: z.array(z.string()),
  picked: z.array(z.string()).nullable(),
  client: z.string().nullable(),
  clientId: z.string().nullable(),
  service: z.string().nullable(),
  serviceId: z.string().nullable(),
  date: z.string().nullable(),
  due: z.string().nullable(),
  /** a date was given, or the person said "no date" */
  dueKnown: z.boolean(),
  note: z.string().nullable(),
  priority: z.enum(PRIORITIES).nullable(),
  /** numbered people, clients or services to choose from */
  choices: z.array(z.object({ id: z.string(), label: z.string() })),
});
export type Draft = z.infer<typeof draftSchema>;

export function newDraft(intent: Draft["intent"], over: Partial<Draft> = {}): Draft {
  return {
    intent,
    asking: null,
    what: null,
    who: null,
    personId: null,
    personName: null,
    taskIds: [],
    picked: null,
    client: null,
    clientId: null,
    service: null,
    serviceId: null,
    date: null,
    due: null,
    dueKnown: false,
    note: null,
    priority: null,
    choices: [],
    ...over,
  };
}

export const OUTCOMES = ["answered", "asked", "proposed", "not_understood", "no_answer", "refused", "confirmed", "done", "failed", "cancelled", "undone"] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** One question and its answer, as the chat shows it. */
export interface ChatTurn {
  id: string;
  /** its chat (chats.ts) */
  chat: string;
  question: string;
  reply: AssistantReply;
  outcome: Outcome;
  /** what happened after Confirm */
  after: { text: string; href: string | null; canUndo: boolean } | null;
  at: string;
}

export const UNKNOWN_ANSWER = "I don't know – please ask the tax team.";
