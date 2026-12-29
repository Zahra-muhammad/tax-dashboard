/**
 * The approved proposal design (29 Dec 2026): the document details on a proposal
 * (20261229000100_proposal_document.sql). Fake data only (an in-memory database).
 */
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_TIMELINE } from "../../lib/proposals/document/data";
import { actAs, createTestDb, createUser, refused } from "./harness";

let db: PGlite;
let staff: string;
let clientId: string;
let ctFiling: string;

const DETAILS = {
  letter_ref: "FinApt/Tax/2612/0082",
  letter_date: "2026-12-24",
  licence_authority: "Dubai Development Authority",
  licence_no: "XXXXX",
  business_activities: "Software Consultancy",
  tax_year: 2026,
  payment_terms_text: "100% advance",
  signatory_name: "Test Signatory",
  signatory_title: "Partner",
};

async function newDraft(): Promise<string> {
  const id = (
    await actAs(db, staff, () =>
      db.query<{ id: string }>(`insert into public.proposals (client_id, payment_term, vat_rate_bp, valid_until) values ($1, 'advance_100', 500, '2027-01-31') returning id`, [clientId]),
    )
  ).rows[0]?.id as string;
  await actAs(db, staff, () =>
    db.query(
      `insert into public.proposal_lines (proposal_id, service_id, description, quantity, unit_fee_fils, line_total_fils, sort_order) values ($1, $2, 'CIT Filing of Doc Test LLC for TY 2026', 1, 300000, 300000, 0)`,
      [id, ctFiling],
    ),
  );
  return id;
}

const saveDetails = (id: string, patch: Record<string, unknown>) => {
  const keys = Object.keys(patch);
  const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(", ");
  return actAs(db, staff, () => db.query(`update public.proposals set ${sets} where id = $1`, [id, ...keys.map((k) => (k === "timeline" ? JSON.stringify(patch[k]) : patch[k]))]));
};

beforeAll(async () => {
  db = await createTestDb();
  staff = await createUser(db, "staff", "doc-staff@test.local");
  ctFiling = (await db.query<{ id: string }>(`select id from public.services where code = 'CT-1.4'`)).rows[0]?.id as string;
  clientId = (
    await db.query<{ id: string }>(
      `insert into public.clients (legal_name, owner_id, trade_license_no, financial_year_end_month, financial_year_end_day) values ('Doc Test LLC', $1, 'XXXXX', 12, 31) returning id`,
      [staff],
    )
  ).rows[0]?.id as string;
  await db.query(`update public.settings set value = 'null'::jsonb where key = 'min_fee_for_approval_fils'`);
});

describe("a proposal's document details", () => {
  it("are empty on a new proposal and can be saved while it is a draft", async () => {
    const id = await newDraft();
    const before = (await db.query<Record<string, unknown>>(`select letter_ref, letter_date, licence_authority, tax_year, timeline from public.proposals where id = $1`, [id])).rows[0];
    expect(before).toEqual({ letter_ref: null, letter_date: null, licence_authority: null, tax_year: null, timeline: null });
    await saveDetails(id, { ...DETAILS, timeline: DEFAULT_TIMELINE });
    const after = (await db.query<{ licence_authority: string; tax_year: number; timeline: unknown }>(`select licence_authority, tax_year, timeline from public.proposals where id = $1`, [id])).rows[0];
    expect(after).toEqual({ licence_authority: "Dubai Development Authority", tax_year: 2026, timeline: DEFAULT_TIMELINE });
  });

  it("refuse a tax year before Corporate Tax, blank text and a timeline that doesn't fit the chart", async () => {
    const id = await newDraft();
    expect(await refused(saveDetails(id, { tax_year: 2022 }))).toMatch(/check/i);
    expect(await refused(saveDetails(id, { licence_authority: "   " }))).toMatch(/check/i);
    const past = { ...DEFAULT_TIMELINE, rows: [DEFAULT_TIMELINE.rows[0], DEFAULT_TIMELINE.rows[1], { label: "Filing", start: 2, span: 2 }] };
    expect(await refused(saveDetails(id, { timeline: past }))).toMatch(/check/i);
    expect(await refused(saveDetails(id, { timeline: { ...DEFAULT_TIMELINE, columns: ["2 – 4", "4 – 8"] } }))).toMatch(/check/i);
    expect(await refused(saveDetails(id, { timeline: { ...DEFAULT_TIMELINE, rows: [{ label: 1, start: 0, span: 1 }, DEFAULT_TIMELINE.rows[1], DEFAULT_TIMELINE.rows[2]] } }))).toMatch(/check/i);
  });

  it("are saved in the same step as sending, and never change after that", async () => {
    const id = await newDraft();
    await saveDetails(id, { status: "sent", ...DETAILS, timeline: DEFAULT_TIMELINE });
    const sent = (await db.query<{ status: string; letter_ref: string }>(`select status, letter_ref from public.proposals where id = $1`, [id])).rows[0];
    expect(sent).toEqual({ status: "sent", letter_ref: "FinApt/Tax/2612/0082" });
    expect(await refused(saveDetails(id, { licence_no: "CHANGED" }))).toMatch(/can't change after it has been sent/);
    expect(await refused(saveDetails(id, { timeline: { ...DEFAULT_TIMELINE, days: "1 - 2" } }))).toMatch(/can't change after it has been sent/);
    // the rest of the proposal's life goes on as before
    await actAs(db, staff, () => db.query(`update public.proposals set status = 'rejected', rejected_at = now() where id = $1`, [id]));
    expect(await refused(saveDetails(id, { signatory_name: "Someone else" }))).toMatch(/can't change after it has been sent/);
  });

  it("renewing carries them to next year's draft: the next tax year, a new letter date and reference", async () => {
    const id = await newDraft();
    await saveDetails(id, { status: "sent", ...DETAILS, timeline: DEFAULT_TIMELINE });
    await actAs(db, staff, () => db.query(`update public.proposals set status = 'rejected', rejected_at = now() where id = $1`, [id]));
    const newId = (await actAs(db, staff, () => db.query<{ id: string }>(`select public.renew_proposal($1, '2027-12-31') as id`, [id]))).rows[0]?.id;
    const renewed = (await db.query<Record<string, unknown>>(
      `select status, letter_ref, letter_date, licence_authority, licence_no, business_activities, tax_year, payment_terms_text, timeline, signatory_name, signatory_title
       from public.proposals where id = $1`,
      [newId],
    )).rows[0];
    expect(renewed).toEqual({
      status: "draft",
      letter_ref: null,
      letter_date: null,
      licence_authority: "Dubai Development Authority",
      licence_no: "XXXXX",
      business_activities: "Software Consultancy",
      tax_year: 2027,
      payment_terms_text: "100% advance",
      timeline: DEFAULT_TIMELINE,
      signatory_name: "Test Signatory",
      signatory_title: "Partner",
    });
    // and the renewed draft can be changed
    await saveDetails(newId as string, { licence_no: "YYYYY" });
  });

  it("the default signatory is a setting the Admin fills in (empty to start with)", async () => {
    const rows = (await db.query<{ key: string; value: unknown; category: string }>(`select key, value, category from public.settings where key like 'proposal_signatory_%' order by key`)).rows;
    expect(rows).toEqual([
      { key: "proposal_signatory_name", value: null, category: "proposals" },
      { key: "proposal_signatory_title", value: null, category: "proposals" },
    ]);
  });
});
