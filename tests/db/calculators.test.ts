/**
 * Phase 8: the calculator's saves in the database. Each save is a version; staff change a
 * calculation only through Save / Send for review / Send back / Approve; every change from
 * the suggestion keeps its reason and who made it; an approved version is read-only; a CT
 * or VAT return is filed only with its latest calculation approved.
 */
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { CALCULATOR_ONLY, EARLIER_VERSIONS } from "../legal/calculator-rules";
import { NAMED_REFERENCES, SECTION_5A, TAX_TEAM_REFERENCES } from "../legal/section-5a";
import { actAs, createTestDb, createUser, refused } from "./harness";

let db: PGlite;
let preparer: string;
let reviewer: string;
let other: string;
let clientId: string;
let otherClientId: string;
let taskId: string;

const FINAL = JSON.stringify({ final: true });
const NOT_FINAL = JSON.stringify({ final: false });

const tbLine = (key: string, account: string, amountFils: number, suggested: string, final = suggested, reason: string | null = null) => ({
  account,
  label: account,
  amount_fils: amountFils,
  suggested_treatment: suggested,
  final_treatment: final,
  source: "auto",
  edit_reason: reason,
  excluded: false,
  details: { part: "tb", key },
  sort_order: 0,
});
const ledgerLine = (key: string) => ({
  account: null,
  label: "Gifts to clients (from the ledger)",
  amount_fils: 500_000,
  suggested_treatment: "entertainment_client",
  final_treatment: "entertainment_client",
  source: "manual",
  edit_reason: "Accepted from the general ledger: JV-12 Gifts",
  excluded: false,
  details: { part: "sub", key },
  sort_order: 9,
});

async function save(as: string, lines: unknown[], result = NOT_FINAL, docs: string[] = [], task = taskId, type = "ct"): Promise<string> {
  return (
    await actAs(db, as, () =>
      db.query<{ id: string }>(`select public.save_calculation_version($1, $2, $3::jsonb, $4::jsonb, $5::jsonb, $6::uuid[]) as id`, [
        task,
        type,
        JSON.stringify({ clientName: "Calc Test LLC" }),
        result,
        JSON.stringify(lines),
        docs,
      ]),
    )
  ).rows[0]?.id as string;
}

const calc = async (id: string) =>
  (
    await db.query<{ status: string; version: number; client_id: string; prepared_by: string; reviewed_by: string | null; review_comment: string | null }>(
      `select status, version, client_id, prepared_by, reviewed_by, review_comment from public.calculations where id = $1`,
      [id],
    )
  ).rows[0];

beforeAll(async () => {
  db = await createTestDb();
  preparer = await createUser(db, "staff", "prep@test.local");
  reviewer = await createUser(db, "staff", "rev@test.local");
  other = await createUser(db, "staff", "other@test.local");
  clientId = (await db.query<{ id: string }>(`insert into public.clients (legal_name) values ('Calc Test LLC') returning id`)).rows[0]?.id as string;
  otherClientId = (await db.query<{ id: string }>(`insert into public.clients (legal_name) values ('Someone Else LLC') returning id`)).rows[0]?.id as string;
  const serviceId = (await db.query<{ id: string }>(`select id from public.services where code = 'CT-1.4'`)).rows[0]?.id;
  taskId = (
    await actAs(db, preparer, () =>
      db.query<{ id: string }>(`select public.create_task($1::jsonb) as id`, [
        JSON.stringify({ client_id: clientId, service_id: serviceId, period_label: "FY 2025", period_start: "2025-01-01", period_end: "2025-12-31", assignee_id: preparer, reviewer_id: reviewer }),
      ]),
    )
  ).rows[0]?.id as string;
}, 180_000);

