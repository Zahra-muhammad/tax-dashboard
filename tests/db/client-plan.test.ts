/**
 * "Add client" with its plan ("Work is agreed: start it now"): the client, its repeating
 * returns and its first tasks are saved in one transaction by create_client_with_plan.
 * The plan itself comes from lib/clients/plan.ts, with the real services and tax rules.
 */
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { buildClientPlan, type PlanChoice, type PlanService } from "../../lib/clients/plan";
import { buildImportPlan } from "../../lib/import/work";
import { loadJobContext } from "../../lib/jobs/context";
import type { AcceptClient } from "../../lib/proposals/plan";
import { isoDate } from "../../lib/tax-rules/dates";
import type { DeadlineRuleType } from "../../lib/tax-rules/deadlines";
import { actAs, createTestDb, createUser, refused, runJobsAsRole } from "./harness";

let db: PGlite;
let staff: string;
let staff2: string;
let reviewer: string;
let services: PlanService[];
const svc: Record<string, string> = {};
const today = isoDate("2026-12-08");

/** The services as lib/data/client-plan.ts loads them (rule, tracker, repeats). */
async function loadServices(): Promise<PlanService[]> {
  const res = await db.query<{
    id: string; code: string; name: string; short_name: string; tax: PlanService["tax"]; enabled: boolean; on_hold_reason: string | null;
    recurrence_frequency: string | null; rule_type: string | null; tax_rule_key: string | null; event_label: string | null; description: string | null;
    tracker_code: string; expected_days: number | null;
  }>(
    `select s.id, s.code, s.name, s.short_name, s.tax, s.enabled, s.on_hold_reason, s.recurrence_frequency,
            r.rule_type, r.tax_rule_key, r.event_label, r.description, t.code as tracker_code, t.expected_days
     from public.services s
     join public.tracker_types t on t.id = s.tracker_type_id
     left join public.deadline_rules r on r.service_id = s.id and r.archived_at is null
     where s.archived_at is null order by s.sort_order`,
  );
  return res.rows.map((s) => ({
    id: s.id,
    code: s.code,
    name: s.name,
    shortName: s.short_name,
    tax: s.tax,
    enabled: s.enabled,
    onHoldReason: s.on_hold_reason,
    repeats: s.recurrence_frequency === "yearly" || s.recurrence_frequency === "per_vat_period" ? s.recurrence_frequency : null,
    ruleType: (s.rule_type ?? "manual") as DeadlineRuleType,
    taxRuleKey: s.tax_rule_key,
    eventLabel: s.event_label,
    ruleDescription: s.description,
    trackerCode: s.tracker_code,
    expectedDays: s.expected_days,
    checklist: [],
  }));
}

async function planFor(choices: PlanChoice[], client: AcceptClient, reviewerId: string | null = null) {
  const ctx = await loadJobContext(db);
  const plan = buildClientPlan({ choices, services, client, today, rules: ctx.rules, options: { calendar: ctx.calendar, shiftOnNonWorkingDay: ctx.shiftOnNonWorkingDay }, reviewerId });
  if (plan.problems.length) throw new Error(plan.problems.map((p) => p.message).join(" "));
  return { tasks: plan.tasks, recurrences: plan.recurrences };
}

async function createWithPlan(as: string, client: Record<string, unknown>, plan: unknown, contacts: unknown[] = []) {
  return actAs(db, as, () =>
    db.query<{ r: { client_id: string; tasks: string[]; repeats: number } }>(`select public.create_client_with_plan($1::jsonb, null, null, $2::jsonb, $3::jsonb) as r`, [
      JSON.stringify(client),
      JSON.stringify(contacts),
      JSON.stringify(plan),
    ]),
  );
}

beforeAll(async () => {
  db = await createTestDb();
  staff = await createUser(db, "staff", "plan-staff@test.local");
  staff2 = await createUser(db, "staff", "plan-staff2@test.local");
  reviewer = await createUser(db, "head", "plan-head@test.local");
  services = await loadServices();
  for (const s of services) svc[s.code] = s.id;
});

