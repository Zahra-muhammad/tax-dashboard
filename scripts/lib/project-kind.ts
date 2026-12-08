/**
 * Which Supabase project a script or test run is pointed at: "test" (tests and demos,
 * e.g. finapt-tax-test), "live" (real clients) or not marked yet. The mark is kept in the
 * project's own database (the `project_environment` setting), set once with
 * `npm run project:mark-test` / `project:mark-live`, so a copied .env file can't fool it.
 *
 * The browser tests, the live security tests, seed, seed:reset and test:cleanup only run on
 * a project marked "test".
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { SqlClient } from "../../lib/db/sql";

export type ProjectKind = "test" | "live" | "unmarked";

export function kindFrom(value: unknown): ProjectKind {
  return value === "test" || value === "live" ? value : "unmarked";
}

export async function projectKindSql(sql: SqlClient): Promise<ProjectKind> {
  const res = await sql.query<{ value: unknown }>(`select value from public.settings where key = 'project_environment'`);
  return kindFrom(res.rows[0]?.value);
}

export async function projectKindApi(admin: SupabaseClient): Promise<ProjectKind> {
  const { data, error } = await admin.from("settings").select("value").eq("key", "project_environment").maybeSingle();
  if (error) throw new Error(`Couldn't read which project this is: ${error.message}`);
  return kindFrom(data?.value);
}

/** The project ref from its URL ("abcd1234" for https://abcd1234.supabase.co), or "local". */
export function projectRef(url: string): string {
  try {
    const host = new URL(url).hostname;
    return host.endsWith(".supabase.co") ? (host.split(".")[0] ?? host) : "local";
  } catch {
    return "unknown";
  }
}

export class NotATestProject extends Error {
  constructor(kind: ProjectKind, what: string, url: string) {
    super(
      kind === "live"
        ? `${url} is the LIVE project (real clients). ${what} never run on it. Point .env.local at the test project (finapt-tax-test).`
        : `${url} is not marked as a test project, so ${what} won't run on it. If this IS your test project (finapt-tax-test), mark it once with: npm run project:mark-test`,
    );
    this.name = "NotATestProject";
  }
}

export async function requireTestProjectSql(sql: SqlClient, what: string, url: string): Promise<void> {
  const kind = await projectKindSql(sql);
  if (kind !== "test") throw new NotATestProject(kind, what, url);
}

export async function requireTestProjectApi(admin: SupabaseClient, what: string, url: string): Promise<void> {
  const kind = await projectKindApi(admin);
  if (kind !== "test") throw new NotATestProject(kind, what, url);
}
