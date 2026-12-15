/**
 * npm run backup
 * Saves everything on the Supabase project in .env.local to a dated folder on this computer: all
 * tables, the staff logins and all uploaded files. Then it does a practice restore in this
 * computer's memory, so you know the copy works. It only READS from Supabase.
 *
 * The folder is Documents\FinApt backups, or FINAPT_BACKUP_DIR. Keep it private: it holds
 * clients' identity numbers and documents.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { backupRoot, damagedFiles, gitFolderAround, listBackups, practiceRestore, renameFolder, saveDatabase, saveFiles, writeManifest, type Manifest } from "./lib/backup";
import { connect } from "./lib/db";
import { loadEnv, requireEnv } from "./lib/env";
import { projectKindSql, projectRef } from "./lib/project-kind";

async function main(): Promise<void> {
  loadEnv();
  const env = requireEnv("NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_DB_URL");
  const url = env.NEXT_PUBLIC_SUPABASE_URL as string;
  const project = projectRef(url);
  const root = backupRoot();
  const git = gitFolderAround(root);
  if (git) throw new Error(`${root} is inside a Git folder (${git}), so client data could end up on GitHub. Set FINAPT_BACKUP_DIR to another folder.`);

  const now = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  const name = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}.${two(now.getMinutes())}.${two(now.getSeconds())}`;
  const folder = path.join(root, `${name} (not finished)`);
  const last = listBackups(root).find((b) => b.manifest.project === project);
  mkdirSync(folder, { recursive: true });

  console.log(`Saving ${url} …`);
  const { sql, close } = await connect(env.SUPABASE_DB_URL as string);
  let kind: string;
  let data: Awaited<ReturnType<typeof saveDatabase>>;
  try {
    kind = await projectKindSql(sql);
    data = await saveDatabase(sql, folder);
  } finally {
    await close();
  }
  const rows = data.tables.reduce((sum, t) => sum + t.rows, 0);
  console.log(`  ${data.tables.length} tables, ${rows.toLocaleString("en")} rows`);

  const admin = createClient(url, env.SUPABASE_SERVICE_ROLE_KEY as string, { auth: { persistSession: false, autoRefreshToken: false } });
  const saved = await saveFiles(
    data.stored,
    folder,
    async (file) => {
      const { data: blob, error } = await admin.storage.from(file.bucket).download(file.path);
      if (error) throw error;
      return new Uint8Array(await blob.arrayBuffer());
    },
    last,
  );
  console.log(`  ${saved.files.length} uploaded files (${saved.downloaded} new since the last copy)`);

  const manifest: Manifest = { format: 1, project, kind, takenAt: now.toISOString(), migrations: data.migrations, tables: data.tables, files: saved.files, missingFiles: saved.missingFiles };
  const problems = saved.missingFiles.map((f) => `This file couldn't be downloaded: ${f.path} (${f.reason})`);

  console.log("Practice restore, in this computer's memory …");
  try {
    const practice = await practiceRestore(folder, manifest);
    console.log(`  ${practice.rows.toLocaleString("en")} rows put back, every app table the same as the original`);
    // the pretend database has only a small part of Supabase's login tables
    console.log("  (passwords are in the copy too, but only a restore into a real Supabase project can test them)");
  } catch (error) {
    problems.push(`The practice restore didn't work: ${error instanceof Error ? error.message : String(error)}`);
  }
  problems.push(...damagedFiles(folder, manifest).map((f) => `This file wasn't saved properly: ${f}`));

  writeManifest(folder, manifest);
  const final = path.join(root, problems.length > 0 ? `${name} (PROBLEM)` : name);
  await renameFolder(folder, final);
  if (problems.length > 0) throw new Error(`The copy is in ${final}, but something is wrong with it:\n- ${problems.join("\n- ")}`);
  console.log(`\nBackup finished: ${final}\nKeep it private: it holds clients' identity numbers and documents. Put a second copy somewhere that isn't this computer.`);
}

main().catch((error: unknown) => {
  console.error(`\nBackup NOT finished.\n${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
