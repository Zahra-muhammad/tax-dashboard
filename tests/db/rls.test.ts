/**
 * Row Level Security and database rules, tested on the real migrations.
 * Every forbidden action is attempted as a logged-in Staff member (exactly as a
 * direct API call would do it) and must be refused by the database itself.
 */
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { actAs, createTestDb, createUser, refused, setFinAptDetails } from "./harness";

let db: PGlite;
let admin: string;
let head: string;
let staff: string;
let staff2: string;
let clientId: string;
let ctReturnServiceId: string;
let pillarTwoServiceId: string;
let myTaskId: string;
let otherTaskId: string;
let ruleId: string;
let issuedInvoiceId: string;

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const res = await db.query<T>(sql, params);
  const row = res.rows[0];
  if (row === undefined) throw new Error(`no row for: ${sql}`);
  return row;
}

beforeAll(async () => {
  db = await createTestDb();
  admin = await createUser(db, "admin", "admin@test.local", "Admin User");
  head = await createUser(db, "head", "head@test.local", "Head User");
  staff = await createUser(db, "staff", "staff@test.local", "Staff One");
  staff2 = await createUser(db, "staff", "staff2@test.local", "Staff Two");

  ctReturnServiceId = (await one<{ id: string }>(`select id from public.services where code = 'CT-1.4'`)).id;
  pillarTwoServiceId = (await one<{ id: string }>(`select id from public.services where code = 'P2-4.1'`)).id;
  clientId = (
    await one<{ id: string }>(
      `insert into public.clients (legal_name, owner_id, status, address) values ('Test Trading LLC', $1, 'active', 'Office 1, Dubai, UAE') returning id`,
      [staff],
    )
  ).id;
  await setFinAptDetails(db);
  myTaskId = (
    await one<{ id: string }>(
      `insert into public.tasks (client_id, service_id, stage, assignee_id) values ($1, $2, 'Data', $3) returning id`,
      [clientId, ctReturnServiceId, staff],
    )
  ).id;
  otherTaskId = (
    await one<{ id: string }>(
      `insert into public.tasks (client_id, service_id, stage, assignee_id) values ($1, $2, 'Data', $3) returning id`,
      [clientId, ctReturnServiceId, staff2],
    )
  ).id;
  ruleId = (await one<{ id: string }>(`select id from public.tax_rules where key = 'ct.rate.standard'`)).id;
});

describe("anonymous visitors", () => {
  it("can't read anything", async () => {
    await actAs(db, null, async () => {
      expect(await refused(db.query(`select * from public.clients`))).toMatch(/permission denied/);
      expect(await refused(db.query(`select * from public.settings`))).toMatch(/permission denied/);
      expect(await refused(db.query(`select * from public.tax_rules`))).toMatch(/permission denied/);
    });
  });
});

