/**
 * Deleting clients (20261215000100_delete_clients.sql): only an Admin, only through
 * delete_clients(), only a client without tax records, all or nothing.
 */
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { actAs, createTestDb, createUser, refused } from "./harness";

let db: PGlite;
let admin: string;
let head: string;
let staff: string;
let mistake: string; // added by mistake, with a bit of everything attached
let member: string; // a group company of the mistake, which stays
let filed: string; // a return was filed: a tax record

const count = async (sql: string, params: unknown[] = []) => Number((await db.query<{ n: number }>(sql, params)).rows[0]?.n ?? 0);
const id = async (sql: string, params: unknown[] = []) => (await db.query<{ id: string }>(sql, params)).rows[0]?.id as string;

async function newClient(name: string): Promise<string> {
  return id(`insert into public.clients (legal_name, owner_id, created_by) values ($1, $2, $2) returning id`, [name, staff]);
}

async function newTask(clientId: string, code: string): Promise<string> {
  const service = await id(`select id from public.services where code = $1`, [code]);
  return (
    await actAs(db, staff, () =>
      db.query<{ id: string }>(`select public.create_task($1::jsonb) as id`, [
        JSON.stringify({ client_id: clientId, service_id: service, period_label: "FY 2025", period_start: "2025-01-01", period_end: "2025-12-31", assignee_id: staff }),
      ]),
    )
  ).rows[0]?.id as string;
}

beforeAll(async () => {
  db = await createTestDb();
  admin = await createUser(db, "admin", "admin@delete.test");
  head = await createUser(db, "head", "head@delete.test");
  staff = await createUser(db, "staff", "staff@delete.test");

  mistake = await newClient("Typo Trading LLC");
  member = await newClient("Typo Group Member LLC");
  await db.query(`update public.clients set parent_client_id = $1 where id = $2`, [mistake, member]);
  await db.query(`insert into public.client_contacts (client_id, name, email, is_primary) values ($1, 'Fatima', 'fatima@typo.test', true)`, [mistake]);
  await actAs(db, staff, () => db.query(`select public.set_client_identity($1, '784-1990-1234567-1', 'N1234567')`, [mistake]));
  const task = await newTask(mistake, "CT-1.4");
  await db.query(`insert into public.task_comments (task_id, user_id, body) values ($1, $2, 'first note')`, [task, staff]);
  const doc = await id(
    `insert into public.client_documents (client_id, task_id, doc_type, file_path, file_name, uploaded_by) values ($1, $2, 'Trade License', 'clients/typo/licence.pdf', 'licence.pdf', $3) returning id`,
    [mistake, task, staff],
  );
  await db.query(`update public.task_checklist set document_id = $1 where task_id = $2 and id = (select id from public.task_checklist where task_id = $2 limit 1)`, [doc, task]);
  await db.query(`insert into public.recurrences (client_id, service_id, frequency, anchor_date, next_run) values ($1, (select id from public.services where code = 'VAT-2.4'), 'quarterly', '2026-09-30', '2026-10-01')`, [mistake]);
  const proposal = await id(`insert into public.proposals (client_id, payment_term, valid_until, vat_rate_bp, created_by) values ($1, 'on_submission', current_date + 30, 500, $2) returning id`, [mistake, staff]);
  await db.query(
    `insert into public.proposal_lines (proposal_id, service_id, description, quantity, unit_fee_fils, line_total_fils, sort_order) values ($1, (select id from public.services where code = 'CT-1.4'), 'CT return', 1, 200000, 200000, 0)`,
    [proposal],
  );
  await db.query(`insert into public.invoices (client_id, task_id, description, vat_rate_bp, amount_fils, vat_fils, total_fils) values ($1, $2, 'CT return', 500, 100000, 5000, 105000)`, [mistake, task]);
  await db.query(`insert into public.notifications (user_id, kind, title, link) values ($1, 'assigned', 'New task', $2)`, [staff, `/tasks/${task}`]);

  filed = await newClient("Filed Return LLC");
  const filedTask = await newTask(filed, "CT-1.4");
  await db.query(`update public.tasks set filed_at = now() where id = $1`, [filedTask]);
});

