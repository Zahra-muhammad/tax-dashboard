/**
 * Task notifications (29 Dec 2026): "New task assigned", "Due soon" and "Overdue".
 *   - assigning makes exactly one notice, for the person who gets the work; never for work you
 *     gave yourself; several tasks at once make one summary per person;
 *   - the 08:00 job (TASK_NOTICE_JOBS) writes "Due soon" (2 days) and "Overdue" once each,
 *     however often it runs; a new date can fire again; finished work gets nothing;
 *   - the finish-by date counts when there is one, and the text says which date it is;
 *   - the daily job's 1-day reminder and its own "overdue" notice are gone;
 *   - people read and mark only their own; the email switch only fills the demo outbox.
 */
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { DAILY_JOBS, type JobFn } from "../../lib/jobs/daily";
import { TASK_NOTICE_JOBS, taskNoticesJob } from "../../lib/jobs/task-notices";
import { addDays, dubaiToday, formatDate } from "../../lib/tax-rules/dates";
import { actAs, createTestDb, createUser, refused, runJobsAsRole } from "./harness";

const TODAY = dubaiToday();
let db: PGlite;
let admin: string;
let head: string;
let priya: string;
let yousef: string;
let daniel: string;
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
const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<{ v: T }>(sql, params)).rows[0]?.v as T;
const mine = (who: string, show = "all") => actAs(db, who, async () => (await db.query<Note>(`select * from public.my_notifications($1, 500)`, [show])).rows);
const about = async (who: string, task: string, kind?: string) =>
  (await mine(who)).filter((n) => n.link === `/tasks/${task}` && (kind ? n.kind === kind : n.kind.startsWith("task_")));
/** the 08:00 job's notices about a task ("Due soon", "Overdue") */
const job = async (who: string, task: string) => (await mine(who)).filter((n) => n.link === `/tasks/${task}` && ["task_due_soon", "task_overdue"].includes(n.kind));
/** "CT Return Preparation & Filing FY 2003": how a notice names the task */
const nameOf = async (task: string) => `CT Return Preparation & Filing ${await one<string>(`select period_label as v from public.tasks where id = $1`, [task])}`;
const counts = (who: string) => actAs(db, who, async () => (await db.query<{ c: Record<string, number> }>(`select public.my_notification_counts() as c`)).rows[0]?.c as Record<string, number>);

let period = 2000;
/** a new CT return for the test client; `as` creates it (and so assigns it) */
async function newTask(as: string, assignee: string | null, extra: Record<string, unknown> = {}): Promise<string> {
  period += 1;
  return actAs(db, as, async () =>
    (
      await db.query<{ id: string }>(`select public.create_task($1::jsonb) as id`, [
        JSON.stringify({ client_id: clientId, service_id: ctReturn, period_label: `FY ${period}`, assignee_id: assignee, ...extra }),
      ])
    ).rows[0]?.id as string,
  );
}
const assign = (as: string, ids: string[], to: string, dueOn: string | null = null, note: string | null = null) =>
  actAs(db, as, () => db.query(`select public.assign_tasks($1::uuid[], $2, $3::date, false, null, $4)`, [ids, to, dueOn, note]));
/** dates set by the database owner (a form can't put a finish-by date in the past) */
const setDates = (task: string, dates: { due_on?: string | null; legal_deadline?: string | null }) =>
  db.query(`update public.tasks set due_on = coalesce($2::date, due_on), legal_deadline = coalesce($3::date, legal_deadline), legal_deadline_source = 'manual' where id = $1`, [
    task,
    dates.due_on ?? null,
    dates.legal_deadline ?? null,
  ]);

/** the 08:00 job for `date`, under a name of its own so the "once a day" record doesn't stop it: only the notices' own keys do */
let runs = 0;
async function notices(date: string): Promise<{ due_soon: number; overdue: number }> {
  runs += 1;
  const jobs: [string, JobFn][] = [[`task_notices_test_${runs}`, taskNoticesJob]];
  const [result] = await runJobsAsRole(db, date as never, { emailLive: false }, jobs);
  expect(result?.status, result?.error).toBe("ran");
  return result?.details as { due_soon: number; overdue: number };
}

