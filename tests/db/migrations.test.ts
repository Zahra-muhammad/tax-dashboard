import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "./harness";

let db: PGlite;

beforeAll(async () => {
  db = await createTestDb();
});

async function count(sql: string): Promise<number> {
  const res = await db.query<{ n: number }>(sql);
  return Number(res.rows[0]?.n ?? 0);
}

describe("migrations", () => {
  it("apply cleanly and create every table with the standard columns", async () => {
    const tables = await db.query<{ table_name: string }>(
      `select table_name from information_schema.tables
       where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`,
    );
    expect(tables.rows.length).toBe(41);
    for (const { table_name } of tables.rows) {
      const cols = await db.query<{ column_name: string }>(
        `select column_name from information_schema.columns where table_schema = 'public' and table_name = $1`,
        [table_name],
      );
      const names = cols.rows.map((c) => c.column_name);
      expect(names, table_name).toEqual(expect.arrayContaining(["id", "created_at", "updated_at", "archived_at"]));
    }
  });

  it("switch Row Level Security on for every table", async () => {
    const off = await db.query<{ relname: string }>(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`,
    );
    expect(off.rows.map((r) => r.relname)).toEqual([]);
  });
});

describe("reference data", () => {
  it("seeds 24 services from the services document plus E-invoicing", async () => {
    expect(await count(`select count(*)::int as n from public.services`)).toBe(25);
    expect(await count(`select count(*)::int as n from public.services where tax = 'CT'`)).toBe(7);
    expect(await count(`select count(*)::int as n from public.services where tax = 'VAT'`)).toBe(9);
    expect(await count(`select count(*)::int as n from public.services where tax = 'TP'`)).toBe(2);
    expect(await count(`select count(*)::int as n from public.services where tax = 'EINV'`)).toBe(1);
  });

  it("seeds all six Pillar Two services switched off", async () => {
    expect(await count(`select count(*)::int as n from public.services where tax = 'P2'`)).toBe(6);
    expect(await count(`select count(*)::int as n from public.services where tax = 'P2' and enabled`)).toBe(0);
  });

  it("seeds the seven tracker types with their stages", async () => {
    const res = await db.query<{ code: string; stages: string[]; expected_days: number | null }>(
      `select code, stages, expected_days from public.tracker_types order by code`,
    );
    const byCode = Object.fromEntries(res.rows.map((r) => [r.code, r]));
    expect(res.rows.length).toBe(7);
    expect(byCode["deregistration"]?.stages).toEqual(["Docs", "Final return", "Submitted", "With FTA", "Approved"]);
    expect(byCode["deregistration"]?.expected_days).toBe(120);
    expect(byCode["return"]?.stages).toEqual(["Data", "Received", "Prepared", "Reviewed", "Client OK", "Filed"]);
    expect(byCode["tp_benchmarking"]?.expected_days).toBe(7);
  });

  it("seeds a checklist for every service (214 items from the services document, 13 from the tax team on 8 Dec 2026)", async () => {
    expect(await count(`select count(*)::int as n from public.service_checklist_items`)).toBe(227);
    const missing = await db.query<{ code: string }>(
      `select s.code from public.services s
       where not exists (select 1 from public.service_checklist_items i where i.service_id = s.id)`,
    );
    expect(missing.rows.map((r) => r.code)).toEqual([]);
  });

  it("starts every tax rule as not yet confirmed by the tax team", async () => {
    expect(await count(`select count(*)::int as n from public.tax_rules`)).toBeGreaterThan(70);
    expect(await count(`select count(*)::int as n from public.tax_rules where confirmed_by_tax_team`)).toBe(0);
    expect(await count(`select count(*)::int as n from public.tax_rules where source_url is null`)).toBe(0);
  });

  it("points every deadline rule at an existing tax rule", async () => {
    const broken = await db.query<{ tax_rule_key: string }>(
      `select d.tax_rule_key from public.deadline_rules d
       where d.tax_rule_key is not null
         and not exists (select 1 from public.tax_rules r where r.key = d.tax_rule_key)`,
    );
    expect(broken.rows).toEqual([]);
  });
});

// The tax team's answers in docs/review/Services_For_Review (1).xlsx, loaded on the user's
// decisions of 8 Dec 2026 (migration 20261208000100).
describe("the tax team's services answers (8 Dec 2026)", () => {
  const items = async (code: string) =>
    (
      await db.query<{ kind: string; label: string; required: boolean; sort_order: number }>(
        `select i.kind, i.label, i.required, i.sort_order from public.service_checklist_items i
         join public.services s on s.id = i.service_id
         where s.code = $1 and i.archived_at is null order by i.sort_order`,
        [code],
      )
    ).rows;

  it("gives every service but P2-4.3 the tax team's scope of work, with no leftovers", async () => {
    const res = await db.query<{ code: string; scope_text: string | null }>(
      `select code, scope_text from public.services order by sort_order`,
    );
    const withScope = res.rows.filter((r) => (r.scope_text ?? "").trim().length > 0);
    expect(withScope.length).toBe(24);
    expect(res.rows.filter((r) => !(r.scope_text ?? "").trim()).map((r) => r.code)).toEqual(["P2-4.3"]);
    for (const { code, scope_text } of withScope) {
      for (const bad of ["what we do here", "Please write", "conversation", "$q$"]) {
        expect(scope_text, `${code}: ${bad}`).not.toContain(bad);
      }
      for (const line of scope_text!.split("\n")) {
        expect(line, code).toBe(line.trim());
        expect(line.length, code).toBeGreaterThan(0);
      }
    }
    const byCode = Object.fromEntries(res.rows.map((r) => [r.code, r.scope_text]));
    expect(byCode["CT-1.4"]?.split("\n")).toHaveLength(7);
    expect(byCode["CT-1.1"]).toMatch(/^Creating an EmaraTax portal account/);
    expect(byCode["CT-1.1"]).toMatch(/Downloading the CT Registration Certificate and sharing it with the client\.$/);
  });

  it("leaves P2-4.3 as it was, waiting for the tax team", async () => {
    const res = await db.query<{ name: string; short_name: string; scope_text: string | null }>(
      `select name, short_name, scope_text from public.services where code = 'P2-4.3'`,
    );
    expect(res.rows).toEqual([
      { name: "UAE DMTT Registration / Deregistration", short_name: "DMTT Registration / Deregistration", scope_text: null },
    ]);
    expect((await items("P2-4.3")).length).toBe(11);
  });

  it("renames TP-3.1 to TP Benchmarking Report", async () => {
    const res = await db.query<{ name: string; short_name: string }>(
      `select name, short_name from public.services where code = 'TP-3.1'`,
    );
    expect(res.rows).toEqual([{ name: "TP Benchmarking Report", short_name: "TP Benchmarking Report" }]);
  });

  it("sets no fees: the Admin enters them in Settings", async () => {
    expect(await count(`select count(*)::int as n from public.services where default_fee_fils is not null`)).toBe(0);
  });

  it("changes the CT-1.1 and CT-1.2 document labels in place", async () => {
    const ct11 = await items("CT-1.1");
    expect(ct11.length).toBe(11);
    expect(ct11[10]).toEqual({ kind: "information", label: "Details of Authorized Signatory, e.g. email, contact number, Emirates ID & Passport", required: true, sort_order: 11 });
    const ct12 = await items("CT-1.2");
    expect(ct12.length).toBe(8);
    expect(ct12[4]).toEqual({ kind: "document", label: "Proof of business cessation (Signed Board resolution)", required: true, sort_order: 5 });
  });

  it("adds the board resolution to VAT-2.2 after the signatory's documents, with the information after it", async () => {
    const vat22 = await items("VAT-2.2");
    expect(vat22.map((i) => [i.sort_order, i.kind, i.label])).toEqual([
      [1, "document", "Trade License Cancellation Certificate (if business closed)"],
      [2, "document", "VAT Registration Certificate"],
      [3, "document", "Final VAT Return and proof of payment of dues"],
      [4, "document", "Financial Statements up to the cessation date"],
      [5, "document", "Proof of turnover below the deregistration threshold (if applicable)"],
      [6, "document", "Authorized signatory's documents"],
      [7, "document", "Proof of business cessation (Signed Board resolution)"],
      [8, "information", "Reason for Deregistration"],
      [9, "information", "Date of cessation or turnover decline"],
      [10, "information", "Details of remaining assets and liabilities"],
    ]);
    expect(vat22[6]?.required).toBe(true);
  });

  it("gives E-invoicing its first checklist (12 items), asking for no passwords or login details", async () => {
    const einv = await items("EINV-1");
    expect(einv.length).toBe(12);
    expect(einv.map((i) => i.sort_order)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(einv.filter((i) => i.kind === "document").length).toBe(5);
    expect(einv.filter((i) => !i.required).map((i) => i.label)).toEqual([
      "Sample copy of current credit note, if any",
      "FTA portal account email (login details are shared outside the app)",
    ]);
    for (const { label } of einv) {
      expect(label.toLowerCase()).not.toMatch(/password|login details, if|credentials/);
    }
  });
});