describe("Staff: forbidden actions are refused", () => {
  it("can read settings but can't change them, directly or through the function", async () => {
    await actAs(db, staff, async () => {
      const read = await db.query(`select key from public.settings`);
      expect(read.rows.length).toBeGreaterThan(0);
      expect(await refused(db.query(`update public.settings set value = '99' where key = 'due_soon_days'`))).toMatch(
        /row-level security/,
      );
      expect(await refused(db.query(`select public.update_setting('due_soon_days', '99'::jsonb)`))).toMatch(
        /Only an Admin can change settings/,
      );
      expect(
        await refused(db.query(`insert into public.settings (key, value, label) values ('x', '1', 'x')`)),
      ).toMatch(/row-level security/);
    });
    const after = await one<{ value: number }>(`select value from public.settings where key = 'due_soon_days'`);
    expect(after.value).toBe(14);
  });

  it("can't change, add or confirm tax rules", async () => {
    await actAs(db, staff, async () => {
      expect(
        await refused(db.query(`update public.tax_rules set confirmed_by_tax_team = true where id = $1`, [ruleId])),
      ).toMatch(/row-level security/);
      expect(
        await refused(
          db.query(`select public.create_tax_rule_version('ct.rate.standard', '1000', '2027-01-01', 'test')`),
        ),
      ).toMatch(/Only an Admin/);
      expect(
        await refused(
          db.query(
            `insert into public.tax_rules (key, category, name, value, unit, legal_reference, effective_from)
             values ('x.y', 'CT', 'x', '1', 'count', 'x', '2030-01-01')`,
          ),
        ),
      ).toMatch(/row-level security/);
    });
  });

  it("can't change services, fees, trackers or public holidays", async () => {
    await actAs(db, staff, async () => {
      expect(
        await refused(db.query(`update public.services set default_fee_fils = 1 where id = $1`, [ctReturnServiceId])),
      ).toMatch(/row-level security/);
      expect(await refused(db.query(`update public.services set enabled = true where id = $1`, [pillarTwoServiceId]))).toMatch(
        /row-level security/,
      );
      expect(
        await refused(db.query(`insert into public.public_holidays (date, name) values ('2026-12-02', 'Test')`)),
      ).toMatch(/row-level security/);
      expect(await refused(db.query(`update public.tracker_types set expected_days = 1`))).toMatch(/row-level security/);
    });
  });

  it("can't delete anything", async () => {
    await actAs(db, staff, async () => {
      for (const table of ["clients", "tasks", "proposals", "payments", "invoices", "settings", "tax_rules", "audit_log"]) {
        expect(await refused(db.query(`delete from public.${table}`)), table).toMatch(/permission denied/);
      }
    });
  });

  it("can't archive or restore a client", async () => {
    await actAs(db, staff, async () => {
      expect(
        await refused(db.query(`update public.clients set archived_at = now() where id = $1`, [clientId])),
      ).toMatch(/Only the Head of department or an Admin can archive/);
    });
  });

  it("can't hand a client to another owner", async () => {
    await actAs(db, staff, async () => {
      expect(
        await refused(db.query(`update public.clients set owner_id = $1 where id = $2`, [staff2, clientId])),
      ).toMatch(/change a client's owner/);
    });
  });

  it("can't read full Emirates ID / passport numbers directly", async () => {
    await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [admin]);
    await db.query(`select public.set_client_identity($1, '784-1990-1234567-1', 'N1234567')`, [clientId]);
    await actAs(db, staff, async () => {
      expect(await refused(db.query(`select * from public.client_identity`))).toMatch(/permission denied/);
      const masked = await db.query<{ emirates_id_masked: string; passport_masked: string }>(
        `select emirates_id_masked, passport_masked from public.clients where id = $1`,
        [clientId],
      );
      expect(masked.rows[0]).toEqual({ emirates_id_masked: "784-****-****-71", passport_masked: "******567" });
    });
  });

  it("can see a full number through reveal_client_identity, and the view is logged", async () => {
    await actAs(db, staff, async () => {
      const res = await db.query<{ emirates_id_no: string }>(`select * from public.reveal_client_identity($1)`, [
        clientId,
      ]);
      expect(res.rows[0]?.emirates_id_no).toBe("784-1990-1234567-1");
    });
    const log = await db.query(
      `select 1 from public.audit_log where entity = 'clients' and entity_id = $1 and action = 'view_pii' and user_id = $2`,
      [clientId, staff],
    );
    expect(log.rows.length).toBe(1);
  });

  it("never sees full identity numbers in the audit log", async () => {
    const res = await db.query<{ after: Record<string, string> }>(
      `select after from public.audit_log where entity = 'client_identity'`,
    );
    const text = JSON.stringify(res.rows);
    expect(text).not.toContain("1234567");
    expect(text).toContain("784-****-****-71");
  });

  it("can't read the saved emails, job runs, login attempts or document counters", async () => {
    await db.query(
      `insert into public.email_outbox (to_addresses, subject, html) values (array['client@example.com'], 's', 'h')`,
    );
    await actAs(db, staff, async () => {
      expect((await db.query(`select * from public.email_outbox`)).rows.length).toBe(0);
      expect((await db.query(`select * from public.job_runs`)).rows.length).toBe(0);
      expect(await refused(db.query(`select * from public.login_attempts`))).toMatch(/permission denied/);
      expect(await refused(db.query(`select * from public.number_counters`))).toMatch(/permission denied/);
      expect(await refused(db.query(`select public.next_document_number('invoice', 2026)`))).toMatch(
        /permission denied/,
      );
    });
  });

  it("can't edit the audit log", async () => {
    await actAs(db, staff, async () => {
      expect(await refused(db.query(`update public.audit_log set action = 'x'`))).toMatch(/permission denied/);
      expect(await refused(db.query(`insert into public.audit_log (entity, action) values ('x', 'x')`))).toMatch(
        /permission denied/,
      );
    });
  });

  it("can't give themselves another role or edit someone else's profile", async () => {
    await actAs(db, staff, async () => {
      expect(await refused(db.query(`update public.profiles set role = 'admin' where id = $1`, [staff]))).toMatch(
        /Only an Admin/,
      );
      expect(
        await refused(db.query(`update public.profiles set full_name = 'Hacked' where id = $1`, [staff2])),
      ).toMatch(/row-level security/);
      // their own name is fine
      await db.query(`update public.profiles set full_name = 'Staff One Renamed' where id = $1`, [staff]);
    });
  });

  it("works on their own task but can't touch or reassign other people's work", async () => {
    await actAs(db, staff, async () => {
      await db.query(`update public.tasks set stage = 'Received' where id = $1`, [myTaskId]);
      expect(
        await refused(db.query(`update public.tasks set stage = 'Received' where id = $1`, [otherTaskId])),
      ).toMatch(/row-level security/);
      expect(
        await refused(db.query(`update public.tasks set assignee_id = $1 where id = $2`, [staff2, myTaskId])),
      ).toMatch(/reassign/);
      expect(
        await refused(
          db.query(`insert into public.tasks (client_id, service_id, stage, assignee_id) values ($1, $2, 'Data', $3)`, [
            clientId,
            ctReturnServiceId,
            staff2,
          ]),
        ),
      ).toMatch(/assign work to someone else/);
    });
  });

  it("can't approve proposals", async () => {
    const proposal = await one<{ id: string }>(
      `insert into public.proposals (client_id, payment_term, vat_rate_bp) values ($1, 'on_submission', 500) returning id`,
      [clientId],
    );
    await actAs(db, staff, async () => {
      expect(
        await refused(db.query(`update public.proposals set approved_by = $1, approved_at = now() where id = $2`, [
          staff,
          proposal.id,
        ])),
      ).toMatch(/Only the Head of department can approve/);
    });
  });

  it("can't issue a credit note (the Head of department can)", async () => {
    const inv = await one<{ id: string }>(
      `insert into public.invoices (client_id, description, vat_rate_bp, amount_fils, vat_fils, total_fils,
                                    status, issued_at, date_of_supply, due_at)
       values ($1, 'Advisory', 500, 100000, 5000, 105000, 'raised', '2026-11-01', '2026-10-30', '2026-12-01') returning id`,
      [clientId],
    );
    const insertCreditNote = `insert into public.credit_notes (invoice_id, credit_note_no, reason, vat_rate_bp, amount_fils, vat_fils, total_fils)
                              values ($1, 'ignored', 'Fee agreed lower', 500, 10000, 500, 10500) returning credit_note_no`;
    await actAs(db, staff, async () => {
      expect(await refused(db.query(insertCreditNote, [inv.id]))).toMatch(/row-level security/);
    });
    const cn = await actAs(db, head, () => db.query<{ credit_note_no: string }>(insertCreditNote, [inv.id]));
    expect(cn.rows[0]?.credit_note_no).toMatch(/^FA-CN-2026-0001$/);
  });
});

