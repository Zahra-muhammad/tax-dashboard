/** Phase 3: tasks, deadlines with holidays from the table, stage moves, sign-off. */
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { UAE_WEEKEND, isoDate, type WorkingCalendar } from "../../lib/tax-rules/dates";
import { computeLegalDeadline } from "../../lib/tax-rules/deadlines";
import { readContext } from "../../scripts/seed/load";
import { actAs, approveCalculation, createTestDb, createUser, refused } from "./harness";

let db: PGlite;
let staff: string;
let staff2: string;
let head: string;
let clientId: string;
const svc: Record<string, string> = {};

async function calendarFromTable(): Promise<WorkingCalendar> {
  const res = await db.query<{ date: string }>(`select date::text from public.public_holidays where archived_at is null`);
  return { holidays: new Set(res.rows.map((r) => r.date)), weekend: UAE_WEEKEND };
}

beforeAll(async () => {
  db = await createTestDb();
  staff = await createUser(db, "staff", "s1@test.local");
  staff2 = await createUser(db, "staff", "s2@test.local");
  head = await createUser(db, "head", "head@test.local");
  const services = await db.query<{ code: string; id: string }>(`select code, id from public.services`);
  for (const s of services.rows) svc[s.code] = s.id;
  clientId = (await db.query<{ id: string }>(`insert into public.clients (legal_name) values ('Deadline Test LLC') returning id`)).rows[0]?.id as string;
  // TEST-ONLY holidays (not the official UAE list) to prove business-day counting skips them
  await db.query(`insert into public.public_holidays (date, name) values ('2026-12-02', 'TEST holiday A'), ('2026-12-03', 'TEST holiday B')`);
});

describe("legal deadlines from the rules and the holiday table", () => {
  async function deadline(code: string, input: { periodEnd?: string; eventDate?: string }) {
    const ctx = await readContext(db, { admin: head, head, staff: [staff, staff, staff] }, isoDate("2026-11-21"));
    const s = ctx.services.get(code);
    if (!s) throw new Error(code);
    return computeLegalDeadline(
      {
        ruleType: s.ruleType,
        taxRuleKey: s.taxRuleKey,
        periodEnd: input.periodEnd ? isoDate(input.periodEnd) : null,
        eventDate: input.eventDate ? isoDate(input.eventDate) : null,
      },
      ctx.rules,
      { calendar: await calendarFromTable() },
    );
  }

  it("CT return for FYE 31 Dec 2025 is due 30 Sep 2026", async () => {
    expect(await deadline("CT-1.4", { periodEnd: "2025-12-31" })).toMatchObject({ kind: "date", date: "2026-09-30" });
  });

  it("CT return for FYE 31 Mar 2026 is due 31 Dec 2026", async () => {
    expect(await deadline("CT-1.4", { periodEnd: "2026-03-31" })).toMatchObject({ kind: "date", date: "2026-12-31" });
  });

  it("a reconsideration of an FTA decision dated 1 Dec 2026 counts 40 business days, skipping weekends and the holidays in the table", async () => {
    // day after the decision = 2 Dec (holiday), 3 Dec (holiday); 4 Dec is business day 1 ... 28 Jan 2027 is day 40
    expect(await deadline("CT-1.5", { eventDate: "2026-12-01" })).toMatchObject({ kind: "date", date: "2027-01-28", fallsOnNonWorkingDay: false });
    expect(await deadline("VAT-2.7", { eventDate: "2026-12-01" })).toMatchObject({ kind: "date", date: "2027-01-28" });
  });

  it("a VAT amendment on Fri 20 Nov 2026 is due 20 business days later, skipping weekends and holidays", async () => {
    // without the two holidays it would be Fri 18 Dec; with them, Tue 22 Dec
    expect(await deadline("VAT-2.3", { eventDate: "2026-11-20" })).toMatchObject({ kind: "date", date: "2026-12-22" });
  });

  it("an archived holiday no longer counts", async () => {
    await db.query(`update public.public_holidays set archived_at = now() where name = 'TEST holiday B'`);
    expect(await deadline("VAT-2.3", { eventDate: "2026-11-20" })).toMatchObject({ kind: "date", date: "2026-12-21" });
    await db.query(`update public.public_holidays set archived_at = null where name = 'TEST holiday B'`);
  });

  it("services with no rule ask for the deadline to be entered manually", async () => {
    expect((await deadline("CT-1.7", {})).kind).toBe("manual");
  });
});

