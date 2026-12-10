/**
 * Part B: notifications reach the right person, each person's own settings are applied by the
 * database, and nobody can write or read somebody else's.
 */
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { DAILY_JOBS, runDailyJobs } from "../../lib/jobs/daily";
import { NOTIFICATION_TYPES, TYPE_FILTER } from "../../lib/notifications/types";
import { addDays, dubaiToday } from "../../lib/tax-rules/dates";
import { actAs, createTestDb, createUser, refused, runJobsAsRole } from "./harness";

let db: PGlite;
let admin: string;
let head: string;
let priya: string;
let yousef: string;
let clientId: string;
let ctReturn: string;

interface Note {
  id: string;
  kind: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  unread: boolean;
}
const mine = (who: string, show = "all") => actAs(db, who, async () => (await db.query<Note>(`select * from public.my_notifications($1, 500)`, [show])).rows);
const titles = async (who: string, kind: string) => (await mine(who)).filter((n) => n.kind === kind).map((n) => n.title);
const counts = (who: string) => actAs(db, who, async () => (await db.query<{ c: Record<string, number> }>(`select public.my_notification_counts() as c`)).rows[0]?.c as Record<string, number>);
const choose = (who: string, type: string, delivery: string) =>
  actAs(db, who, () =>
    db.query(`insert into public.notification_settings (user_id, type, delivery) values ($1, $2, $3) on conflict (user_id, type) do update set delivery = excluded.delivery`, [who, type, delivery]),
  );
const readAll = (who: string, ids: string[] | null = null) => actAs(db, who, () => db.query(`select public.mark_notifications_read($1::uuid[])`, [ids]));
const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<{ v: T }>(sql, params)).rows[0]?.v as T;

async function newTask(as: string, assignee: string, extra: Record<string, unknown> = {}): Promise<string> {
  return actAs(db, as, async () =>
    (
      await db.query<{ id: string }>(`select public.create_task($1::jsonb) as id`, [
        JSON.stringify({ client_id: clientId, service_id: ctReturn, period_label: "FY 2025", period_start: "2025-01-01", period_end: "2025-12-31", assignee_id: assignee, ...extra }),
      ])
    ).rows[0]?.id as string,
  );
}

async function newProposal(as: string, status: string): Promise<string> {
  const id = await actAs(db, as, async () =>
    (await db.query<{ id: string }>(`insert into public.proposals (client_id, payment_term, valid_until, vat_rate_bp) values ($1, 'on_submission', current_date + 30, 500) returning id`, [clientId])).rows[0]?.id as string,
  );
  await db.query(`insert into public.proposal_lines (proposal_id, service_id, description, quantity, unit_fee_fils, line_total_fils, sort_order) values ($1, $2, 'CT return', 1, 200000, 200000, 0)`, [id, ctReturn]);
  if (status !== "draft") await db.query(`update public.proposals set status = $2 where id = $1`, [id, status]);
  return id;
}

beforeAll(async () => {
  db = await createTestDb();
  admin = await createUser(db, "admin", "admin@test.local");
  head = await createUser(db, "head", "head@test.local");
  priya = await createUser(db, "staff", "priya@test.local", "Priya Nair");
  yousef = await createUser(db, "staff", "yousef@test.local", "Yousef Ali");
  clientId = await one(`insert into public.clients (legal_name, status, owner_id) values ('Bell Test LLC', 'active', $1) returning id as v`, [yousef]);
  ctReturn = await one(`select id as v from public.services where code = 'CT-1.4'`);
}, 180_000);

describe("types and filters", () => {
  it("the database and the app put every kind under the same type and filter", async () => {
    for (const t of NOTIFICATION_TYPES) {
      expect(await one(`select public.notification_group($1) as v`, [t.type]), t.type).toBe(TYPE_FILTER[t.type]);
    }
    const allowed = await one<string>(`select pg_get_constraintdef(oid) as v from pg_constraint where conrelid = 'public.notification_settings'::regclass and conname like '%type_check'`);
    for (const t of NOTIFICATION_TYPES) expect(allowed).toContain(`'${t.type}'`);
    const kinds: [string, string][] = [
      ["assigned", "assigned"],
      ["deadline_soon", "deadline"],
      ["overdue", "overdue"],
      ["client_not_responding", "overdue"],
      ["documents_received", "documents"],
      ["approval_needed", "approval"],
      ["proposal_accepted", "proposal"],
      ["proposal_rejected", "proposal"],
      ["rule_change", "rule"],
      ["import_finished", "import"],
      ["something_new", "other"],
    ];
    for (const [kind, type] of kinds) expect(await one(`select public.notification_type($1) as v`, [kind]), kind).toBe(type);
  });
});

