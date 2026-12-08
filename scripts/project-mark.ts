/**
 * npm run project:mark-test   (the project for tests and demos, e.g. finapt-tax-test)
 * npm run project:mark-live   (the project for real clients)
 * npm run project:check       (shows which one .env.local points at; changes nothing)
 *
 * Marks the Supabase project in .env.local as "test" or "live", ONCE. You type the project's
 * ref to confirm. The mark can't be changed afterwards (the database refuses), so a live
 * project can never be turned into a test one by mistake.
 */
import { createInterface } from "node:readline";
import { connect } from "./lib/db";
import { loadEnv, requireEnv } from "./lib/env";
import { projectKindSql, projectRef } from "./lib/project-kind";

function ask(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

async function main(): Promise<void> {
  const want = process.argv[2];
  loadEnv();
  const env = requireEnv("NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_DB_URL");
  const url = env.NEXT_PUBLIC_SUPABASE_URL as string;
  const ref = projectRef(url);
  const { sql, close } = await connect(env.SUPABASE_DB_URL as string);
  try {
    const kind = await projectKindSql(sql);
    if (want === "check" || !want) {
      console.log(`${url} (ref ${ref}): ${kind === "unmarked" ? "not marked yet" : `marked ${kind.toUpperCase()}`}.`);
      return;
    }
    if (want !== "test" && want !== "live") throw new Error('Use "test" or "live".');
    if (kind !== "unmarked") {
      console.log(`${url} is already marked ${kind.toUpperCase()}. That can't be changed.`);
      process.exit(kind === want ? 0 : 1);
    }
    console.log(
      want === "test"
        ? `\nMark ${url} as the TEST project (tests and demos)?\nBrowser tests, seed and seed:reset will then run on it. Never do this for the project with real clients.`
        : `\nMark ${url} as the LIVE project (real clients)?\nBrowser tests, seed and seed:reset will then always refuse to run on it.`,
    );
    console.log("This can't be changed later.");
    const answer = await ask(`Type the project ref (${ref}) to confirm: `);
    if (answer !== ref) {
      console.log("Not changed: the ref didn't match.");
      process.exit(1);
    }
    await sql.query(`update public.settings set value = to_jsonb($1::text) where key = 'project_environment'`, [want]);
    console.log(`Marked ${url} as ${want.toUpperCase()}.`);
  } finally {
    await close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
