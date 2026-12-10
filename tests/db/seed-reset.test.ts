/**
 * `npm run seed:reset` and the browser tests' [TEST] data.
 *
 * The browser tests leave archived "[TEST] …" clients behind, usually owned by demo logins
 * (with tasks, approved calculations and uploaded files). The reset removes them with the
 * demo data. Real data is never touched: if a real row points at anything the reset would
 * remove, nothing is removed and the error says which rows.
 */
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { isoDate } from "../../lib/tax-rules/dates";
import type { DemoUsers } from "../../scripts/seed/data";
import { loadDemoData, RealDataBlocksReset, resetDemoData } from "../../scripts/seed/load";
import { actAs, approveCalculation, createTestDb, createUser } from "./harness";

let db: PGlite;
let users: DemoUsers;
let realAdmin: string;
let testClient: string;
let testTask: string;
let realClient: string;

async function n(sql: string, params: unknown[] = []): Promise<number> {
  return Number((await db.query<{ n: number }>(sql, params)).rows[0]?.n ?? 0);
}

beforeAll(async () => {
  db = await createTestDb();
  users = {
    admin: await createUser(db, "admin", "sara.malik@demo.finapt.test", "Sara Malik"),
    head: await createUser(db, "head", "hamza.qureshi@demo.finapt.test", "Hamza Qureshi"),
    staff: [
      await createUser(db, "staff", "priya.nair@demo.finapt.test", "Priya Nair"),
      await createUser(db, "staff", "yousef.saleh@demo.finapt.test", "Yousef Saleh"),
      await createUser(db, "staff", "daniel.brooks@demo.finapt.test", "Daniel Brooks"),
    ],
  };
  // the firm's own Admin (a real login, not demo)
  realAdmin = await createUser(db, "admin", "owner@finapt.test", "Real Admin");
  await loadDemoData(db, users, isoDate("2026-11-21"));
  const [priya, yousef] = users.staff;

  // what the browser tests leave: an archived [TEST] client owned by a demo login, with a task,
  // an approved calculation, an uploaded file and a note
  testClient = (
    await db.query<{ id: string }>(`insert into public.clients (legal_name, owner_id, created_by, status) values ('[TEST] Desert Star Calc LLC 123456789', $1, $1, 'active') returning id`, [priya])
  ).rows[0]?.id as string;
  const service = (await db.query<{ id: string }>(`select id from public.services where code = 'CT-1.4'`)).rows[0]?.id;
  testTask = (
    await actAs(db, priya as string, () =>
      db.query<{ id: string }>(`select public.create_task($1::jsonb) as id`, [
        JSON.stringify({ client_id: testClient, service_id: service, period_label: "FY 2025", period_start: "2025-01-01", period_end: "2025-12-31", assignee_id: priya, reviewer_id: yousef }),
      ]),
    )
  ).rows[0]?.id as string;
  await approveCalculation(db, testTask, "ct", priya as string, yousef as string);
  await db.query(`insert into public.client_documents (client_id, task_id, doc_type, file_path, file_name, uploaded_by) values ($1, $2, 'Other', $3, 'records.xlsx', $4)`, [
    testClient,
    testTask,
    `clients/${testClient}/11111111-1111-1111-1111-111111111111.xlsx`,
    priya,
  ]);
  await db.query(`insert into public.communications (client_id, channel, summary, by_user) values ($1, 'call', 'Test call', $2)`, [testClient, priya]);
  await db.query(`update public.clients set archived_at = now() where id = $1`, [testClient]);
  // a notification the daily job wrote for a demo login (not in the demo registry)
  await db.query(`insert into public.notifications (user_id, kind, title) values ($1, 'test', 'For a demo login')`, [priya]);
  // a reminder a demo login sent to a real person, and its chat with the assistant
  await db.query(`insert into public.notifications (user_id, kind, title, sent_by) values ($1, 'internal_reminder', 'From a demo login', $2)`, [realAdmin, priya]);
  await db.query(`insert into public.assistant_turns (user_id, question, reply, outcome) values ($1, 'hello', '{}'::jsonb, 'answered')`, [priya]);

  // real data: a real client someone gave to a demo staff member
  realClient = (await db.query<{ id: string }>(`insert into public.clients (legal_name, owner_id) values ('Real Client LLC', $1) returning id`, [priya])).rows[0]?.id as string;
}, 180_000);