describe("saving versions", () => {
  it("staff can't write calculations or lines directly: only through Save", async () => {
    await actAs(db, preparer, async () => {
      expect(await refused(db.query(`insert into public.calculations (task_id, type, version) values ($1, 'ct', 1)`, [taskId]))).toMatch(/Save/);
    });
  });

  it("a save is version 1, a draft, for the task's client, prepared by the person saving", async () => {
    const id = await save(preparer, [tbLine("sales", "Sales", -100_000_000, "revenue"), tbLine("rent", "Rent", 30_000_000, "normal_expense")]);
    expect(await calc(id)).toMatchObject({ status: "draft", version: 1, client_id: clientId, prepared_by: preparer });
    const lines = await db.query(`select 1 from public.calculation_lines where calculation_id = $1`, [id]);
    expect(lines.rows).toHaveLength(2);
    await actAs(db, preparer, async () => {
      expect(await refused(db.query(`update public.calculations set result_json = '{}' where id = $1`, [id]))).toMatch(/Save, Send for review and Approve/);
      expect(await refused(db.query(`update public.calculation_lines set final_treatment = 'entertainment_client' where calculation_id = $1`, [id]))).toMatch(/saved with each version/);
    });
  });

  it("refuses a changed line without a reason, and keeps who made a change with a reason", async () => {
    const noReason = [tbLine("sales", "Sales", -100_000_000, "revenue"), tbLine("dinners", "Client dinners", 2_000_000, "normal_expense", "entertainment_client")];
    expect(await refused(save(preparer, noReason))).toMatch(/check constraint/);
    const blank = [tbLine("dinners", "Client dinners", 2_000_000, "normal_expense", "entertainment_client", "   ")];
    expect(await refused(save(preparer, blank))).toMatch(/check constraint/);

    const id = await save(preparer, [tbLine("dinners", "Client dinners", 2_000_000, "normal_expense", "entertainment_client", "Dinners with clients, receipts seen"), ledgerLine("gifts")]);
    const rows = await db.query<{ label: string; edited_by: string | null; edit_reason: string | null }>(`select label, edited_by, edit_reason from public.calculation_lines where calculation_id = $1 order by sort_order`, [id]);
    expect(rows.rows[0]).toMatchObject({ edited_by: preparer, edit_reason: "Dinners with clients, receipts seen" });
    expect(rows.rows[1]?.edited_by).toBe(preparer);
  });

  it("a newer save supersedes the older version, and the person who made an unchanged edit keeps it", async () => {
    const id = await save(other, [tbLine("dinners", "Client dinners", 2_000_000, "normal_expense", "entertainment_client", "Dinners with clients, receipts seen"), ledgerLine("gifts")]);
    expect(await calc(id)).toMatchObject({ version: 3, status: "draft", prepared_by: other });
    const older = await db.query<{ version: number; status: string }>(`select version, status from public.calculations where task_id = $1 and version < 3 order by version`, [taskId]);
    expect(older.rows.map((r) => r.status)).toEqual(["superseded", "superseded"]);
    const kept = await db.query<{ edited_by: string }>(`select edited_by from public.calculation_lines where calculation_id = $1 and details->>'key' = 'dinners'`, [id]);
    expect(kept.rows[0]?.edited_by).toBe(preparer);
    // an older version is read-only, even for the database owner
    const v1 = (await db.query<{ id: string }>(`select id from public.calculations where task_id = $1 and version = 1`, [taskId])).rows[0]?.id;
    expect(await refused(db.query(`update public.calculations set status = 'draft' where id = $1`, [v1]))).toMatch(/older version is read-only/);
  });

  it("only this client's documents can be linked, and only the right calculator for the service", async () => {
    const doc = (await db.query<{ id: string }>(`insert into public.client_documents (client_id, doc_type, file_path) values ($1, 'Other', 'clients/x/y.pdf') returning id`, [otherClientId])).rows[0]?.id as string;
    expect(await refused(save(preparer, [], NOT_FINAL, [doc]))).toMatch(/does not belong to this client/);
    expect(await refused(save(preparer, [], NOT_FINAL, [], taskId, "vat"))).toMatch(/no VAT calculator/);
  });

  it("every save writes to the audit log", async () => {
    const n = await db.query<{ n: number }>(`select count(*)::int as n from public.audit_log where entity = 'calculations' and action = 'create'`);
    expect(n.rows[0]?.n).toBeGreaterThanOrEqual(3);
    const lines = await db.query<{ n: number }>(`select count(*)::int as n from public.audit_log where entity = 'calculation_lines' and action = 'create'`);
    expect(lines.rows[0]?.n).toBeGreaterThanOrEqual(5);
  });
});

