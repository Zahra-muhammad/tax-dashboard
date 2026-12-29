/** Assigning work (Part A, 10 Dec 2026): who may, what changes, who is told, what the history keeps. */
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { actAs, createTestDb, createUser, refused } from "./harness";

let db: PGlite;
let head: string;
let admin: string;
let priya: string;
let daniel: string;
let clientId: string;
let serviceId: string;

async function newTask(assignee: string | null, period: string): Promise<string> {
  const r = await actAs(db, head, () =>
    db.query<{ id: string }>(`select public.create_task($1::jsonb) as id`, [JSON.stringify({ client_id: clientId, service_id: serviceId, period_label: period, assignee_id: assignee })]),
  );
  return r.rows[0]?.id as string;
}
const task = async (id: string) => (await db.query<{ assignee_id: string | null; due_on: string | null; priority: string; legal_deadline: string | null }>(`select assignee_id, due_on::text, priority, legal_deadline::text from public.tasks where id = $1`, [id])).rows[0];
const assign = (as: string | null, args: { ids: string[]; to: string; due?: string | null; clear?: boolean; priority?: string | null; note?: string | null }) =>
  actAs(db, as, () =>
    db.query<{ n: number }>(`select public.assign_tasks($1::uuid[], $2, $3::date, $4, $5, $6) as n`, [args.ids, args.to, args.due ?? null, args.clear ?? false, args.priority ?? null, args.note ?? null]),
  );
/** what this person sees in their own updates (row level security applies) */
const updatesOf = async (who: string) =>
  (await actAs(db, who, () => db.query<{ title: string; body: string | null; link: string }>(`select title, body, link from public.notifications where type = 'assigned' and user_id is not null order by created_at, title`))).rows;

beforeAll(async () => {
  db = await createTestDb();
  head = await createUser(db, "head", "head@test.local", "Hamza Qureshi");
  admin = await createUser(db, "admin", "admin@test.local", "Sara Malik");
  priya = await createUser(db, "staff", "priya@test.local", "Priya Nair");
  daniel = await createUser(db, "staff", "daniel@test.local", "Daniel Brooks");
  clientId = (await db.query<{ id: string }>(`insert into public.clients (legal_name) values ('Assign Test LLC') returning id`)).rows[0]?.id as string;
  serviceId = (await db.query<{ id: string }>(`select id from public.services where code = 'CT-1.1'`)).rows[0]?.id as string;
});

describe("who can assign work", () => {
  it("Staff can't: not with the function, not by changing the task, not with a new task for someone else", async () => {
    const mine = await newTask(priya, "Staff 1");
    const theirs = await newTask(daniel, "Staff 2");
    await actAs(db, priya, async () => {
      expect(await refused(db.query(`select public.assign_tasks($1::uuid[], $2)`, [[mine], daniel]))).toMatch(/Only the Head/);
      expect(await refused(db.query(`update public.tasks set assignee_id = $2 where id = $1`, [mine, daniel]))).toMatch(/Only the Head/);
      // taking somebody else's work is assigning too
      expect(await refused(db.query(`update public.tasks set assignee_id = $2 where id = $1`, [theirs, priya]))).toMatch(/Only the Head/);
      expect(await refused(db.query(`insert into public.tasks (client_id, service_id, stage, assignee_id) values ($1, $2, 'Docs', $3)`, [clientId, serviceId, daniel]))).toMatch(/Only the Head/);
      expect(await refused(db.query(`update public.tasks set priority = 'urgent' where id = $1`, [mine]))).toMatch(/finish-by date or the priority/);
      expect(await refused(db.query(`update public.tasks set due_on = '2030-01-01' where id = $1`, [mine]))).toMatch(/finish-by date or the priority/);
    });
    expect((await task(mine))?.assignee_id).toBe(priya);
    expect((await task(theirs))?.assignee_id).toBe(daniel);
  });

  it("the row level security policy refuses it by itself, even without the write guard", async () => {
    await db.query(`alter table public.tasks disable trigger tasks_guard_write`);
    try {
      await actAs(db, priya, async () => {
        expect(await refused(db.query(`insert into public.tasks (client_id, service_id, stage, assignee_id) values ($1, $2, 'Docs', $3)`, [clientId, serviceId, daniel]))).toMatch(/row-level security/);
      });
    } finally {
      await db.query(`alter table public.tasks enable trigger tasks_guard_write`);
    }
  });

  it("Staff still create work for themselves; visitors can do nothing", async () => {
    await actAs(db, priya, () => db.query(`insert into public.tasks (client_id, service_id, stage, assignee_id) values ($1, $2, 'Docs', $3)`, [clientId, serviceId, priya]));
    const id = await newTask(priya, "Anon");
    await actAs(db, null, async () => {
      expect(await refused(db.query(`select public.assign_tasks($1::uuid[], $2)`, [[id], daniel]))).toMatch(/permission denied/);
    });
  });
});

