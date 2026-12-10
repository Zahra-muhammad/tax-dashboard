/**
 * Part C: the assistant has no rights of its own. It uses the person's login, its chat belongs to
 * that person, what it did is marked in the audit log, and it can be undone.
 */
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { readChecklistFile, readGuideFiles } from "../../lib/assistant/files";
import { docsFromDatabase, indexKnowledge } from "../../lib/assistant/indexing";
import { VECTOR_SIZE } from "../../lib/assistant/model";
import { dubaiToday } from "../../lib/tax-rules/dates";
import { actAs, createTestDb, createUser, refused } from "./harness";

let db: PGlite;
let head: string;
let admin: string;
let priya: string;
let daniel: string;
let clientId: string;
let serviceId: string;

const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<{ v: T }>(sql, params)).rows[0]?.v as T;
const rows = async <T>(who: string | null, sql: string, params: unknown[] = []) => actAs(db, who, async () => (await db.query<T>(sql, params)).rows);
let n = 0;
const newTask = async (assignee: string) =>
  (await rows<{ id: string }>(head, `select public.create_task($1::jsonb) as id`, [JSON.stringify({ client_id: clientId, service_id: serviceId, period_label: `A ${(n += 1)}`, assignee_id: assignee })]))[0]?.id as string;
/** As the app's server does it: one extra header on the request (see lib/supabase/server.ts). */
async function viaAssistant<T>(fn: () => Promise<T>): Promise<T> {
  await db.query(`select set_config('request.headers', '{"x-finapt-via":"assistant"}', false)`);
  try {
    return await fn();
  } finally {
    await db.query(`select set_config('request.headers', '', false)`);
  }
}
const ask = (who: string, question = "hello", outcome = "proposed") =>
  rows<{ id: string }>(who, `insert into public.assistant_turns (question, reply, action, outcome) values ($1, '{"text":"ok"}'::jsonb, '{"kind":"assign"}'::jsonb, $2) returning id`, [question, outcome]).then((r) => r[0]?.id as string);

beforeAll(async () => {
  db = await createTestDb();
  head = await createUser(db, "head", "head@test.local", "Hamza Qureshi");
  admin = await createUser(db, "admin", "admin@test.local", "Sara Malik");
  priya = await createUser(db, "staff", "priya@test.local", "Priya Nair");
  daniel = await createUser(db, "staff", "daniel@test.local", "Daniel Brooks");
  clientId = await one<string>(`insert into public.clients (legal_name) values ('Assistant Test LLC') returning id as v`);
  serviceId = await one<string>(`select id as v from public.services where code = 'CT-1.1'`);
});

describe("the chat", () => {
  it("is your own; only the Admin reads everyone's (the Assistant log)", async () => {
    const id = await ask(priya, "what is overdue");
    const seen = (who: string) => rows<{ id: string }>(who, `select id from public.assistant_turns where id = $1`, [id]);
    expect(await seen(priya)).toHaveLength(1);
    expect(await seen(daniel)).toHaveLength(0);
    expect(await seen(head)).toHaveLength(0);
    expect(await seen(admin)).toHaveLength(1);
    await actAs(db, null, async () => expect(await refused(db.query(`select id from public.assistant_turns`))).toMatch(/permission denied/));
  });

  it("nobody writes in someone else's name, or changes or deletes what was asked", async () => {
    const id = await ask(priya);
    await actAs(db, priya, async () => {
      expect(await refused(db.query(`insert into public.assistant_turns (user_id, question, reply, outcome) values ($1, 'x', '{}'::jsonb, 'answered')`, [daniel]))).toMatch(/row-level security/);
      for (const column of ["question = 'other'", "action = '{}'::jsonb", "reply = '{}'::jsonb", `user_id = '${daniel}'`]) {
        expect(await refused(db.query(`update public.assistant_turns set ${column} where id = $1`, [id])), column).toMatch(/permission denied/);
      }
      expect(await refused(db.query(`delete from public.assistant_turns where id = $1`, [id]))).toMatch(/permission denied/);
    });
    // the Admin reads the log but doesn't press somebody else's Confirm
    expect(await rows(admin, `update public.assistant_turns set outcome = 'confirmed' where id = $1 returning id`, [id])).toHaveLength(0);
    expect(await rows(priya, `update public.assistant_turns set outcome = 'cancelled', decided_at = now() where id = $1 returning id`, [id])).toHaveLength(1);
  });

  it("a card is used once: the second Confirm finds nothing to claim", async () => {
    const id = await ask(priya);
    const claim = () => rows(priya, `update public.assistant_turns set outcome = 'confirmed', decided_at = now() where id = $1 and outcome = 'proposed' returning id`, [id]);
    expect(await claim()).toHaveLength(1);
    expect(await claim()).toHaveLength(0);
  });

  it("only the Admin switches it on or off", async () => {
    for (const who of [priya, head]) await actAs(db, who, async () => void (await refused(db.query(`select public.update_setting('assistant_enabled', 'false'::jsonb)`))));
    expect(await one(`select value as v from public.settings where key = 'assistant_enabled'`)).toBe(true);
    await rows(admin, `select public.update_setting('assistant_enabled', 'false'::jsonb)`);
    expect(await one(`select value as v from public.settings where key = 'assistant_enabled'`)).toBe(false);
    await rows(admin, `select public.update_setting('assistant_enabled', 'true'::jsonb)`);
  });
});

