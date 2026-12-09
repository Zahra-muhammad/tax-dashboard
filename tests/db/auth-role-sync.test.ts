/**
 * New logins get the role they were created with (20261126000400_sync_auth_role.sql).
 * Real Supabase (auth.admin.createUser) inserts the login first and adds the
 * app_metadata afterwards; these tests do the same.
 */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { actAs, createTestDb, createUser, refused } from "./harness";

let db: PGlite;

beforeAll(async () => {
  db = await createTestDb();
});

afterAll(async () => {
  await db.close();
});

/** What Supabase's admin API does: insert with only the provider info, then add the app_metadata. */
async function createLikeSupabase(email: string, appMetadata: Record<string, unknown>): Promise<string> {
  const id = (
    await db.query<{ id: string }>(
      `insert into auth.users (email, raw_app_meta_data, raw_user_meta_data)
       values ($1, '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"New Person"}'::jsonb) returning id`,
      [email],
    )
  ).rows[0]?.id as string;
  await db.query(`update auth.users set raw_app_meta_data = raw_app_meta_data || $2::jsonb where id = $1`, [id, JSON.stringify(appMetadata)]);
  return id;
}

async function profile(id: string) {
  return (await db.query<{ role: string; must_change_password: boolean }>(`select role, must_change_password from public.profiles where id = $1`, [id])).rows[0];
}

describe("a new login's profile gets its role", () => {
  it("the first Admin from npm run create-admin is an Admin, not Staff", async () => {
    const id = await createLikeSupabase("first.admin@test.local", { role: "admin" });
    expect((await profile(id))?.role).toBe("admin");
  });

  it("a Head of department added in Settings → Users is a Head, and must change the temporary password", async () => {
    const id = await createLikeSupabase("new.head@test.local", { role: "head", must_change_password: true });
    expect(await profile(id)).toEqual({ role: "head", must_change_password: true });
  });

  it("an unknown role is ignored (the profile stays Staff)", async () => {
    const id = await createLikeSupabase("odd@test.local", { role: "superuser" });
    expect((await profile(id))?.role).toBe("staff");
  });

  it("later app_metadata changes that don't touch the role leave it alone", async () => {
    const id = await createLikeSupabase("steady@test.local", { role: "head" });
    await db.query(`update auth.users set raw_app_meta_data = raw_app_meta_data || '{"something":"else"}'::jsonb where id = $1`, [id]);
    expect((await profile(id))?.role).toBe("head");
  });

  it("logging in and changing the password later doesn't bring the 'must change' flag back", async () => {
    const id = await createLikeSupabase("temp.pw@test.local", { role: "staff", must_change_password: true });
    await db.query(`update public.profiles set must_change_password = false where id = $1`, [id]); // they changed it
    await db.query(`update auth.users set raw_app_meta_data = raw_app_meta_data || '{"role":"staff"}'::jsonb where id = $1`, [id]);
    expect((await profile(id))?.must_change_password).toBe(false);
  });

  it("staff still can't make themselves Admin through their profile", async () => {
    const staff = await createUser(db, "staff", "plain.staff@test.local");
    await actAs(db, staff, async () => {
      expect(await refused(db.query(`update public.profiles set role = 'admin' where id = $1`, [staff]))).toMatch(/Only an Admin/);
    });
  });

  it("nobody can call the sync function directly", async () => {
    const staff = await createUser(db, "staff", "caller@test.local");
    await actAs(db, staff, async () => {
      expect(await refused(db.query(`select public.sync_auth_user_metadata()`))).toMatch(/permission denied|trigger functions can only be called as triggers/);
    });
  });
});

/**
 * Only logins an Admin created can use the app (20261208000400_logins_need_a_role.sql):
 * a login without a role from Supabase's admin side stays switched off.
 */
describe("a login no Admin created stays switched off", () => {
  /** A login made without the admin side, e.g. public sign-up. */
  async function createWithoutAdmin(email: string, provider: string): Promise<string> {
    return (
      await db.query<{ id: string }>(
        `insert into auth.users (email, raw_app_meta_data, raw_user_meta_data)
         values ($1, jsonb_build_object('provider', $2::text, 'providers', jsonb_build_array($2::text)), '{"full_name":"Stranger"}'::jsonb) returning id`,
        [email, provider],
      )
    ).rows[0]?.id as string;
  }

  async function state(id: string) {
    return (await db.query<{ role: string; active: boolean }>(`select role, active from public.profiles where id = $1`, [id])).rows[0];
  }

  it("someone who signs themselves up (public sign-up left on in Supabase) can't use the app", async () => {
    const id = await createWithoutAdmin("stranger@example.com", "email");
    expect(await state(id)).toEqual({ role: "staff", active: false });
    await actAs(db, id, async () => {
      expect((await db.query<{ r: string | null }>(`select public.app_role() as r`)).rows[0]?.r).toBeNull();
      expect((await db.query(`select id from public.clients`)).rows).toEqual([]);
      expect((await db.query(`select id from public.tasks`)).rows).toEqual([]);
    });
  });

  it("and can't switch itself on", async () => {
    const id = await createWithoutAdmin("pushy@example.com", "email");
    await actAs(db, id, async () => {
      // a switched-off login can't even see its own profile, so nothing is changed
      const res = await db.query(`update public.profiles set active = true where id = $1 returning id`, [id]);
      expect(res.rows).toEqual([]);
    });
    expect((await state(id))?.active).toBe(false);
  });

  it("a login added by an Admin (Settings → Users, create-admin) is switched on when its role arrives", async () => {
    const id = await createLikeSupabase("added.by.admin@test.local", { role: "staff", must_change_password: true });
    expect(await state(id)).toEqual({ role: "staff", active: true });
    await actAs(db, id, async () => {
      expect((await db.query<{ r: string | null }>(`select public.app_role() as r`)).rows[0]?.r).toBe("staff");
    });
  });

  it("a later change of role doesn't switch a deactivated person back on", async () => {
    const id = await createLikeSupabase("left.the.firm@test.local", { role: "staff" });
    await db.query(`update public.profiles set active = false where id = $1`, [id]); // the Admin pressed Deactivate
    await db.query(`update auth.users set raw_app_meta_data = raw_app_meta_data || '{"role":"head"}'::jsonb where id = $1`, [id]);
    expect(await state(id)).toEqual({ role: "head", active: false });
  });
});