describe("who hears about what", () => {
  it("a proposal below the minimum fee goes to the Head; the approval goes to the author", async () => {
    const id = await newProposal(priya, "draft");
    await actAs(db, priya, () => db.query(`update public.proposals set status = 'pending_approval' where id = $1`, [id]));
    expect((await titles(head, "approval_needed")).length).toBe(1);
    expect(await titles(yousef, "approval_needed")).toEqual([]);
    expect(await titles(admin, "approval_needed")).toEqual([]); // there is a Head
    await actAs(db, head, () => db.query(`select public.approve_proposal($1)`, [id]));
    expect((await titles(priya, "approved"))[0]).toMatch(/^Proposal .+ approved$/);
  });

  it("a rejected or accepted proposal goes to its author, the account owner and the Head, not to who recorded it", async () => {
    const id = await newProposal(priya, "sent");
    await actAs(db, priya, () => db.query(`update public.proposals set status = 'rejected', rejected_at = now() where id = $1`, [id]));
    for (const who of [yousef, head]) expect((await titles(who, "proposal_rejected"))[0]).toMatch(/^Bell Test LLC rejected proposal /);
    expect(await titles(priya, "proposal_rejected")).toEqual([]);

    const second = await newProposal(priya, "sent");
    await actAs(db, head, () => db.query(`select public.accept_proposal($1, '{"tasks": [], "recurrences": [], "invoices": []}'::jsonb)`, [second]));
    expect((await titles(priya, "proposal_accepted")).length).toBe(1);
    expect((await titles(yousef, "proposal_accepted")).length).toBe(1);
    expect(await titles(head, "proposal_accepted")).toEqual([]);
  });

  it("a calculation goes to the task's reviewer, comes back with the comment, and the approval is told", async () => {
    const task = await newTask(head, priya, { reviewer_id: yousef });
    const result = JSON.stringify({ final: true });
    const calc = await actAs(db, priya, async () =>
      (await db.query<{ id: string }>(`select public.save_calculation_version($1, 'ct', '{}'::jsonb, $2::jsonb, '[]'::jsonb, '{}'::uuid[]) as id`, [task, result])).rows[0]?.id,
    );
    const submit = () => actAs(db, priya, () => db.query(`select public.submit_calculation($1, $2::jsonb)`, [calc, result]));
    await submit();
    const waiting = (await mine(yousef, "approvals"))[0];
    expect(waiting).toMatchObject({ kind: "approval_needed", title: "Calculation to review: CT Return Preparation & Filing: Bell Test LLC", link: `/tasks/${task}/calculator?calc=${calc}` });
    expect((await titles(head, "approval_needed")).filter((t) => t.startsWith("Calculation"))).toEqual([]); // it has a reviewer

    await actAs(db, yousef, () => db.query(`select public.return_calculation($1, 'Check the interest line')`, [calc]));
    expect((await mine(priya)).find((n) => n.kind === "sent_back")?.body).toBe("Check the interest line");
    await submit();
    // taking it back yourself is not "sent back"
    await actAs(db, priya, () => db.query(`select public.reopen_calculation($1)`, [calc]));
    expect(await titles(priya, "sent_back")).toHaveLength(1);
    await submit();
    await actAs(db, yousef, () => db.query(`select public.approve_calculation($1, $2::jsonb)`, [calc, result]));
    expect((await titles(priya, "approved")).some((t) => t.startsWith("Calculation approved"))).toBe(true);
  });

  it("with no reviewer on the task, whoever can approve hears about the calculation", async () => {
    const task = await newTask(priya, priya);
    const calc = await actAs(db, priya, async () =>
      (await db.query<{ id: string }>(`select public.save_calculation_version($1, 'ct', '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, '{}'::uuid[]) as id`, [task])).rows[0]?.id,
    );
    await actAs(db, priya, () => db.query(`select public.submit_calculation($1, '{}'::jsonb)`, [calc]));
    expect((await titles(head, "approval_needed")).filter((t) => t.startsWith("Calculation to review"))).toHaveLength(1);
  });

  it("overdue work: the person who has it and the Head are told, once; nobody else", async () => {
    const today = dubaiToday();
    const task = await newTask(head, priya, { legal_deadline: addDays(today, -3), legal_deadline_source: "manual", started_at: addDays(today, -5) });
    await runJobsAsRole(db, today, { emailLive: false });
    const about = async (who: string) => (await mine(who, "deadlines")).filter((n) => n.kind === "overdue" && n.link === `/tasks/${task}`);
    expect(await about(priya)).toHaveLength(1);
    expect(await about(head)).toHaveLength(1);
    expect(await about(yousef)).toHaveLength(0);
    await runJobsAsRole(db, addDays(today, 1), { emailLive: false });
    expect(await about(priya)).toHaveLength(1);
  });

  it("a deadline on work nobody has yet goes to the client's account owner", async () => {
    const today = dubaiToday();
    const task = await newTask(priya, priya, { legal_deadline: addDays(today, 9), legal_deadline_source: "manual", started_at: today });
    await db.query(`update public.tasks set assignee_id = null where id = $1`, [task]);
    await runJobsAsRole(db, addDays(today, 2), { emailLive: false });
    expect((await mine(yousef, "deadlines")).filter((n) => n.kind === "deadline_soon" && n.link === `/tasks/${task}`)).toHaveLength(1);
  });
});

