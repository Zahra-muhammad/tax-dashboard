/**
 * The other Layer 2: Claude, through Anthropic's API. It works on Vercel too, where a model on
 * an office computer can't be reached. It is an OUTSIDE service, so it is off until FinApt puts
 * its own key in ASSISTANT_API_KEY. (Our own name on purpose: a Claude key that happens to be on
 * the computer for something else never switches this on.)
 *
 * What is sent: the question as typed, and text or headings of our own guide. Never a client
 * file, a task, a figure or the chat. Long numbers and email addresses are taken out first.
 *
 * It has the same small jobs as the local model, and is trusted as little: names must be in what
 * the person typed, numbers and buttons must be in the guide, and it never changes anything.
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { logError } from "../log-error";
import type { AiModel } from "./brain";
import type { Doc } from "./knowledge";
import { ANSWER_PROMPT, answerSchema, COMMAND_PROMPT, commandFrom, commandSchema, guideText, trusted } from "./model";

export interface ClaudeConfig {
  key: string;
  model: string;
}

export const DEFAULT_CLAUDE_MODEL = "claude-opus-5-5";

/** FinApt's key and the model to use, or null while no key is set: then nothing is ever sent. */
export function claudeConfig(env: Record<string, string | undefined> = process.env): ClaudeConfig | null {
  const key = env.ASSISTANT_API_KEY?.trim();
  return key ? { key, model: env.ASSISTANT_MODEL?.trim() || DEFAULT_CLAUDE_MODEL } : null;
}

/** Takes out email addresses, passport-like codes and long numbers (Emirates ID, TRN, phone, bank). */
export function withoutPrivate(text: string): string {
  return text
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[email]")
    .replace(/\b[a-z]{1,2}\d{6,}\b/gi, "[number]")
    .replace(/\+?\d(?:[\s().-]{0,2}\d){7,}/g, "[number]");
}

/** Why a question got no answer from Claude, in plain words. Never the question itself. */
export function whyNot(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError) return "the key in ASSISTANT_API_KEY was refused";
  if (error instanceof Anthropic.PaymentRequiredError) return "the Anthropic account has no credit left";
  if (error instanceof Anthropic.PermissionDeniedError) return "this key may not use this model";
  if (error instanceof Anthropic.NotFoundError) return "there is no model with the name in ASSISTANT_MODEL";
  if (error instanceof Anthropic.RateLimitError) return "too many questions at once, or the spending limit is reached";
  if (error instanceof Anthropic.APIConnectionTimeoutError) return "it took too long";
  if (error instanceof Anthropic.APIConnectionError) return "it can't be reached";
  // no credit can also arrive as a plain "bad request"; Anthropic's own sentence says so
  if (error instanceof Anthropic.BadRequestError && /credit balance/i.test(error.message)) return "the Anthropic account has no credit left";
  if (error instanceof Anthropic.APIError) return `it answered with error ${error.status ?? "unknown"}`;
  return "something unexpected went wrong";
}

/** After a failure, leave it alone for a minute, so nobody waits for a service that is down. */
const PAUSE_MS = 60_000;
let pausedUntil = 0;
export function forgetClaudeState(): void {
  pausedUntil = 0;
}

export const claudeClient = (config: ClaudeConfig, f?: typeof fetch): Anthropic =>
  // the address and the key are set here, so no other setting on the computer can change them
  new Anthropic({ apiKey: config.key, authToken: null, baseURL: "https://api.anthropic.com", timeout: 15_000, maxRetries: 1, logLevel: "off", ...(f ? { fetch: f } : {}) });

/** One question, one answer in the shape we ask for. Throws when the service fails. */
export async function askClaude<T>(client: Anthropic, config: ClaudeConfig, system: string, user: string, schema: z.ZodType<T>): Promise<T | null> {
  const reply = await client.beta.messages.create({
    model: config.model,
    max_tokens: 8000,
    system,
    messages: [{ role: "user", content: user }],
    output_config: { effort: "low", format: betaZodOutputFormat(schema) },
    // if its safety check stops a harmless question, another Claude model answers (Haiku has no such option)
    ...(config.model.includes("haiku") ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }),
  });
  if (reply.stop_reason !== "end_turn") return null; // refused, or cut off half-way
  const text = reply.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  try {
    return schema.safeParse(JSON.parse(text)).data ?? null;
  } catch {
    return null; // not JSON: the same as no answer
  }
}

const findSchema = z.object({ parts: z.array(z.number()) });

const FIND_PROMPT = `You help staff of a UAE tax firm use their office app. You get a numbered list of headings (help pages, UAE tax rules, services) and a question. Give the numbers of the headings that answer the question, the best one first, 3 at most. Several only if the question really needs them. If no heading clearly answers it, give an empty list. Never guess: a question about another country, or about something not in the list, gets an empty list.`;

/** The parts it pointed at: only ones that exist, and never a mix of the guide and the tax rules. */
export function partsFrom(numbers: readonly number[], docs: readonly Doc[]): Doc[] {
  const picked = [...new Set(numbers)].flatMap((n) => docs[n - 1] ?? []).slice(0, 3);
  return picked.filter((d) => d.source === picked[0]?.source);
}

export function claudeModel(config: ClaudeConfig, client: Anthropic = claudeClient(config)): AiModel {
  async function ask<T>(what: string, system: string, user: string, schema: z.ZodType<T>): Promise<T | null> {
    if (Date.now() < pausedUntil) return null;
    try {
      return await askClaude(client, config, system, user, schema);
    } catch (error) {
      pausedUntil = Date.now() + PAUSE_MS;
      logError(new Error(`Claude gave no answer: ${whyNot(error)}`), { where: `assistant: ${what}` });
      return null;
    }
  }
  return {
    async toCommand(text, today) {
      const a = await ask("command", COMMAND_PROMPT, withoutPrivate(text), commandSchema);
      return a ? commandFrom(a, text, today) : null;
    },
    async answer(question, docs) {
      const a = await ask("answer", ANSWER_PROMPT, `Guide text:\n${guideText(docs)}\n\nQuestion: ${withoutPrivate(question)}`, answerSchema);
      return a?.found && trusted(a.answer, docs) ? a.answer.trim() : null;
    },
    async find(question, docs) {
      const list = docs.map((d, i) => `${i + 1}. ${d.title}: ${d.heading}`).join("\n");
      const a = await ask("find", FIND_PROMPT, `Headings:\n${list}\n\nQuestion: ${withoutPrivate(question)}`, findSchema);
      return a ? partsFrom(a.parts, docs) : [];
    },
  };
}
