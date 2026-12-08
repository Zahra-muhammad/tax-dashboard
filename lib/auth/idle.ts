/**
 * "Log staff out after 8 hours idle" (the brief, section 9). Fixed, not a setting.
 *
 * Every logged-in page request refreshes a cookie with the time of the last activity (at most
 * once a minute). Logging in, the two-step code, a new password and an email link set it.
 * So a logged-in request WITHOUT the cookie means the cookie has gone (it expires, or was
 * removed): that counts as idle too, never as "active".
 */
export const IDLE_COOKIE = "fa_last_active";
export const IDLE_LIMIT_MS = 8 * 60 * 60 * 1000;

/** True when the person must log in again: no recorded activity, or more than 8 hours ago. */
export function idleExpired(lastActive: string | undefined, now: number): boolean {
  const last = Number(lastActive ?? "");
  if (!Number.isFinite(last) || last <= 0) return true;
  return now - last > IDLE_LIMIT_MS;
}

/** The activity cookie: readable only by the server, and gone once the idle limit has passed. */
export function idleCookieOptions(): { httpOnly: true; sameSite: "lax"; secure: boolean; path: string; maxAge: number } {
  return { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: IDLE_LIMIT_MS / 1000 + 60 };
}
