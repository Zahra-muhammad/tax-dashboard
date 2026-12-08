/**
 * `npm run seed` and `npm run seed:reset`, run against the real migrations.
 * Loading the demo data also proves it satisfies every database rule
 * (check constraints, triggers, foreign keys).
 */
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { dubaiToday } from "../../lib/tax-rules/dates";
import type { DemoUsers } from "../../scripts/seed/data";
import { loadDemoData, resetDemoData } from "../../scripts/seed/load";
import { createTestDb, createUser, refused } from "./harness";

// The real date, as `npm run seed` uses: the database's own checks (e.g. an invoice turning
// "overdue") use the real date too, so a fixed date here broke once the demo dates passed it.
const TODAY = dubaiToday();
let db: PGlite;
let users: DemoUsers;
let taxRulesBefore = 0;

async function n(sql: string, params: unknown[] = []): Promise<number> {
  const res = await db.query<{ n: number }>(sql, params);
  return Number(res.rows[0]?.n ?? 0);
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
  taxRulesBefore = await n(`select count(*)::int as n from public.tax_rules`);
  await loadDemoData(db, users, TODAY);
});

describe("npm run seed", () => {
  it("loads a draft CT and a draft VAT calculation for the calculator pages", async () => {
    expect(await n(`select count(*)::int as n from public.calculations where type = 'ct' and status = 'draft'`)).toBe(1);
    expect(await n(`select count(*)::int as n from public.calculations where type = 'vat' and status = 'draft'`)).toBe(1);
    // made by the real calculator engine: 12 trial balance lines, 2 sales and 2 purchase invoices
    expect(await n(`select count(*)::int as n from public.calculation_lines`)).toBe(16);
    expect(await n(`select count(*)::int as n from public.calculations where workspace_json is null or result_json is null or version <> 1`)).toBe(0);
    expect(await n(`select count(*)::int as n from public.calculations where type = 'ct' and (result_json -> 'ct' ->> 'taxAed') is not null`)).toBe(1);
    expect(await n(`select count(*)::int as n from public.calculations where type = 'vat' and (result_json -> 'vat' ->> 'payableAed') is not null`)).toBe(1);
  });

  it("has finished work still to bill (3 services, 3 fees) and returns filed this month, so the dashboard shows real numbers", async () => {
    const unbilled = await db.query<{ code: string; amount_fils: number }>(
      `select s.code, i.amount_fils::float8 as amount_fils
       from public.invoices i join public.tasks t on t.id = i.task_id join public.services s on s.id = t.service_id
       where i.status = 'to_raise' and t.status in ('done', 'closed') order by s.code`,
    );
    expect(unbilled.rows).toEqual([
      { code: "CT-1.1", amount_fils: 200_000 },
      { code: "VAT-2.1", amount_fils: 350_000 },
      { code: "VAT-2.6", amount_fils: 750_000 },
    ]);
    const month = TODAY.slice(0, 7);
    const filed = await n(
      `select count(*)::int as n from public.tasks where filed_at is not null and to_char(filed_at at time zone 'Asia/Dubai', 'YYYY-MM') = $1`,
      [month],
    );
    expect(filed).toBeGreaterThanOrEqual(3);
  });

  it("loads 5 users (1 Admin, 1 Head, 3 Staff) and 40 clients", async () => {
    expect(await n(`select count(*)::int as n from public.profiles where role = 'admin'`)).toBe(1);
    expect(await n(`select count(*)::int as n from public.profiles where role = 'head'`)).toBe(1);
    expect(await n(`select count(*)::int as n from public.profiles where role = 'staff'`)).toBe(3);
    expect(await n(`select count(*)::int as n from public.clients`)).toBe(40);
  });

  it("uses different tax treatments, year ends, VAT periods and statuses", async () => {
    expect(await n(`select count(distinct tax_treatment)::int as n from public.clients`)).toBe(4);
    expect(await n(`select count(distinct financial_year_end_month)::int as n from public.clients`)).toBeGreaterThanOrEqual(4);
    expect(await n(`select count(distinct vat_tax_period)::int as n from public.clients`)).toBe(2);
    expect(await n(`select count(distinct status)::int as n from public.clients`)).toBe(5);
  });

  it("has documents expiring within 30 days", async () => {
    const expiring = await n(
      `select count(*)::int as n from public.clients
       where trade_license_expiry between $1::date and $1::date + 30
          or emirates_id_expiry between $1::date and $1::date + 30
          or passport_expiry between $1::date and $1::date + 30`,
      [TODAY],
    );
    expect(expiring).toBeGreaterThanOrEqual(3);
  });

  it("has one client close to AED 375,000 sales (not VAT-registered) and one SBR client close to AED 3M", async () => {
    expect(
      await n(
        `select count(*)::int as n from public.clients
         where vat_trn is null and last_12m_taxable_sales_fils >= 33750000 and last_12m_taxable_sales_fils <= 37500000`,
      ),
    ).toBe(1);
    expect(
      await n(
        `select count(*)::int as n from public.clients
         where tax_treatment = 'sbr' and last_12m_revenue_fils >= 270000000 and last_12m_revenue_fils <= 300000000`,
      ),
    ).toBe(1);
  });

  it("has tasks in every stage of every active tracker", async () => {
    const missing = await db.query<{ tracker: string; stage: string }>(
      `select t.code as tracker, st.stage
       from public.tracker_types t
       cross join lateral unnest(t.stages) as st(stage)
       where not exists (
         select 1 from public.tasks k join public.services s on s.id = k.service_id
         where s.tracker_type_id = t.id and k.stage = st.stage
       )`,
    );
    expect(missing.rows).toEqual([]);
  });

  it("has overdue tasks, a task past its expected time, an FTA query due in 4 days and TP benchmarking on day 5", async () => {
    expect(
      await n(
        `select count(*)::int as n from public.tasks where legal_deadline < $1::date and status in ('open', 'waiting_on_client')`,
        [TODAY],
      ),
    ).toBeGreaterThanOrEqual(2);
    // deregistration started 131 days ago: "Day 131 of ~120"
    expect(
      await n(
        `select count(*)::int as n from public.tasks k join public.services s on s.id = k.service_id
         join public.tracker_types t on t.id = s.tracker_type_id
         where t.code = 'deregistration' and $1::date - k.started_at = 131 and k.status = 'with_fta'`,
        [TODAY],
      ),
    ).toBe(1);
    expect(await n(`select count(*)::int as n from public.tasks where fta_query_reply_by = $1::date + 4`, [TODAY])).toBe(1);
    expect(
      await n(
        `select count(*)::int as n from public.tasks k join public.services s on s.id = k.service_id
         where s.code = 'TP-3.1' and k.stage = 'In progress' and $1::date - k.started_at = 5`,
        [TODAY],
      ),
    ).toBe(1);
  });

  it("works out legal deadlines from the rules (CT return FYE 31 Dec 2025 -> 30 Sep 2026)", async () => {
    const res = await db.query<{ legal_deadline: string; legal_deadline_rule_key: string }>(
      `select k.legal_deadline::text, k.legal_deadline_rule_key from public.tasks k
       join public.services s on s.id = k.service_id
       where s.code = 'CT-1.4' and k.period_end = '2025-12-31' limit 1`,
    );
    expect(res.rows[0]).toEqual({ legal_deadline: "2026-09-30", legal_deadline_rule_key: "ct.return.months_after_period_end" });
  });

  it("has 8 proposals in different statuses, with the right totals", async () => {
    expect(await n(`select count(*)::int as n from public.proposals`)).toBe(8);
    expect(await n(`select count(distinct status)::int as n from public.proposals`)).toBe(6);
    // CT return 5,000 + 4 x VAT return 1,500 = 11,000 + 550 VAT = 11,550
    expect(await n(`select count(*)::int as n from public.proposals where subtotal_fils = 1100000 and vat_fils = 55000 and total_fils = 1155000`)).toBe(3);
    // one sent 15 days ago with no reply
    expect(
      await n(`select count(*)::int as n from public.proposals where status = 'sent' and sent_at::date <= $1::date - 14`, [TODAY]),
    ).toBe(1);
  });

  it("has invoices in every status, numbered without gaps, and payments that add up", async () => {
    expect(await n(`select count(distinct status)::int as n from public.invoices`)).toBe(6);
    const numbers = await db.query<{ invoice_no: string }>(
      `select invoice_no from public.invoices where invoice_no is not null order by invoice_no`,
    );
    const seq = numbers.rows.map((r) => Number(r.invoice_no.split("-").at(-1)));
    expect(seq).toEqual(seq.map((_, i) => i + 1));
    expect(
      await n(
        `select count(*)::int as n from public.invoices i
         where i.status = 'received' and i.total_fils <> (select sum(amount_fils) from public.payments p where p.invoice_id = i.id)`,
      ),
    ).toBe(0);
    expect(
      await n(`select count(*)::int as n from public.invoices where status = 'overdue' and due_at < $1::date - 30`, [TODAY]),
    ).toBe(1);
  });

  it("has 2 e-invoicing engagements and switches on the DEMO DATA flag", async () => {
    expect(await n(`select count(*)::int as n from public.einvoicing_engagements`)).toBe(2);
    const flag = await db.query<{ value: boolean }>(`select value from public.settings where key = 'demo_loaded'`);
    expect(flag.rows[0]?.value).toBe(true);
  });

  it("refuses to load the demo data twice", async () => {
    expect(await refused(loadDemoData(db, users, TODAY))).toMatch(/already loaded/);
    expect(await n(`select count(*)::int as n from public.clients`)).toBe(40);
  });
});

