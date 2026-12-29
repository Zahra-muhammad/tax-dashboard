/**
 * Phase 9 final security check: a sweep over the whole schema, so a table or
 * function added later can't slip through without protection.
 */
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { actAs, createTestDb, createUser, refused } from "./harness";

let db: PGlite;
let staff: string;
let head: string;

beforeAll(async () => {
  db = await createTestDb();
  staff = await createUser(db, "staff", "sweep-staff@test.local");
  head = await createUser(db, "head", "sweep-head@test.local");
}, 180_000);

describe("every table", () => {
  it("has Row Level Security switched on", async () => {
    const r = await db.query<{ relname: string }>(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity order by 1`,
    );
    expect(r.rows.map((x) => x.relname)).toEqual([]);
  });

  it("can't be read or changed by anonymous visitors", async () => {
    const r = await db.query<{ table_name: string; privilege_type: string }>(
      `select table_name, privilege_type from information_schema.role_table_grants
       where table_schema = 'public' and grantee in ('anon', 'PUBLIC') order by 1, 2`,
    );
    expect(r.rows).toEqual([]);
  });

  it("can't be deleted from by logged-in users (no hard deletes: archive instead)", async () => {
    const r = await db.query<{ table_name: string }>(
      `select table_name from information_schema.role_table_grants
       where table_schema = 'public' and grantee = 'authenticated' and privilege_type in ('DELETE', 'TRUNCATE') order by 1`,
    );
    expect(r.rows.map((x) => x.table_name)).toEqual([]);
  });

  it("with data has a no-delete trigger, even for the service role", async () => {
    const r = await db.query<{ relname: string }>(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r'
         and c.relname not in ('demo_rows', 'number_counters', 'login_attempts')
         and not exists (
           select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
           where t.tgrelid = c.oid and not t.tgisinternal
             and p.proname in ('prevent_hard_delete', 'guard_audit_log')
         )
       order by 1`,
    );
    expect(r.rows.map((x) => x.relname)).toEqual([]);
  });

  it("with business data writes to the audit log", async () => {
    const r = await db.query<{ relname: string }>(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r'
         and c.relname not in ('audit_log', 'demo_rows', 'number_counters', 'login_attempts', 'job_runs', 'notification_reads', 'email_outbox', 'demo_email_outbox', 'notifications', 'reminders', 'assistant_turns', 'assistant_chunks')
         and not exists (
           select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
           where t.tgrelid = c.oid and not t.tgisinternal and p.proname = 'audit_row_change'
         )
       order by 1`,
    );
    expect(r.rows.map((x) => x.relname)).toEqual([]);
  });
});

describe("every function", () => {
  it("that runs with raised rights (security definer) has a fixed search_path", async () => {
    const r = await db.query<{ proname: string }>(
      `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.prosecdef
         and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')
       order by 1`,
    );
    expect(r.rows.map((x) => x.proname)).toEqual([]);
  });

  it("can't be called by anonymous visitors", async () => {
    const r = await db.query<{ proname: string }>(
      `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.prokind = 'f'
         and has_function_privilege('anon', p.oid, 'execute')
         and p.prorettype <> 'trigger'::regtype
       order by 1`,
    );
    expect(r.rows.map((x) => x.proname)).toEqual([]);
  });
});

// Settings (Admin only): users and roles aside, these are what an Admin manages.
const ADMIN_ONLY = ["bundle_items", "bundles", "email_templates", "public_holidays", "service_checklist_items", "services", "settings", "tracker_types"];
// Admin edits these; the Head of department may only confirm them (guard triggers, tested in rls.test.ts)
const HEAD_CONFIRMS = ["deadline_rules", "tax_rules"];

describe("the Admin-only tables (Settings)", () => {
  it("only an Admin can add or change a row: every write policy checks is_admin()", async () => {
    const r = await db.query<{ tablename: string; cmd: string; with_check: string | null }>(
      `select tablename, cmd, with_check from pg_policies
       where schemaname = 'public' and tablename = any ($1) and cmd in ('INSERT', 'UPDATE', 'ALL', 'DELETE') and 'authenticated' = any (roles)
       order by 1, 2`,
      [[...ADMIN_ONLY, ...HEAD_CONFIRMS]],
    );
    const wrong = r.rows.filter((p) => {
      if (p.cmd === "DELETE" || p.cmd === "ALL") return true; // nobody deletes; no catch-all write policy
      const check = (p.with_check ?? "").replace(/\s+/g, " ");
      if (HEAD_CONFIRMS.includes(p.tablename) && p.cmd === "UPDATE") return check !== "( SELECT is_head_or_admin() AS is_head_or_admin)";
      return check !== "( SELECT is_admin() AS is_admin)";
    });
    expect(wrong).toEqual([]);
    // every table has both an insert and an update policy, so none is writable by accident or forgotten
    for (const t of [...ADMIN_ONLY, ...HEAD_CONFIRMS]) {
      expect(r.rows.filter((p) => p.tablename === t).map((p) => p.cmd).sort(), t).toEqual(["INSERT", "UPDATE"]);
    }
  });

  it("the Head may only confirm deadline rules and tax rules: a guard trigger stops any other change", async () => {
    const r = await db.query<{ relname: string }>(
      `select distinct c.relname from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_proc p on p.oid = t.tgfoid
       where c.relname = any ($1) and not t.tgisinternal and p.proname like 'guard_%' order by 1`,
      [HEAD_CONFIRMS],
    );
    expect(r.rows.map((x) => x.relname)).toEqual(HEAD_CONFIRMS);
  });

  it("Staff and the Head of department change nothing in them, whatever row they try", async () => {
    // public holidays start empty (the Admin loads them each year): one to try on
    await db.query(`insert into public.public_holidays (date, name) values ('2026-12-02', 'Test holiday (sweep only)')`);
    for (const who of [staff, head]) {
      for (const table of ADMIN_ONLY) {
        const rows = (await db.query<{ n: number }>(`select count(*)::int as n from public.${table}`)).rows[0]?.n ?? 0;
        expect(rows, `${table} has rows to try on`).toBeGreaterThan(0);
        await actAs(db, who, async () => {
          expect(await refused(db.query(`update public.${table} set updated_at = now()`)), `${table} as ${who === staff ? "Staff" : "Head"}`).not.toBe("");
        });
      }
    }
  });
});
