/** Phase 4: the daily job, on the real migrations (PGlite). */
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { isoDate } from "../../lib/tax-rules/dates";
import { loadDemoData } from "../../scripts/seed/load";
import { createTestDb, createUser, runJobsAsRole } from "./harness";

async function n(db: PGlite, sql: string, params: unknown[] = []): Promise<number> {
  const res = await db.query<{ n: number }>(sql, params);
  return Number(res.rows[0]?.n ?? 0);
}

/** Simulates someone clearing the run log by hand (the no-delete guard is switched off for this test only). */
async function clearRunLog(db: PGlite, day: string): Promise<void> {
  await db.exec("alter table public.job_runs disable trigger job_runs_no_delete");
  await db.query(`delete from public.job_runs where run_date = $1`, [day]);
  await db.exec("alter table public.job_runs enable trigger job_runs_no_delete");
}

describe("repeating work: run the daily job for a fake date", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = await createTestDb();
    const users = {
      admin: await createUser(db, "admin", "a@test.local"),
      head: await createUser(db, "head", "h@test.local"),
      staff: [await createUser(db, "staff", "s1@test.local"), await createUser(db, "staff", "s2@test.local"), await createUser(db, "staff", "s3@test.local")] as const,
    };
    await loadDemoData(db, users, isoDate("2026-11-21"));
  });

  it("creates the new VAT and CT return tasks on 1 January 2027, with data-request emails held", async () => {
    const expectedQuarterly = await n(
      db,
      `select count(*)::int as n from public.recurrences r join public.clients c on c.id = r.client_id join public.services s on s.id = r.service_id
       where s.code = 'VAT-2.4' and r.frequency = 'quarterly' and c.vat_period_start_month = 1 and r.active`,
    );
    const results = await runJobsAsRole(db, isoDate("2027-01-01"), { emailLive: false });
    expect(results.find((r) => r.job === "recurrences")?.status).toBe("ran");

    expect(expectedQuarterly).toBeGreaterThan(0);
    expect(await n(db, `select count(*)::int as n from public.tasks where period_label = 'Oct–Dec 2026'`)).toBe(expectedQuarterly);
    // monthly clients catch up November and December
    expect(await n(db, `select count(*)::int as n from public.tasks where period_label = 'Dec 2026'`)).toBeGreaterThan(0);
    expect(await n(db, `select count(*)::int as n from public.tasks where period_label = 'Nov 2026'`)).toBeGreaterThan(0);
    // CT returns for calendar-year clients
    expect(await n(db, `select count(*)::int as n from public.tasks where period_label = 'FY 2026'`)).toBeGreaterThan(0);

    // due 28 days after the period, from the rule; checklist and notes copied from the last period
    const t = await db.query<{ legal_deadline: string; legal_deadline_rule_key: string; items: number }>(
      `select t.legal_deadline::text, t.legal_deadline_rule_key, (select count(*)::int from public.task_checklist k where k.task_id = t.id) as items
       from public.tasks t where t.period_label = 'Oct–Dec 2026' limit 1`,
    );
    expect(t.rows[0]?.legal_deadline).toBe("2027-01-28");
    expect(t.rows[0]?.legal_deadline_rule_key).toBe("vat.return.days_after_period_end");
    expect(t.rows[0]?.items).toBeGreaterThan(0);

    // emails: saved, never sent while EMAIL_LIVE is off
    expect(await n(db, `select count(*)::int as n from public.email_outbox where template_key = 'vat_data_request'`)).toBeGreaterThan(0);
    expect(await n(db, `select count(*)::int as n from public.email_outbox where status <> 'held'`)).toBe(0);
    expect(await n(db, `select count(*)::int as n from public.notifications where kind = 'new_repeating_tasks' and body like 'Daily job%'`)).toBe(1);
  });

  it("running it twice the same day creates nothing new", async () => {
    const before = await n(db, `select count(*)::int as n from public.tasks`);
    const emails = await n(db, `select count(*)::int as n from public.email_outbox`);
    const results = await runJobsAsRole(db, isoDate("2027-01-01"), { emailLive: false });
    expect(results.every((r) => r.status === "skipped")).toBe(true);
    expect(await n(db, `select count(*)::int as n from public.tasks`)).toBe(before);
    expect(await n(db, `select count(*)::int as n from public.email_outbox`)).toBe(emails);
  });

  it("even if the run log is cleared, the database keys stop duplicates", async () => {
    const before = await n(db, `select count(*)::int as n from public.tasks`);
    const reminders = await n(db, `select count(*)::int as n from public.reminders`);
    const emails = await n(db, `select count(*)::int as n from public.email_outbox`);
    await clearRunLog(db, "2027-01-01");
    const results = await runJobsAsRole(db, isoDate("2027-01-01"), { emailLive: false });
    expect(results.every((r) => r.status === "ran")).toBe(true);
    expect(await n(db, `select count(*)::int as n from public.tasks`)).toBe(before);
    expect(await n(db, `select count(*)::int as n from public.reminders`)).toBe(reminders);
    expect(await n(db, `select count(*)::int as n from public.email_outbox`)).toBe(emails);
  });

  it("logs every run", async () => {
    // proposals, invoices, recurrences, reminders, renewals (the morning summary email is gone)
    expect(await n(db, `select count(*)::int as n from public.job_runs where run_date = '2027-01-01' and status = 'succeeded'`)).toBe(5);
  });
});

