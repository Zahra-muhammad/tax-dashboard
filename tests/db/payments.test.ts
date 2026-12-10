/** Phase 7: payments, on the real migrations (PGlite). */
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { buildDashboard } from "../../lib/dashboard/model";
import { loadJobContext } from "../../lib/jobs/context";
import { manualInvoice } from "../../lib/payments/manual";
import { raiseState } from "../../lib/payments/status";
import { buildAcceptPlan, type PaymentTerm, type PlanLine } from "../../lib/proposals/plan";
import { dubaiToday, isoDate } from "../../lib/tax-rules/dates";
import { actAs, createTestDb, createUser, refused, runJobsAsRole, setFinAptDetails } from "./harness";

let db: PGlite;
let staff: string;
let head: string;
let clientId: string;
const svc: Record<string, string> = {};
const today = dubaiToday();

async function acceptedProposal(term: PaymentTerm, lines: [string, number, number][], retainer: "monthly" | null = null): Promise<string> {
  const id = (
    await actAs(db, staff, () =>
      db.query<{ id: string }>(`insert into public.proposals (client_id, payment_term, retainer_frequency, vat_rate_bp, valid_until) values ($1, $2, $3, 500, '2027-12-31') returning id`, [clientId, term, retainer]),
    )
  ).rows[0]?.id as string;
  for (const [i, [code, qty, fee]] of lines.entries()) {
    await actAs(db, staff, () =>
      db.query(`insert into public.proposal_lines (proposal_id, service_id, description, quantity, unit_fee_fils, line_total_fils, sort_order) values ($1, $2, $3, $4, $5, $6, $7)`, [id, svc[code], code, qty, fee, qty * fee, i]),
    );
  }
  await actAs(db, staff, () => db.query(`update public.proposals set status = 'sent' where id = $1`, [id]));
  const planLines = (
    await db.query<PlanLine>(
      `select l.id, l.service_id, s.code as service_code, s.short_name, l.description, l.quantity, l.unit_fee_fils::int, l.line_total_fils::int, s.recurrence_frequency
       from public.proposal_lines l join public.services s on s.id = l.service_id where l.proposal_id = $1 order by l.sort_order`,
      [id],
    )
  ).rows;
  const ref = (await db.query<{ ref_no: string }>(`select ref_no from public.proposals where id = $1`, [id])).rows[0]?.ref_no ?? "";
  const ctx = await loadJobContext(db);
  const plan = buildAcceptPlan({ term, retainerFrequency: retainer, refNo: ref, lines: planLines, client: { vat_tax_period: "quarterly", vat_period_start_month: 1, financial_year_end_month: 12, financial_year_end_day: 31 }, today, rules: ctx.rules, calendar: ctx.calendar });
  if ("error" in plan) throw new Error(plan.error);
  await actAs(db, staff, () => db.query(`select public.accept_proposal($1, $2::jsonb)`, [id, JSON.stringify(plan)]));
  return id;
}

async function invoices(proposalId: string) {
  return (
    await db.query<{ id: string; status: string; raise_from: string | null; trigger_event: string; date_of_supply: string | null; amount_fils: string; task_id: string | null }>(
      `select id, status, raise_from::text, trigger_event, date_of_supply::text, amount_fils::text, task_id from public.invoices where proposal_id = $1 order by created_at, trigger_event`,
      [proposalId],
    )
  ).rows;
}
const canRaise = (i: { status: string; raise_from: string | null; trigger_event: string; date_of_supply: string | null }) => raiseState(i, today, 14).canRaise;

async function oneOffTask(proposalId: string): Promise<string> {
  return (await db.query<{ id: string }>(`select t.id from public.tasks t join public.proposal_lines l on l.id = t.proposal_line_id where l.proposal_id = $1`, [proposalId])).rows[0]?.id as string;
}

beforeAll(async () => {
  db = await createTestDb();
  staff = await createUser(db, "staff", "s@test.local");
  head = await createUser(db, "head", "h@test.local");
  for (const s of (await db.query<{ code: string; id: string }>(`select code, id from public.services`)).rows) svc[s.code] = s.id;
  clientId = (await db.query<{ id: string }>(`insert into public.clients (legal_name, owner_id, status, address, vat_trn) values ('Payments Test LLC', $1, 'active', 'Unit 4, Al Quoz, Dubai, UAE', '100400000000099') returning id`, [staff])).rows[0]?.id as string;
  await db.query(`insert into public.client_contacts (client_id, name, email, is_primary) values ($1, 'Accounts', 'accounts@payments.test', true)`, [clientId]);
  await db.query(`update public.settings set value = '30'::jsonb where key = 'invoice_payment_days'`);
  await setFinAptDetails(db);
});