describe("adding a client with a plan", () => {
  let clientId: string;
  const periods: AcceptClient = { financial_year_end_month: 3, financial_year_end_day: 31, vat_tax_period: "monthly", vat_period_start_month: 1 };

  it("saves the client, its repeating returns and its first tasks in one go", async () => {
    const plan = await planFor(
      [
        // ticked by staff: the plan leaves FY 2025/26 out by default, as the company was incorporated after it ended
        { serviceId: svc["CT-1.4"] as string, includeLast: true },
        { serviceId: svc["VAT-2.4"] as string },
        { serviceId: svc["CT-1.1"] as string, eventDate: isoDate("2026-11-20") },
      ],
      periods,
      reviewer,
    );
    const res = await createWithPlan(
      staff,
      { legal_name: "Plan Test Trading LLC", vat_trn: "100400000000777", ...periods, status: "onboarding" },
      plan,
      [{ name: "Main contact", email: "plan@test.local", is_primary: true }],
    );
    const r = res.rows[0]?.r;
    expect(r?.tasks).toHaveLength(3);
    expect(r?.repeats).toBe(2);
    clientId = r?.client_id as string;

    const client = (await db.query<{ owner_id: string; contacts: number }>(`select owner_id, (select count(*)::int from public.client_contacts where client_id = c.id) as contacts from public.clients c where id = $1`, [clientId])).rows[0];
    expect(client).toEqual({ owner_id: staff, contacts: 1 });

    const recs = await db.query<{ id: string; code: string; frequency: string; anchor_date: string; next_run: string }>(
      `select r.id, s.code, r.frequency, r.anchor_date::text, r.next_run::text from public.recurrences r join public.services s on s.id = r.service_id where r.client_id = $1 order by s.code`,
      [clientId],
    );
    expect(recs.rows.map(({ id: _id, ...rest }) => rest)).toEqual([
      { code: "CT-1.4", frequency: "yearly", anchor_date: "2026-03-31", next_run: "2027-04-01" },
      { code: "VAT-2.4", frequency: "monthly", anchor_date: "2026-11-30", next_run: "2027-01-01" },
    ]);

    const tasks = await db.query<{ code: string; period_label: string | null; event_date: string | null; legal_deadline: string | null; legal_deadline_source: string; assignee_id: string; reviewer_id: string | null; recurrence_id: string | null; stage: string; items: number }>(
      `select s.code, t.period_label, t.event_date::text, t.legal_deadline::text, t.legal_deadline_source, t.assignee_id, t.reviewer_id, t.recurrence_id, t.stage,
              (select count(*)::int from public.task_checklist k where k.task_id = t.id) as items
       from public.tasks t join public.services s on s.id = t.service_id where t.client_id = $1 order by s.code`,
      [clientId],
    );
    const ctRec = recs.rows.find((x) => x.code === "CT-1.4")?.id;
    const vatRec = recs.rows.find((x) => x.code === "VAT-2.4")?.id;
    expect(tasks.rows.map(({ items: _items, ...rest }) => rest)).toEqual([
      // CT registration: 3 months after incorporation on 20 Nov 2026
      { code: "CT-1.1", period_label: null, event_date: "2026-11-20", legal_deadline: "2027-02-20", legal_deadline_source: "rule", assignee_id: staff, reviewer_id: reviewer, recurrence_id: null, stage: "Docs" },
      // FY 2025/26 (to 31 Mar 2026) is due 31 Dec 2026: made now and linked to its repeat
      { code: "CT-1.4", period_label: "FY 2025/26", event_date: null, legal_deadline: "2026-12-31", legal_deadline_source: "rule", assignee_id: staff, reviewer_id: reviewer, recurrence_id: ctRec, stage: "Data" },
      // November 2026 is due 28 Dec 2026
      { code: "VAT-2.4", period_label: "Nov 2026", event_date: null, legal_deadline: "2026-12-28", legal_deadline_source: "rule", assignee_id: staff, reviewer_id: reviewer, recurrence_id: vatRec, stage: "Data" },
    ]);
    // each task gets its service's checklist of documents and information
    for (const t of tasks.rows) expect(t.items).toBeGreaterThan(0);
  });

  it("the daily job then carries the repeats on, without making a second task for a period", async () => {
    await runJobsAsRole(db, isoDate("2027-01-01"), { emailLive: false });
    await runJobsAsRole(db, isoDate("2027-01-01"), { emailLive: false }); // twice: still one
    const vat = await db.query<{ period_label: string; legal_deadline: string }>(
      `select t.period_label, t.legal_deadline::text from public.tasks t join public.services s on s.id = t.service_id
       where t.client_id = $1 and s.code = 'VAT-2.4' order by t.period_start`,
      [clientId],
    );
    expect(vat.rows).toEqual([
      { period_label: "Nov 2026", legal_deadline: "2026-12-28" },
      { period_label: "Dec 2026", legal_deadline: "2027-01-28" },
    ]);
  });

  it("gives the tasks to the owner chosen on the form", async () => {
    const plan = await planFor([{ serviceId: svc["CT-1.7"] as string }], periods);
    const res = await createWithPlan(staff, { legal_name: "Plan Owner Test LLC", owner_id: staff2 }, plan);
    const t = (await db.query<{ assignee_id: string }>(`select assignee_id from public.tasks where client_id = $1`, [res.rows[0]?.r.client_id])).rows;
    expect(t).toEqual([{ assignee_id: staff2 }]);
  });

  it("ignores any assignee, stage, status or link sent in the plan: every task starts at the first stage, with the owner", async () => {
    const sneaky = { tasks: [{ service_id: svc["CT-1.7"], started_at: "2026-12-08", assignee_id: staff2, stage: "Closed", status: "closed", recurrence_id: null, client_id: null }], recurrences: [] };
    const res = await createWithPlan(staff, { legal_name: "Plan Sneaky Test LLC" }, sneaky);
    const t = (await db.query<{ assignee_id: string; stage: string; status: string; client_id: string }>(`select assignee_id, stage, status, client_id from public.tasks where client_id = $1`, [res.rows[0]?.r.client_id])).rows;
    expect(t).toEqual([{ assignee_id: staff, stage: "Question", status: "open", client_id: res.rows[0]?.r.client_id }]);
  });

  it("saves nothing at all if any part is refused (a Pillar Two service is on hold)", async () => {
    const plan = { tasks: [{ service_id: svc["P2-4.1"], started_at: "2026-12-08" }], recurrences: [] };
    await actAs(db, staff, async () => {
      expect(await refused(db.query(`select public.create_client_with_plan($1::jsonb, null, null, '[]'::jsonb, $2::jsonb)`, [JSON.stringify({ legal_name: "Plan Refused LLC" }), JSON.stringify(plan)]))).toMatch(/on hold|switched off|not enabled/i);
    });
    const left = await db.query(`select 1 from public.clients where legal_name = 'Plan Refused LLC'`);
    expect(left.rows).toHaveLength(0);
  });

  it("an imported client gets its repeat, its open work and its owner from the file (lib/import/work.ts)", async () => {
    const ctx = await loadJobContext(db);
    const r = buildImportPlan(
      [
        { code: "CT-1.4", state: "finished", event_date: null, deadline: null },
        { code: "CT-1.1", state: "open", event_date: isoDate("2026-11-20"), deadline: null },
        { code: "CT-1.2", state: "finished", event_date: null, deadline: null },
        { code: "P2-4.1", state: "open", event_date: null, deadline: null },
      ],
      { financial_year_end_month: 12, financial_year_end_day: 31, vat_tax_period: null, vat_period_start_month: null },
      { services, rules: ctx.rules, holidays: [...ctx.calendar.holidays], weekend: [...ctx.calendar.weekend], shiftOnNonWorkingDay: ctx.shiftOnNonWorkingDay, today },
    );
    expect(r.notes.join(" ")).toMatch(/on hold/);
    const res = await createWithPlan(
      staff,
      { legal_name: "Imported Trading LLC", owner_id: staff2, financial_year_end_month: 12, financial_year_end_day: 31 },
      { tasks: r.plan.tasks, recurrences: r.plan.recurrences },
    );
    const id = res.rows[0]?.r.client_id;
    const tasks = await db.query(`select s.code, t.legal_deadline::text as due, t.assignee_id from public.tasks t join public.services s on s.id = t.service_id where t.client_id = $1`, [id]);
    expect(tasks.rows).toEqual([{ code: "CT-1.1", due: "2027-02-20", assignee_id: staff2 }]);
    const repeats = await db.query(`select s.code from public.recurrences r join public.services s on s.id = r.service_id where r.client_id = $1`, [id]);
    expect(repeats.rows).toEqual([{ code: "CT-1.4" }]);
  });

  it("can't be used by anonymous visitors", async () => {
    await actAs(db, null, async () => {
      expect(await refused(db.query(`select public.create_client_with_plan('{"legal_name":"Anon LLC"}'::jsonb, null, null, '[]'::jsonb, '{}'::jsonb)`))).toMatch(/permission denied/);
    });
  });
});