describe("review", () => {
  let id: string;

  it("send for review: only the latest draft; no saving over it while it's with the reviewer", async () => {
    id = await save(preparer, [tbLine("sales", "Sales", -100_000_000, "revenue"), ledgerLine("gifts")]);
    const older = (await db.query<{ id: string }>(`select id from public.calculations where task_id = $1 and version = 1`, [taskId])).rows[0]?.id;
    await actAs(db, preparer, async () => {
      expect(await refused(db.query(`select public.submit_calculation($1, $2::jsonb)`, [older, NOT_FINAL]))).toMatch(/latest saved draft/);
      await db.query(`select public.submit_calculation($1, $2::jsonb)`, [id, NOT_FINAL]);
    });
    expect((await calc(id))?.status).toBe("in_review");
    expect(await refused(save(preparer, []))).toMatch(/with the reviewer/);
  });

  it("send back: only the reviewer, never the preparer, and always with a comment", async () => {
    await actAs(db, other, async () => {
      expect(await refused(db.query(`select public.return_calculation($1, 'Fix it')`, [id]))).toMatch(/reviewer/);
    });
    await actAs(db, reviewer, async () => {
      expect(await refused(db.query(`select public.return_calculation($1, '  ')`, [id]))).toMatch(/what needs changing/);
      await db.query(`select public.return_calculation($1, 'Check the gifts line against the invoices')`, [id]);
    });
    expect(await calc(id)).toMatchObject({ status: "draft", review_comment: "Check the gifts line against the invoices", reviewed_by: reviewer });
  });

  it("approve: only the reviewer, not the preparer, and only with every question answered", async () => {
    await actAs(db, preparer, () => db.query(`select public.submit_calculation($1, $2::jsonb)`, [id, NOT_FINAL]));
    await actAs(db, preparer, async () => {
      expect(await refused(db.query(`select public.approve_calculation($1, $2::jsonb)`, [id, FINAL]))).toMatch(/reviewer/);
    });
    await actAs(db, reviewer, async () => {
      expect(await refused(db.query(`select public.approve_calculation($1, $2::jsonb)`, [id, NOT_FINAL]))).toMatch(/every HIGH and MEDIUM flag/);
      await db.query(`select public.approve_calculation($1, $2::jsonb)`, [id, FINAL]);
    });
    expect(await calc(id)).toMatchObject({ status: "approved", reviewed_by: reviewer, review_comment: null });
    // the manual line is approved with it, and the task is signed off
    const manual = await db.query<{ reviewer_approved_by: string }>(`select reviewer_approved_by from public.calculation_lines where calculation_id = $1 and source = 'manual'`, [id]);
    expect(manual.rows[0]?.reviewer_approved_by).toBe(reviewer);
    const task = await db.query<{ reviewer_signed_off_by: string }>(`select reviewer_signed_off_by from public.tasks where id = $1`, [taskId]);
    expect(task.rows[0]?.reviewer_signed_off_by).toBe(reviewer);
  });

  it("an approved calculation is read-only, even for the database owner", async () => {
    expect(await refused(db.query(`update public.calculations set result_json = '{}' where id = $1`, [id]))).toMatch(/approved calculation is read-only/);
    expect(await refused(db.query(`update public.calculation_lines set label = 'x' where calculation_id = $1`, [id]))).toMatch(/read-only/);
  });

  it("a change after approval is a new version: the approval is superseded and Filed is blocked again", async () => {
    await save(preparer, [tbLine("sales", "Sales", -110_000_000, "revenue")]);
    expect((await calc(id))?.status).toBe("superseded");
    const task = await db.query<{ reviewer_signed_off_at: string | null }>(`select reviewer_signed_off_at from public.tasks where id = $1`, [taskId]);
    expect(task.rows[0]?.reviewer_signed_off_at).toBeNull();
    await db.query(`update public.tasks set reviewer_signed_off_at = now(), reviewer_signed_off_by = $2 where id = $1`, [taskId, reviewer]);
    expect(await refused(db.query(`update public.tasks set stage = 'Filed' where id = $1`, [taskId]))).toMatch(/approved the calculation/);
  });
});

