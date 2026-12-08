/**
 * 1. The minimum fee before Head approval is a setting: the Head of department decides the
 *    figure, an Admin enters it. Only an Admin can change it (or any setting). Not set by default.
 * 2. Which Supabase project this is ("test" or "live") is set once, by the owner's script,
 *    and never from the app; once set it can't be changed.
 */
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { actAs, createTestDb, createUser, refused } from "./harness";

let db: PGlite;
let admin: string;
let head: string;
let staff: string;

const setting = async (key: string) => (await db.query<{ value: unknown }>(`select value from public.settings where key = $1`, [key])).rows[0]?.value;

beforeAll(async () => {
  db = await createTestDb();
  admin = await createUser(db, "admin", "admin@test.local");
  head = await createUser(db, "head", "head@test.local");
  staff = await createUser(db, "staff", "staff@test.local");
}, 180_000);

describe("the minimum fee before Head approval", () => {
  it("is a setting, not set on a new project (so no proposal needs approval yet)", async () => {
    expect(await setting("min_fee_for_approval_fils")).toBeNull();
    const row = await db.query<{ label: string }>(`select label from public.settings where key = 'min_fee_for_approval_fils'`);
    expect(row.rows[0]?.label).toBe("Minimum fee before Head approval (AED)");
  });

  it("only an Admin enters it; the Head of department (who decides it) and Staff can't change it", async () => {
    await actAs(db, admin, () => db.query(`select public.update_setting('min_fee_for_approval_fils', '120000'::jsonb)`));
    expect(await setting("min_fee_for_approval_fils")).toBe(120000);
    for (const who of [head, staff]) {
      await actAs(db, who, async () => {
        expect(await refused(db.query(`select public.update_setting('min_fee_for_approval_fils', '1'::jsonb)`))).toMatch(/Only an Admin can change settings/);
      });
    }
    expect(await setting("min_fee_for_approval_fils")).toBe(120000);
    const row = await db.query<{ description: string }>(`select description from public.settings where key = 'min_fee_for_approval_fils'`);
    expect(row.rows[0]?.description).toContain("The Head of department decides the figure; an Admin enters it.");
  });
});

describe("which project this is (test or live)", () => {
  it("starts not marked, and nobody can mark it from the app, not even an Admin", async () => {
    expect(await setting("project_environment")).toBeNull();
    await actAs(db, admin, async () => {
      expect(await refused(db.query(`select public.update_setting('project_environment', '"test"'::jsonb)`))).toMatch(/set once from your computer/);
      expect(await refused(db.query(`update public.settings set value = '"test"'::jsonb where key = 'project_environment'`))).not.toBe("");
    });
    expect(await setting("project_environment")).toBeNull();
  });

  it("the owner's script marks it once, to test or live only; then it can't change", async () => {
    expect(await refused(db.query(`update public.settings set value = '"staging"'::jsonb where key = 'project_environment'`))).toMatch(/"test" or "live"/);
    await db.query(`update public.settings set value = '"test"'::jsonb where key = 'project_environment'`);
    expect(await setting("project_environment")).toBe("test");
    expect(await refused(db.query(`update public.settings set value = '"live"'::jsonb where key = 'project_environment'`))).toMatch(/already marked "test"/);
    expect(await refused(db.query(`update public.settings set archived_at = now() where key = 'project_environment'`))).toMatch(/can't be renamed or archived/);
  });
});