describe("creating tasks", () => {
  let taskId: string;

  it("copies the service's checklist into the new task", async () => {
    taskId = (
      await actAs(db, staff, () =>
        db.query<{ id: string }>(`select public.create_task($1::jsonb) as id`, [
          JSON.stringify({
            client_id: clientId,
            service_id: svc["CT-1.4"],
            period_label: "FY 2025",
            period_start: "2025-01-01",
            period_end: "2025-12-31",
            assignee_id: staff,
            reviewer_id: staff2,
            legal_deadline: "2026-09-30",
            legal_deadline_source: "rule",
            legal_deadline_rule_key: "ct.return.months_after_period_end",
          }),
        ]),
      )
    ).rows[0]?.id as string;
    const items = await db.query(`select * from public.task_checklist where task_id = $1`, [taskId]);
    const expected = await db.query(`select * from public.service_checklist_items where service_id = $1`, [svc["CT-1.4"]]);
    expect(items.rows.length).toBe(expected.rows.length);
    const t = await db.query<{ stage: string }>(`select stage from public.tasks where id = $1`, [taskId]);
    expect(t.rows[0]?.stage).toBe("Data");
  });

  it("refuses Pillar Two services (on hold)", async () => {
    await actAs(db, staff, async () => {
      expect(
        await refused(db.query(`select public.create_task($1::jsonb)`, [JSON.stringify({ client_id: clientId, service_id: svc["P2-4.1"] })])),
      ).toMatch(/on hold/);
    });
  });

  it("moves forward; moving back needs a reason, which is kept as a comment", async () => {
    await actAs(db, staff, () => db.query(`select public.move_task_stage($1, 'Prepared')`, [taskId]));
    await actAs(db, staff, async () => {
      expect(await refused(db.query(`select public.move_task_stage($1, 'Received')`, [taskId]))).toMatch(/needs a reason/);
    });
    await actAs(db, staff, () => db.query(`select public.move_task_stage($1, 'Received', 'Client sent a corrected trial balance')`, [taskId]));
    const c = await db.query<{ body: string }>(`select body from public.task_comments where task_id = $1`, [taskId]);
    expect(c.rows[0]?.body).toMatch(/Moved back from "Prepared" to "Received": Client sent a corrected trial balance/);
    const h = await actAs(db, staff, () => db.query<{ action: string }>(`select action from public.task_history($1)`, [taskId]));
    expect(h.rows.filter((r) => r.action === "stage_change").length).toBe(2);
  });

  it("can't be marked Filed without the reviewer's sign-off", async () => {
    await actAs(db, staff, () => db.query(`select public.move_task_stage($1, 'Client OK')`, [taskId]));
    await actAs(db, staff, async () => {
      expect(await refused(db.query(`select public.move_task_stage($1, 'Filed')`, [taskId]))).toMatch(/reviewer has signed it off/);
      // the assignee can't sign off their own work
      expect(await refused(db.query(`select public.sign_off_task($1)`, [taskId]))).toMatch(/reviewer/);
    });
    await actAs(db, staff2, () => db.query(`select public.sign_off_task($1)`, [taskId]));
    // a CT return also needs its calculation approved by the reviewer
    await actAs(db, staff, async () => {
      expect(await refused(db.query(`select public.move_task_stage($1, 'Filed')`, [taskId]))).toMatch(/approved the calculation/);
    });
    await approveCalculation(db, taskId, "ct", staff, staff2);
    await actAs(db, staff, () => db.query(`select public.move_task_stage($1, 'Filed')`, [taskId]));
    const t = await db.query<{ status: string; filed_at: string | null }>(`select status, filed_at from public.tasks where id = $1`, [taskId]);
    expect(t.rows[0]?.status).toBe("done");
    expect(t.rows[0]?.filed_at).not.toBeNull();
  });

  it("a filed return is read-only", async () => {
    expect(await refused(db.query(`update public.tasks set legal_deadline = '2026-10-31' where id = $1`, [taskId]))).toMatch(/read-only/);
    expect(await refused(db.query(`select public.move_task_stage($1, 'Reviewed', 'oops')`, [taskId]))).toMatch(/read-only/);
  });

  it("skipping a period and stopping a repeat both need a reason", async () => {
    const t2 = (
      await actAs(db, staff, () =>
        db.query<{ id: string }>(`select public.create_task($1::jsonb) as id`, [JSON.stringify({ client_id: clientId, service_id: svc["VAT-2.4"], assignee_id: staff })]),
      )
    ).rows[0]?.id;
    await actAs(db, staff, async () => {
      expect(await refused(db.query(`select public.skip_task($1, '')`, [t2]))).toMatch(/needs a reason/);
      await db.query(`select public.skip_task($1, 'Client had no activity this quarter')`, [t2]);
    });
    const rec = (
      await db.query<{ id: string }>(
        `insert into public.recurrences (client_id, service_id, frequency, anchor_date, next_run) values ($1, $2, 'quarterly', '2026-09-30', '2027-01-01') returning id`,
        [clientId, svc["VAT-2.4"]],
      )
    ).rows[0]?.id;
    await actAs(db, staff, async () => {
      expect(await refused(db.query(`select public.stop_recurrence($1, ' ')`, [rec]))).toMatch(/needs a reason/);
      await db.query(`select public.stop_recurrence($1, 'Client deregistered from VAT')`, [rec]);
    });
    const r = await db.query<{ active: boolean; stopped_by: string }>(`select active, stopped_by from public.recurrences where id = $1`, [rec]);
    expect(r.rows[0]).toEqual({ active: false, stopped_by: staff });
  });

  it("ticking the checklist counts as an update on the task", async () => {
    const t3 = (
      await actAs(db, staff, () =>
        db.query<{ id: string }>(`select public.create_task($1::jsonb) as id`, [JSON.stringify({ client_id: clientId, service_id: svc["CT-1.1"], assignee_id: staff })]),
      )
    ).rows[0]?.id;
    await db.query(`update public.tasks set last_update_at = now() - interval '20 days' where id = $1`, [t3]);
    await actAs(db, staff, () => db.query(`update public.task_checklist set received = true, received_at = now() where task_id = $1 and sort_order = 1`, [t3]));
    const t = await db.query<{ fresh: boolean }>(`select last_update_at > now() - interval '1 minute' as fresh from public.tasks where id = $1`, [t3]);
    expect(t.rows[0]?.fresh).toBe(true);
  });

  // user, 10 Dec 2026: "only keep the checklist for the person under the service … but let them see"
  it("only the person doing the work (or the Head) ticks its checklist; everyone can see it", async () => {
    const make = async (assignee: string | null) =>
      (await actAs(db, head, () => db.query<{ id: string }>(`select public.create_task($1::jsonb) as id`, [JSON.stringify({ client_id: clientId, service_id: svc["CT-1.1"], assignee_id: assignee })]))).rows[0]?.id;
    const tick = (who: string, task: string | undefined, on = true) =>
      actAs(db, who, () => db.query(`update public.task_checklist set received = $2, received_at = case when $2 then now() end where task_id = $1 and sort_order = 1`, [task, on]));
    const ticked = async (task: string | undefined) => (await db.query<{ n: number }>(`select count(*)::int as n from public.task_checklist where task_id = $1 and received`, [task])).rows[0]?.n;

    const mine = await make(staff);
    expect((await actAs(db, staff2, () => db.query(`select id from public.task_checklist where task_id = $1`, [mine]))).rows.length).toBeGreaterThan(0);
    expect(await refused(tick(staff2, mine))).toMatch(/Only the person this work is assigned to/);
    expect(await refused(actAs(db, staff2, () => db.query(`insert into public.task_checklist (task_id, label) values ($1, 'Extra paper')`, [mine])))).toMatch(/Only the person this work is assigned to/);
    expect(await ticked(mine)).toBe(0);
    await tick(staff, mine);
    expect(await ticked(mine)).toBe(1);
    await tick(head, mine, false);
    expect(await ticked(mine)).toBe(0);

    // given to somebody else: the checklist goes with it
    await actAs(db, head, () => db.query(`select public.reassign_tasks(array[$1]::uuid[], $2, null)`, [mine, staff2]));
    expect(await refused(tick(staff, mine))).toMatch(/Only the person this work is assigned to/);
    await tick(staff2, mine);
    expect(await ticked(mine)).toBe(1);

    // nobody has it yet: nothing is stuck
    const free = await make(null);
    await tick(staff, free);
    expect(await ticked(free)).toBe(1);
  });
});