describe("the calculator's tax numbers in tax_rules", () => {
  it("adds the 16 calculator-only numbers, unconfirmed, with the tax team's answers (only the audit threshold still to check)", async () => {
    const all = await db.query<{ key: string; effective_from: string; reference_status: string; confirmed_by_tax_team: boolean; legal_reference: string; effective_to: string | null }>(
      `select key, effective_from::text, reference_status, confirmed_by_tax_team, legal_reference, effective_to::text from public.tax_rules where archived_at is null order by key`,
    );
    const calculatorKeys = new Set(CALCULATOR_ONLY.map((r) => r.key));
    const rows = all.rows.filter((r) => calculatorKeys.has(r.key));
    expect(rows).toHaveLength(16);
    expect(rows.every((r) => !r.confirmed_by_tax_team && r.legal_reference.trim().length > 0)).toBe(true);
    expect(rows.filter((r) => r.reference_status !== "stated").map((r) => r.key)).toEqual(["ct.audit.revenue_threshold"]);
    const older = rows.filter((r) => r.key.startsWith("pen.late_filing.per_month"));
    expect(older.map((r) => r.effective_to)).toEqual(["2026-04-13", "2026-04-13"]);
    // the other flagged rows are references still to be checked: named on 28 Nov 2026, or from the tax team's answers
    const others = all.rows.filter((r) => r.reference_status !== "stated" && !calculatorKeys.has(r.key)).map((r) => `${r.key}@${r.effective_from}`);
    expect(others.sort()).toEqual(
      [
        ...NAMED_REFERENCES.map((r) => `${r.key}@${SECTION_5A.find((s) => s.key === r.key)?.from}`),
        ...[...EARLIER_VERSIONS, ...TAX_TEAM_REFERENCES].filter((r) => r.referenceStatus !== "stated").map((r) => `${r.key}@${r.from}`),
      ].sort(),
    );
  });

  it("only a rule flagged 'source missing' may have no legal reference, and filling it in still needs a check", async () => {
    expect(
      await refused(
        db.query(`insert into public.tax_rules (key, category, name, value, unit, legal_reference, effective_from) values ('ct.test.blank', 'CT', 'Test', '1', 'count', ' ', '2023-06-01')`),
      ),
    ).toMatch(/tax_rules_reference_present/);
    // no real rule is "source missing" any more (the tax team gave the waiver's reference), so use a test one
    await db.query(
      `insert into public.tax_rules (key, category, name, value, unit, legal_reference, source_url, effective_from, reference_status)
       values ('ct.test.missing', 'CT', 'Test', '1', 'count', '', 'https://tax.gov.ae/en/legislation.aspx', '2023-06-01', 'source_missing')`,
    );
    await db.query(`update public.tax_rules set legal_reference = 'Cabinet Decision (test)' where key = 'ct.test.missing'`);
    const r = await db.query<{ reference_status: string }>(`select reference_status from public.tax_rules where key = 'ct.test.missing'`);
    expect(r.rows[0]?.reference_status).toBe("check_reference");
  });
});