describe("npm run seed:reset", () => {
  let realClientId: string;

  it("removes all demo data, including rows attached to it later, and keeps real data and reference data", async () => {
    // a real client added by someone while the demo was loaded
    realClientId = (
      await db.query<{ id: string }>(`insert into public.clients (legal_name) values ('Real Client LLC') returning id`)
    ).rows[0]?.id as string;
    // a reminder the daily job wrote for a demo task (not in the demo registry)
    await db.query(
      `insert into public.reminders (task_id, audience, kind, scheduled_for, dedupe_key)
       select id, 'staff', 'deadline_14', current_date, 'test:' || id from public.tasks limit 1`,
    );

    const { userIds } = await resetDemoData(db);
    expect(userIds.length).toBe(5);

    for (const table of ["calculation_lines", "calculations", "tasks", "proposals", "invoices", "payments", "einvoicing_engagements", "client_contacts", "reminders", "demo_rows"]) {
      expect(await n(`select count(*)::int as n from public.${table}`), table).toBe(0);
    }
    expect(await n(`select count(*)::int as n from public.clients`)).toBe(1);
    expect(await n(`select count(*)::int as n from public.clients where id = $1`, [realClientId])).toBe(1);
    expect(await n(`select count(*)::int as n from public.profiles`)).toBe(0);
    expect(await n(`select count(*)::int as n from public.services`)).toBe(25);
    expect(await n(`select count(*)::int as n from public.tax_rules`)).toBe(taxRulesBefore);
    expect(await n(`select count(*)::int as n from public.service_checklist_items`)).toBe(227);
    const settings = await db.query<{ key: string; value: unknown }>(
      `select key, value from public.settings where key in ('demo_loaded', 'min_fee_for_approval_fils') order by key`,
    );
    expect(settings.rows).toEqual([
      { key: "demo_loaded", value: false },
      { key: "min_fee_for_approval_fils", value: null },
    ]);
  });

  it("leaves no audit history for the removed demo rows, but keeps the real client's", async () => {
    expect(
      await n(`select count(*)::int as n from public.audit_log where entity = 'tasks'`),
    ).toBe(0);
    expect(await n(`select count(*)::int as n from public.audit_log where entity_id = $1`, [realClientId])).toBe(1);
  });

  it("can load the demo data again afterwards", async () => {
    for (const id of [users.admin, users.head, ...users.staff]) {
      await db.query(`delete from auth.users where id = $1`, [id]);
    }
    users = {
      admin: await createUser(db, "admin", "sara.malik@demo.finapt.test", "Sara Malik"),
      head: await createUser(db, "head", "hamza.qureshi@demo.finapt.test", "Hamza Qureshi"),
      staff: [
        await createUser(db, "staff", "priya.nair@demo.finapt.test"),
        await createUser(db, "staff", "yousef.saleh@demo.finapt.test"),
        await createUser(db, "staff", "daniel.brooks@demo.finapt.test"),
      ],
    };
    const { summary } = await loadDemoData(db, users, TODAY);
    expect(summary.clients).toBe(40);
  });
});
