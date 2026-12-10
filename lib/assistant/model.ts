/**
 * Layer 2, on our own computer: a small open-source model (Ollama). claude.ts is the other one,
 * through an API. It has two jobs only:
 *   1. put a free sentence into one of our own commands;
 *   2. answer "how do I…" from parts of our own guide.
 * It never changes anything, never sees a Confirm button, and nothing it says is trusted:
 * every name must be in what the person typed, and every number must be in the guide.
 *
 * Off, unreachable or slow = the command bot (Layer 1) carries on alone.
 */
import { z } from "zod";
import { logError } from "../log-error";
import type { IsoDate } from "../tax-rules/dates";
import type { AiModel } from "./brain";
import type { Doc } from "./knowledge";
import { sameWord, words } from "./match";
import { ME, takeExtras, type Command } from "./parse";

export interface ModelConfig {
  url: string;
  chat: string;
  embed: string;
}

export const DEFAULT_CHAT_MODEL = "qwen3.5:4b";
export const DEFAULT_EMBED_MODEL = "nomic-embed-text";
export const VECTOR_SIZE = 768;

/**
 * Where our model is, or null when none is set up. Ollama also sells models that run on ITS
 * servers ("…-cloud", ollama.com): those are refused, because our data stays on our server.
 */
export function modelConfig(env: Record<string, string | undefined> = process.env): ModelConfig | null {
  const raw = env.OLLAMA_URL?.trim();
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(url.protocol) || /(?:^|\.)ollama\.(?:com|ai)$/i.test(url.hostname)) return null;
  const chat = env.OLLAMA_MODEL?.trim() || DEFAULT_CHAT_MODEL;
  const embed = env.OLLAMA_EMBED_MODEL?.trim() || DEFAULT_EMBED_MODEL;
  if (/cloud/i.test(chat) || /cloud/i.test(embed)) return null;
  return { url: url.toString().replace(/\/+$/, ""), chat, embed };
}

/** After a failure, leave it alone for a minute, so nobody waits for a model that isn't there. */
const PAUSE_MS = 60_000;
let pausedUntil = 0;
let seenAt = 0;
export function forgetModelState(): void {
  pausedUntil = 0;
  seenAt = 0;
}

type Fetch = typeof fetch;