beforeAll(async () => {
  db = await createTestDb();
  admin = await createUser(db, "admin", "admin@test.local", "Ada Admin");
  head = await createUser(db, "head", "head@test.local", "Hana Head");
  priya = await createUser(db, "staff", "priya@test.local", "Priya Nair");
  yousef = await createUser(db, "staff", "yousef@test.local", "Yousef Ali");
  daniel = await createUser(db, "staff", "daniel@test.local", "Daniel Brooks");
  clientId = await one(`insert into public.clients (legal_name, status, owner_id) values ('Notice Test LLC', 'active', $1) returning id as v`, [yousef]);
  ctReturn = await one(`select id as v from public.services where code = 'CT-1.4'`);
}, 180_000);

describe("New task assigned", () => {
  it("assigning creates exactly one notice, for the person who gets the work", async () => {
    const task = await newTask(head, priya, { legal_deadline: "2027-09-30", legal_deadline_source: "manual" });
    const got = await about(priya, task);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({
      kind: "task_assigned",
      type: "assigned",
      title: `New task assigned: ${await nameOf(task)} – Notice Test LLC (due 30 Sep 2027, legal deadline)`,
      body: "Assigned by Hana Head",
      unread: true,
    });
    expect(await one(`select task_id::text as v from public.notifications where id = $1`, [got[0]?.id])).toBe(task);
    expect(await about(head, task)).toHaveLength(0);
    expect(await one(`select assigned_by::text as v from public.tasks where id = $1`, [task])).toBe(head);
  });

  it("the Assign window: one notice; the finish-by date is the date it shows", async () => {
    const task = await newTask(head, null, { legal_deadline: "2027-09-30", legal_deadline_source: "manual" });
    expect(await about(priya, task)).toHaveLength(0); // nobody has it yet
    await assign(head, [task], priya, addDays(TODAY, 10), "Start with the ledger");
    const got = await about(priya, task);
    expect(got).toHaveLength(1);
    expect(got[0]?.title).toBe(`New task assigned: ${await nameOf(task)} – Notice Test LLC (due ${formatDate(addDays(TODAY, 10))}, finish-by)`);
    expect(got[0]?.body).toBe("Assigned by Hana Head · Start with the ledger");
  });

  it("work you give yourself makes no notice", async () => {
    const mineTask = await newTask(priya, priya); // Staff take their own work
    expect(await about(priya, mineTask)).toHaveLength(0);
    const headTask = await newTask(head, null);
    await assign(head, [headTask], head);
    expect(await about(head, headTask)).toHaveLength(0);
    // the Head moving it straight back is also their own doing
    await actAs(db, head, () => db.query(`update public.tasks set assignee_id = $2 where id = $1`, [headTask, head]));
    expect(await about(head, headTask)).toHaveLength(0);
  });

  it("reassigning tells the new person, once; the person before hears nothing new", async () => {
    const task = await newTask(head, priya);
    const priyaBefore = (await about(priya, task)).length;
    await assign(head, [task], daniel);
    expect(await about(daniel, task, "task_assigned")).toHaveLength(1);
    expect(await about(priya, task)).toHaveLength(priyaBefore);
    // the same person again: no second "New task assigned"
    await assign(head, [task], daniel);
    expect(await about(daniel, task, "task_assigned")).toHaveLength(1);
    // a direct change by the Head (any screen) is told too
    await actAs(db, head, () => db.query(`update public.tasks set assignee_id = $2 where id = $1`, [task, yousef]));
    expect(await about(yousef, task, "task_assigned")).toHaveLength(1);
    expect(await one(`select assigned_by::text as v from public.tasks where id = $1`, [task])).toBe(head);
  });

  it("several tasks at once: one summary per person, linking to exactly those tasks", async () => {
    const ids = [await newTask(head, null), await newTask(head, null), await newTask(head, null)];
    const before = (await mine(daniel)).length;
    await assign(head, ids, daniel, addDays(TODAY, 14), "Priya is on leave");
    const fresh = (await mine(daniel)).slice(0, (await mine(daniel)).length - before);
    expect(fresh).toHaveLength(1);
    const summary = fresh[0] as Note;
    expect(summary).toMatchObject({
      kind: "tasks_assigned",
      title: "You've been assigned 3 tasks",
      body: `Assigned by Hana Head · Finish by ${formatDate(addDays(TODAY, 14))} · Priya is on leave`,
      link: `/tasks?batch=${summary.id}`,
    });
    const stored = await one<string[]>(`select task_ids::text[] as v from public.notifications where id = $1`, [summary.id]);
    expect([...stored].sort()).toEqual([...ids].sort());
    // the person can read their own summary's list (the task list filters by it)
    const seen = await actAs(db, daniel, () => db.query<{ task_ids: string[] }>(`select task_ids::text[] as task_ids from public.notifications where id = $1`, [summary.id]));
    expect(seen.rows).toHaveLength(1);
    expect(await actAs(db, priya, () => db.query(`select 1 from public.notifications where id = $1`, [summary.id])).then((r) => r.rows)).toHaveLength(0);
  });

  it("several tasks changed in one save by any screen: one summary too", async () => {
    const ids = [await newTask(head, null), await newTask(head, null)];
    const before = (await mine(priya)).length;
    await actAs(db, head, () => db.query(`update public.tasks set assignee_id = $2 where id = any ($1::uuid[])`, [ids, priya]));
    const all = await mine(priya);
    const fresh = all.slice(0, all.length - before);
    expect(fresh.map((n) => [n.kind, n.title])).toEqual([["tasks_assigned", "You've been assigned 2 tasks"]]);
  });

  it("who assigned the task is recorded by the database, and nobody changes it by hand", async () => {
    const task = await newTask(head, priya);
    await actAs(db, head, () => db.query(`update public.tasks set assigned_by = $2 where id = $1`, [task, admin]));
    expect(await one(`select assigned_by::text as v from public.tasks where id = $1`, [task])).toBe(head);
    await assign(admin, [task], daniel);
    expect(await one(`select assigned_by::text as v from public.tasks where id = $1`, [task])).toBe(admin);
    // taken off everyone: nobody assigned it
    await actAs(db, admin, () => db.query(`update public.tasks set assignee_id = null where id = $1`, [task]));
    expect(await one(`select assigned_by as v from public.tasks where id = $1`, [task])).toBeNull();
  });
});

