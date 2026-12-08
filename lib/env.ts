import { z } from "zod";

/**
 * Environment values, checked once. NEXT_PUBLIC_ values are written out
 * literally so Next.js can include them in the browser bundle.
 */
const publicSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(20),
});

export type PublicEnv = z.infer<typeof publicSchema>;

function placeholder(value: string | undefined): boolean {
  return !value || value.includes("your-project-ref");
}

/** null when Supabase hasn't been set up yet (the app then shows a setup page). */
export function publicEnvOrNull(): PublicEnv | null {
  const raw = {
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  };
  if (placeholder(raw.NEXT_PUBLIC_SUPABASE_URL)) return null;
  const parsed = publicSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/**
 * Preview mode: while Supabase isn't connected, `npm run dev` shows a few
 * screens filled with the fake demo data, held in memory (see lib/preview).
 * Never in a production build, and switched off as soon as Supabase is set up.
 */
export function previewEnabled(): boolean {
  return process.env.NODE_ENV !== "production" && publicEnvOrNull() === null;
}

export function publicEnv(): PublicEnv {
  const env = publicEnvOrNull();
  if (!env) throw new Error("Supabase is not configured: fill in .env.local (see README).");
  return env;
}

/** Real emails are sent only when EMAIL_LIVE is exactly "true". */
export function emailLive(): boolean {
  return process.env.EMAIL_LIVE === "true";
}

export function appUrl(): string {
  return (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
}
