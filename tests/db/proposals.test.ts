/** Phase 6: proposals in the database. */
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { loadJobContext } from "../../lib/jobs/context";
import { buildAcceptPlan, type PlanLine } from "../../lib/proposals/plan";
import { isoDate } from "../../lib/tax-rules/dates";
import { actAs, createTestDb, createUser, refused, runJobsAsRole } from "./harness";

let db: PGlite;
let staff: string;
let head: string;
let clientId: string;
const svc: Record<string, string> = {};

async function newProposal(term: string, lines: [string, number, number][]): Promise<string> {
  const id = (
    await actAs(db, staff, () =>
      db.query<{ id: string }>(`insert into public.proposals (client_id, payment_term, vat_rate_bp, valid_until) values ($1, $2, 500, '2026-12-31') returning id`, [clientId, term]),
    )
  ).rows[0]?.id as string;
  for (const [i, [code, qty, fee]] of lines.entries()) {
    await actAs(db, staff, () =>
      db.query(
        `insert into public.proposal_lines (proposal_id, service_id, description, quantity, unit_fee_fils, line_total_fils, sort_order) values ($1, $2, $3, $4, $5, $6, $7)`,
        [id, svc[code], code, qty, fee, qty * fee, i],
      ),
    );
  }
  return id;
}

async function plan(proposalId: string) {
  const lines = (
    await db.query<PlanLine>(
      `select l.id, l.service_id, s.code as service_code, s.short_name, l.description, l.quantity, l.unit_fee_fils::int, l.line_total_fils::int, s.recurrence_frequency
       from public.proposal_lines l join public.services s on s.id = l.service_id where l.proposal_id = $1 order by l.sort_order`,
      [proposalId],
    )
  ).rows;
  const p = (await db.query<{ ref_no: string; payment_term: "on_submission" }>(`select ref_no, payment_term from public.proposals where id = $1`, [proposalId])).rows[0];
  const ctx = await loadJobContext(db);
  const result = buildAcceptPlan({
    term: p?.payment_term ?? "on_submission",
    retainerFrequency: null,
    refNo: p?.ref_no ?? "",
    lines,
    client: { vat_tax_period: "quarterly", vat_period_start_month: 2, financial_year_end_month: 12, financial_year_end_day: 31 },
    today: isoDate("2026-11-22"),
    rules: ctx.rules,
    calendar: ctx.calendar,
  });
  if ("error" in result) throw new Error(result.error);
  return result;
}

beforeAll(async () => {
  db = await createTestDb();
  staff = await createUser(db, "staff", "s@test.local");
  head = await createUser(db, "head", "h@test.local");
  for (const s of (await db.query<{ code: string; id: string }>(`select code, id from public.services`)).rows) svc[s.code] = s.id;
  clientId = (
    await db.query<{ id: string }>(
      `insert into public.clients (legal_name, owner_id, vat_trn, vat_tax_period, vat_period_start_month, financial_year_end_month, financial_year_end_day)
       values ('Proposal Test LLC', $1, '100400000000999', 'quarterly', 2, 12, 31) returning id`,
      [staff],
    )
  ).rows[0]?.id as string;
  await db.query(`update public.settings set value = '100000'::jsonb where key = 'min_fee_for_approval_fils'`); // AED 1,000
});