describe("deleting clients", () => {
  it("Staff and the Head can't, and nobody can delete a client row directly", async () => {
    for (const who of [staff, head]) {
      expect(await actAs(db, who, () => refused(db.query(`select public.delete_clients($1::uuid[])`, [[mistake]])))).toMatch(/Only an Admin/);
    }
    expect(await actAs(db, null, () => refused(db.query(`select public.delete_clients($1::uuid[])`, [[mistake]])))).toMatch(/permission denied/);
    expect(await actAs(db, admin, () => refused(db.query(`delete from public.clients where id = $1`, [mistake])))).toMatch(/permission denied|Archive them instead/);
    expect(await refused(db.query(`delete from public.clients where id = $1`, [mistake]))).toMatch(/Archive them instead/);
    // switching the setting on by hand doesn't open the door for the app's roles
    expect(
      await actAs(db, admin, async () => {
        await db.query(`select set_config('app.deleting_clients', 'on', false)`);
        try {
          return await refused(db.query(`delete from public.client_contacts where client_id = $1`, [mistake]));
        } finally {
          await db.query(`select set_config('app.deleting_clients', '', false)`);
        }
      }),
    ).toMatch(/permission denied|Archive them instead/);
  });

  it("says why a client with tax records can only be archived, and then deletes nothing", async () => {
    expect((await db.query<{ why: string | null }>(`select public.client_delete_blockers($1) as why`, [filed])).rows[0]?.why).toBe("a return was filed");
    expect((await db.query<{ why: string | null }>(`select public.client_delete_blockers($1) as why`, [mistake])).rows[0]?.why).toBeNull();
    const message = await actAs(db, admin, () => refused(db.query(`select public.delete_clients($1::uuid[])`, [[mistake, filed]])));
    expect(message).toMatch(/can only be archived: Filed Return LLC \(a return was filed\)/);
    expect(await count(`select count(*)::int as n from public.clients where id = any($1::uuid[])`, [[mistake, filed]])).toBe(2);
  });

  it("deletes a client added by mistake with everything attached; its group company stays", async () => {
    const before = await count(`select count(*)::int as n from public.audit_log where action = 'delete'`);
    const files = (await actAs(db, admin, () => db.query<{ files: string[] }>(`select public.delete_clients($1::uuid[]) as files`, [[mistake]]))).rows[0]?.files;
    expect(files).toEqual(["clients/typo/licence.pdf"]);

    expect(await count(`select count(*)::int as n from public.clients where id = $1`, [mistake])).toBe(0);
    for (const table of ["tasks", "client_contacts", "client_documents", "recurrences", "proposals", "invoices", "communications", "client_identity"]) {
      expect(await count(`select count(*)::int as n from public.${table} where client_id = $1`, [mistake]), table).toBe(0);
    }
    expect(await count(`select count(*)::int as n from public.task_comments c left join public.tasks t on t.id = c.task_id where t.id is null`)).toBe(0);
    expect((await db.query<{ parent: string | null }>(`select parent_client_id as parent from public.clients where id = $1`, [member])).rows[0]?.parent).toBeNull();
    expect(await count(`select count(*)::int as n from public.notifications where link like '/tasks/%' and archived_at is null`)).toBe(0);

    // the history keeps who deleted what
    expect(await count(`select count(*)::int as n from public.audit_log where action = 'delete'`)).toBeGreaterThan(before);
    expect(await count(`select count(*)::int as n from public.audit_log where action = 'delete' and entity = 'clients' and entity_id = $1 and user_id = $2`, [mistake, admin])).toBe(1);
    // and the guard is back on afterwards
    expect(await refused(db.query(`delete from public.clients where id = $1`, [member]))).toMatch(/Archive them instead/);
  });

  it("refuses a list with a client that doesn't exist", async () => {
    expect(await actAs(db, admin, () => refused(db.query(`select public.delete_clients($1::uuid[])`, [[member, "00000000-0000-0000-0000-000000000001"]])))).toMatch(/don't exist/);
    expect(await count(`select count(*)::int as n from public.clients where id = $1`, [member])).toBe(1);
  });
});