describe("assigning", () => {
  it("the Head gives a task to a person with a finish-by date, a priority and a note; the legal deadline doesn't move", async () => {
    const id = await newTask(priya, "One");
    await db.query(`update public.tasks set legal_deadline = '2030-03-31', legal_deadline_source = 'manual' where id = $1`, [id]);
    const before = (await updatesOf(daniel)).length;
    const r = await assign(head, { ids: [id], to: daniel, due: "2030-02-15", priority: "high", note: "Priya is on leave" });
    expect(r.rows[0]?.n).toBe(1);
    expect(await task(id)).toEqual({ assignee_id: daniel, due_on: "2030-02-15", priority: "high", legal_deadline: "2030-03-31" });

    // the history: who, to whom, when, the options
    const h = await actAs(db, head, () => db.query<{ action: string; entity: string; user_id: string; at: string; before: Record<string, unknown>; after: Record<string, unknown> }>(`select action, entity, user_id, at, before, after from public.task_history($1)`, [id]));
    const entry = h.rows.find((x) => x.action === "reassign");
    expect(entry).toMatchObject({ user_id: head, before: { assignee_id: priya, due_on: null, priority: "normal" }, after: { assignee_id: daniel, due_on: "2030-02-15", priority: "high" } });
    expect(entry?.at).toBeTruthy();
    // and the note
    expect(h.rows.find((x) => x.entity === "task_comments")).toMatchObject({ user_id: head, after: { body: "Reassigned to Daniel Brooks: Priya is on leave" } });

    // only the person who got the work is told, once, with a link to it
    const told = await updatesOf(daniel);
    expect(told.length).toBe(before + 1);
    expect(told.at(-1)).toEqual({
      title: "New task assigned: CT Registration One – Assign Test LLC (due 15 Feb 2030, finish-by)",
      body: "Assigned by Hamza Qureshi · High priority · Priya is on leave",
      link: `/tasks/${id}`,
    });
    expect((await updatesOf(priya)).some((n) => n.link === `/tasks/${id}` && n.body?.includes("on leave"))).toBe(false);
  });

  it("many tasks at once go to one person with ONE update; each task has its own history entry", async () => {
    const ids = [await newTask(priya, "Bulk 1"), await newTask(priya, "Bulk 2"), await newTask(null, "Bulk 3")];
    const before = (await updatesOf(daniel)).length;
    expect((await assign(admin, { ids, to: daniel, note: "Team change" })).rows[0]?.n).toBe(3);
    const told = await updatesOf(daniel);
    expect(told.length).toBe(before + 1);
    // one summary; its link opens the person's task list showing exactly these 3
    expect(told.at(-1)).toEqual({ title: "You've been assigned 3 tasks", body: "Assigned by Sara Malik · Team change", link: expect.stringMatching(/^\/tasks\?batch=[0-9a-f-]{36}$/) });
    for (const id of ids) {
      const h = await actAs(db, head, () => db.query<{ action: string }>(`select action from public.task_history($1) where action = 'reassign'`, [id]));
      expect(h.rows).toHaveLength(1);
    }
    const first = await db.query<{ body: string }>(`select body from public.task_comments where task_id = $1`, [ids[2]]);
    expect(first.rows[0]?.body).toBe("Assigned to Daniel Brooks: Team change"); // nobody had it before
  });

  it("leaves each task's own date and priority when none is given, and takes the date off when asked", async () => {
    const id = await newTask(priya, "Keep");
    await assign(head, { ids: [id], to: priya, due: "2030-02-15", priority: "urgent" });
    await assign(head, { ids: [id], to: daniel });
    expect(await task(id)).toMatchObject({ assignee_id: daniel, due_on: "2030-02-15", priority: "urgent" });
    await assign(head, { ids: [id], to: daniel, clear: true, priority: "normal" });
    expect(await task(id)).toMatchObject({ assignee_id: daniel, due_on: null, priority: "normal" });
    expect((await updatesOf(daniel)).some((n) => n.title === "Changed: CT Registration: Assign Test LLC" && n.link === `/tasks/${id}`)).toBe(true);
    // nothing to change: nobody is told
    const before = (await updatesOf(daniel)).length;
    expect((await assign(head, { ids: [id], to: daniel })).rows[0]?.n).toBe(0);
    expect((await updatesOf(daniel)).length).toBe(before);
  });

  it("assigning work to yourself doesn't send you an update", async () => {
    const id = await newTask(priya, "Self");
    await assign(head, { ids: [id], to: head });
    expect(await updatesOf(head)).toEqual([]);
  });

  it("is all or nothing: one finished task, unknown task, past date or person who left stops it", async () => {
    const open = await newTask(priya, "Open");
    const done = await newTask(priya, "Done");
    await db.query(`update public.tasks set status = 'done' where id = $1`, [done]);
    const gone = await createUser(db, "staff", "gone@test.local", "Gone Person");
    await db.query(`update public.profiles set active = false where id = $1`, [gone]);
    const tryIt = (q: Promise<unknown>) => refused(q);
    expect(await tryIt(assign(head, { ids: [open, done], to: daniel }))).toMatch(/Only open tasks/);
    expect(await tryIt(assign(head, { ids: [open, "00000000-0000-4000-8000-000000000000"], to: daniel }))).toMatch(/can't be found/);
    expect(await tryIt(assign(head, { ids: [open], to: daniel, due: "2020-01-01" }))).toMatch(/in the past/);
    expect(await tryIt(assign(head, { ids: [open], to: gone }))).toMatch(/active staff member/);
    expect(await tryIt(assign(head, { ids: [open], to: daniel, priority: "asap" }))).toMatch(/Normal, High or Urgent/);
    expect((await task(open))?.assignee_id).toBe(priya);
  });
});
