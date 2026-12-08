/**
 * npm run test:cleanup
 * Archives everything the browser tests made (clients named "[TEST] …" and what
 * hangs off them). Playwright already does this after every run; use this after
 * an interrupted run. Archives only, never deletes. See README "Test data".
 */
import { createClient } from "@supabase/supabase-js";
import { loadEnv, requireEnv } from "./lib/env";
import { requireTestProjectApi } from "./lib/project-kind";
import { archiveTestData } from "./lib/test-data";

async function main(): Promise<void> {
  loadEnv();
  const env = requireEnv("NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY");
  const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL as string, env.SUPABASE_SERVICE_ROLE_KEY as string, { auth: { persistSession: false, autoRefreshToken: false } });
  await requireTestProjectApi(admin, "npm run test:cleanup", env.NEXT_PUBLIC_SUPABASE_URL as string);
  const n = await archiveTestData(admin);
  console.log(
    `Archived test data: ${n.clients} clients, ${n.tasks} tasks, ${n.documents} documents, ${n.contacts} contacts, ${n.communications} notes, ${n.proposals} proposals, ${n.invoices} invoice records, ${n.repeats} repeats.`,
  );
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