describe("Everyone, including Admin: rules nobody can break", () => {
  it("no work can be created for Pillar Two (on hold)", async () => {
    await actAs(db, admin, async () => {
      expect(
        await refused(
          db.query(`insert into public.tasks (client_id, service_id, stage) values ($1, $2, 'Question')`, [
            clientId,
            pillarTwoServiceId,
          ]),
        ),
      ).toMatch(/on hold/);
    });
  });

  it("a task's stage must belong to its tracker", async () => {
    expect(
      await refused(db.query(`update public.tasks set stage = 'Approved' where id = $1`, [myTaskId])),
    ).toMatch(/not a stage/);
  });

  it("records can't be hard-deleted even with a direct database connection", async () => {
    expect(await refused(db.query(`delete from public.clients where id = $1`, [clientId]))).toMatch(/Archive them instead/);
    expect(await refused(db.query(`delete from public.tasks where id = $1`, [myTaskId]))).toMatch(/Archive them instead/);
  });

  it("the audit log is read-only even for the database owner", async () => {
    expect(await refused(db.query(`update public.audit_log set action = 'x'`))).toMatch(/read-only/);
    expect(await refused(db.query(`delete from public.audit_log`))).toMatch(/read-only/);
  });

  it("Admin can't edit audit history either", async () => {
    await actAs(db, admin, async () => {
      expect(await refused(db.query(`update public.audit_log set action = 'x'`))).toMatch(/permission denied/);
    });
  });
});