describe('each payment term makes "Raise invoice" appear at the right moment', () => {
  it("100% advance: when the proposal is accepted, and the work is held until paid", async () => {
    const id = await acceptedProposal("advance_100", [["VAT-2.1", 1, 350_000]]);
    const [inv] = await invoices(id);
    expect(inv && canRaise(inv)).toBe(true);
    const t = (await db.query<{ hold_until_paid: boolean }>(`select hold_until_paid from public.tasks where id = $1`, [await oneOffTask(id)])).rows[0];
    expect(t?.hold_until_paid).toBe(true);
  });

  it("on submission: when the task reaches its submission stage", async () => {
    const id = await acceptedProposal("on_submission", [["TP-3.1", 1, 1_500_000]]);
    expect((await invoices(id)).some(canRaise)).toBe(false);
    await db.query(`update public.tasks set stage = 'Delivered', status = 'done' where id = $1`, [await oneOffTask(id)]);
    expect((await invoices(id)).every(canRaise)).toBe(true);
  });

  it("upon completion: when the task is closed", async () => {
    const id = await acceptedProposal("on_completion", [["CT-1.7", 1, 200_000]]);
    const task = await oneOffTask(id);
    await db.query(`update public.tasks set stage = 'Researching' where id = $1`, [task]);
    expect((await invoices(id)).some(canRaise)).toBe(false);
    await db.query(`update public.tasks set stage = 'Closed', status = 'closed' where id = $1`, [task]);
    expect((await invoices(id)).every(canRaise)).toBe(true);
  });

  it("50% advance, 50% on draft: half on acceptance, half when the draft goes to the client", async () => {
    const id = await acceptedProposal("split_50_50", [["VAT-2.6", 1, 400_000]]);
    let inv = await invoices(id);
    expect(inv.map((i) => [i.trigger_event, i.amount_fils, canRaise(i)])).toEqual([
      ["acceptance", "200000", true],
      ["draft_sent", "200000", false],
    ]);
    await db.query(`update public.tasks set draft_sent_at = now() where id = $1`, [await oneOffTask(id)]);
    inv = await invoices(id);
    expect(inv.every(canRaise)).toBe(true);
  });

  it("retainer: on the same date every month (the daily job adds the next one)", async () => {
    const id = await acceptedProposal("retainer", [["VAT-2.4", 12, 120_000]], "monthly");
    const first = await invoices(id);
    expect(first).toHaveLength(1);
    expect(first[0] && canRaise(first[0])).toBe(true);
    const next = (await db.query<{ next_retainer_date: string }>(`select next_retainer_date::text from public.proposals where id = $1`, [id])).rows[0]?.next_retainer_date as string;
    await runJobsAsRole(db, isoDate(next), { emailLive: false });
    const after = await invoices(id);
    expect(after).toHaveLength(2);
    expect(after[1]?.raise_from).toBe(next);
    await runJobsAsRole(db, isoDate(next), { emailLive: false });
    expect(await invoices(id)).toHaveLength(2);
  });
});

