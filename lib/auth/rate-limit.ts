import "server-only";
import { createHash } from "node:crypto";
import { adminClientForLoginLimiter } from "@/lib/supabase/admin";
import { tooManyFailedLogins } from "./login-limit";

/**
 * Login rate limit: after too many failed attempts for one email address (or
 * from one network address) within the window, logins are refused for a while.
 * Settings: login_max_attempts (5) and login_window_minutes (15).
 * Emails are stored only as a one-way hash.
 */

export function hashEmail(email: string): string {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}

async function limits(): Promise<{ max: number; windowMinutes: number }> {
  const admin = adminClientForLoginLimiter();
  const { data } = await admin.from("settings").select("key, value").in("key", ["login_max_attempts", "login_window_minutes"]);
  const get = (key: string, fallback: number): number => {
    const v = data?.find((r) => r.key === key)?.value;
    return typeof v === "number" && v > 0 ? v : fallback;
  };
  return { max: get("login_max_attempts", 5), windowMinutes: get("login_window_minutes", 15) };
}

export async function isLoginBlocked(email: string, ip: string | null): Promise<{ blocked: boolean; windowMinutes: number }> {
  const admin = adminClientForLoginLimiter();
  const { max, windowMinutes } = await limits();
  const since = new Date(Date.now() - windowMinutes * 60_000).toISOString();

  const byEmail = await admin
    .from("login_attempts")
    .select("id", { count: "exact", head: true })
    .eq("email_hash", hashEmail(email))
    .eq("succeeded", false)
    .gte("at", since);
  if (tooManyFailedLogins({ byEmail: byEmail.count ?? 0, byIp: null }, max)) return { blocked: true, windowMinutes };

  if (ip) {
    // a network address trying many different accounts
    const byIp = await admin
      .from("login_attempts")
      .select("id", { count: "exact", head: true })
      .eq("ip", ip)
      .eq("succeeded", false)
      .gte("at", since);
    if (tooManyFailedLogins({ byEmail: 0, byIp: byIp.count ?? 0 }, max)) return { blocked: true, windowMinutes };
  }
  return { blocked: false, windowMinutes };
}

export async function recordLoginAttempt(email: string, ip: string | null, succeeded: boolean): Promise<void> {
  const admin = adminClientForLoginLimiter();
  await admin.from("login_attempts").insert({ email_hash: hashEmail(email), ip, succeeded });
}