describe("Head of department", () => {
  it("confirms a tax rule; the database records who and when", async () => {
    await actAs(db, head, async () => {
      await db.query(`update public.tax_rules set confirmed_by_tax_team = true where id = $1`, [ruleId]);
    });
    const rule = await one<{ confirmed_by: string; confirmed_at: string | null }>(
      `select confirmed_by, confirmed_at from public.tax_rules where id = $1`,
      [ruleId],
    );
    expect(rule.confirmed_by).toBe(head);
    expect(rule.confirmed_at).not.toBeNull();
  });

  it("can't change a rule's value", async () => {
    await actAs(db, head, async () => {
      expect(await refused(db.query(`update public.tax_rules set value = '1000' where id = $1`, [ruleId]))).toMatch(
        /Create a new version/,
      );
    });
  });

  it("reassigns work", async () => {
    await actAs(db, head, async () => {
      await db.query(`update public.tasks set assignee_id = $1 where id = $2`, [staff2, myTaskId]);
    });
    const log = await db.query(
      `select 1 from public.audit_log where entity = 'tasks' and entity_id = $1 and action = 'reassign' and user_id = $2`,
      [myTaskId, head],
    );
    expect(log.rows.length).toBe(1);
  });

  it("can't change settings", async () => {
    await actAs(db, head, async () => {
      expect(await refused(db.query(`select public.update_setting('due_soon_days', '7'::jsonb)`))).toMatch(
        /Only an Admin/,
      );
    });
  });
});

describe("Admin", () => {
  it("changes a setting, and the change is in the audit log with before and after", async () => {
    await actAs(db, admin, async () => {
      await db.query(`select public.update_setting('due_soon_days', '21'::jsonb)`);
    });
    const log = await one<{ before: { value: number }; after: { value: number }; user_id: string }>(
      `select before, after, user_id from public.audit_log where entity = 'settings' and action = 'update' order by at desc limit 1`,
    );
    expect(log.before.value).toBe(14);
    expect(log.after.value).toBe(21);
    expect(log.user_id).toBe(admin);
  });

  it("can't confirm tax rules (that is the Head of department's job)", async () => {
    await actAs(db, admin, async () => {
      expect(
        await refused(db.query(`update public.tax_rules set confirmed_by_tax_team = false where id = $1`, [ruleId])),
      ).toMatch(/Only the Head of department confirms/);
    });
  });

  it("creates a new rule version: the old one is closed, never overwritten, and the new one starts unconfirmed", async () => {
    await actAs(db, admin, async () => {
      await db.query(
        `select public.create_tax_rule_version('ct.rate.standard', '1000', '2030-01-01', 'Test law', 'https://example.test')`,
      );
    });
    const versions = await db.query<{ value: string; effective_from: string; effective_to: string | null; confirmed_by_tax_team: boolean }>(
      `select value, effective_from::text, effective_to::text, confirmed_by_tax_team
       from public.tax_rules where key = 'ct.rate.standard' order by effective_from`,
    );
    expect(versions.rows).toEqual([
      { value: "900", effective_from: "2023-06-01", effective_to: "2029-12-31", confirmed_by_tax_team: true },
      { value: "1000", effective_from: "2030-01-01", effective_to: null, confirmed_by_tax_team: false },
    ]);
  });

  it("can't create overlapping versions of a rule", async () => {
    expect(
      await refused(
        db.query(
          `insert into public.tax_rules (key, category, name, value, unit, legal_reference, effective_from)
           values ('ct.rate.standard', 'CT', 'x', '1', 'basis_points', 'x', '2025-01-01')`,
        ),
      ),
    ).toMatch(/already has a version in force/);
  });
});