describe("reminders: a client missing documents", () => {
  let db: PGlite;
  let clientId: string;
  let taskId: string;

  beforeAll(async () => {
    db = await createTestDb();
    const staff = await createUser(db, "staff", "s@test.local");
    await createUser(db, "head", "h@test.local");
    clientId = (await db.query<{ id: string }>(`insert into public.clients (legal_name, status, owner_id) values ('Silent Client LLC', 'active', $1) returning id`, [staff])).rows[0]?.id as string;
    await db.query(`insert into public.client_contacts (client_id, name, email, is_primary) values ($1, 'Finance', 'finance@silent.test', true)`, [clientId]);
    const service = (await db.query<{ id: string }>(`select id from public.services where code = 'CT-1.1'`)).rows[0]?.id;
    taskId = (
      await db.query<{ id: string }>(`select public.create_task($1::jsonb) as id`, [
        JSON.stringify({ client_id: clientId, service_id: service, assignee_id: staff, started_at: "2026-11-01", legal_deadline: "2027-02-01", legal_deadline_source: "manual" }),
      ])
    ).rows[0]?.id as string;
  });

  const clientReminders = () => n(db, `select count(*)::int as n from public.reminders where task_id = $1 and audience = 'client'`, [taskId]);
  const reminderEmails = () => n(db, `select count(*)::int as n from public.email_outbox where task_id = $1 and template_key = 'document_reminder'`, [taskId]);
  const status = async () => (await db.query<{ status: string }>(`select status from public.clients where id = $1`, [clientId])).rows[0]?.status;

  it("nothing on day 2", async () => {
    await runJobsAsRole(db, isoDate("2026-11-03"), { emailLive: false });
    expect(await clientReminders()).toBe(0);
  });

  it("a reminder on day 3", async () => {
    await runJobsAsRole(db, isoDate("2026-11-04"), { emailLive: false });
    expect(await clientReminders()).toBe(1);
    expect(await reminderEmails()).toBe(1);
    expect(await status()).toBe("active");
  });

  it("another on day 7, and running twice sends nothing more", async () => {
    await runJobsAsRole(db, isoDate("2026-11-08"), { emailLive: false });
    await runJobsAsRole(db, isoDate("2026-11-08"), { emailLive: false });
    await clearRunLog(db, "2026-11-08");
    await runJobsAsRole(db, isoDate("2026-11-08"), { emailLive: false });
    expect(await clientReminders()).toBe(2);
    expect(await reminderEmails()).toBe(2);
  });

  it('the last one on day 14, and then the client is marked "Not responding"', async () => {
    await runJobsAsRole(db, isoDate("2026-11-15"), { emailLive: false });
    expect(await clientReminders()).toBe(3);
    expect(await reminderEmails()).toBe(3);
    expect(await status()).toBe("not_responding");
    await runJobsAsRole(db, isoDate("2026-11-20"), { emailLive: false });
    expect(await clientReminders()).toBe(3);
  });

  it("nothing was sent: every email is held while EMAIL_LIVE is off", async () => {
    expect(await n(db, `select count(*)::int as n from public.email_outbox where status = 'held'`)).toBe(3);
    expect(await n(db, `select count(*)::int as n from public.email_outbox where status in ('queued', 'sent')`)).toBe(0);
  });

  it("staff are reminded too (14 and 7 days before the deadline, no update), once each", async () => {
    await runJobsAsRole(db, isoDate("2027-01-25"), { emailLive: false }); // 7 days before the deadline, no update for weeks
    await runJobsAsRole(db, isoDate("2027-02-02"), { emailLive: false }); // overdue
    const kinds = await db.query<{ kind: string; n: number }>(`select kind, count(*)::int as n from public.reminders where task_id = $1 and audience <> 'client' group by kind order by kind`, [taskId]);
    const map = Object.fromEntries(kinds.rows.map((r) => [r.kind, r.n]));
    expect(map.deadline_in_14).toBe(1);
    expect(map.deadline_in_7).toBe(1);
    // overdue work: the 08:00 job's "Overdue" notice (tests/db/task-notices.test.ts), not this job
    expect(map.overdue).toBeUndefined();
    expect(map.no_update).toBeGreaterThanOrEqual(1);
  });

  it("queues emails (instead of holding them) only when EMAIL_LIVE is on", async () => {
    await db.query(`update public.task_checklist set received = false where task_id = $1`, [taskId]);
    const other = (await db.query<{ id: string }>(`select public.create_task($1::jsonb) as id`, [
      JSON.stringify({ client_id: clientId, service_id: (await db.query<{ id: string }>(`select id from public.services where code = 'VAT-2.1'`)).rows[0]?.id, started_at: "2027-03-01" }),
    ])).rows[0]?.id;
    await runJobsAsRole(db, isoDate("2027-03-04"), { emailLive: true });
    expect(await n(db, `select count(*)::int as n from public.email_outbox where task_id = $1 and status = 'queued'`, [other])).toBe(1);
  });
});