describe("building a proposal", () => {
  it("CT return 5,000 + 4 × VAT returns 1,500: subtotal 11,000, VAT 550, total 11,550", async () => {
    const id = await newProposal("on_submission", [["CT-1.4", 1, 500_000], ["VAT-2.4", 4, 150_000]]);
    const p = (await db.query<{ subtotal_fils: string; vat_fils: string; total_fils: string; ref_no: string }>(`select subtotal_fils::text, vat_fils::text, total_fils::text, ref_no from public.proposals where id = $1`, [id])).rows[0];
    expect(p).toMatchObject({ subtotal_fils: "1100000", vat_fils: "55000", total_fils: "1155000" });
    expect(p?.ref_no).toMatch(/^FA-TAX-\d{4}-\d{4}$/);
  });

  it("can't be sent with a fee under the minimum until the Head approves it", async () => {
    const id = await newProposal("advance_100", [["VAT-2.1", 1, 75_000]]);
    await actAs(db, staff, async () => {
      expect(await refused(db.query(`update public.proposals set status = 'sent' where id = $1`, [id]))).toMatch(/must approve/);
      await db.query(`update public.proposals set status = 'pending_approval' where id = $1`, [id]);
      expect(await refused(db.query(`select public.approve_proposal($1)`, [id]))).toMatch(/Only the Head/);
    });
    await actAs(db, head, () => db.query(`select public.approve_proposal($1)`, [id]));
    await actAs(db, staff, () => db.query(`update public.proposals set status = 'sent' where id = $1`, [id]));
    const p = (await db.query<{ status: string; sent_at: string | null }>(`select status, sent_at from public.proposals where id = $1`, [id])).rows[0];
    expect(p?.status).toBe("sent");
    expect(p?.sent_at).not.toBeNull();
  });

  it("changing a fee after approval cancels the approval", async () => {
    const id = await newProposal("advance_100", [["VAT-2.1", 1, 80_000]]);
    await actAs(db, head, () => db.query(`select public.approve_proposal($1)`, [id]));
    await actAs(db, staff, () => db.query(`update public.proposal_lines set unit_fee_fils = 70000, line_total_fils = 70000 where proposal_id = $1`, [id]));
    const p = (await db.query<{ approved_by: string | null }>(`select approved_by from public.proposals where id = $1`, [id])).rows[0];
    expect(p?.approved_by).toBeNull();
  });
});

