import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isCronRequest } from "@/lib/auth/cron";
import type { Role } from "@/lib/auth/permissions";
import { getCurrentUser } from "@/lib/auth/session";
import { publicEnv } from "@/lib/env";

/**
 * The service role key BYPASSES Row Level Security, so it is handled by these
 * rules (agreed 26 Nov 2026):
 *   - It lives only in server files. This file imports "server-only", so a
 *     client component that imports it fails the build.
 *   - It is never a NEXT_PUBLIC_ variable, never logged and never in Git.
 *     tests/unit/service-role.test.ts and tests/bundle/no-secrets.test.ts check this.
 *   - There is no way to get the client without a check: each entry point below
 *     verifies who is asking first. The plain client builder is private.
 *
 * Not used here: the daily job. It connects as the limited `finapt_jobs`
 * database role instead (JOBS_DB_URL), see lib/jobs/run.ts.
 */
function serviceRoleClient(): SupabaseClient {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set on the server.");
  return createClient(publicEnv().NEXT_PUBLIC_SUPABASE_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * For server actions. Re-reads the signed-in person's role from the database
 * (not from the page they were on) and refuses unless it is one of `allowed`.
 * Example: Settings → Users passes ["admin"].
 */
export async function adminClientForRoles(allowed: readonly Role[]): Promise<SupabaseClient> {
  const user = await getCurrentUser(); // sends to /login if not signed in or deactivated
  if (!allowed.includes(user.role)) throw new Error("You don't have permission to do this.");
  return serviceRoleClient();
}

/** For the cron routes. Refuses unless the request carries CRON_SECRET. */
export function adminClientForCron(request: Request): SupabaseClient {
  if (!isCronRequest(request)) throw new Error("Not allowed.");
  return serviceRoleClient();
}

/**
 * For the login screen only (lib/auth/rate-limit.ts). Nobody is signed in yet,
 * so there is no role to check. It is used only to count failed logins in the
 * login_attempts table (which staff can't read or change) and to read the two
 * login-limit settings.
 */
export function adminClientForLoginLimiter(): SupabaseClient {
  return serviceRoleClient();
}