describe("renewals: 30 days before expiry", () => {
  let db: PGlite;
  let owner: string;
  let clientId: string;
  let proposalId: string;

  beforeAll(async () => {
    db = await createTestDb();
    owner = await createUser(db, "staff", "owner@test.local");
    clientId = (
      await db.query<{ id: string }>(
        `insert into public.clients (legal_name, owner_id, status, trade_license_expiry) values ('Renewal Test LLC', $1, 'active', '2027-03-31') returning id`,
        [owner],
      )
    ).rows[0]?.id as string;
    await db.query(`insert into public.client_contacts (client_id, name, email, is_primary) values ($1, 'Amina', 'amina@example.test', true)`, [clientId]);
    // an accepted retainer that ends on 31 March 2027
    proposalId = (
      await db.query<{ id: string }>(
        `insert into public.proposals (client_id, status, payment_term, retainer_frequency, valid_until, vat_rate_bp, created_by) values ($1, 'draft', 'retainer', 'monthly', '2027-03-31', 500, $2) returning id`,
        [clientId, owner],
      )
    ).rows[0]?.id as string;
    await db.query(
      `insert into public.proposal_lines (proposal_id, service_id, description, quantity, unit_fee_fils, line_total_fils)
       select $1, id, 'Monthly bookkeeping review', 1, 100000, 100000 from public.services where code = 'VAT-2.4'`,
      [proposalId],
    );
    // like a person would: sent, then accepted
    await db.query(`update public.proposals set status = 'sent', sent_at = now() where id = $1`, [proposalId]);
    await db.query(`update public.proposals set status = 'accepted', accepted_at = now() where id = $1`, [proposalId]);
  }, 180_000);

  it("nothing 31 days before", async () => {
    await runJobsAsRole(db, isoDate("2027-02-28"), { emailLive: false });
    expect(await n(db, `select count(*)::int as n from public.reminders where kind in ('licence_renewal', 'retainer_renewal')`)).toBe(0);
  });

  it("30 days before: the client is reminded about the licence (held), the owner and the proposal's author are notified", async () => {
    await runJobsAsRole(db, isoDate("2027-03-01"), { emailLive: false });
    expect(await n(db, `select count(*)::int as n from public.reminders where client_id = $1 and kind = 'licence_renewal'`, [clientId])).toBe(1);
    expect(await n(db, `select count(*)::int as n from public.reminders where client_id = $1 and kind = 'retainer_renewal'`, [clientId])).toBe(1);
    expect(await n(db, `select count(*)::int as n from public.email_outbox where client_id = $1 and template_key = 'renewal_reminder' and status = 'held'`, [clientId])).toBe(1);
    expect(await n(db, `select count(*)::int as n from public.notifications where user_id = $1 and kind in ('licence_renewal', 'retainer_renewal')`, [owner])).toBe(2);
  });

  it("never twice, even on the following days", async () => {
    await runJobsAsRole(db, isoDate("2027-03-01"), { emailLive: false });
    await runJobsAsRole(db, isoDate("2027-03-02"), { emailLive: false });
    expect(await n(db, `select count(*)::int as n from public.reminders where kind in ('licence_renewal', 'retainer_renewal')`)).toBe(2);
    expect(await n(db, `select count(*)::int as n from public.email_outbox where template_key = 'renewal_reminder'`)).toBe(1);
  });
});
