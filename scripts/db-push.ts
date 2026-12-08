/**
 * npm run db:push
 * Applies the migrations in supabase/migrations to the Supabase project in
 * .env.local (SUPABASE_DB_URL), using the Supabase CLI. Already-applied
 * migrations are skipped by the CLI.
 */
import { spawnSync } from "node:child_process";
import { loadEnv, requireEnv } from "./lib/env";

loadEnv();
const env = requireEnv("SUPABASE_DB_URL");
const result = spawnSync("npx", ["supabase", "db", "push", "--db-url", env.SUPABASE_DB_URL as string], {
  stdio: "inherit",
  shell: process.platform === "win32",
});
process.exit(result.status ?? 1);
