/**
 * The connection to Claude, through Anthropic's API. The conversation itself is in chat.ts.
 * It works on Vercel too, where a model on an office computer can't be reached. It is an OUTSIDE
 * service, so it is off until FinApt puts its own key in ASSISTANT_API_KEY. (Our own name on
 * purpose: a Claude key that happens to be on the computer for something else never switches
 * this on.)
 */
import Anthropic from "@anthropic-ai/sdk";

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

/** "2026-12-16", "16-12-2026", "16.12.2026": a date, not a private number. */
const DATE = /(\b(?:19|20)\d\d-\d{1,2}-\d{1,2}\b|\b\d{1,2}[-. ]\d{1,2}[-. ](?:19|20)\d\d\b)/;

/** Takes out email addresses, passport-like codes and long numbers (Emirates ID, TRN, phone, bank). */
export function withoutPrivate(text: string): string {
  return text
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[email]")
    .replace(/\b[a-z]{1,2}\d{6,}\b/gi, "[number]")
    .split(DATE)
    .map((part, i) => (i % 2 ? part : part.replace(/\+?\d(?:[\s().-]{0,2}\d){7,}/g, "[number]")))
    .join("");
}

/** Claude answered, but not with something we can show. */
export class NoAnswer extends Error {}

/** Why a question got no answer from Claude, in plain words. Never the question itself. */
export function whyNot(error: unknown): string {
  if (error instanceof NoAnswer) return error.message;
  if (error instanceof Anthropic.AuthenticationError) return "the key in ASSISTANT_API_KEY was refused";
  if (error instanceof Anthropic.PaymentRequiredError) return "the Anthropic account has no credit left";
  if (error instanceof Anthropic.PermissionDeniedError) return "this key may not use this model";
  if (error instanceof Anthropic.NotFoundError) return "there is no model with the name in ASSISTANT_MODEL";
  if (error instanceof Anthropic.RateLimitError) return "too many questions at once, or the spending limit is reached";
  if (error instanceof Anthropic.APIConnectionTimeoutError || error instanceof Anthropic.APIUserAbortError) return "it took too long";
  if (error instanceof Anthropic.APIConnectionError) return "it can't be reached";
  // no credit can also arrive as a plain "bad request"; Anthropic's own sentence says so
  if (error instanceof Anthropic.BadRequestError && /credit balance/i.test(error.message)) return "the Anthropic account has no credit left";
  if (error instanceof Anthropic.APIError) return `it answered with error ${error.status ?? "unknown"}`;
  return "something unexpected went wrong";
}

export const claudeClient = (config: ClaudeConfig, f?: typeof fetch): Anthropic =>
  // the address and the key are set here, so no other setting on the computer can change them
  new Anthropic({ apiKey: config.key, authToken: null, baseURL: "https://api.anthropic.com", timeout: 30_000, maxRetries: 1, logLevel: "off", ...(f ? { fetch: f } : {}) });
