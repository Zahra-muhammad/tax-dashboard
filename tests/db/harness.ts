/**
 * Test harness: a fresh Postgres (PGlite, in-process) with the real
 * migrations applied, plus helpers to act as a given staff member.
 *
 * Acting as someone works exactly like Supabase's API does it:
 *   SET ROLE authenticated + the user's id in the JWT "sub" claim,
 * so Row Level Security policies and triggers behave as in production.
 */
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { runDailyJobs, type JobResult } from "../../lib/jobs/daily";
import type { IsoDate } from "../../lib/tax-rules/dates";

const ROOT = path.resolve(__dirname, "..", "..");

export type Role = "admin" | "head" | "staff";

export function migrationFiles(): string[] {
  const dir = path.join(ROOT, "supabase", "migrations");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => path.join(dir, f));
}

export async function createTestDb(): Promise<PGlite> {
  const db = new PGlite({ extensions: { vector } });
  await db.exec(readFileSync(path.join(__dirname, "supabase-shim.sql"), "utf8"));
  for (const file of migrationFiles()) {
    try {
      await db.exec(readFileSync(file, "utf8"));
    } catch (error) {
      throw new Error(`Migration ${path.basename(file)} failed: ${errorMessage(error)}`);
    }
  }
  return db;
}

/** FinApt's address and TRN (made up), which a tax invoice can't be issued without. */
export async function setFinAptDetails(db: PGlite): Promise<void> {
  await db.query(`update public.settings set value = '"Test address, Dubai, UAE"'::jsonb where key = 'company_address'`);
  await db.query(`update public.settings set value = '"100000000000000"'::jsonb where key = 'company_trn'`);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Creates a login (auth.users row); the trigger creates the profile. */
export async function createUser(
  db: PGlite,
  role: Role,
  email: string,
  fullName = email.split("@")[0] ?? email,
): Promise<string> {
  const res = await db.query<{ id: string }>(
    `insert into auth.users (email, raw_app_meta_data, raw_user_meta_data)
     values ($1, jsonb_build_object('role', $2::text), jsonb_build_object('full_name', $3::text))
     returning id`,
    [email, role, fullName],
  );
  const id = res.rows[0]?.id;
  if (!id) throw new Error("user not created");
  return id;
}

/**
 * Runs `fn` as a logged-in user (or as an anonymous visitor when userId is null).
 * Always switches back to the superuser afterwards.
 */
export async function actAs<T>(db: PGlite, userId: string | null, fn: () => Promise<T>): Promise<T> {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [userId ?? ""]);
  await db.exec(userId ? "set role authenticated" : "set role anon");
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
    await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
  }
}

/**
 * Runs the daily job the way production does: as the limited `finapt_jobs`
 * database role, not as the database owner. If the role is missing a privilege
 * the job needs, the job tests fail.
 */
export async function runJobsAsRole(
  db: PGlite,
  runDate: IsoDate,
  options: Parameters<typeof runDailyJobs>[2],
  jobs?: Parameters<typeof runDailyJobs>[3],
): Promise<JobResult[]> {
  await db.exec("set role finapt_jobs");
  try {
    return await runDailyJobs(db, runDate, options, jobs);
  } finally {
    await db.exec("reset role");
  }
}

/** Expects the promise to fail; returns the error message. */
export async function refused(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return errorMessage(error);
  }
  throw new Error("Expected the database to refuse this, but it succeeded.");
}

/**
 * A CT or VAT return's calculation, saved by `preparer`, sent for review and approved by
 * `reviewer`, through the same database functions the calculator uses. A return can't be
 * marked Filed without it. Returns the calculation's id.
 */
export async function approveCalculation(db: PGlite, taskId: string, type: "ct" | "vat", preparer: string, reviewer: string): Promise<string> {
  const final = JSON.stringify({ final: true });
  const id = (
    await actAs(db, preparer, () =>
      db.query<{ id: string }>(`select public.save_calculation_version($1, $2, '{}'::jsonb, $3::jsonb, '[]'::jsonb, '{}'::uuid[]) as id`, [taskId, type, final]),
    )
  ).rows[0]?.id as string;
  await actAs(db, preparer, () => db.query(`select public.submit_calculation($1, $2::jsonb)`, [id, final]));
  await actAs(db, reviewer, () => db.query(`select public.approve_calculation($1, $2::jsonb)`, [id, final]));
  return id;
}
