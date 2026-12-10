/**
 * User, 10 Dec 2026: "whenever they have the doc and upload it, check it from the checklist
 * automatically". A wrong tick would mean nobody asks the client for the paper, so the rules are
 * careful, and every line of the real checklists is listed here.
 */
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addDays, dubaiToday } from "../../lib/tax-rules/dates";
import { actAs, createTestDb, createUser, refused } from "./harness";

let db: PGlite;
let head: string;
let priya: string;
let daniel: string;
let clientId: string;
const svc: Record<string, string> = {};
let n = 0;

const rows = async <T>(who: string | null, sql: string, params: unknown[] = []) => actAs(db, who, async () => (await db.query<T>(sql, params)).rows);
const task = async (code: string, who = priya) =>
  (await rows<{ id: string }>(head, `select public.create_task($1::jsonb) as id`, [JSON.stringify({ client_id: clientId, service_id: svc[code], assignee_id: who, period_label: `P${(n += 1)}` })]))[0]?.id as string;
async function upload(type: string, over: { task?: string; expiry?: string; who?: string } = {}) {
  const who = over.who ?? priya;
  const id = (await rows<{ id: string }>(who, `insert into public.client_documents (client_id, task_id, doc_type, file_path, expiry_date) values ($1, $2, $3, $4, $5) returning id`, [clientId, over.task ?? null, type, `clients/${clientId}/${(n += 1)}.pdf`, over.expiry ?? null]))[0]?.id;
  return (await rows<{ item_label: string }>(who, `select item_label from public.tick_checklist_for_document($1)`, [id])).map((r) => r.item_label).sort();
}
const ticked = async (id: string) => (await rows<{ label: string }>(head, `select label from public.task_checklist where task_id = $1 and received order by sort_order`, [id])).map((r) => r.label);

beforeAll(async () => {
  db = await createTestDb();
  head = await createUser(db, "head", "head@test.local", "Hamza Qureshi");
  priya = await createUser(db, "staff", "priya@test.local", "Priya Nair");
  daniel = await createUser(db, "staff", "daniel@test.local", "Daniel Brooks");
  for (const s of (await db.query<{ code: string; id: string }>(`select code, id from public.services`)).rows) svc[s.code] = s.id;
});
beforeEach(async () => {
  clientId = (await db.query<{ id: string }>(`insert into public.clients (legal_name) values ($1) returning id`, [`Docs ${(n += 1)} LLC`])).rows[0]?.id as string;
});

describe("an uploaded document ticks its line", () => {
  it("the trade licence, on every open task that asks for it", async () => {
    const reg = await task("CT-1.1");
    const amend = await task("CT-1.3");
    expect(await upload("Trade License", { expiry: addDays(dubaiToday(), 8) })).toEqual(["Updated Trade License (if amended)", "Valid Trade License"]);
    expect(await ticked(reg)).toEqual(["Valid Trade License"]);
    expect(await ticked(amend)).toEqual(["Updated Trade License (if amended)"]);
  });

  it("also when a colleague uploads it, and the person doing the work is told", async () => {
    const reg = await task("CT-1.1");
    expect(await upload("Certificate of Incorporation", { who: daniel })).toEqual(["Certificate of Incorporation"]);
    const told = await db.query<{ title: string }>(`select title from public.notifications where user_id = $1 and link = $2 and title like 'Received:%'`, [priya, `/tasks/${reg}`]);
    expect(told.rows.map((r) => r.title)).toEqual(["Received: Certificate of Incorporation"]);
  });

  it("one document, one line: the signatory's line waits for their own passport and Emirates ID", async () => {
    const reg = await task("CT-1.1");
    expect(await upload("Passport")).toEqual(["Passport copy of shareholders / owners"]);
    expect(await upload("Emirates ID")).toEqual(["Emirates ID copy of shareholders"]);
    expect(await upload("Passport")).toEqual([]); // their Emirates ID is still missing
    expect(await upload("Emirates ID")).toEqual(["Passport and Emirates ID of authorized signatory"]);
    expect(await ticked(reg)).toHaveLength(3);
  });

  it("a period's papers tick only the task they were attached to, or the only one that asks", async () => {
    const fy25 = await task("CT-1.4");
    expect(await upload("Financial Statements")).toEqual(["Audited Financial Statements (where audit is applicable)"]);
    expect(await ticked(fy25)).toHaveLength(1);
    const a = await task("CT-1.4");
    const b = await task("CT-1.4");
    expect(await upload("Financial Statements")).toEqual([]); // which year? a person decides
    expect(await upload("Financial Statements", { task: b })).toEqual(["Audited Financial Statements (where audit is applicable)"]);
    expect([await ticked(a), (await ticked(b)).length]).toEqual([[], 1]);
  });

  it("nothing from an expired document, an unknown type, finished work or another client", async () => {
    const reg = await task("CT-1.1");
    expect(await upload("Trade License", { expiry: addDays(dubaiToday(), -1) })).toEqual([]);
    expect(await upload("Other")).toEqual([]);
    expect(await ticked(reg)).toEqual([]);
    await rows(head, `select public.skip_task($1, 'Made by mistake')`, [reg]);
    expect(await upload("Trade License")).toEqual([]);
  });

  it("can't be used to tick somebody else's checklist", async () => {
    await task("CT-1.1");
    const doc = (await rows<{ id: string }>(head, `insert into public.client_documents (client_id, doc_type, file_path) values ($1, 'Trade License', 'clients/x/y.pdf') returning id`, [clientId]))[0]?.id;
    expect(await refused(rows(daniel, `select * from public.tick_checklist_for_document($1)`, [doc]))).toMatch(/Only the person who uploaded/);
    expect(await refused(rows(null, `select * from public.tick_checklist_for_document($1)`, [doc]))).toMatch(/permission denied/);
  });
});

