/**
 * npm run create-admin          creates the FIRST Admin login (asks email, name, password)
 * npm run create-admin:check    the same questions, checks the answers, creates NOTHING
 *                               (doesn't read .env.local or connect to Supabase)
 *
 * Run it once after `npm run db:push`. Two ways to give the answers:
 *   1. Type them at the prompts. Nothing shows on screen while you type the password.
 *   2. Pipe them in, three lines: email, full name, password (README §1.2 has the
 *      PowerShell command, with the password typed into Read-Host -AsSecureString).
 *
 * - The password is never on the command line, so it can't land in your terminal history.
 * - It refuses to run if an active Admin already exists: add more people in
 *   Settings → Users instead.
 * - It uses the service role key from .env.local. That key stays on your
 *   computer; this script never prints it.
 * - There are deliberately no other flags: in PowerShell, `npm run x -- --flag`
 *   loses the `--` and npm takes the flag for itself.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { adminInputProblems, describeTyped, parseAdminArgs, type AdminInput } from "./lib/admin-input";
import { createPrompter, readAnswersFromPipe } from "./lib/admin-prompt";
import { loadEnv, requireEnv } from "./lib/env";

function fail(message: string): never {
  console.error(`\n${message}\n`);
  process.exit(1);
}

/** Connects with the service role key; null if an Admin already exists. */
async function connect(): Promise<SupabaseClient | null> {
  loadEnv();
  const env = requireEnv("NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY");
  const supabase = createClient(env.NEXT_PUBLIC_SUPABASE_URL as string, env.SUPABASE_SERVICE_ROLE_KEY as string, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: admins, error } = await supabase.from("profiles").select("id").eq("role", "admin").eq("active", true).is("archived_at", null).limit(1);
  if (error) fail(`Couldn't read the staff list: ${error.message}\nHave you run \`npm run db:push\`?`);
  if ((admins ?? []).length > 0) {
    console.log("\nAn Admin login already exists. Log in as that Admin and add people in Settings → Users.\n");
    return null;
  }
  return supabase;
}

async function answers(): Promise<AdminInput> {
  // piped in (not a keyboard): three lines, email, full name, password
  if (!process.stdin.isTTY) {
    const a = await readAnswersFromPipe(process.stdin);
    if (!a.email && !a.fullName && !a.password) fail("Nothing was piped in, and there's no keyboard to type at. See README §1.2.");
    return { ...a, confirm: a.password };
  }

  const prompt = createPrompter(process.stdin, process.stdout, () => {
    process.stdout.write("\nStopped. Nothing was created.\n");
    process.exit(130);
  });
  try {
    const email = await prompt.ask("Email: ");
    const fullName = await prompt.ask("Full name: ");
    process.stdout.write("Password: at least 12 characters, with upper and lower case letters, a digit and a symbol.\n");
    process.stdout.write("Nothing shows on screen while you type it. Press Enter when done.\n");
    const password = await prompt.askHidden("Password: ");
    const confirm = await prompt.askHidden("Type it again: ");
    return { email, fullName, password, confirm };
  } finally {
    prompt.close();
  }
}

async function main(): Promise<void> {
  const args = parseAdminArgs(process.argv.slice(2));
  if (args.passwordOnCommandLine) {
    fail("Don't put the password on the command line: it would be saved in your terminal history.\nRun `npm run create-admin` and type it at the prompt instead.");
  }

  if (args.dryRun) {
    console.log("\nCHECK ONLY (create-admin:check): your answers are checked, nothing is created.\n");
  }
  // the check never reads .env.local and never connects
  const supabase = args.dryRun ? null : await connect();
  if (!args.dryRun && !supabase) return; // an Admin already exists
  if (!args.dryRun) console.log("\nCreate the first Admin login for FinApt Tax.\n");

  const input = await answers();
  if (args.dryRun) {
    // the check shows WHAT ARRIVED (counts only, never the characters), to spot lost keys
    console.log("\nWhat arrived (the characters themselves are never shown):");
    console.log(`  Password:       ${describeTyped(input.password)}`);
    console.log(`  Typed again:    ${describeTyped(input.confirm)}${input.password === input.confirm ? " (the two match)" : " (the two DON'T match)"}`);
  }
  const problems = adminInputProblems(input);
  const lines = [problems.email, problems.fullName, ...(problems.password ?? [])].filter(Boolean);
  if (lines.length > 0) {
    const hint = args.dryRun ? "" : "\n\nTo see what your keyboard sent, run `npm run create-admin:check` with a test password.";
    fail(`Not created:\n${lines.map((l) => `  - ${l}`).join("\n")}${hint}`);
  }

  const email = input.email.trim().toLowerCase();
  if (!supabase) {
    console.log(`\nAll good. \`npm run create-admin\` would create the Admin login for ${email}. Nothing was created.\n`);
    return;
  }

  const { data: created, error } = await supabase.auth.admin.createUser({
    email,
    password: input.password,
    email_confirm: true,
    // Only the service role can set app_metadata, so nobody can give themselves a role.
    app_metadata: { role: "admin" },
    user_metadata: { full_name: input.fullName.trim() },
  });
  if (error || !created.user) fail(`Not created: ${error?.message ?? "no login came back"}`);

  // the database gives the profile its role (migration 20261126000400); make sure it did
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", created.user.id).maybeSingle();
  if (profile?.role !== "admin") {
    fail(
      `The login for ${email} was created, but its profile is "${profile?.role ?? "missing"}", not Admin.\n` +
        "Your database is missing the latest migration: run `npm run db:push`, then ask for help to fix this login.",
    );
  }

  console.log(`\nAdmin login created for ${email} (checked: the profile is an Admin).`);
  console.log("Next: run `npm run dev`, log in at http://localhost:3000/login, and turn on two-step login in Account.\n");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