describe("Documents and money", () => {
  it("numbers proposals FA-TAX-YYYY-NNNN in order, ignoring any number sent by the browser", async () => {
    const year = (await one<{ y: number }>(`select extract(year from public.dubai_today())::int as y`)).y;
    const refs: string[] = [];
    for (let i = 0; i < 2; i++) {
      const p = await one<{ ref_no: string }>(
        `insert into public.proposals (client_id, payment_term, vat_rate_bp, ref_no) values ($1, 'advance_100', 500, 'FA-TAX-1999-9999') returning ref_no`,
        [clientId],
      );
      refs.push(p.ref_no);
    }
    // one proposal was already created in an earlier test
    expect(refs).toEqual([`FA-TAX-${year}-0002`, `FA-TAX-${year}-0003`]);
  });

  it("totals a proposal from its lines: CT return 5,000 + 4 × VAT return 1,500 = 11,000 + VAT 550 = 11,550", async () => {
    const p = await one<{ id: string }>(
      `insert into public.proposals (client_id, payment_term, vat_rate_bp) values ($1, 'on_submission', 500) returning id`,
      [clientId],
    );
    const vatReturn = (await one<{ id: string }>(`select id from public.services where code = 'VAT-2.4'`)).id;
    await db.query(
      `insert into public.proposal_lines (proposal_id, service_id, description, quantity, unit_fee_fils, line_total_fils)
       values ($1, $2, 'CT return', 1, 500000, 500000), ($1, $3, 'VAT returns', 4, 150000, 600000)`,
      [p.id, ctReturnServiceId, vatReturn],
    );
    const totals = await one<{ subtotal_fils: string; vat_fils: string; total_fils: string }>(
      `select subtotal_fils::text, vat_fils::text, total_fils::text from public.proposals where id = $1`,
      [p.id],
    );
    expect(totals).toEqual({ subtotal_fils: "1100000", vat_fils: "55000", total_fils: "1155000" });
  });

  it("rejects a document whose VAT is not 5% rounded half-up on the total", async () => {
    expect(
      await refused(
        db.query(
          `insert into public.invoices (client_id, description, vat_rate_bp, amount_fils, vat_fils, total_fils)
           values ($1, 'x', 500, 1001, 51, 1052)`,
          [clientId],
        ),
      ),
    ).toMatch(/check constraint/);
    // 1001 fils x 5% = 50.05 fils -> 50 fils
    await db.query(
      `insert into public.invoices (client_id, description, vat_rate_bp, amount_fils, vat_fils, total_fils)
       values ($1, 'x', 500, 1001, 50, 1051)`,
      [clientId],
    );
  });

  it("gives an invoice its number only when it is issued, then makes it read-only", async () => {
    const inv = await one<{ id: string; invoice_no: string | null }>(
      `insert into public.invoices (client_id, description, vat_rate_bp, amount_fils, vat_fils, total_fils, invoice_no)
       values ($1, 'CT return FY 2025', 500, 500000, 25000, 525000, 'MADE-UP') returning id, invoice_no`,
      [clientId],
    );
    expect(inv.invoice_no).toBeNull();

    const issued = await one<{ invoice_no: string }>(
      `update public.invoices set status = 'raised', issued_at = '2026-11-21', date_of_supply = '2026-11-20', due_at = '2026-12-21'
       where id = $1 returning invoice_no`,
      [inv.id],
    );
    // FA-INV-2026-0001 went to the invoice in the credit note test above: numbers run on with no gaps
    expect(issued.invoice_no).toBe("FA-INV-2026-0002");
    issuedInvoiceId = inv.id;

    expect(await refused(db.query(`update public.invoices set amount_fils = 1 where id = $1`, [inv.id]))).toMatch(
      /credit note/,
    );
    // payment status can still move on
    await db.query(`update public.invoices set status = 'partly_paid' where id = $1`, [inv.id]);
  });

  it("won't accept payments above what is still due", async () => {
    const inv = { id: issuedInvoiceId };
    await db.query(
      `insert into public.payments (invoice_id, amount_fils, paid_at, method) values ($1, 500000, '2026-11-21', 'bank_transfer')`,
      [inv.id],
    );
    expect(
      await refused(
        db.query(
          `insert into public.payments (invoice_id, amount_fils, paid_at, method) values ($1, 25001, '2026-11-21', 'bank_transfer')`,
          [inv.id],
        ),
      ),
    ).toMatch(/more than the amount still due/);
  });

  it("takes each proposal and invoice number in one locked step, so two at once can't share one, and a cancelled attempt gives it back", async () => {
    // one statement: insert the year's counter or add 1 to it, on its unique (kind, year) key.
    // Postgres locks that row until the transaction ends, so a second request waits for the first.
    const def = await one<{ src: string }>(`select pg_get_functiondef('public.next_document_number(text, integer)'::regprocedure) as src`);
    expect(def.src.replace(/\s+/g, " ")).toMatch(/insert into public\.number_counters .* on conflict \(kind, year\) do update set last_value = public\.number_counters\.last_value \+ 1/i);
    const keys = await db.query<{ cols: string }>(
      `select string_agg(a.attname, ',' order by a.attnum) as cols from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
       where i.indrelid = 'public.number_counters'::regclass and i.indisunique group by i.indexrelid`,
    );
    expect(keys.rows.map((k) => k.cols)).toContain("kind,year");
    // a number taken inside a transaction that is cancelled is not used up: no gap
    await db.query("begin");
    expect((await one<{ n: number }>(`select public.next_document_number('proposal', 2099) as n`)).n).toBe(1);
    await db.query("rollback");
    expect((await one<{ n: number }>(`select public.next_document_number('proposal', 2099) as n`)).n).toBe(1);
    expect((await one<{ n: number }>(`select public.next_document_number('proposal', 2099) as n`)).n).toBe(2);
  });
});