describe("an import", () => {
  it("sends one summary per person, never one entry per task, and counts from the database", async () => {
    const before = (await titles(yousef, "assigned")).length;
    const ids: string[] = [];
    await actAs(db, priya, async () => {
      for (const name of ["Import One LLC", "Import Two LLC"]) {
        const r = await db.query<{ r: { client_id: string } }>(`select public.create_client_with_plan($1::jsonb, null, null, '[]'::jsonb, $2::jsonb) as r`, [
          JSON.stringify({ legal_name: name, status: "active", owner_id: yousef }),
          JSON.stringify({ import: true, tasks: [{ service_id: ctReturn }, { service_id: ctReturn, period_label: "FY 2024" }] }),
        ]);
        ids.push(r.rows[0]?.r.client_id as string);
      }
    });
    expect((await titles(yousef, "assigned")).length).toBe(before); // quiet so far
    // a client the caller didn't add is never counted
    await actAs(db, priya, () => db.query(`select public.finish_import($1::uuid[], 3)`, [[...ids, clientId]]));
    const done = (await mine(priya)).find((n) => n.kind === "import_finished");
    expect(done).toMatchObject({ title: "Import finished: 2 clients added", body: "4 tasks created · 3 not saved", link: "/clients" });
    expect(await titles(head, "import_finished")).toHaveLength(1);
    expect((await titles(yousef, "assigned")).slice(0, 1)).toEqual(["From the import, now yours: 2 clients and 4 tasks"]);
    // work set up normally still tells the person
    await newTask(head, yousef);
    expect((await titles(yousef, "assigned")).length).toBe(before + 2);
  });
});

