/**
 * Preview mode (no Supabase): the queries in lib/preview/queries.ts run on
 * the real migrations + demo data, as a logged-in staff member (RLS applies),
 * and give the same numbers the real pages would.
 */
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asViewer, previewClientRows, previewDashboard, previewOpenTaskCount, previewTaskRows } from "../../lib/preview/queries";
import { applyTaskQuery, OPEN_STATUSES, type FilterContext } from "../../lib/tasks/model";
import { isoDate } from "../../lib/tax-rules/dates";
import { loadDemoData } from "../../scripts/seed/load";
import { createTestDb, createUser } from "./harness";

const TODAY = isoDate("2026-11-21");
let db: PGlite;
let users: { admin: string; head: string; staff: readonly [string, string, string] };

const noFilters = { q: "", status: "", treatment: "", owner: "", service: "" };

beforeAll(async () => {
  db = await createTestDb();
  users = {
    admin: await createUser(db, "admin", "a@test.local"),
    head: await createUser(db, "head", "h@test.local"),
    staff: [await createUser(db, "staff", "s1@test.local"), await createUser(db, "staff", "s2@test.local"), await createUser(db, "staff", "s3@test.local")] as const,
  };
  await loadDemoData(db, users, TODAY);
});

describe("preview mode queries", () => {
  it("read as the viewer, like a Supabase request, and switch back afterwards", async () => {
    const who = await asViewer(db, users.staff[0], async (tx) => (await tx.query<{ uid: string; role: string }>(`select auth.uid()::text as uid, current_user as role`)).rows[0]);
    expect(who).toEqual({ uid: users.staff[0], role: "authenticated" });
    const after = await db.query<{ role: string }>(`select current_user as role`);
    expect(after.rows[0]?.role).not.toBe("authenticated");
  });

  it("load the same task rows as the real page, with assignee names", async () => {
    const rows = await asViewer(db, users.head, (tx) => previewTaskRows(tx));
    const all = await db.query<{ n: number }>(`select count(*)::int as n from public.tasks where archived_at is null and status <> 'skipped'`);
    expect(rows.length).toBe(all.rows[0]?.n);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.filter((r) => r.assignee_id).every((r) => typeof r.assignee_name === "string" && r.assignee_name.length > 0)).toBe(true);
    // timestamps look like Supabase's ("2026-11-21T10:00:00Z"), dates like "2026-11-21"
    expect(rows.every((r) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(r.last_update_at))).toBe(true);
    expect(rows.every((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.started_at))).toBe(true);
  });

  it("My Work only lists my own tasks, and the sidebar count matches", async () => {
    const mine = await asViewer(db, users.staff[0], (tx) => previewTaskRows(tx, { assigneeId: users.staff[0] }));
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((r) => r.assignee_id === users.staff[0])).toBe(true);
    const count = await asViewer(db, users.staff[0], (tx) => previewOpenTaskCount(tx, users.staff[0]));
    expect(count).toBe(mine.filter((r) => OPEN_STATUSES.includes(r.status)).length);
  });

  it("build the dashboard with the seeded tax rules: numbers match their lists", async () => {
    const { dashboard, tasks, ctx, feed } = await asViewer(db, users.head, (tx) => previewDashboard(tx, TODAY, { id: users.head, role: "head" }, false));
    const fc: FilterContext = ctx;
    for (const card of dashboard.cards) {
      const filter = new URL(card.href, "http://x").searchParams.get("filter");
      expect(card.count, card.key).toBe(applyTaskQuery(tasks, { filter: filter as "due_soon" }, fc).length);
    }
    expect(dashboard.slip.find((s) => s.kind === "vat_threshold" && s.detail.startsWith("Jumeirah Bloom"))?.title).toBe("Taxable sales at 93% of the VAT threshold");
    expect(dashboard.slip.find((s) => s.kind === "sbr_threshold" && s.detail.startsWith("Lumen Education"))?.title).toBe("Revenue at 95% of the SBR limit");
    expect(dashboard.slip.find((s) => s.kind === "registration" && s.penalty)?.penalty).toBe("AED 10,000 if late");
    expect(dashboard.money.outstanding).toBeGreaterThan(0);
    expect(feed.length).toBeGreaterThan(0);
  });

  it("a Staff dashboard only shows their own work", async () => {
    const { tasks } = await asViewer(db, users.staff[1], (tx) => previewDashboard(tx, TODAY, { id: users.staff[1], role: "staff" }, true));
    expect(tasks.length).toBeGreaterThan(0);
    expect(tasks.every((t) => t.assignee_id === users.staff[1])).toBe(true);
  });

  it("list and filter the 40 demo clients like the real Clients page", async () => {
    const all = await asViewer(db, users.head, (tx) => previewClientRows(tx, noFilters));
    expect(all).toHaveLength(40);
    expect(all.map((c) => c.legal_name)).toEqual([...all.map((c) => c.legal_name)].sort((a, b) => a.localeCompare(b)));

    const northgate = await asViewer(db, users.head, (tx) => previewClientRows(tx, { ...noFilters, q: "northgate" }));
    expect(northgate.map((c) => c.legal_name)).toEqual(["Northgate Holdings LLC", "Northgate Properties LLC", "Northgate Retail LLC"]);

    const silent = await asViewer(db, users.head, (tx) => previewClientRows(tx, { ...noFilters, status: "not_responding" }));
    expect(silent.length).toBeGreaterThan(0);
    expect(silent.every((c) => c.status === "not_responding")).toBe(true);

    const owned = await asViewer(db, users.head, (tx) => previewClientRows(tx, { ...noFilters, owner: users.staff[0] }));
    expect(owned.length).toBeGreaterThan(0);
    expect(owned.length).toBeLessThan(40);

    const vat = await asViewer(db, users.head, (tx) => previewClientRows(tx, { ...noFilters, service: "VAT" }));
    expect(vat.length).toBeGreaterThan(0);
    expect(vat.length).toBeLessThan(40);

    // a made-up owner id or status is ignored, like the real page
    expect(await asViewer(db, users.head, (tx) => previewClientRows(tx, { ...noFilters, owner: "not-an-id", status: "nonsense" }))).toHaveLength(40);
  });
});