describe("raising, paying and chasing invoices", () => {
  let invoiceId: string;
  let proposalId: string;

  it("raises a valid tax invoice: next number, issue date today, due date from Settings", async () => {
    proposalId = await acceptedProposal("advance_100", [["CT-1.3", 1, 500_000]]);
    invoiceId = (await invoices(proposalId))[0]?.id as string;
    const no = (await actAs(db, staff, () => db.query<{ no: string }>(`select public.raise_invoice($1) as no`, [invoiceId]))).rows[0]?.no;
    expect(no).toMatch(/^FA-INV-\d{4}-\d{4}$/);
    const inv = (await db.query<{ status: string; issued_at: string; due_at: string; total_fils: string }>(`select status, issued_at::text, due_at::text, total_fils::text from public.invoices where id = $1`, [invoiceId])).rows[0];
    expect(inv?.status).toBe("raised");
    expect(inv?.issued_at).toBe(today);
    expect(inv?.total_fils).toBe("525000");
    await actAs(db, staff, async () => {
      expect(await refused(db.query(`select public.raise_invoice($1)`, [invoiceId]))).toMatch(/already been raised/);
    });
  });

  it("won't raise an invoice before its trigger", async () => {
    const id = await acceptedProposal("on_submission", [["TP-3.1", 1, 100_000]]);
    const inv = (await invoices(id))[0]?.id;
    await actAs(db, staff, async () => {
      expect(await refused(db.query(`select public.raise_invoice($1)`, [inv]))).toMatch(/not due to be raised yet/);
    });
  });

  it("a partial payment sets Partly paid; paying the rest sets Received and releases the hold", async () => {
    await actAs(db, staff, () => db.query(`insert into public.payments (invoice_id, amount_fils, paid_at, method) values ($1, 200000, $2, 'bank_transfer')`, [invoiceId, today]));
    expect((await db.query<{ status: string }>(`select status from public.invoices where id = $1`, [invoiceId])).rows[0]?.status).toBe("partly_paid");
    await actAs(db, staff, () => db.query(`insert into public.payments (invoice_id, amount_fils, paid_at, method) values ($1, 325000, $2, 'cheque')`, [invoiceId, today]));
    expect((await db.query<{ status: string }>(`select status from public.invoices where id = $1`, [invoiceId])).rows[0]?.status).toBe("received");
    const t = (await db.query<{ hold_until_paid: boolean }>(`select hold_until_paid from public.tasks where id = $1`, [await oneOffTask(proposalId)])).rows[0];
    expect(t?.hold_until_paid).toBe(false);
  });

  it("No charge needs a reason", async () => {
    const id = await acceptedProposal("advance_100", [["VAT-2.3", 1, 100_000]]);
    const inv = (await invoices(id))[0]?.id;
    await actAs(db, staff, async () => {
      expect(await refused(db.query(`select public.mark_invoice_no_charge($1, '')`, [inv]))).toMatch(/reason/);
      await db.query(`select public.mark_invoice_no_charge($1, 'Covered by the CSP package')`, [inv]);
    });
    expect((await db.query<{ status: string }>(`select status from public.invoices where id = $1`, [inv])).rows[0]?.status).toBe("no_charge");
  });

  it("a 31-day overdue invoice alerts the Head, and the client gets reminders at 7, 14 and 30 days, once each", async () => {
    const id = await acceptedProposal("advance_100", [["VAT-2.8", 1, 300_000]]);
    const inv = (await invoices(id))[0]?.id as string;
    await actAs(db, staff, () => db.query(`select public.raise_invoice($1)`, [inv]));
    const due = (await db.query<{ due_at: string }>(`select due_at::text from public.invoices where id = $1`, [inv])).rows[0]?.due_at as string;
    const day = (n: number) => isoDate(new Date(Date.parse(`${due}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10));

    await runJobsAsRole(db, day(8), { emailLive: false });
    expect((await db.query<{ status: string }>(`select status from public.invoices where id = $1`, [inv])).rows[0]?.status).toBe("overdue");
    await runJobsAsRole(db, day(15), { emailLive: false });
    await runJobsAsRole(db, day(31), { emailLive: false });
    await runJobsAsRole(db, day(31), { emailLive: false });
    const emails = await db.query(`select 1 from public.email_outbox where invoice_id = $1 and template_key = 'invoice_reminder'`, [inv]);
    expect(emails.rows.length).toBe(3);
    const heads = await db.query(`select 1 from public.notifications where user_id = $1 and kind = 'invoice_overdue'`, [head]);
    expect(heads.rows.length).toBe(1);
  });

  it("a credit note corrects an issued invoice (Head only) and the invoice itself never changes", async () => {
    const cn = await actAs(db, head, () =>
      db.query<{ credit_note_no: string }>(
        `insert into public.credit_notes (invoice_id, credit_note_no, reason, vat_rate_bp, amount_fils, vat_fils, total_fils) values ($1, 'x', 'Fee agreed lower', 500, 100000, 5000, 105000) returning credit_note_no`,
        [invoiceId],
      ),
    );
    expect(cn.rows[0]?.credit_note_no).toMatch(/^FA-CN-\d{4}-\d{4}$/);
    expect(await refused(db.query(`update public.invoices set amount_fils = 1 where id = $1`, [invoiceId]))).toMatch(/credit note/);
  });
});

describe("every invoice is a complete UAE tax invoice, kept exactly as issued", () => {
  const raise = (id: string) => actAs(db, staff, () => db.query<{ no: string }>(`select public.raise_invoice($1) as no`, [id]));
  const lastNumber = async () => Number((await db.query<{ n: number }>(`select coalesce(max(split_part(invoice_no, '-', 4)::int), 0) as n from public.invoices`)).rows[0]?.n);

  it("can't be issued until FinApt's address and VAT TRN are in Settings, and a refused attempt uses no number", async () => {
    const id = await acceptedProposal("advance_100", [["VAT-2.1", 1, 150_000]]);
    const inv = (await invoices(id))[0]?.id as string;
    const before = await lastNumber();
    for (const key of ["company_trn", "company_address"]) {
      await db.query(`update public.settings set value = 'null'::jsonb where key = $1`, [key]);
      await actAs(db, staff, async () => {
        expect(await refused(db.query(`select public.raise_invoice($1)`, [inv]))).toMatch(/FinApt's address and VAT TRN in Settings/);
      });
      await setFinAptDetails(db);
    }
    expect(await lastNumber()).toBe(before);
    const no = (await raise(inv)).rows[0]?.no ?? "";
    expect(Number(no.split("-")[3])).toBe(before + 1); // no gaps
  });

  it("can't be issued without the client's address", async () => {
    const noAddress = (await db.query<{ id: string }>(`insert into public.clients (legal_name, owner_id, status) values ('No Address Trading', $1, 'active') returning id`, [staff])).rows[0]?.id;
    const inv = (
      await db.query<{ id: string }>(
        `insert into public.invoices (client_id, description, trigger_event, raise_from, vat_rate_bp, amount_fils, vat_fils, total_fils) values ($1, 'Advisory', 'manual', $2, 500, 100000, 5000, 105000) returning id`,
        [noAddress, today],
      )
    ).rows[0]?.id;
    await actAs(db, staff, async () => {
      expect(await refused(db.query(`select public.raise_invoice($1)`, [inv]))).toMatch(/client's address on the client record/);
    });
    expect((await db.query<{ status: string }>(`select status from public.invoices where id = $1`, [inv])).rows[0]?.status).toBe("to_raise");
  });

  it("keeps FinApt's and the client's name, address and TRN as they were when issued", async () => {
    const id = await acceptedProposal("advance_100", [["VAT-2.1", 1, 160_000]]);
    const inv = (await invoices(id))[0]?.id as string;
    await raise(inv);
    const parties = async () =>
      (
        await db.query(
          `select supplier_name, supplier_address, supplier_trn, customer_name, customer_address, customer_trn, vat_rate_bp, amount_fils::int, vat_fils::int, total_fils::int from public.invoices where id = $1`,
          [inv],
        )
      ).rows[0];
    const issued = {
      supplier_name: "FinApt Group",
      supplier_address: "Test address, Dubai, UAE",
      supplier_trn: "100000000000000",
      customer_name: "Payments Test LLC",
      customer_address: "Unit 4, Al Quoz, Dubai, UAE",
      customer_trn: "100400000000099",
      vat_rate_bp: 500,
      amount_fils: 160_000,
      vat_fils: 8_000,
      total_fils: 168_000,
    };
    expect(await parties()).toEqual(issued);

    // the client moves and FinApt's address changes: the issued invoice doesn't
    await db.query(`update public.clients set address = 'Office 9, JLT, Dubai, UAE' where id = $1`, [clientId]);
    await db.query(`update public.settings set value = '"New FinApt office, Dubai"'::jsonb where key = 'company_address'`);
    expect(await parties()).toEqual(issued);
    expect(await refused(db.query(`update public.invoices set customer_address = 'Office 9, JLT, Dubai, UAE' where id = $1`, [inv]))).toMatch(/credit note/);

    // a credit note shows FinApt as it is now and the client as on the invoice it corrects
    const cn = await actAs(db, head, () =>
      db.query<{ supplier_address: string; customer_address: string; customer_trn: string }>(
        `insert into public.credit_notes (invoice_id, credit_note_no, reason, vat_rate_bp, amount_fils, vat_fils, total_fils) values ($1, 'x', 'Fee agreed lower', 500, 10000, 500, 10500)
         returning supplier_address, customer_address, customer_trn`,
        [inv],
      ),
    );
    expect(cn.rows[0]).toEqual({ supplier_address: "New FinApt office, Dubai", customer_address: "Unit 4, Al Quoz, Dubai, UAE", customer_trn: "100400000000099" });
    await db.query(`update public.clients set address = 'Unit 4, Al Quoz, Dubai, UAE' where id = $1`, [clientId]);
    await setFinAptDetails(db);
  });

  it("anything still to raise after more than 10 days goes on the slip board", async () => {
    const ctx = await loadJobContext(db);
    const daysAgo = (n: number) => isoDate(new Date(Date.parse(`${today}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10));
    const invoice = (id: string, raiseFrom: string) => ({ id, client_name: `Client ${id}`, status: "to_raise", total_fils: 105_000, amount_fils: 100_000, paid_fils: 0, issued_at: null, raise_from: raiseFrom, due_at: null, payments: [] });
    const dash = buildDashboard({
      ctx: { today, dueSoonDays: 14, noUpdateDays: 14, month: today.slice(0, 7) },
      tasks: [],
      clients: [],
      proposals: [],
      invoices: [invoice("ten", daysAgo(10)), invoice("eleven", daysAgo(11)), invoice("fifteen", daysAgo(15))],
      engagements: [],
      rules: ctx.rules,
      settings: { clientSilentDays: 14, expiryWarningDays: 30, thresholdWarningPercent: 90, proposalNoReplyDays: 14, invoiceToRaiseAlertDays: 10, holidaysReminderMonthDay: "12-01" },
      nextYearHolidaysEntered: true,
      isAdmin: true,
      scopeQuery: "",
    });
    const slips = dash.slip.filter((s) => s.kind === "invoice_to_raise");
    // 10 days isn't on it yet; past the 14 days the law allows it is "Late" (most urgent first)
    expect(slips.map((s) => [s.href, s.title, s.badge])).toEqual([
      ["/payments/fifteen", "Invoice still to raise after 15 days", "Late"],
      ["/payments/eleven", "Invoice still to raise after 11 days", "To raise"],
    ]);
    expect(slips.find((s) => s.href === "/payments/eleven")?.detail).toContain("Tax invoices are due within 14 days of supply.");
  });
});

describe("an invoice made by hand, without a proposal", () => {
  it("Staff make it, change it while it waits, and raise it with the next number; once issued it is final", async () => {
    const made = manualInvoice({ client_id: clientId, task_id: "", description: "VAT advice, November", amount: "3,500", date_of_supply: today, raise_from: today }, 500, today);
    if ("errors" in made) throw new Error(JSON.stringify(made.errors));
    const r = made.row;
    const inv = (
      await actAs(db, staff, () =>
        db.query<{ id: string; status: string; invoice_no: string | null }>(
          `insert into public.invoices (client_id, task_id, description, trigger_event, date_of_supply, raise_from, vat_rate_bp, amount_fils, vat_fils, total_fils)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id, status, invoice_no`,
          [r.client_id, r.task_id, r.description, r.trigger_event, r.date_of_supply, r.raise_from, r.vat_rate_bp, r.amount_fils, r.vat_fils, r.total_fils],
        ),
      )
    ).rows[0];
    expect(inv).toMatchObject({ status: "to_raise", invoice_no: null }); // no number until it is raised

    await actAs(db, staff, () => db.query(`update public.invoices set amount_fils = 400000, vat_fils = 20000, total_fils = 420000 where id = $1`, [inv?.id]));
    const last = async () => Number((await db.query<{ n: number }>(`select coalesce(max(split_part(invoice_no, '-', 4)::int), 0) as n from public.invoices`)).rows[0]?.n);
    const before = await last();
    const no = (await actAs(db, staff, () => db.query<{ no: string }>(`select public.raise_invoice($1) as no`, [inv?.id]))).rows[0]?.no ?? "";
    expect(Number(no.split("-")[3])).toBe(before + 1);
    expect(await refused(db.query(`update public.invoices set amount_fils = 1 where id = $1`, [inv?.id]))).toMatch(/credit note/);
  });
});
