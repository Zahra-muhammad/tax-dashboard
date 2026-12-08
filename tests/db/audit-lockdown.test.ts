/**
 * Section 3 (spec of 26 Nov 2026): the audit log can't be changed or deleted,
 * even with the service role key, and no one can hard-delete records.
 * Migration: 20261126000100_audit_log_lockdown.sql
 */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, refused } from "./harness";

let db: PGlite;
let clientId: string;

/** Runs `fn` as Supabase's service role (what the service role API key does). */
async function asServiceRole<T>(fn: () => Promise<T>): Promise<T> {
  await db.exec("set role service_role");
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
  }
}

beforeAll(async () => {
  db = await createTestDb();
  // Creating a client writes an audit row through the audit trigger.
  clientId = (await db.query<{ id: string }>(`insert into public.clients (legal_name) values ('Audit Lock LLC') returning id`))
    .rows[0]?.id as string;
});

afterAll(async () => {
  await db.close();
});

describe("audit log: even the service role can only read it", () => {
  it("has an audit row for the new client (the trigger still writes as the owner)", async () => {
    const r = await db.query(`select 1 from public.audit_log where entity = 'clients' and entity_id = $1`, [clientId]);
    expect(r.rows.length).toBeGreaterThan(0);
  });

  it("can read it", async () => {
    const r = await asServiceRole(() => db.query(`select 1 from public.audit_log where entity_id = $1`, [clientId]));
    expect(r.rows.length).toBeGreaterThan(0);
  });

  it("can't change, delete, empty or add to it", async () => {
    await asServiceRole(async () => {
      expect(await refused(db.query(`update public.audit_log set action = 'x'`))).toMatch(/permission denied/);
      expect(await refused(db.query(`delete from public.audit_log`))).toMatch(/permission denied/);
      expect(await refused(db.query(`truncate public.audit_log`))).toMatch(/permission denied/);
      expect(await refused(db.query(`insert into public.audit_log (entity, action) values ('clients', 'forged')`))).toMatch(
        /permission denied/,
      );
    });
  });

  it("can't use the demo-wipe exception, even with the flag on and a demo row", async () => {
    await db.query(`insert into public.demo_rows (table_name, row_id) values ('clients', $1)`, [clientId]);
    try {
      await asServiceRole(async () => {
        await db.query(`select set_config('app.allow_hard_delete', 'on', false)`);
        expect(await refused(db.query(`delete from public.clients where id = $1`, [clientId]))).toMatch(/cannot be deleted/);
      });
    } finally {
      await db.query(`select set_config('app.allow_hard_delete', '', false)`);
      await db.query(`delete from public.demo_rows where row_id = $1`, [clientId]);
    }
  });

  it("can't empty a business table with TRUNCATE (which skips the no-delete trigger)", async () => {
    await asServiceRole(async () => {
      expect(await refused(db.query(`truncate public.clients cascade`))).toMatch(/permission denied/);
    });
  });
});

describe("TRUNCATE is refused for everyone, the database owner included", () => {
  it("refuses it on the audit log", async () => {
    expect(await refused(db.query(`truncate public.audit_log`))).toMatch(/read-only/);
  });

  it("refuses it on clients, tasks, proposals and payments", async () => {
    for (const table of ["clients", "tasks", "proposals", "payments"]) {
      expect(await refused(db.query(`truncate public.${table} cascade`))).toMatch(/cannot be deleted/);
    }
  });

  it("every table with a no-delete guard also has a no-truncate guard", async () => {
    const r = await db.query<{ relname: string }>(
      `select distinct c.relname
       from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_proc p on p.oid = t.tgfoid
       join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and not t.tgisinternal and p.proname in ('prevent_hard_delete', 'guard_audit_log')
         and not exists (
           select 1 from pg_trigger t2 join pg_proc p2 on p2.oid = t2.tgfoid
           where t2.tgrelid = c.oid and p2.proname = 'refuse_truncate'
         )
       order by 1`,
    );
    expect(r.rows.map((x) => x.relname)).toEqual([]);
  });

  it("no API role (anon, authenticated, service_role) holds TRUNCATE on any table, or writes on the audit log", async () => {
    const r = await db.query<{ grantee: string; table_name: string; privilege_type: string }>(
      `select grantee, table_name, privilege_type from information_schema.role_table_grants
       where table_schema = 'public' and grantee in ('anon', 'authenticated', 'service_role')
         and (privilege_type = 'TRUNCATE'
              or (table_name = 'audit_log' and privilege_type in ('INSERT', 'UPDATE', 'DELETE')))
       order by 1, 2, 3`,
    );
    expect(r.rows).toEqual([]);
  });
});

describe("seed:reset still works for the database owner", () => {
  it("the owner can delete the audit rows of DEMO rows with the flag on, and nothing else", async () => {
    const other = (await db.query<{ id: string }>(`insert into public.clients (legal_name) values ('Real Client LLC') returning id`))
      .rows[0]?.id as string;
    await db.query(`insert into public.demo_rows (table_name, row_id) values ('clients', $1)`, [clientId]);
    try {
      await db.query(`select set_config('app.allow_hard_delete', 'on', false)`);
      const removed = await db.query(`delete from public.audit_log where entity_id = $1 returning 1`, [clientId]);
      expect(removed.rows.length).toBeGreaterThan(0);
      // a non-demo row's history stays, flag or not
      expect(await refused(db.query(`delete from public.audit_log where entity_id = $1`, [other]))).toMatch(/read-only/);
    } finally {
      await db.query(`select set_config('app.allow_hard_delete', '', false)`);
    }
  });
});
