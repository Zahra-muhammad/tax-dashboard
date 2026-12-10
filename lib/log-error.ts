/**
 * One place to report errors. Always writes to the server log (visible in
 * Vercel). When SENTRY_DSN is set, the error is also sent to Sentry (message,
 * stack and the context keys only). Never include client personal data in
 * `context`.
 */
export function logError(error: unknown, context: Record<string, string | number | boolean | null> = {}): void {
  const message = messageOf(error) || String(error);
  const stack = error instanceof Error ? error.stack : undefined;
  console.error(JSON.stringify({ level: "error", message, ...context, stack }));
  const dsn = typeof process !== "undefined" ? process.env.SENTRY_DSN : undefined;
  if (dsn) void sendToSentry(dsn, message, stack, context);
}

/** Supabase gives its errors back as plain objects ({ message, code }), not as Error. */
function messageOf(error: unknown): string {
  return error !== null && typeof error === "object" && "message" in error && typeof error.message === "string" ? error.message : "";
}

/** Sentry's DSN: https://<key>@<host>/<project id>  →  where to send, and the key. */
export function parseSentryDsn(dsn: string): { url: string; key: string } | null {
  const m = /^(https?):\/\/([^@/]+)@([^/]+)\/(\d+)$/.exec(dsn.trim());
  if (!m) return null;
  return { url: `${m[1]}://${m[3]}/api/${m[4]}/envelope/`, key: m[2] ?? "" };
}

async function sendToSentry(dsn: string, message: string, stack: string | undefined, context: Record<string, string | number | boolean | null>): Promise<void> {
  const target = parseSentryDsn(dsn);
  if (!target) return;
  const eventId = crypto.randomUUID().replace(/-/g, "");
  const event = {
    event_id: eventId,
    timestamp: Date.now() / 1000,
    platform: "node",
    level: "error",
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "production",
    message: { formatted: message },
    extra: { ...context, stack: stack ?? null },
  };
  const body = [JSON.stringify({ event_id: eventId, sent_at: new Date().toISOString() }), JSON.stringify({ type: "event" }), JSON.stringify(event)].join("\n");
  try {
    await fetch(target.url, {
      method: "POST",
      headers: { "Content-Type": "application/x-sentry-envelope", "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${target.key}, sentry_client=finapt-tax/1.0` },
      body,
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // reporting must never break the app; the server log above still has it
  }
}

/** Error codes our own database rules raise with messages written for people. */
const HUMAN_CODES = new Set(["42501", "23514", "22023", "P0001", "P0002"]);
/** Signs of a technical message from Postgres itself (not written by us). */
const TECHNICAL = /violates|relation "|column "|syntax error|does not exist|permission denied for|row-level security|duplicate key|null value|invalid input|out of range/i;
const HUMAN_START = /^(Only |You |A |An |This |Records |Payments |Credit notes |Invoice |Unknown |Use |Not allowed|The )/;

/** A plain message for the person using the app; details stay in the log. */
export function friendlyError(error: unknown): string {
  const message = messageOf(error);
  const code = error !== null && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : "";
  if (/row-level security|permission denied/i.test(message)) return "You don't have permission to do this.";
  if (/duplicate key/i.test(message)) return "This already exists. Check for a record with the same number or TRN.";
  if (/violates check constraint/i.test(message)) return "Some details aren't allowed. Check the form and try again.";
  // messages written for people in our database rules are safe to show
  if (message && !TECHNICAL.test(message) && !code.startsWith("PGRST") && (HUMAN_CODES.has(code) || HUMAN_START.test(message))) return message;
  return "Something went wrong. Please try again, and tell the Admin if it keeps happening.";
}