async function post(config: ModelConfig, path: string, body: unknown, ms: number, f: Fetch): Promise<unknown> {
  const res = await f(`${config.url}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms), cache: "no-store" });
  if (!res.ok) throw new Error(`The local model answered ${res.status}`);
  return res.json();
}

async function tryIt<T>(what: string, run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (error) {
    pausedUntil = Date.now() + PAUSE_MS;
    logError(error, { where: `local model: ${what}` }); // never the question itself
    return null;
  }
}

/** Is it there? A quick look (1.5 seconds), remembered for half a minute. */
async function ready(config: ModelConfig, f: Fetch): Promise<boolean> {
  const now = Date.now();
  if (now < pausedUntil) return false;
  if (now - seenAt < 30_000) return true;
  const ok = await tryIt("not reachable", async () => {
    const res = await f(`${config.url}/api/version`, { signal: AbortSignal.timeout(1500), cache: "no-store" });
    if (!res.ok) throw new Error(`The local model answered ${res.status}`);
    return true;
  });
  if (ok) seenAt = now;
  return ok === true;
}

const CONTEXT = 8192;
const KEEP = "30m";

/**
 * Loads the models into memory when someone opens the assistant, so the first question
 * doesn't wait for it (a first load can take longer than a question may). Asks nothing.
 */
export async function warmUp(config: ModelConfig, f: Fetch = fetch): Promise<void> {
  if (!(await ready(config, f))) return;
  try {
    await Promise.all([
      post(config, "/api/generate", { model: config.chat, keep_alive: KEEP, options: { num_ctx: CONTEXT } }, 180_000, f),
      post(config, "/api/embed", { model: config.embed, input: [], keep_alive: KEEP }, 180_000, f),
    ]);
  } catch (error) {
    logError(error, { where: "local model: warm up" });
  }
}

const embedReply = z.object({ embeddings: z.array(z.array(z.number()).length(VECTOR_SIZE)).min(1) });

/** The "meaning" of texts as vectors, or null when there is no model. */
export async function embed(config: ModelConfig, texts: readonly string[], kind: "search_query" | "search_document", f: Fetch = fetch, ms = 5000): Promise<number[][] | null> {
  if (!(await ready(config, f))) return null;
  return tryIt("embed", async () => embedReply.parse(await post(config, "/api/embed", { model: config.embed, keep_alive: KEEP, input: texts.map((t) => `${kind}: ${t}`) }, ms, f)).embeddings);
}

const chatReply = z.object({ message: z.object({ content: z.string() }) });

/** One question, one JSON answer in the shape we ask for. */
async function ask<T>(config: ModelConfig, what: string, system: string, user: string, schema: z.ZodType<T>, f: Fetch): Promise<T | null> {
  if (!(await ready(config, f))) return null;
  return tryIt(what, async () => {
    const body = { model: config.chat, stream: false, think: false, keep_alive: KEEP, format: z.toJSONSchema(schema), options: { temperature: 0, num_ctx: CONTEXT }, messages: [{ role: "system", content: system }, { role: "user", content: user }] };
    const reply = chatReply.parse(await post(config, "/api/chat", body, 25_000, f));
    return schema.parse(JSON.parse(reply.message.content));
  });
}

// ------------------------------------------------------------------ job 1: which command

export const commandSchema = z.object({
  intent: z.enum(["assign", "remind", "create_task", "overdue", "due_this_week", "show_client", "find_task", "workload", "my_tasks", "notifications", "how_to", "unclear"]),
  person: z.string().nullable(),
  client: z.string().nullable(),
  service: z.string().nullable(),
  work: z.string().nullable(),
});

export const COMMAND_PROMPT = `You sort one sentence from an office worker at a tax firm into one command. Answer in JSON only.
intent:
- assign: give existing work to a person ("work" = which work, "person" = who gets it)
- remind: remind a colleague about a task ("person", "work")
- create_task: make a new task ("service", "client", "person" if said)
- overdue / due_this_week: list that work ("person" if said)
- show_client: open a client ("client")
- find_task: find tasks ("work")
- workload: how much work people have ("person" if said)
- my_tasks, notifications: the speaker's own
- how_to: a question about how something works, or about tax
- unclear: anything else, or if you are not sure
Copy person, client, service and work word for word from the sentence. Use null for anything not said. Never add a name, a date or a number.`;

/** Keeps a value only if every word of it is in what the person typed. */
function said(value: string | null, text: string): string | null {
  const v = value?.trim();
  if (!v) return null;
  const typed = words(text);
  const each = words(v);
  return each.length > 0 && each.every((w) => typed.some((t) => t === w || sameWord(w, t) >= 2 || sameWord(t, w) >= 2)) ? v : null;
}

export function commandFrom(answer: z.infer<typeof commandSchema>, text: string, today: IsoDate): Command | null {
  // dates, priority and the note are always read by our own code, never by the model
  const { extras } = takeExtras(text, today);
  const none = { due: null, dueKnown: false, badDate: null, note: null, priority: null };
  const person = said(answer.person, text);
  const who = person && /^(?:me|myself|i)$/i.test(person) ? ME : person;
  const client = said(answer.client, text);
  const work = said(answer.work, text);
  switch (answer.intent) {
    case "assign":
      return { intent: "assign", what: [work, client && !work?.toLowerCase().includes(client.toLowerCase()) ? client : null].filter(Boolean).join(" ") || null, who, ...extras };
    case "remind":
      return { intent: "remind", what: work ?? client, who, ...extras };
    case "create_task":
      return { intent: "create_task", service: said(answer.service, text), client, who, ...none };
    case "overdue":
      return { intent: "overdue", who, week: /\bthis week\b/i.test(text), ...none };
    case "due_this_week":
      return { intent: "due_week", who, ...none };
    case "show_client":
      return { intent: "show_client", client, ...none };
    case "find_task":
      return { intent: "find_task", what: work ?? client, ...none };
    case "workload":
      return { intent: "workload", who, ...none };
    case "my_tasks":
      return { intent: "my_tasks", ...none };
    case "notifications":
      return { intent: "notifications", ...none };
    case "how_to":
      return { intent: "how_to", question: text, ...none };
    case "unclear":
      return null;
  }
}

// ------------------------------------------------------------------ job 2: an answer from the guide

export const answerSchema = z.object({ found: z.boolean(), answer: z.string() });

export const ANSWER_PROMPT = `You help staff use their office app. Use ONLY the guide text given. Write simple English, short sentences, numbered steps if there are steps. Keep the names of buttons and pages exactly as in the guide. If the guide text does not answer the question, set found to false. Never add tax rules, numbers, dates or deadlines. Answer in JSON only.`;

/** The parts of the guide an answer may be made from, as the model gets them. */
export const guideText = (docs: readonly Doc[]): string => docs.map((d) => `## ${d.title}: ${d.heading}\n${d.body}`).join("\n\n");

const figures = (s: string) => new Set([...s.matchAll(/\d+(?:[.,]\d+)*/g)].map((m) => m[0]).filter((n) => n.length > 1));
const quoted = (s: string) => [...s.matchAll(/[“"]([^”"]{2,60})[”"]/g)].map((m) => (m[1] ?? "").toLowerCase());

/** An answer is used only if it brings in no number and no button that the guide doesn't have. */
export function trusted(answer: string, docs: readonly Doc[]): boolean {
  const source = docs.map((d) => `${d.heading}\n${d.body}`).join("\n");
  const known = figures(source);
  return answer.trim().length > 0 && answer.length <= 1500 && [...figures(answer)].every((n) => known.has(n)) && quoted(answer).every((q) => source.toLowerCase().includes(q));
}

export function localModel(config: ModelConfig, f: Fetch = fetch): AiModel {
  return {
    async toCommand(text, today) {
      const a = await ask(config, "command", COMMAND_PROMPT, text, commandSchema, f);
      return a ? commandFrom(a, text, today) : null;
    },
    async answer(question, docs) {
      const a = await ask(config, "answer", ANSWER_PROMPT, `Guide text:\n${guideText(docs)}\n\nQuestion: ${question}`, answerSchema, f);
      return a?.found && trusted(a.answer, docs) ? a.answer.trim() : null;
    },
  };
}