describe("each person's own settings", () => {
  it("off: nothing is written for that person, and other people are unaffected", async () => {
    await choose(yousef, "assigned", "off");
    const before = (await titles(yousef, "assigned")).length;
    await newTask(head, yousef);
    expect((await titles(yousef, "assigned")).length).toBe(before);
    const priyaBefore = (await titles(priya, "assigned")).length;
    await newTask(head, priya);
    expect((await titles(priya, "assigned")).length).toBe(priyaBefore + 1);
    await choose(yousef, "assigned", "app");
  });

  it("off also hides the entries sent to everyone, only for that person", async () => {
    await db.query(`insert into public.notifications (user_id, kind, title) values (null, 'rule_change', 'Tax rule updated: test')`);
    expect(await titles(priya, "rule_change")).toEqual(["Tax rule updated: test"]);
    await choose(priya, "rule", "off");
    expect(await titles(priya, "rule_change")).toEqual([]);
    expect(await titles(yousef, "rule_change")).toEqual(["Tax rule updated: test"]);
    await choose(priya, "rule", "app");
  });

  it("a person sees and changes only their own", async () => {
    await choose(priya, "import", "daily");
    const seen = await actAs(db, yousef, () => db.query(`select 1 from public.notification_settings where user_id = $1`, [priya]));
    expect(seen.rows).toHaveLength(0);
    expect(await refused(choose2(yousef, priya))).toMatch(/row-level security/);
    const changed = await actAs(db, yousef, () => db.query(`update public.notification_settings set delivery = 'off' where user_id = $1 returning 1`, [priya]));
    expect(changed.rows).toHaveLength(0);
  });

  it("email straight away: the server gets each one once, for the right person", async () => {
    await db.query(`select * from public.claim_instant_notifications()`);
    await choose(priya, "assigned", "instant");
    await choose(priya, "rule", "instant");
    const task = await newTask(head, priya);
    await newTask(head, yousef);
    await db.query(`insert into public.notifications (user_id, kind, title) values (null, 'rule_change', 'Tax rule updated: instant')`);
    const claim = async () => {
      await db.exec("set role service_role");
      try {
        return (await db.query<{ email: string; title: string; link: string | null }>(`select email, title, link from public.claim_instant_notifications()`)).rows;
      } finally {
        await db.exec("reset role");
      }
    };
    const got = await claim();
    expect(got.map((g) => g.email)).toEqual(["priya@test.local", "priya@test.local"]);
    expect(got.map((g) => g.link)).toEqual([`/tasks/${task}`, null]);
    expect(await claim()).toEqual([]);
    expect(await refused(actAs(db, priya, () => db.query(`select * from public.claim_instant_notifications()`)))).toMatch(/permission denied/);
  });

  it("daily summary email: only the types chosen for it, and nothing twice", async () => {
    const eve = await createUser(db, "staff", "eve@test.local", "Eve Test");
    await choose(eve, "approval", "daily");
    const add = (kind: string, title: string) => db.query(`insert into public.notifications (user_id, kind, title) values ($1, $2, $3)`, [eve, kind, title]);
    await add("approval_needed", "Please approve A & B");
    await add("assigned", "Not in the email");
    // only this job, under its own name: the tests above have already used today's and tomorrow's run
    const run = async (days: number) => {
      await db.exec("set role finapt_jobs");
      try {
        const jobs = DAILY_JOBS.filter(([name]) => name === "daily_summary").map(([, fn]) => ["summary_test", fn] as (typeof DAILY_JOBS)[number]);
        expect((await runDailyJobs(db, addDays(dubaiToday(), days), { emailLive: false }, jobs))[0]?.status).toBe("ran");
      } finally {
        await db.exec("reset role");
      }
    };
    await run(0);
    const emails = async () => (await db.query<{ html: string; status: string }>(`select html, status from public.email_outbox where template_key = 'daily_summary' and 'eve@test.local' = any (to_addresses) order by created_at`)).rows;
    const first = (await emails())[0];
    expect(first?.status).toBe("held");
    expect(first?.html).toContain("Please approve A &amp; B");
    expect(first?.html).not.toContain("Not in the email");
    await run(1);
    expect(await emails()).toHaveLength(1); // nothing new since
  });
});

describe("reading and marking as read", () => {
  it("counts, the filters and Mark all as read agree; other people's stay unread", async () => {
    const c = await counts(head);
    const all = await mine(head);
    expect(c.unread).toBe(all.filter((n) => n.unread).length);
    expect(c.unread).toBeGreaterThan(0);
    for (const show of ["assigned", "deadlines", "clients", "approvals", "system"]) {
      expect((await mine(head, show)).filter((n) => n.unread).length, show).toBe(c[show]);
    }
    expect(await mine(head, "unread")).toHaveLength(c.unread as number);
    const yousefBefore = (await counts(yousef)).unread;

    const firstId = all.find((n) => n.unread)?.id as string;
    await readAll(head, [firstId]);
    expect((await counts(head)).unread).toBe((c.unread as number) - 1);
    await readAll(head);
    expect((await counts(head)).unread).toBe(0);
    expect(await mine(head)).toHaveLength(all.length); // read, not gone
    expect((await counts(yousef)).unread).toBe(yousefBefore);
  });

  it("what was sent to everyone before you joined doesn't count as unread", async () => {
    await db.query(`insert into public.notifications (user_id, kind, title, created_at) values (null, 'rule_change', 'Old news', now() - interval '30 days')`);
    const late = await createUser(db, "staff", "late@test.local");
    expect((await mine(late)).find((n) => n.title === "Old news")?.unread).toBe(false);
  });
});

describe("only the database writes notifications", () => {
  it("staff can't add one for someone else, change the text of one, or read someone else's", async () => {
    expect(await refused(actAs(db, priya, () => db.query(`insert into public.notifications (user_id, kind, title) values ($1, 'assigned', 'Fake')`, [yousef])))).toMatch(/permission denied/);
    expect(await refused(actAs(db, priya, () => db.query(`update public.notifications set title = 'Changed' where user_id = $1`, [priya])))).toMatch(/permission denied/);
    const other = await actAs(db, priya, () => db.query(`select 1 from public.notifications where user_id = $1`, [yousef]));
    expect(other.rows).toHaveLength(0);
    expect(await refused(actAs(db, null, () => db.query(`select * from public.my_notifications('all', 5)`)))).toMatch(/permission denied/);
  });
});

/** `who` tries to write `target`'s settings */
function choose2(who: string, target: string): Promise<unknown> {
  return actAs(db, who, () => db.query(`insert into public.notification_settings (user_id, type, delivery) values ($1, 'other', 'off')`, [target]));
}
