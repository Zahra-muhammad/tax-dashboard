import { describe, expect, it } from "vitest";
import { friendlyError, parseSentryDsn } from "@/lib/log-error";

class DbError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
  }
}

describe("friendly error messages", () => {
  it("shows the messages our database rules write for people", () => {
    expect(friendlyError(new DbError("Approve every manual line first.", "23514"))).toBe("Approve every manual line first.");
    expect(friendlyError(new DbError("Choose an active staff member.", "22023"))).toBe("Choose an active staff member.");
    expect(friendlyError(new DbError("Only the Head of department or an Admin can reassign work.", "42501"))).toMatch(/^Only the Head/);
  });

  it("hides technical messages from Postgres", () => {
    expect(friendlyError(new DbError('new row violates row-level security policy for table "tasks"', "42501"))).toBe("You don't have permission to do this.");
    expect(friendlyError(new DbError("permission denied for table client_identity", "42501"))).toBe("You don't have permission to do this.");
    expect(friendlyError(new DbError('new row for relation "calculation_lines" violates check constraint "x"', "23514"))).toMatch(/Some details aren't allowed/);
    expect(friendlyError(new DbError('duplicate key value violates unique constraint "clients_ct_trn_key"', "23505"))).toMatch(/already exists/);
    expect(friendlyError(new DbError('column "foo" does not exist', "42703"))).toMatch(/^Something went wrong/);
    expect(friendlyError("not an error")).toMatch(/^Something went wrong/);
  });
});

describe("Sentry DSN", () => {
  it("is turned into the envelope URL and key", () => {
    expect(parseSentryDsn("https://abc123@o42.ingest.sentry.io/7")).toEqual({ url: "https://o42.ingest.sentry.io/api/7/envelope/", key: "abc123" });
    expect(parseSentryDsn("not a dsn")).toBeNull();
  });
});