describe("npm run seed:reset with test data and real data", () => {
  it("refuses while real data points at a demo login, says which, and removes nothing", async () => {
    const before = { clients: await n(`select count(*)::int as n from public.clients`), tasks: await n(`select count(*)::int as n from public.tasks`) };
    const error = await resetDemoData(db).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(RealDataBlocksReset);
    expect((error as RealDataBlocksReset).blockers).toEqual(["1 real clients row (owner_id) points at a demo login"]);
    expect(await n(`select count(*)::int as n from public.clients`)).toBe(before.clients);
    expect(await n(`select count(*)::int as n from public.tasks`)).toBe(before.tasks);
    expect(await n(`select count(*)::int as n from public.clients where id = $1`, [testClient])).toBe(1);
    const loaded = await db.query<{ value: unknown }>(`select value from public.settings where key = 'demo_loaded'`);
    expect(loaded.rows[0]?.value).toBe(true);
  });

  it("once the real client has a real owner: removes the demo data and the [TEST] data with everything attached, and keeps the real client", async () => {
    await db.query(`update public.clients set owner_id = $2 where id = $1`, [realClient, realAdmin]);
    // seed:reset:check: reports what would go, and changes nothing
    const dry = await resetDemoData(db, { dryRun: true });
    expect(dry.removed.test_clients).toBe(1);
    expect(dry.removed.clients).toBe(41);
    expect(await n(`select count(*)::int as n from public.clients where id = $1`, [testClient])).toBe(1);
    expect(await n(`select count(*)::int as n from public.demo_rows`)).toBeGreaterThan(0);

    const result = await resetDemoData(db);
    expect(result.removed.test_clients).toBe(1);
    expect(result.files).toEqual([`clients/${testClient}/11111111-1111-1111-1111-111111111111.xlsx`]);

    expect(await n(`select count(*)::int as n from public.clients where id = $1`, [testClient])).toBe(0);
    for (const table of ["tasks", "calculations", "calculation_lines", "client_documents", "communications", "notifications", "assistant_turns", "demo_rows"]) {
      expect(await n(`select count(*)::int as n from public.${table}`), table).toBe(0);
    }
    expect(await n(`select count(*)::int as n from public.clients`)).toBe(1);
    expect(await n(`select count(*)::int as n from public.clients where id = $1 and owner_id = $2`, [realClient, realAdmin])).toBe(1);
    // the demo logins are gone, the real Admin stays
    expect(await n(`select count(*)::int as n from public.profiles`)).toBe(1);
    expect(await n(`select count(*)::int as n from public.audit_log where entity_id = $1`, [testClient])).toBe(0);
  });

  it("seed works again afterwards", async () => {
    // like npm run seed:reset + npm run seed: the demo logins are deleted from Auth and made again
    for (const id of [users.admin, users.head, ...users.staff]) await db.query(`delete from auth.users where id = $1`, [id]);
    users = {
      admin: await createUser(db, "admin", "sara.malik@demo.finapt.test", "Sara Malik"),
      head: await createUser(db, "head", "hamza.qureshi@demo.finapt.test", "Hamza Qureshi"),
      staff: [
        await createUser(db, "staff", "priya.nair@demo.finapt.test"),
        await createUser(db, "staff", "yousef.saleh@demo.finapt.test"),
        await createUser(db, "staff", "daniel.brooks@demo.finapt.test"),
      ],
    };
    const again = await loadDemoData(db, users, isoDate("2026-11-21"));
    expect(again.summary.clients).toBe(40);
  });
});
