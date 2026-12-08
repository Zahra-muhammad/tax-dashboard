import "server-only";
import { timingSafeEqual } from "node:crypto";

/**
 * Vercel Cron sends "Authorization: Bearer <CRON_SECRET>". Anything else is refused.
 * The secret must be at least 16 characters, so an empty or default value never works.
 */
export function isCronRequest(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const sent = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  // compare in constant time, so the secret can't be guessed one character at a time
  return sent.length === expected.length && timingSafeEqual(sent, expected);
}
