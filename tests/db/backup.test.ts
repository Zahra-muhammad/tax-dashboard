/**
 * FinApt's own backup (scripts/lib/backup.ts): a copy of a full database goes into an empty one
 * with the same migrations, and everything is the same again. The restore refuses a project in use.
 */
import type { PGlite } from "@electric-sql/pglite";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isoDate } from "../../lib/tax-rules/dates";
import { practiceRestore, restoreDatabase, saveDatabase, type Manifest } from "../../scripts/lib/backup";
import type { DemoUsers } from "../../scripts/seed/data";
import { loadDemoData } from "../../scripts/seed/load";
import { createTestDb, createUser, refused } from "./harness";

const TRICKY = `O'Neil "quoted" \\ back\nnew line, tab\t, عربي, 😀, {"a":1}`;

let db: PGlite;
let folder: string;
let manifest: Manifest;

const one = async <T>(from: PGlite, sql: string) => (await from.query<{ v: T }>(sql)).rows[0]?.v;

beforeAll(async () => {
  db = await createTestDb();
  const users: DemoUsers = {
    admin: await createUser(db, "admin", "sara.malik@demo.finapt.test"),
    head: await createUser(db, "head", "hamza.qureshi@demo.finapt.test"),
    staff: [
      await createUser(db, "staff", "priya.nair@demo.finapt.test"),
      await createUser(db, "staff", "yousef.saleh@demo.finapt.test"),
      await createUser(db, "staff", "daniel.brooks@demo.finapt.test"),
    ],
  };
  await loadDemoData(db, users, isoDate("2026-11-21"));
  await db.query(`insert into public.clients (legal_name, notes, owner_id, created_by) values ('Tricky LLC', $1, $2, $2)`, [TRICKY, users.staff[0]]);
  await db.query(`insert into storage.objects (bucket_id, name, metadata) values ('client-documents', 'clients/a/passport.pdf', '{"size": 12, "mimetype": "application/pdf"}')`);

  folder = mkdtempSync(path.join(os.tmpdir(), "finapt-backup-"));
  const data = await saveDatabase(db, folder);
  expect(data.stored).toEqual([{ bucket: "client-documents", path: "clients/a/passport.pdf", size: 12, type: "application/pdf" }]);
  manifest = { format: 1, project: "local", kind: "test", takenAt: "2026-12-11T00:00:00.000Z", migrations: data.migrations, tables: data.tables, files: [], missingFiles: [] };
});

afterAll(() => rmSync(folder, { recursive: true, force: true }));

describe("FinApt's own backup", () => {
  it("has every table, and the logins", async () => {
    const count = await one<number>(db, `select count(*)::int as v from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'`);
    expect(manifest.tables.filter((t) => t.schema === "public")).toHaveLength(count as number);
    expect(manifest.tables.find((t) => t.schema === "auth" && t.table === "users")?.rows).toBe(5);
    expect(manifest.tables.find((t) => t.table === "clients")?.rows).toBe(await one<number>(db, `select count(*)::int as v from public.clients`));
  });

  it("changes nothing, and the same data gives the same copy", async () => {
    const before = await one<number>(db, `select count(*)::int as v from public.audit_log`);
    const again = mkdtempSync(path.join(os.tmpdir(), "finapt-backup-"));
    const data = await saveDatabase(db, again);
    rmSync(again, { recursive: true, force: true });
    expect(await one<number>(db, `select count(*)::int as v from public.audit_log`)).toBe(before);
    expect(data.tables).toEqual(manifest.tables);
  });

  it("goes back into an empty database, the same in every table", async () => {
    const target = await createTestDb();
    const result = await restoreDatabase(target, folder, manifest);
    expect(result.rows).toBe(manifest.tables.reduce((n, t) => n + t.rows, 0));
    expect(result.notes).toEqual([]);
    expect(await one<string>(target, `select notes as v from public.clients where legal_name = 'Tricky LLC'`)).toBe(TRICKY);
    // "empty" settings are JSON null, not a missing value
    expect(await one<string>(target, `select string_agg(key || value::text, ',' order by key) as v from public.settings`)).toBe(
      await one<string>(db, `select string_agg(key || value::text, ',' order by key) as v from public.settings`),
    );
    // nothing extra was written while it ran, and the guards work again afterwards
    expect(await one<number>(target, `select count(*)::int as v from public.audit_log`)).toBe(await one<number>(db, `select count(*)::int as v from public.audit_log`));
    expect(await refused(target.query(`delete from public.clients`))).toMatch(/archive/i);
    // a second restore on top is refused, and so is one over real work
    expect(await refused(restoreDatabase(target, folder, manifest))).toMatch(/already in use/);
    await target.close();
  });

  it("the practice restore in memory says how many rows came back", async () => {
    const result = await practiceRestore(folder, manifest);
    expect(result.rows).toBe(manifest.tables.reduce((n, t) => n + t.rows, 0));
  });

  it("refuses a damaged copy and leaves the database as it was", async () => {
    const target = await createTestDb();
    const rules = await one<number>(target, `select count(*)::int as v from public.tax_rules`);
    const file = path.join(folder, "data", "public.clients.jsonl");
    const good = readFileSync(file, "utf8");
    writeFileSync(file, good.replace("Tricky LLC", "Changed LLC"));
    expect(await refused(restoreDatabase(target, folder, manifest))).toMatch(/public\.clients isn't the same as in the copy/);
    writeFileSync(file, good.split("\n").slice(1).join("\n"));
    expect(await refused(restoreDatabase(target, folder, manifest))).toMatch(/public\.clients isn't the same as in the copy/);
    writeFileSync(file, good);
    expect(await one<number>(target, `select count(*)::int as v from public.clients`)).toBe(0);
    expect(await one<number>(target, `select count(*)::int as v from public.tax_rules`)).toBe(rules);
    await target.close();
  });

  it("refuses a copy made with a migration this code doesn't have", async () => {
    expect(await refused(practiceRestore(folder, { ...manifest, migrations: ["20991231000100"] }))).toMatch(/20991231000100/);
  });
});
