/**
 * Live security checks against the real Supabase project in .env.local,
 * through the same public API the browser uses. Needs `npm run seed` first
 * (it logs in as the demo users). Skipped when Supabase isn't configured.
 *
 *   npm run test:rls
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { requireTestProjectApi } from "../../scripts/lib/project-kind";
import { archiveTestData, testName } from "../../scripts/lib/test-data";
import { DEMO_USERS, demoPassword } from "../../scripts/seed/users";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const configured = url.startsWith("http") && !url.includes("your-project-ref") && anonKey.length > 20;

function client(): SupabaseClient {
  return createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function login(key: (typeof DEMO_USERS)[number]["key"]): Promise<SupabaseClient> {
  const user = DEMO_USERS.find((u) => u.key === key);
  if (!user) throw new Error(`no demo user ${key}`);
  const c = client();
  const { error } = await c.auth.signInWithPassword({ email: user.email, password: demoPassword() });
  if (error) throw new Error(`Could not log in as ${user.email}: ${error.message}. Did you run npm run seed?`);
  return c;
}

// These tests log in as the demo users and try writes that must be refused: only ever on the
// project marked "test" (finapt-tax-test), never the live one.
beforeAll(async () => {
  if (!configured) return;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  await requireTestProjectApi(admin, "the live security tests", url);
});

describe.skipIf(!configured)("live Supabase: logins and roles", () => {
  it.each(DEMO_USERS.map((u) => [u.key, u.role] as const))("logs in as %s and gets the %s role", async (key, role) => {
    const c = await login(key);
    const { data: claims } = await c.auth.getClaims();
    const { data, error } = await c.from("profiles").select("role").eq("id", claims?.claims?.sub ?? "").single();
    expect(error).toBeNull();
    expect(data?.role).toBe(role);
    await c.auth.signOut();
  });

  it("refuses a wrong password", async () => {
    const { error } = await client().auth.signInWithPassword({ email: DEMO_USERS[0]?.email ?? "", password: "Wrong-Password-123!" });
    expect(error).not.toBeNull();
  });
});

describe.skipIf(!configured)("live Supabase: anonymous API calls see nothing", () => {
  it("can't read clients, settings or tax rules without logging in", async () => {
    const anon = client();
    for (const table of ["clients", "settings", "tax_rules", "audit_log"]) {
      const { data, error } = await anon.from(table).select("*").limit(1);
      // either refused outright or an empty result: never data
      expect(error !== null || (data ?? []).length === 0, table).toBe(true);
    }
  });
});

describe.skipIf(!configured)("live Supabase: direct API calls as Staff are refused", () => {
  let staff: SupabaseClient;
  let admin: SupabaseClient;

  beforeAll(async () => {
    staff = await login("staff1");
    admin = await login("admin");
  });

  afterAll(async () => {
    await staff?.auth.signOut();
    await admin?.auth.signOut();
  });

  it("can't change Settings directly", async () => {
    const { error } = await staff.from("settings").update({ value: 99 }).eq("key", "due_soon_days").select();
    expect(error?.message ?? "").toMatch(/row-level security/i);
  });

  it("can't change Settings through the function", async () => {
    const { error } = await staff.rpc("update_setting", { p_key: "due_soon_days", p_value: 99 });
    expect(error?.message ?? "").toMatch(/Only an Admin/);
  });

  it("can't change tax rules or add a version", async () => {
    const upd = await staff.from("tax_rules").update({ confirmed_by_tax_team: true }).eq("key", "ct.rate.standard").select();
    expect(upd.error).not.toBeNull();
    const rpc = await staff.rpc("create_tax_rule_version", {
      p_key: "ct.rate.standard",
      p_value: "1000",
      p_effective_from: "2099-01-01",
      p_legal_reference: "test",
    });
    expect(rpc.error?.message ?? "").toMatch(/Only an Admin/);
  });

  it("can't delete clients", async () => {
    const { error } = await staff.from("clients").delete().not("id", "is", null);
    expect(error?.message ?? "").toMatch(/permission denied/i);
  });

  it("can't read full identity numbers or the saved emails", async () => {
    const identity = await staff.from("client_identity").select("*").limit(1);
    expect(identity.error).not.toBeNull();
    const emails = await staff.from("email_outbox").select("*");
    expect(emails.data ?? []).toEqual([]);
  });

  it("can't write a calculation or its lines directly, or approve a draft (Phase 8)", async () => {
    const { data: calc } = await staff.from("calculations").select("id, task_id, status").eq("status", "draft").limit(1).maybeSingle();
    expect(calc, "the demo seed has a draft calculation").not.toBeNull();
    const upd = await staff.from("calculations").update({ result_json: { final: true } }).eq("id", calc?.id ?? "").select();
    expect(upd.error?.message ?? "").toMatch(/Save, Send for review and Approve/);
    const ins = await staff.from("calculations").insert({ task_id: calc?.task_id, type: "ct", version: 99 }).select();
    expect(ins.error?.message ?? "").toMatch(/Use "Save"/);
    const lines = await staff.from("calculation_lines").update({ final_treatment: "personal" }).eq("calculation_id", calc?.id ?? "").select();
    expect(lines.error?.message ?? "").toMatch(/saved with each version/);
    const approve = await staff.rpc("approve_calculation", { p_calculation_id: calc?.id, p_result: { final: true } });
    expect(approve.error?.message ?? "").toMatch(/Send the calculation for review first/);
  });

  it("can't make themselves an Admin", async () => {
    const { data: claims } = await staff.auth.getClaims();
    const { error } = await staff.from("profiles").update({ role: "admin" }).eq("id", claims?.claims?.sub ?? "");
    expect(error?.message ?? "").toMatch(/Only an Admin/);
  });

  it("Admin can change a setting (and it is put back)", async () => {
    const before = await admin.from("settings").select("value").eq("key", "due_soon_days").single();
    const changed = await admin.rpc("update_setting", { p_key: "due_soon_days", p_value: 15 });
    expect(changed.error).toBeNull();
    await admin.rpc("update_setting", { p_key: "due_soon_days", p_value: before.data?.value ?? 14 });
  });

  it("demo data is loaded", async () => {
    const { count } = await staff.from("clients").select("id", { count: "exact", head: true });
    expect(count ?? 0).toBeGreaterThanOrEqual(40);
  });
});

// Section 5A: "Proposal numbers and invoice numbers are generated by the database in a
// transaction, so two people clicking at the same time can never get the same number."
// Two logins create proposals at the same moment, for a [TEST] client (archived afterwards).
// Proposals, not invoices: a tax invoice number can never be taken back.
describe.skipIf(!configured)("live Supabase: two people clicking at the same time", () => {
  const service = () => createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false, autoRefreshToken: false } });
  afterAll(async () => {
    if (configured) await archiveTestData(service());
  });

  it("never get the same proposal number, and the numbers have no gaps", async () => {
    const { data: c, error } = await service()
      .from("clients")
      .insert({ legal_name: testName("Same Moment LLC"), status: "active", client_type: "mainland", legal_form: "juridical_person", financial_year_end_month: 12, financial_year_end_day: 31 })
      .select("id")
      .single();
    if (error || !c) throw new Error(`Couldn't create the test client: ${error?.message ?? "no row"}`);
    const [priya, yousef] = await Promise.all([login("staff1"), login("staff2")]);
    const make = (who: SupabaseClient) =>
      who.from("proposals").insert({ client_id: c.id, payment_term: "on_completion", vat_rate_bp: 500, valid_until: "2027-12-31" }).select("ref_no").single();
    const results = await Promise.all([make(priya), make(yousef), make(priya), make(yousef), make(priya), make(yousef)]);
    for (const r of results) expect(r.error).toBeNull();
    const refs = results.map((r) => String(r.data?.ref_no));
    expect(new Set(refs).size).toBe(6);
    for (const ref of refs) expect(ref).toMatch(/^FA-TAX-\d{4}-\d{4,}$/);
    const numbers = refs.map((r) => Number(r.split("-")[3])).sort((a, b) => a - b);
    expect((numbers.at(-1) ?? 0) - (numbers[0] ?? 0)).toBe(5);
    await Promise.all([priya.auth.signOut(), yousef.auth.signOut()]);
  });
});
