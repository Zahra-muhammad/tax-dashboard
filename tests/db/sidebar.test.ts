/** The sidebar counts (migration 20261126000300_sidebar_counts.sql), on the demo data. */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseNavCounts } from "../../lib/nav-counts";
import { isoDate } from "../../lib/tax-rules/dates";
import { loadDemoData } from "../../scripts/seed/load";
import { actAs, createTestDb, createUser, refused } from "./harness";

let db: PGlite;
let staff: string;

beforeAll(async () => {
  db = await createTestDb();
  staff = await createUser(db, "staff", "s1@test.local");
  const users = {
    admin: await createUser(db, "admin", "a@test.local"),
    head: await createUser(db, "head", "h@test.local"),
    staff: [staff, await createUser(db, "staff", "s2@test.local"), await createUser(db, "staff", "s3@test.local")] as const,
  };
  await loadDemoData(db, users, isoDate("2026-11-21"));
});

afterAll(async () => {
  await db.close();
});

async function n(sql: string): Promise<number> {
  return Number((await db.query<{ n: number }>(sql)).rows[0]?.n ?? 0);
}

describe("sidebar_counts()", () => {
  it("matches the lists it links to: clients, open proposals, open tasks per tax", async () => {
    const raw = await actAs(db, staff, async () => (await db.query<{ c: unknown }>(`select public.sidebar_counts() as c`)).rows[0]?.c);
    const counts = parseNavCounts(raw);
    expect(counts).toBeDefined();
    expect(counts?.clients).toBe(await n(`select count(*)::int as n from public.clients where archived_at is null`));
    expect(counts?.openProposals).toBe(
      await n(`select count(*)::int as n from public.proposals where archived_at is null and status in ('draft', 'pending_approval', 'sent')`),
    );
    expect(counts?.openByTax.vat).toBe(
      await n(`select count(*)::int as n from public.tasks t join public.services s on s.id = t.service_id
               where t.archived_at is null and s.tax = 'VAT' and t.status in ('open', 'waiting_on_client', 'with_fta')`),
    );
    expect(counts?.openByTax.ct ?? 0).toBeGreaterThan(0);
  });

  it("can't be called by an anonymous visitor", async () => {
    await actAs(db, null, async () => {
      expect(await refused(db.query(`select public.sidebar_counts()`))).toMatch(/permission denied/);
    });
  });
});
