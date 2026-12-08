/** Section 9 security rules: login rate limit and the 8-hour idle logout. */
import { describe, expect, it } from "vitest";
import { IDLE_LIMIT_MS, idleCookieOptions, idleExpired } from "./idle";
import { tooManyFailedLogins } from "./login-limit";

describe("login rate limit", () => {
  it("blocks an email address after 5 failed logins in the window (the setting), not before", () => {
    expect(tooManyFailedLogins({ byEmail: 4, byIp: null }, 5)).toBe(false);
    expect(tooManyFailedLogins({ byEmail: 5, byIp: null }, 5)).toBe(true);
  });
  it("blocks a network address that fails 4 times as often (someone trying many accounts)", () => {
    expect(tooManyFailedLogins({ byEmail: 0, byIp: 19 }, 5)).toBe(false);
    expect(tooManyFailedLogins({ byEmail: 0, byIp: 20 }, 5)).toBe(true);
  });
});

describe("log staff out after 8 hours idle", () => {
  const now = Date.parse("2026-11-27T18:00:00Z");
  it("keeps someone active within 8 hours, logs them out after", () => {
    expect(IDLE_LIMIT_MS).toBe(8 * 60 * 60 * 1000);
    expect(idleExpired(String(now - (8 * 60 - 1) * 60_000), now)).toBe(false);
    expect(idleExpired(String(now - IDLE_LIMIT_MS), now)).toBe(false);
    expect(idleExpired(String(now - IDLE_LIMIT_MS - 1), now)).toBe(true);
  });
  it("counts no record of activity as idle (the cookie expired or was removed), never as active", () => {
    expect(idleExpired(undefined, now)).toBe(true);
    expect(idleExpired("", now)).toBe(true);
    expect(idleExpired("not-a-time", now)).toBe(true);
  });
  it("the activity cookie is server-only and lasts just past the idle limit", () => {
    expect(idleCookieOptions()).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/", maxAge: 8 * 60 * 60 + 60 });
  });
});