describe("no extra rights, and a mark in the audit log", () => {
  it("Staff can't assign work through it either", async () => {
    const id = await newTask(priya);
    await viaAssistant(() => actAs(db, priya, async () => expect(await refused(db.query(`select public.assign_tasks($1::uuid[], $2)`, [[id], daniel]))).toMatch(/Only the Head/)));
    expect(await one(`select assignee_id as v from public.tasks where id = $1`, [id])).toBe(priya);
  });

  it("“via the assistant” is written only for changes confirmed there, with the person's own name", async () => {
    const byHand = await newTask(priya);
    const byAssistant = await newTask(priya);
    await rows(head, `select public.assign_tasks($1::uuid[], $2)`, [[byHand], daniel]);
    await viaAssistant(() => rows(head, `select public.assign_tasks($1::uuid[], $2)`, [[byAssistant], daniel]));
    const log = (id: string) => rows<{ via: string | null; user_id: string }>(admin, `select via, user_id from public.audit_log where entity_id = $1 and action = 'reassign'`, [id]);
    expect(await log(byHand)).toEqual([{ via: null, user_id: head }]);
    expect(await log(byAssistant)).toEqual([{ via: "assistant", user_id: head }]);
  });

  it("a strange header never stops a change", async () => {
    await db.query(`select set_config('request.headers', 'not json', false)`);
    const id = await newTask(priya);
    await db.query(`select set_config('request.headers', '', false)`);
    expect(await one(`select via as v from public.audit_log where entity_id = $1`, [id])).toBeNull();
  });
});

describe("undo", () => {
  it("an assignment goes back to who had it, with the old date and priority; a task someone changed since is left alone", async () => {
    const [a, b] = [await newTask(priya), await newTask(priya)];
    await rows(head, `select public.assign_tasks($1::uuid[], $2, '2030-01-10'::date, false, 'high', null)`, [[a], priya]);
    const before = JSON.stringify([
      { id: a, assignee_id: priya, due_on: "2030-01-10", priority: "high" },
      { id: b, assignee_id: priya, due_on: null, priority: "normal" },
    ]);
    await rows(head, `select public.assign_tasks($1::uuid[], $2, '2030-02-20'::date, false, 'urgent', null)`, [[a, b], daniel]);
    await rows(head, `select public.assign_tasks($1::uuid[], $2)`, [[b], admin]); // changed since
    await actAs(db, daniel, async () => expect(await refused(db.query(`select public.undo_assign_tasks($1::jsonb, $2)`, [before, daniel]))).toMatch(/Only the Head/));
    expect((await rows<{ v: number }>(head, `select public.undo_assign_tasks($1::jsonb, $2) as v`, [before, daniel]))[0]?.v).toBe(1);
    expect((await db.query(`select assignee_id, due_on::text, priority from public.tasks where id = $1`, [a])).rows[0]).toEqual({ assignee_id: priya, due_on: "2030-01-10", priority: "high" });
    expect(await one(`select assignee_id as v from public.tasks where id = $1`, [b])).toBe(admin);
    expect(await one(`select title as v from public.notifications where user_id = $1 and title like 'Undone%'`, [daniel])).toBe("Undone: 1 task is no longer assigned to you");
  });

  it("a reminder reaches the colleague, leaves a comment on the task, and isn't sent twice in 10 minutes", async () => {
    const id = await newTask(daniel);
    const send = () => rows<{ v: string }>(priya, `select public.send_internal_reminder($1, $2, 'The TRN please') as v`, [id, daniel]);
    const sent = (await send())[0]?.v as string;
    expect(await one(`select title as v from public.notifications where id = $1`, [sent])).toMatch(/^Reminder from Priya Nair: .*Assistant Test LLC/);
    expect(await one(`select body as v from public.task_comments where task_id = $1 and body like 'Reminder%'`, [id])).toBe("Reminder sent to Daniel Brooks: The TRN please");
    expect(await refused(send())).toMatch(/You reminded Daniel Brooks about this task a moment ago/);

    const undo = (who: string) => rows<{ v: number }>(who, `select public.undo_internal_reminder($1::uuid[]) as v`, [[sent]]).then((r) => r[0]?.v);
    expect(await undo(head)).toBe(0); // only the sender
    expect(await undo(priya)).toBe(1);
    const seen = await rows<{ id: string }>(daniel, `select id from public.my_notifications('all', 100)`);
    expect(seen.map((x) => x.id)).not.toContain(sent);
  });

  it("a reminder that was read can't be taken back; a visitor can't send one", async () => {
    const id = await newTask(daniel);
    const sent = (await rows<{ v: string }>(head, `select public.send_internal_reminder($1, $2) as v`, [id, daniel]))[0]?.v as string;
    await rows(daniel, `select public.mark_notifications_read($1::uuid[])`, [[sent]]);
    expect((await rows<{ v: number }>(head, `select public.undo_internal_reminder($1::uuid[]) as v`, [[sent]]))[0]?.v).toBe(0);
    await actAs(db, null, async () => expect(await refused(db.query(`select public.send_internal_reminder($1, $2)`, [id, daniel]))).toMatch(/permission denied/));
  });
});

