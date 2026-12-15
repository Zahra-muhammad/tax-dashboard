/**
 * npm run backup:restore
 * Puts a copy made by `npm run backup` into a NEW, EMPTY Supabase project: the one in the file
 * FINAPT_ENV_FILE names. It refuses a project that already has logins, clients or invoices, so it
 * can't overwrite real work. Steps: README "Backups and restore".
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { createPrompter } from "./lib/admin-prompt";
import { backupRoot, damagedFiles, listBackups, requireEmptyProject, restoreDatabase } from "./lib/backup";
import { connect } from "./lib/db";
import { loadEnv, requireEnv } from "./lib/env";
import { projectRef } from "./lib/project-kind";

async function main(): Promise<void> {
  loadEnv();
  const env = requireEnv("NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_DB_URL");
  const url = env.NEXT_PUBLIC_SUPABASE_URL as string;
  const ref = projectRef(url);
  if (!(env.SUPABASE_DB_URL as string).includes(ref) && ref !== "local") throw new Error("SUPABASE_DB_URL and NEXT_PUBLIC_SUPABASE_URL are for two different projects.");
  const backups = listBackups(backupRoot()).slice(0, 10);
  if (backups.length === 0) throw new Error(`There is no finished backup in ${backupRoot()}.`);

  const { sql, close } = await connect(env.SUPABASE_DB_URL as string);
  const prompt = createPrompter(process.stdin, process.stdout, () => {
    console.log("\nStopped. Nothing was changed.");
    process.exit(1);
  });
  try {
    await requireEmptyProject(sql);
    console.log("The newest copies:");
    backups.forEach((b, i) => console.log(`  ${i + 1}. ${b.name} (${b.manifest.tables.reduce((n, t) => n + t.rows, 0).toLocaleString("en")} rows, ${b.manifest.files.length} files)`));
    const choice = backups[Number((await prompt.ask("Which one? Type its number: ")) || Number.NaN) - 1];
    if (!choice) throw new Error("That isn't one of the numbers. Nothing was changed.");
    const damaged = damagedFiles(choice.folder, choice.manifest);
    if (damaged.length > 0) throw new Error(`These files in the copy are missing or changed, so it wasn't used:\n- ${damaged.join("\n- ")}`);
    console.log(`\nThis puts "${choice.name}" into ${url}.`);
    if ((await prompt.ask(`Type the project ref (${ref}) to go on: `)) !== ref) throw new Error("The ref didn't match. Nothing was changed.");

    // Files first: if one fails, the database is still empty and the command can simply be run again.
    const admin = createClient(url, env.SUPABASE_SERVICE_ROLE_KEY as string, { auth: { persistSession: false, autoRefreshToken: false } });
    let done = 0;
    for (const file of choice.manifest.files) {
      const { error } = await admin.storage
        .from(file.bucket)
        .upload(file.path, readFileSync(path.join(choice.folder, file.savedAs)), { contentType: file.type ?? "application/octet-stream", upsert: true });
      if (error) throw new Error(`${file.path} couldn't be uploaded: ${error.message}. Run the command again.`);
      if (++done % 50 === 0) console.log(`  ${done} of ${choice.manifest.files.length} files …`);
    }
    console.log(`${done} files are back.`);

    const result = await restoreDatabase(sql, choice.folder, choice.manifest);
    console.log(`${result.rows.toLocaleString("en")} rows in ${result.tables} tables are back, the same as in the copy.`);
    for (const note of result.notes) console.log(`  ${note}`);
    if (choice.manifest.missingFiles.length > 0) console.log(`Careful: ${choice.manifest.missingFiles.length} files were already missing from this copy (see its manifest.json).`);
    console.log("\nEveryone logs in with the same email and password as before; two-step login has to be set up again.");
    console.log("Still to do: the finapt_jobs password, the new keys on Vercel, and the Auth settings (README \"Backups and restore\").");
  } finally {
    prompt.close();
    await close();
  }
}

main().catch((error: unknown) => {
  console.error(`\nNot restored.\n${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