describe("accepting a proposal", () => {
  let id: string;
  it("creates the tasks, the repeats and the invoice records, in one go", async () => {
    id = await newProposal("on_submission", [["CT-1.4", 1, 500_000], ["VAT-2.4", 4, 150_000], ["VAT-2.1", 1, 350_000]]);
    await actAs(db, staff, () => db.query(`update public.proposals set status = 'sent' where id = $1`, [id]));
    const p = await plan(id);
    const res = await actAs(db, staff, () => db.query<{ r: { tasks: string[]; invoices: number } }>(`select public.accept_proposal($1, $2::jsonb) as r`, [id, JSON.stringify(p)]));
    // the registration, and the VAT return for Aug–Oct 2026 (ended, due 28 Nov 2026: created now)
    expect(res.rows[0]?.r.tasks).toHaveLength(2);
    expect(res.rows[0]?.r.invoices).toBe(6); // 1 CT + 4 VAT + 1 registration

    const recs = await db.query<{ id: string; code: string; frequency: string; next_run: string }>(
      `select r.id, s.code, r.frequency, r.next_run::text from public.recurrences r join public.services s on s.id = r.service_id where r.client_id = $1 order by s.code`,
      [clientId],
    );
    expect(recs.rows.map(({ id: _id, ...rest }) => rest)).toEqual([
      { code: "CT-1.4", frequency: "yearly", next_run: "2027-01-01" },
      { code: "VAT-2.4", frequency: "quarterly", next_run: "2027-02-01" },
    ]);
    const task = await db.query<{ code: string; assignee_id: string; items: number; period_label: string | null; legal_deadline: string | null; recurrence_id: string | null }>(
      `select s.code, t.assignee_id, t.period_label, t.legal_deadline::text, t.recurrence_id,
              (select count(*)::int from public.task_checklist k where k.task_id = t.id) as items
       from public.tasks t join public.services s on s.id = t.service_id where t.client_id = $1 order by s.code`,
      [clientId],
    );
    expect(task.rows[0]).toMatchObject({ code: "VAT-2.1", assignee_id: staff });
    expect(task.rows[0]?.items).toBeGreaterThan(0);
    expect(task.rows[1]).toMatchObject({ code: "VAT-2.4", period_label: "Aug–Oct 2026", legal_deadline: "2026-11-28", recurrence_id: recs.rows[1]?.id });
    expect(task.rows[1]?.items).toBeGreaterThan(0);
    const status = (await db.query<{ status: string }>(`select status from public.proposals where id = $1`, [id])).rows[0]?.status;
    expect(status).toBe("accepted");
  });

  it("can't be accepted twice", async () => {
    await actAs(db, staff, async () => {
      expect(await refused(db.query(`select public.accept_proposal($1, '{}'::jsonb)`, [id]))).toMatch(/Only a sent proposal/);
    });
  });

  it("on submission: submitting the registration makes its invoice ready to raise", async () => {
    const t = (await db.query<{ id: string }>(`select t.id from public.tasks t join public.services s on s.id = t.service_id where t.client_id = $1 and s.code = 'VAT-2.1'`, [clientId])).rows[0]?.id as string;
    const before = await db.query<{ raise_from: string | null }>(`select raise_from::text from public.invoices i join public.proposal_lines l on l.id = i.proposal_line_id join public.services s on s.id = l.service_id where s.code = 'VAT-2.1' and i.proposal_id = $1`, [id]);
    expect(before.rows[0]?.raise_from).toBeNull();
    // a registration has no "Filed" stage: its submission is "Submitted"
    await db.query(`update public.tasks set stage = 'Submitted', status = 'with_fta' where id = $1`, [t]);
    const inv = await db.query<{ task_id: string | null; raise_from: string | null }>(
      `select i.task_id, i.raise_from::text from public.invoices i join public.proposal_lines l on l.id = i.proposal_line_id join public.services s on s.id = l.service_id where s.code = 'VAT-2.1' and i.proposal_id = $1`,
      [id],
    );
    expect(inv.rows[0]?.task_id).toBe(t);
    expect(inv.rows[0]?.raise_from).not.toBeNull();
  });

  it("renews into next year's draft with the same services and fees", async () => {
    const newId = (await actAs(db, staff, () => db.query<{ id: string }>(`select public.renew_proposal($1, '2027-12-31') as id`, [id]))).rows[0]?.id;
    const p = (await db.query<{ status: string; renewed_from_id: string; total_fils: string }>(`select status, renewed_from_id, total_fils::text from public.proposals where id = $1`, [newId])).rows[0];
    expect(p).toMatchObject({ status: "draft", renewed_from_id: id, total_fils: String(1_450_000 + 72_500) });
  });
});