describe("npm run assistant:index", () => {
  /** A pretend model: one direction per word it knows, so "near in meaning" can be checked. */
  const vector = (text: string) => {
    const v = Array.from({ length: VECTOR_SIZE }, () => 0);
    v[0] = 0.1;
    if (/bell/i.test(text)) v[1] = 1;
    if (/proposal/i.test(text)) v[2] = 1;
    return v;
  };
  const embed = async (texts: string[]) => texts.map(vector);

  it("saves the guide, the checklist, the rules and the services; a second run writes nothing", async () => {
    const guides = await readGuideFiles();
    const docs = [...(await readChecklistFile()), ...(await docsFromDatabase(db, dubaiToday()))];
    const first = await indexKnowledge(db, { guides, docs, model: "test-model", embed });
    expect(first).toMatchObject({ written: first.total, embedded: first.total, withoutVector: 0, archived: 0 });
    const saved = (source: string) => one<number>(`select count(*)::int as v from public.assistant_chunks where source = $1`, [source]);
    for (const [source, least] of [["guide", 60], ["checklist", 3], ["rule", 90], ["service", 24]] as const) expect(await saved(source), source).toBeGreaterThanOrEqual(least);
    expect(await indexKnowledge(db, { guides, docs, model: "test-model", embed })).toMatchObject({ written: 0, embedded: 0, archived: 0 });

    // an edited part is written and read again; a removed one is archived, not deleted
    const [g, ...rest] = guides;
    const edited = { ...g!, docs: g!.docs.slice(1).map((d, i) => (i === 0 ? { ...d, body: `${d.body} More.` } : d)) };
    expect(await indexKnowledge(db, { guides: [edited, ...rest], docs, model: "test-model", embed })).toMatchObject({ written: 1, embedded: 1, archived: 1 });
    expect(await indexKnowledge(db, { guides, docs, model: "test-model", embed })).toMatchObject({ written: 2, archived: 0 });
  });

  it("works without a model: everything is saved, nothing has a vector", async () => {
    const guides = await readGuideFiles();
    const g = guides[0]!;
    const one = { ...g, docs: g.docs.map((d) => ({ ...d, body: `${d.body} Changed.` })) };
    const docs = [...(await readChecklistFile()), ...(await docsFromDatabase(db, dubaiToday()))];
    const r = await indexKnowledge(db, { guides: [one, ...guides.slice(1)], docs, model: "test-model", embed: async () => null });
    expect(r).toMatchObject({ written: g.docs.length, embedded: 0, withoutVector: g.docs.length });
    await indexKnowledge(db, { guides, docs, model: "test-model", embed });
  });

  it("finds the parts closest in meaning, only for the same model; the checklist is hidden from Staff", async () => {
    const near = (who: string, text: string, model = "test-model") =>
      rows<{ source: string; ref: string; similarity: number }>(who, `select source, ref, similarity from public.match_assistant_chunks($1, $2, 30)`, [JSON.stringify(vector(text)), model]);
    const bell = await near(priya, "the bell");
    expect(bell[0]?.ref).toMatch(/notifications/);
    expect(bell[0]?.similarity).toBeGreaterThan(0.9);
    expect(await near(priya, "the bell", "another-model")).toHaveLength(0);

    const sources = async (who: string) => (await rows<{ source: string }>(who, `select distinct source from public.assistant_chunks order by 1`)).map((r) => r.source);
    expect(await sources(priya)).toEqual(["guide", "rule", "service"]);
    expect(await sources(head)).toEqual(["checklist", "guide", "rule", "service"]);
    await actAs(db, admin, async () => expect(await refused(db.query(`update public.assistant_chunks set body = 'x'`))).toMatch(/permission denied/));
    await actAs(db, null, async () => expect(await refused(db.query(`select id from public.assistant_chunks`))).toMatch(/permission denied/));
  });
});
