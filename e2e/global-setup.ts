/**
 * Before every browser test run: the tests create and archive records, so they only ever run
 * on a Supabase project marked "test" (finapt-tax-test). On the live project, or one not
 * marked yet, the whole run stops here and nothing is touched.
 *
 * A tax invoice can't be raised without FinApt's address and TRN: on the test project, the
 * made-up demo ones are filled in where none is set (as `npm run seed` does; seed:reset
 * clears them). Details an Admin entered are never replaced.
 */
import { requireTestProjectApi } from "../scripts/lib/project-kind";
import { DEMO_COMPANY_ADDRESS, DEMO_COMPANY_TRN } from "../scripts/seed/demo-company";
import { supabaseConfigured } from "./helpers";
import { testAdmin } from "./test-data";

export default async function globalSetup(): Promise<void> {
  if (!supabaseConfigured) return; // no Supabase: every test is skipped anyway
  const admin = testAdmin();
  await requireTestProjectApi(admin, "the browser tests", process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");

  for (const [key, value] of [["company_address", DEMO_COMPANY_ADDRESS], ["company_trn", DEMO_COMPANY_TRN]] as const) {
    const { data, error } = await admin.from("settings").select("value").eq("key", key).single();
    if (error) throw new Error(`Couldn't read the setting ${key}: ${error.message}`);
    if (typeof data.value === "string" && data.value.trim()) continue;
    const { error: e } = await admin.from("settings").update({ value }).eq("key", key);
    if (e) throw new Error(`Couldn't set the demo ${key} on the test project: ${e.message}`);
  }
}
