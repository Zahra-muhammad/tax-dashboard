/** Phase 9: bulk reassignment. */
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { actAs, createTestDb, createUser, refused } from "./harness";

let db: PGlite;
let head: string;
let from: string;
let to: string;
let inactive: string;
const tasks: string[] = [];

beforeAll(async () => {
  db = await createTestDb();
  head = await createUser(db, "head", "head@test.local");
  from = await createUser(db, "staff", "from@test.local", "Priya Nair");
  to = await createUser(db, "staff", "to@test.local", "Yousef Saleh");
  inactive = await createUser(db, "staff", "gone@test.local");
  await db.query(`update public.profiles set active = false where id = $1`, [inactive]);
  const clientId = (await db.query<{ id: string }>(`insert into public.clients (legal_name) values ('Team Test LLC') returning id`)).rows[0]?.id;
  const serviceId = (await db.query<{ id: string }>(`select id from public.services where code = 'VAT-2.4'`)).rows[0]?.id;
  for (let i = 0; i < 6; i++) {
    const r = await actAs(db, head, () =>
      db.query<{ id: string }>(`select public.create_task($1::jsonb) as id`, [JSON.stringify({ client_id: clientId, service_id: serviceId, period_label: `P${i}`, assignee_id: from })]),
    );
    tasks.push(r.rows[0]?.id as string);
  }
});

describe("bulk reassignment", () => {
  it("staff can't reassign, even through the function", async () => {
    await actAs(db, from, async () => {
      expect(await refused(db.query(`select public.reassign_tasks($1::uuid[], $2)`, [tasks.slice(0, 2), to]))).toMatch(/Only the Head/);
    });
  });

  it("refuses an inactive person", async () => {
    await actAs(db, head, async () => {
      expect(await refused(db.query(`select public.reassign_tasks($1::uuid[], $2)`, [tasks.slice(0, 2), inactive]))).toMatch(/active staff member/);
    });
  });

  it("the Head reassigns 5 tasks at once; each shows in its history; the new owner is told once", async () => {
    const five = tasks.slice(0, 5);
    const r = await actAs(db, head, () => db.query<{ n: number }>(`select public.reassign_tasks($1::uuid[], $2, 'Priya is on leave') as n`, [five, to]));
    expect(r.rows[0]?.n).toBe(5);
    const owners = await db.query<{ assignee_id: string }>(`select assignee_id from public.tasks where id = any($1::uuid[])`, [five]);
    expect(owners.rows.every((o) => o.assignee_id === to)).toBe(true);
    expect((await db.query(`select 1 from public.tasks where id = $1 and assignee_id = $2`, [tasks[5], from])).rows.length).toBe(1);

    for (const id of five) {
      const h = await actAs(db, head, () => db.query<{ action: string; user_id: string; before: { assignee_id: string }; after: { assignee_id: string } }>(`select action, user_id, before, after from public.task_history($1)`, [id]));
      const entry = h.rows.find((x) => x.action === "reassign");
      expect(entry).toMatchObject({ user_id: head, before: { assignee_id: from }, after: { assignee_id: to } });
    }
    const comments = await db.query<{ body: string }>(`select body from public.task_comments where task_id = $1`, [five[0]]);
    expect(comments.rows[0]?.body).toBe("Reassigned to Yousef Saleh: Priya is on leave");
    const notes = await db.query<{ title: string; n: number }>(`select title, cardinality(task_ids) as n from public.notifications where user_id = $1 and public.notification_type(kind) = 'assigned'`, [to]);
    expect(notes.rows).toEqual([{ title: "You've been assigned 5 tasks", n: 5 }]);
  });

  it("filed tasks stay with the person who did them", async () => {
    await db.query(`update public.tasks set status = 'done' where id = $1`, [tasks[5]]);
    await actAs(db, head, async () => {
      expect(await refused(db.query(`select public.reassign_tasks($1::uuid[], $2)`, [[tasks[5]], to]))).toMatch(/Only open tasks/);
    });
  });
});
