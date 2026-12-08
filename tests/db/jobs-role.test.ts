/**
 * The daily job's limited database role, finapt_jobs (migration 20261126000200).
 * The job never uses the database owner's password: it runs as this role,
 * which can do only what the job needs.
 */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertJobsRole } from "../../lib/jobs/role";
import { isoDate } from "../../lib/tax-rules/dates";
import { loadDemoData } from "../../scripts/seed/load";
import { createTestDb, createUser, refused, runJobsAsRole } from "./harness";

let db: PGlite;

async function asJobs<T>(fn: () => Promise<T>): Promise<T> {
  await db.exec("set role finapt_jobs");
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
  }
}

beforeAll(async () => {
  db = await createTestDb();
  const users = {
    admin: await createUser(db, "admin", "a@test.local"),
    head: await createUser(db, "head", "h@test.local"),
    staff: [await createUser(db, "staff", "s1@test.local"), await createUser(db, "staff", "s2@test.local"), await createUser(db, "staff", "s3@test.local")] as const,
  };
  await loadDemoData(db, users, isoDate("2026-11-21"));
});

afterAll(async () => {
  await db.close();
});

describe("the finapt_jobs role", () => {
  it("is not the owner: no login until the Admin sets a password, not a superuser, doesn't bypass RLS", async () => {
    const r = await db.query<{ rolcanlogin: boolean; rolsuper: boolean; rolbypassrls: boolean; rolcreaterole: boolean }>(
      `select rolcanlogin, rolsuper, rolbypassrls, rolcreaterole from pg_roles where rolname = 'finapt_jobs'`,
    );
    expect(r.rows[0]).toEqual({ rolcanlogin: false, rolsuper: false, rolbypassrls: false, rolcreaterole: false });
  });

  it("runs every daily job without a failure", async () => {
    const results = await runJobsAsRole(db, isoDate("2027-01-01"), { emailLive: false });
    expect(results.length).toBeGreaterThan(0);
    expect(results.filter((r) => r.status === "failed")).toEqual([]);
    const runs = await db.query<{ job_name: string; status: string }>(`select job_name, status from public.job_runs where run_date = '2027-01-01'`);
    expect(runs.rows.every((r) => r.status === "succeeded")).toBe(true);
  });

  it("the live job refuses to run as any other role, such as the database owner", async () => {
    await expect(assertJobsRole(db)).rejects.toThrow(/must connect as the "finapt_jobs" database role, not as "postgres"/);
    await expect(asJobs(() => assertJobsRole(db))).resolves.toBeUndefined();
  });

  it("really runs as finapt_jobs inside the job helper", async () => {
    const who = await asJobs(() => db.query<{ u: string }>(`select current_user as u`));
    expect(who.rows[0]?.u).toBe("finapt_jobs");
  });

  it("can't read full identity numbers, the audit log or login attempts", async () => {
    await asJobs(async () => {
      for (const table of ["client_identity", "audit_log", "login_attempts"]) {
        expect(await refused(db.query(`select * from public.${table} limit 1`)), table).toMatch(/permission denied/);
      }
    });
  });

  it("can't delete or empty anything", async () => {
    await asJobs(async () => {
      expect(await refused(db.query(`delete from public.tasks`))).toMatch(/permission denied/);
      expect(await refused(db.query(`delete from public.email_outbox`))).toMatch(/permission denied/);
      expect(await refused(db.query(`truncate public.reminders`))).toMatch(/permission denied/);
    });
  });

  it("can't change tax rules, settings, services or templates, or add clients", async () => {
    await asJobs(async () => {
      expect(await refused(db.query(`update public.tax_rules set value = '0'`))).toMatch(/permission denied/);
      expect(await refused(db.query(`update public.settings set value = '1'::jsonb`))).toMatch(/permission denied/);
      expect(await refused(db.query(`update public.services set enabled = true`))).toMatch(/permission denied/);
      expect(await refused(db.query(`update public.email_templates set subject = 'x'`))).toMatch(/permission denied/);
      expect(await refused(db.query(`insert into public.clients (legal_name) values ('Not Allowed LLC')`))).toMatch(/permission denied/);
    });
  });

  it("can't call staff-only functions such as reveal_client_identity", async () => {
    const client = (await db.query<{ id: string }>(`select id from public.clients limit 1`)).rows[0]?.id;
    await asJobs(async () => {
      expect(await refused(db.query(`select * from public.reveal_client_identity($1)`, [client]))).toMatch(/permission denied/);
    });
  });

  it("never needs Supabase's auth schema: no column default calls auth.uid() directly", async () => {
    const r = await db.query<{ t: string; c: string }>(
      `select table_name as t, column_name as c from information_schema.columns
       where table_schema = 'public' and column_default like '%auth.uid()%' order by 1, 2`,
    );
    expect(r.rows).toEqual([]);
    const usage = await db.query<{ ok: boolean }>(`select has_schema_privilege('finapt_jobs', 'auth', 'usage') as ok`);
    expect(usage.rows[0]?.ok).toBe(false);
  });

  it("can't use the demo-wipe exception", async () => {
    const id = (await db.query<{ id: string }>(`select row_id as id from public.demo_rows where table_name = 'tasks' limit 1`)).rows[0]?.id;
    expect(id).toBeDefined();
    await asJobs(async () => {
      await db.query(`select set_config('app.allow_hard_delete', 'on', false)`);
      try {
        expect(await refused(db.query(`delete from public.tasks where id = $1`, [id]))).toMatch(/permission denied/);
      } finally {
        await db.query(`select set_config('app.allow_hard_delete', '', false)`);
      }
    });
  });
});