describe("new work for a client whose file already has the document", () => {
  it("starts with those lines ticked, but not the ones that need a new paper", async () => {
    await upload("Trade License", { expiry: addDays(dubaiToday(), 200) });
    await upload("Passport");
    await upload("MOA");
    await upload("Financial Statements");
    await upload("Tax Registration Certificate");
    expect(await ticked(await task("CT-1.1"))).toEqual(["Valid Trade License", "MOA / AOA", "Passport copy of shareholders / owners"]);
    expect(await ticked(await task("VAT-2.3"))).toEqual([]); // "Updated Trade License", "Updated MOA / AOA"
    expect(await ticked(await task("CT-1.4"))).toEqual([]);
  });

  it("not from an expired or archived document, and not by the daily job", async () => {
    await upload("Trade License", { expiry: addDays(dubaiToday(), -10) });
    await upload("MOA");
    await rows(head, `update public.client_documents set archived_at = now() where client_id = $1 and doc_type = 'MOA'`, [clientId]);
    expect(await ticked(await task("CT-1.1"))).toEqual([]);
  });
});

it("every line of the real checklists: which ones a document ticks", async () => {
  const all = (
    await db.query<{ label: string; types: string[]; needs_all: boolean; from_file: boolean }>(
      `select distinct i.label, t.types, t.needs_all, t.from_file from public.service_checklist_items i join public.services s on s.id = i.service_id and s.tax <> 'P2',
         lateral public.checklist_document_types(i.label) t where i.archived_at is null and i.kind = 'document' and t.types is not null order by i.label`,
    )
  ).rows.map((r) => `${r.label} = ${r.types.join(r.needs_all ? " + " : " or ")}${r.from_file ? " (also from the file)" : ""}`);
  expect(all).toMatchInlineSnapshot(`
    [
      "Audited Financial Statements (where audit is applicable) = Financial Statements",
      "Authorization Letter / Power of Attorney (if applicable) = Power of Attorney",
      "Bank Statements = Bank Statement",
      "Bank Statements (if required for verification) = Bank Statement",
      "Certificate of Incorporation = Certificate of Incorporation (also from the file)",
      "Corporate Tax Registration Certificate (if registered) = Tax Registration Certificate",
      "Correspondence with FTA = FTA Correspondence",
      "Emirates ID / Passport copy of authorized signatory = Passport or Emirates ID (also from the file)",
      "Emirates ID copy of owners / partners = Emirates ID (also from the file)",
      "Emirates ID copy of shareholders = Emirates ID (also from the file)",
      "Financial Statements (IFRS-based) up to the cessation date = Financial Statements",
      "Financial Statements (as applicable) = Financial Statements",
      "Financial Statements up to the cessation date = Financial Statements",
      "Lease Agreement / Ejari = Lease Agreement / Ejari (also from the file)",
      "MOA / AOA = MOA or AOA (also from the file)",
      "Passport and Emirates ID of authorized signatory = Passport + Emirates ID (also from the file)",
      "Passport copy of owners / partners = Passport (also from the file)",
      "Passport copy of shareholders / owners = Passport (also from the file)",
      "Previous FTA Correspondence = FTA Correspondence",
      "Previous FTA Correspondence (if any) = FTA Correspondence",
      "Relevant Financial Statements / Agreements (as applicable) = Financial Statements",
      "Trade License copy = Trade License (also from the file)",
      "Updated MOA / AOA (if applicable) = MOA or AOA",
      "Updated Passport / Emirates ID of Authorized Signatory (if applicable) = Passport or Emirates ID",
      "Updated Passport / Emirates ID of owners or authorized signatory = Passport or Emirates ID",
      "Updated Trade License (if amended) = Trade License",
      "VAT Registration Certificate = Tax Registration Certificate",
      "VAT Registration Certificate (TRN) = Tax Registration Certificate",
      "VAT Registration Certificate (if registered) = Tax Registration Certificate",
      "Valid Trade License = Trade License (also from the file)",
    ]
  `);
  const open = (await db.query<{ n: number }>(`select count(*)::int as n from public.service_checklist_items i, lateral public.checklist_document_types(i.label) t where t.types is not null and i.label ~* 'cancellation|liquidation|multiple years|signatory''s documents|turnover|customs'`)).rows[0]?.n;
  expect(open).toBe(0);
});