describe("the 08:00 job: Due soon and Overdue", () => {
  let dueToday: string;
  let dueIn2: string;
  let dueIn3: string;
  let overdue: string;

  beforeAll(async () => {
    dueToday = await newTask(admin, priya, { legal_deadline: TODAY, legal_deadline_source: "manual" });
    dueIn2 = await newTask(admin, priya, { legal_deadline: addDays(TODAY, 2), legal_deadline_source: "manual" });
    dueIn3 = await newTask(admin, priya, { legal_deadline: addDays(TODAY, 3), legal_deadline_source: "manual" });
    overdue = await newTask(admin, priya, { legal_deadline: addDays(TODAY, -4), legal_deadline_source: "manual" });
  });

  it("due within 2 days: 'Due soon' to the person; past the date: 'Overdue' to the person, who assigned it and the Head; once each", async () => {
    const first = await notices(TODAY);
    expect(first.due_soon).toBeGreaterThanOrEqual(2);
    expect(first.overdue).toBeGreaterThanOrEqual(3);

    expect((await job(priya, dueToday)).map((n) => n.title)).toEqual([`Due soon (legal deadline): ${await nameOf(dueToday)} – Notice Test LLC, due ${formatDate(TODAY)}`]);
    expect((await job(priya, dueIn2)).map((n) => n.kind)).toEqual(["task_due_soon"]);
    expect(await job(priya, dueIn3)).toHaveLength(0); // 3 days: not yet

    const late = `Overdue (legal deadline): ${await nameOf(overdue)} – Notice Test LLC, was due ${formatDate(addDays(TODAY, -4))}`;
    for (const who of [priya, admin, head]) expect((await job(who, overdue)).map((n) => n.title), who).toEqual([late]);
    for (const who of [yousef, daniel]) expect(await job(who, overdue), who).toHaveLength(0);
    expect(await job(admin, dueToday)).toHaveLength(0); // "Due soon" is for the person only

    // twice the same day, and the next days: nothing new
    expect(await notices(TODAY)).toEqual({ due_soon: 0, overdue: 0 });
    await notices(addDays(TODAY, 1));
    expect((await job(priya, dueToday)).map((n) => n.kind)).toEqual(["task_overdue", "task_due_soon"]); // now overdue: its "Overdue", once
    expect(await job(priya, dueIn2)).toHaveLength(1); // still the one "Due soon"
    expect(await job(priya, overdue)).toHaveLength(1); // still the one "Overdue"
    expect((await job(priya, dueIn3)).map((n) => n.kind)).toEqual(["task_due_soon"]); // its turn
  });

  it("the job under its real name runs once a day", async () => {
    const [first] = await runJobsAsRole(db, addDays(TODAY, 30), { emailLive: false }, TASK_NOTICE_JOBS);
    const [second] = await runJobsAsRole(db, addDays(TODAY, 30), { emailLive: false }, TASK_NOTICE_JOBS);
    expect(first?.status).toBe("ran");
    expect(second?.status).toBe("skipped");
  });

  it("a new deadline can fire again", async () => {
    const task = await newTask(admin, priya, { legal_deadline: addDays(TODAY, 1), legal_deadline_source: "manual" });
    await notices(TODAY);
    expect(await about(priya, task, "task_due_soon")).toHaveLength(1);
    await setDates(task, { legal_deadline: addDays(TODAY, 2) });
    await notices(TODAY);
    const titles = (await about(priya, task, "task_due_soon")).map((n) => n.title);
    expect(titles).toHaveLength(2);
    expect(titles.some((t) => t.endsWith(`due ${formatDate(addDays(TODAY, 2))}`))).toBe(true);
    expect(titles.some((t) => t.endsWith(`due ${formatDate(addDays(TODAY, 1))}`))).toBe(true);
  });

  it("finished, filed, skipped or archived work gets nothing", async () => {
    const done = await newTask(admin, priya, { legal_deadline: addDays(TODAY, -2), legal_deadline_source: "manual" });
    const filed = await newTask(admin, priya, { legal_deadline: addDays(TODAY, -2), legal_deadline_source: "manual" });
    const skipped = await newTask(admin, priya, { legal_deadline: TODAY, legal_deadline_source: "manual" });
    const closed = await newTask(admin, priya, { legal_deadline: TODAY, legal_deadline_source: "manual" });
    await db.query(`update public.tasks set status = 'done' where id = $1`, [done]);
    await db.query(`update public.tasks set filed_at = now() where id = $1`, [filed]);
    await db.query(`update public.tasks set status = 'skipped', skip_reason = 'Client closed' where id = $1`, [skipped]);
    await db.query(`update public.tasks set status = 'closed' where id = $1`, [closed]);
    await notices(TODAY);
    for (const t of [done, filed, skipped, closed]) for (const who of [priya, admin, head]) expect(await job(who, t), t).toHaveLength(0);
  });

  it("the finish-by date counts when there is one, and the text says which date", async () => {
    // finish-by tomorrow, legal deadline next month: "Due soon (finish-by)", nothing about the legal one yet
    const ahead = await newTask(admin, priya, { legal_deadline: addDays(TODAY, 30), legal_deadline_source: "manual" });
    await setDates(ahead, { due_on: addDays(TODAY, 1) });
    // finish-by passed 2 days ago, legal deadline in 5 days
    const behind = await newTask(admin, priya, { legal_deadline: addDays(TODAY, 5), legal_deadline_source: "manual" });
    await setDates(behind, { due_on: addDays(TODAY, -2) });
    await notices(TODAY);

    expect((await job(priya, ahead)).map((n) => n.title)).toEqual([`Due soon (finish-by): ${await nameOf(ahead)} – Notice Test LLC, due ${formatDate(addDays(TODAY, 1))}`]);
    const late = `Overdue (finish-by): ${await nameOf(behind)} – Notice Test LLC, was due ${formatDate(addDays(TODAY, -2))} – legal deadline in 5 days`;
    expect((await job(priya, behind)).map((n) => n.title)).toEqual([late]);
    expect((await job(admin, behind)).map((n) => n.title)).toEqual([late]); // who assigned it
    expect(await job(head, behind)).toHaveLength(0); // the Head hears about missed LEGAL deadlines
  });

  it("work nobody has yet: the client's account owner is told", async () => {
    const task = await newTask(admin, null, { legal_deadline: addDays(TODAY, 1), legal_deadline_source: "manual" });
    await notices(TODAY);
    expect((await job(yousef, task)).map((n) => n.kind)).toEqual(["task_due_soon"]);
  });

  it("the daily job's 1-day reminder and its own 'overdue' are gone; the 14- and 7-day reminders stay", async () => {
    expect(await one(`select value as v from public.settings where key = 'staff_deadline_reminder_days'`)).toEqual([14, 7]);
    const tomorrow = await newTask(admin, daniel, { legal_deadline: addDays(TODAY, 101), legal_deadline_source: "manual" });
    const week = await newTask(admin, daniel, { legal_deadline: addDays(TODAY, 107), legal_deadline_source: "manual" });
    const late = await newTask(admin, daniel, { legal_deadline: addDays(TODAY, 90), legal_deadline_source: "manual" });
    // the daily job on day 100: one day before `tomorrow`, 7 days before `week`, 10 days after `late`
    await runJobsAsRole(db, addDays(TODAY, 100), { emailLive: false });
    const daily = (await mine(daniel)).filter((n) => ["deadline_soon", "overdue"].includes(n.kind));
    expect(daily.filter((n) => n.link === `/tasks/${tomorrow}`)).toHaveLength(0);
    expect(daily.filter((n) => n.link === `/tasks/${late}`)).toHaveLength(0);
    expect(daily.filter((n) => n.link === `/tasks/${week}`).map((n) => n.kind)).toEqual(["deadline_soon"]);
    // even with someone's old setting of 1 day
    await db.query(`update public.settings set value = '[7, 1]'::jsonb where key = 'staff_deadline_reminder_days'`);
    await runJobsAsRole(db, addDays(TODAY, 100), { emailLive: false }, [["reminders_again", DAILY_JOBS.find(([n]) => n === "reminders")?.[1] as JobFn]]);
    expect((await mine(daniel)).filter((n) => n.kind === "deadline_soon" && n.link === `/tasks/${tomorrow}`)).toHaveLength(0);
    await db.query(`update public.settings set value = '[14, 7]'::jsonb where key = 'staff_deadline_reminder_days'`);
  });
});

