/**
 * npm run seed:reset
 * Removes the DEMO data (and the 5 demo logins), the browser tests' [TEST] data, and nothing
 * else. If any real data points at them, nothing is removed and it says which.
 */
import { createClient } from "@supabase/supabase-js";
import { connect } from "./lib/db";
import { loadEnv, requireEnv } from "./lib/env";
import { requireTestProjectSql } from "./lib/project-kind";
import { resetDemoData } from "./seed/load";

async function main(): Promise<void> {
  loadEnv();
  const env = requireEnv("NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_DB_URL");
  const { sql, close } = await connect(env.SUPABASE_DB_URL as string);
  const dryRun = process.argv.includes("--dry-run");
  try {
    await requireTestProjectSql(sql, "npm run seed:reset", env.NEXT_PUBLIC_SUPABASE_URL as string);
  } catch (error) {
    await close();
    throw error;
  }
  let userIds: string[] = [];
  let testFiles: string[] = [];
  try {
    const result = await resetDemoData(sql, { dryRun });
    userIds = result.userIds;
    testFiles = result.files;
    const { test_clients: testClients = 0, ...rows } = result.removed;
    console.log(`${dryRun ? "DRY RUN (nothing changed). Would remove" : "Removed"} the demo data and ${testClients} [TEST] client(s), with everything attached to them:`);
    console.table(rows);
  } finally {
    await close();
  }
  if (dryRun) {
    console.log(`Would also remove ${userIds.length} demo logins and ${testFiles.length} file(s) uploaded by the browser tests.`);
    return;
  }

  const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL as string, env.SUPABASE_SERVICE_ROLE_KEY as string, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  for (const id of userIds) {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error && !/not found/i.test(error.message)) console.warn(`Could not delete demo login ${id}: ${error.message}`);
  }
  console.log(`Removed ${userIds.length} demo logins.`);

  // Placeholder files behind the demo documents
  const bucket = admin.storage.from("client-documents");
  const { data: folders } = await bucket.list("demo", { limit: 1000 });
  let files = 0;
  for (const folder of folders ?? []) {
    const { data: inside } = await bucket.list(`demo/${folder.name}`, { limit: 1000 });
    const paths = (inside ?? []).map((f) => `demo/${folder.name}/${f.name}`);
    if (paths.length > 0) {
      await bucket.remove(paths);
      files += paths.length;
    }
  }
  console.log(`Removed ${files} placeholder files.`);

  // Files the browser tests uploaded for [TEST] clients
  let uploaded = 0;
  for (let i = 0; i < testFiles.length; i += 100) {
    const batch = testFiles.slice(i, i + 100);
    const { error } = await bucket.remove(batch);
    if (error) console.warn(`Could not remove some test files: ${error.message}`);
    else uploaded += batch.length;
  }
  console.log(`Removed ${uploaded} file(s) uploaded by the browser tests. The DEMO DATA banner is off.`);
}

main().catch((error: unknown) => {
  console.error("\nReset failed. Nothing was removed from the database.\n", error instanceof Error ? error.message : error);
  process.exit(1);
});
