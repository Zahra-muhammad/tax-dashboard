/**
 * Phase 5: the dashboard's updates feed. Every event the brief lists is written by the
 * database, whichever screen made the change: work assigned to you, stage changes,
 * documents received, rule changes. Never to the person who did it, and never for the
 * daily job's own changes (it writes its own entries).
 */
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { isoDate } from "../../lib/tax-rules/dates";
import { actAs, createTestDb, createUser, runJobsAsRole } from "./harness";

let db: PGlite;
let admin: string;
let head: string;
let priya: string;
let yousef: string;
let clientId: string;
let serviceId: string;

const feed = async (user: string | null, kind: string) =>
  (
    await db.query<{ title: string }>(`select title from public.notifications where user_id is not distinct from $1 and kind = $2 order by created_at`, [user, kind])
  ).rows.map((r) => r.title);

async function newTask(as: string, assignee: string, reviewer: string | null = null): Promise<string> {
  return (
    await actAs(db, as, () =>
      db.query<{ id: string }>(`select public.create_task($1::jsonb) as id`, [
        JSON.stringify({ client_id: clientId, service_id: serviceId, period_label: "FY 2025", period_start: "2025-01-01", period_end: "2025-12-31", assignee_id: assignee, reviewer_id: reviewer }),
      ]),
    )
  ).rows[0]?.id as string;
}

beforeAll(async () => {
  db = await createTestDb();
  admin = await createUser(db, "admin", "admin@test.local");
  head = await createUser(db, "head", "head@test.local");
  priya = await createUser(db, "staff", "priya@test.local");
  yousef = await createUser(db, "staff", "yousef@test.local");
  clientId = (await db.query<{ id: string }>(`insert into public.clients (legal_name, status) values ('Feed Test LLC', 'active') returning id`)).rows[0]?.id as string;
  serviceId = (await db.query<{ id: string }>(`select id from public.services where code = 'CT-1.4'`)).rows[0]?.id as string;
}, 180_000);

describe("work assigned to you", () => {
  it("a task someone else gives you shows up; your own doesn't", async () => {
    // only the Head of department (or an Admin) can give work to someone else
    await newTask(head, yousef);
    await newTask(priya, priya);
    expect(await feed(yousef, "task_assigned")).toEqual(["New task assigned: CT Return Preparation & Filing FY 2025 – Feed Test LLC"]);
    expect(await feed(priya, "task_assigned")).toEqual([]);
  });

  it("a change of assignee tells the new assignee", async () => {
    const task = await newTask(priya, priya);
    await actAs(db, head, () => db.query(`update public.tasks set assignee_id = $2 where id = $1`, [task, yousef]));
    expect((await feed(yousef, "task_assigned")).length).toBe(2);
  });

  it("“Reassign” on the Team page sends one summary, not one entry per task", async () => {
    const tasks = [await newTask(priya, priya), await newTask(priya, priya), await newTask(priya, priya)];
    await actAs(db, head, () => db.query(`select public.reassign_tasks($1::uuid[], $2, null)`, [tasks, yousef]));
    expect(await feed(yousef, "tasks_assigned")).toEqual(["You've been assigned 3 tasks"]);
    expect(await feed(yousef, "task_assigned")).toHaveLength(2); // the two above, no entry per task
  });
});

describe("stage changes and documents received", () => {
  let task: string;

  it("moving a stage tells the assignee and the reviewer, not the person who moved it", async () => {
    task = await newTask(priya, priya, yousef);
    await actAs(db, priya, () => db.query(`select public.move_task_stage($1, 'Received')`, [task]));
    expect(await feed(yousef, "stage_change")).toEqual(["CT Return Preparation & Filing: Feed Test LLC moved to Received"]);
    expect(await feed(priya, "stage_change")).toEqual([]);
  });

  it("a document ticked as received by the Head tells the assignee", async () => {
    const item = (await db.query<{ id: string; label: string }>(`select id, label from public.task_checklist where task_id = $1 order by sort_order limit 1`, [task])).rows[0];
    await actAs(db, head, () => db.query(`update public.task_checklist set received = true, received_at = now() where id = $1`, [item?.id]));
    expect(await feed(priya, "documents_received")).toEqual([`Received: ${item?.label}`]);
  });
});

describe("rule changes", () => {
  it("a new version of a tax rule, and the tax team's confirmation, are in everyone's feed", async () => {
    await actAs(db, admin, () =>
      db.query(`select public.create_tax_rule_version('ct.records.retention_years', '7', '2027-01-01', 'Federal Decree-Law No. 28 of 2022 (test)')`),
    );
    expect(await feed(null, "rule_change")).toEqual(["Tax rule updated: Record keeping period"]);
    const id = (await db.query<{ id: string }>(`select id from public.tax_rules where key = 'ct.records.retention_years' and effective_from = '2027-01-01'`)).rows[0]?.id;
    await actAs(db, head, () => db.query(`update public.tax_rules set confirmed_by_tax_team = true where id = $1`, [id]));
    expect(await feed(null, "rule_confirmed")).toEqual(["Tax rule confirmed: Record keeping period"]);
  });

  it("the daily job's own changes write no extra entries (it writes its own)", async () => {
    const before = (await db.query<{ n: number }>(`select count(*)::int as n from public.notifications where kind in ('assigned', 'task_assigned', 'tasks_assigned', 'stage_change')`)).rows[0]?.n;
    await db.query(`insert into public.recurrences (client_id, service_id, frequency, anchor_date, next_run) values ($1, (select id from public.services where code = 'VAT-2.4'), 'quarterly', '2026-09-30', '2026-10-01')`, [clientId]);
    await db.query(`update public.clients set owner_id = $2, vat_tax_period = 'quarterly', vat_period_start_month = 1 where id = $1`, [clientId, yousef]);
    await runJobsAsRole(db, isoDate("2026-10-01"), { emailLive: false });
    const after = (await db.query<{ n: number }>(`select count(*)::int as n from public.notifications where kind in ('assigned', 'task_assigned', 'tasks_assigned', 'stage_change')`)).rows[0]?.n;
    expect(after).toBe(before);
    expect((await feed(yousef, "new_repeating_task")).length).toBeGreaterThan(0);
  });
});