describe("reading: only your own, and the badge", () => {
  it("a person can't read, write or mark someone else's notifications", async () => {
    const task = await newTask(head, priya);
    const note = (await about(priya, task))[0] as Note;
    expect((await actAs(db, yousef, () => db.query(`select 1 from public.notifications where id = $1`, [note.id]))).rows).toHaveLength(0);
    expect((await mine(yousef)).some((n) => n.id === note.id)).toBe(false);
    await actAs(db, yousef, () => db.query(`select public.mark_notifications_read($1::uuid[])`, [[note.id]]));
    expect((await about(priya, task))[0]?.unread).toBe(true);
    expect(await refused(actAs(db, yousef, () => db.query(`insert into public.notifications (user_id, kind, title) values ($1, 'task_assigned', 'Fake')`, [priya])))).toMatch(/permission denied/);
    expect(await refused(actAs(db, priya, () => db.query(`update public.notifications set title = 'Changed' where id = $1`, [note.id])))).toMatch(/permission denied/);
    expect(await refused(actAs(db, priya, () => db.query(`delete from public.notifications where id = $1`, [note.id])))).toMatch(/permission denied|can't be deleted|cannot/i);
    expect(await refused(actAs(db, null, () => db.query(`select * from public.my_notifications('all', 5)`)))).toMatch(/permission denied/);
  });

  it("the badge counts unread; opening one marks it read; Mark all as read empties it", async () => {
    const fresh = await createUser(db, "staff", "fresh@test.local", "Fresh Person");
    expect((await counts(fresh)).unread).toBe(0);
    const ids = [await newTask(head, fresh), await newTask(head, fresh)];
    await setDates(ids[0] as string, { legal_deadline: addDays(TODAY, -1) });
    await notices(TODAY);
    const c = await counts(fresh);
    expect(c).toMatchObject({ unread: 3, assigned: 2, overdue: 1, due_soon: 0 });
    expect(await mine(fresh, "overdue")).toHaveLength(1);
    expect(await mine(fresh, "assigned")).toHaveLength(2);

    const first = (await mine(fresh))[0] as Note;
    await actAs(db, fresh, () => db.query(`select public.mark_notifications_read($1::uuid[])`, [[first.id]]));
    expect((await counts(fresh)).unread).toBe(2);
    await actAs(db, fresh, () => db.query(`select public.mark_notifications_read(null)`));
    expect((await counts(fresh)).unread).toBe(0);
    expect(await mine(fresh)).toHaveLength(3); // read, not gone
  });
});

describe("email: off unless switched on, and only to the demo outbox", () => {
  it("only people who switched it on are claimed, and nobody but the Admin reads the outbox", async () => {
    await db.exec("set role service_role");
    await db.query(`select * from public.claim_instant_notifications()`);
    await db.exec("reset role");
    await actAs(db, daniel, () => db.query(`select public.set_my_email_notifications(true)`));
    const task = await newTask(head, daniel);
    await newTask(head, priya); // switched off
    await db.exec("set role service_role");
    const claimed = (await db.query<{ email: string; link: string }>(`select email, link from public.claim_instant_notifications()`)).rows;
    // the demo sender writes what it would have sent
    await db.query(
      `insert into public.demo_email_outbox (recipient_id, to_address, subject, body_text, notification_ids, dedupe_key) values ($1, 'daniel@test.local', 'New task assigned', 'text', '{}', 'test:1')`,
      [daniel],
    );
    await db.exec("reset role");
    expect(claimed).toEqual([{ email: "daniel@test.local", link: `/tasks/${task}` }]);

    expect((await actAs(db, admin, () => db.query(`select 1 from public.demo_email_outbox`))).rows).toHaveLength(1);
    expect((await actAs(db, daniel, () => db.query(`select 1 from public.demo_email_outbox`))).rows).toHaveLength(0);
    expect((await actAs(db, head, () => db.query(`select 1 from public.demo_email_outbox`))).rows).toHaveLength(0);
    expect(await refused(actAs(db, admin, () => db.query(`insert into public.demo_email_outbox (to_address, subject, body_text, dedupe_key) values ('x@test.local', 'x', 'x', 'x')`)))).toMatch(/permission denied/);
    // only the demo sender exists
    expect(await refused(db.query(`insert into public.demo_email_outbox (to_address, subject, body_text, dedupe_key, sender) values ('x@test.local', 'x', 'x', 'y', 'graph')`))).toMatch(/check constraint/);
    // nothing goes to the real email queue
    expect(await one(`select count(*)::int as v from public.email_outbox where 'daniel@test.local' = any (to_addresses)`)).toBe(0);
    await actAs(db, daniel, () => db.query(`select public.set_my_email_notifications(false)`));
  });
});