describe("work that triggers invoices", () => {
  it("50/50: the second half becomes ready when the draft goes to the client; on submission: when the return is filed", async () => {
    const id = await newProposal("split_50_50", [["VAT-2.4", 1, 150_001]]);
    await actAs(db, staff, () => db.query(`update public.proposals set status = 'sent' where id = $1`, [id]));
    await actAs(db, staff, async () => db.query(`select public.accept_proposal($1, $2::jsonb)`, [id, JSON.stringify(await plan(id))]));
    const inv = await db.query<{ trigger_event: string; raise_from: string | null; amount_fils: string }>(`select trigger_event, raise_from::text, amount_fils::text from public.invoices where proposal_id = $1 order by trigger_event`, [id]);
    expect(inv.rows.map((r) => [r.trigger_event, r.amount_fils, r.raise_from !== null])).toEqual([
      ["acceptance", "75000", true],
      ["draft_sent", "75001", false],
    ]);
    // the VAT return for the quarter that has ended (Aug–Oct 2026, due 28 Nov) was created on acceptance, linked to the repeat
    const line = (await db.query<{ id: string }>(`select id from public.proposal_lines where proposal_id = $1`, [id])).rows[0]?.id;
    const rec = (await db.query<{ id: string }>(`select id from public.recurrences where proposal_line_id = $1`, [line])).rows[0]?.id;
    const task = (await db.query<{ id: string }>(`select id from public.tasks where recurrence_id = $1 and period_start = '2026-08-01'`, [rec])).rows[0]?.id;
    const t = await db.query<{ proposal_line_id: string }>(`select proposal_line_id from public.tasks where id = $1`, [task]);
    expect(t.rows[0]?.proposal_line_id).toBe(line);
    await db.query(`update public.tasks set draft_sent_at = now() where id = $1`, [task]);
    const after = await db.query<{ raise_from: string | null; task_id: string | null }>(`select raise_from::text, task_id from public.invoices where proposal_id = $1 and trigger_event = 'draft_sent'`, [id]);
    expect(after.rows[0]?.raise_from).not.toBeNull();
    expect(after.rows[0]?.task_id).toBe(task);
  });

  it("on submission: filing a return makes one of its invoices ready", async () => {
    const id = await newProposal("on_submission", [["CT-1.4", 1, 400_000]]);
    await actAs(db, staff, () => db.query(`update public.proposals set status = 'sent' where id = $1`, [id]));
    await actAs(db, staff, async () => db.query(`select public.accept_proposal($1, $2::jsonb)`, [id, JSON.stringify(await plan(id))]));
    const line = (await db.query<{ id: string }>(`select id from public.proposal_lines where proposal_id = $1`, [id])).rows[0]?.id;
    const task = (await db.query<{ id: string }>(`select public.create_task($1::jsonb) as id`, [JSON.stringify({ client_id: clientId, service_id: svc["CT-1.4"] })])).rows[0]?.id;
    await db.query(`update public.tasks set proposal_line_id = $2, reviewer_signed_off_at = now() where id = $1`, [task, line]);
    // a CT return is filed only with its calculation approved
    await db.query(
      `insert into public.calculations (task_id, type, version, workspace_json, result_json, status, reviewed_by, reviewed_at) values ($1, 'ct', 1, '{}', '{"final": true}', 'approved', $2, now())`,
      [task, staff],
    );
    await db.query(`update public.tasks set stage = 'Filed', status = 'done', filed_at = now() where id = $1`, [task]);
    const inv = await db.query<{ raise_from: string | null }>(`select raise_from::text from public.invoices where proposal_id = $1`, [id]);
    expect(inv.rows[0]?.raise_from).not.toBeNull();
  });
});

describe("the tracker: past its 'valid until' date, a sent proposal becomes Expired", () => {
  it("the daily job expires sent proposals past their date, tells the author, and leaves the rest", async () => {
    const stale = await newProposal("advance_100", [["VAT-2.2", 1, 400_000]]);
    const fresh = await newProposal("advance_100", [["VAT-2.2", 1, 400_000]]);
    const draft = await newProposal("advance_100", [["VAT-2.2", 1, 400_000]]);
    await db.query(`update public.proposals set valid_until = '2027-01-15' where id = $1`, [fresh]);
    for (const id of [stale, fresh]) await actAs(db, staff, () => db.query(`update public.proposals set status = 'sent' where id = $1`, [id]));

    await runJobsAsRole(db, isoDate("2027-01-01"), { emailLive: false }); // stale's date (31 Dec 2026) has passed
    const status = async (id: string) => (await db.query<{ status: string }>(`select status from public.proposals where id = $1`, [id])).rows[0]?.status;
    expect(await status(stale)).toBe("expired");
    expect(await status(fresh)).toBe("sent");
    expect(await status(draft)).toBe("draft");
    const ref = (await db.query<{ ref_no: string }>(`select ref_no from public.proposals where id = $1`, [stale])).rows[0]?.ref_no;
    const note = await db.query<{ title: string }>(`select title from public.notifications where user_id = $1 and kind = 'proposal_expired'`, [staff]);
    // (an earlier test's sent proposal is past its date too, so it expired as well)
    expect(note.rows.map((r) => r.title)).toContain(`Proposal ${ref} expired`);
    const fresRef = (await db.query<{ ref_no: string }>(`select ref_no from public.proposals where id = $1`, [fresh])).rows[0]?.ref_no;
    expect(note.rows.map((r) => r.title)).not.toContain(`Proposal ${fresRef} expired`);
  });
});
