/**
 * npm run seed
 * Loads clearly fake DEMO data into the Supabase project in .env.local:
 * 5 logins, 40 clients, tasks, proposals, invoices, payments, e-invoicing.
 * Safe to run once; run `npm run seed:reset` to remove it again.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { passwordProblems } from "../lib/auth/password-policy";
import { dubaiToday } from "../lib/tax-rules/dates";
import { connect } from "./lib/db";
import { loadEnv, requireEnv } from "./lib/env";
import { requireTestProjectSql } from "./lib/project-kind";
import type { DemoUsers } from "./seed/data";
import { isDemoLoaded, loadDemoData } from "./seed/load";
import { DEMO_USERS, demoPassword } from "./seed/users";

// A tiny valid PDF used as the placeholder file behind every demo document.
const PLACEHOLDER_PDF = Buffer.from(
  "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n" +
    "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n" +
    "4 0 obj<</Length 58>>stream\nBT /F1 18 Tf 72 760 Td (DEMO DOCUMENT - not a real file) Tj ET\nendstream endobj\n" +
    "5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n",
);

async function findOrCreateUser(admin: SupabaseClient, u: (typeof DEMO_USERS)[number], password: string): Promise<string> {
  for (let page = 1; page < 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const found = data.users.find((x) => x.email?.toLowerCase() === u.email);
    if (found) return found.id;
    if (data.users.length < 200) break;
  }
  const { data, error } = await admin.auth.admin.createUser({
    email: u.email,
    password,
    email_confirm: true,
    app_metadata: { role: u.role },
    user_metadata: { full_name: u.fullName },
  });
  if (error || !data.user) throw error ?? new Error(`Could not create ${u.email}`);
  return data.user.id;
}

async function main(): Promise<void> {
  loadEnv();
  const env = requireEnv("NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_DB_URL");
  const password = demoPassword();
  const problems = passwordProblems(password);
  if (problems.length > 0) throw new Error(`DEMO_PASSWORD is too weak: ${problems.join(" ")}`);

  const { sql, close } = await connect(env.SUPABASE_DB_URL as string);
  try {
    // demo data only ever goes into the test project (finapt-tax-test), never the live one
    await requireTestProjectSql(sql, "demo data and npm run seed", env.NEXT_PUBLIC_SUPABASE_URL as string);
    if (await isDemoLoaded(sql)) {
      console.log("Demo data is already loaded. Run `npm run seed:reset` first if you want a fresh copy.");
      return;
    }
    const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL as string, env.SUPABASE_SERVICE_ROLE_KEY as string, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    console.log("Creating the 5 demo logins...");
    const ids: Record<string, string> = {};
    for (const u of DEMO_USERS) ids[u.key] = await findOrCreateUser(admin, u, password);
    const users: DemoUsers = {
      admin: ids.admin as string,
      head: ids.head as string,
      staff: [ids.staff1 as string, ids.staff2 as string, ids.staff3 as string],
    };

    console.log("Loading demo clients, tasks, proposals and invoices (one transaction)...");
    const { data, summary } = await loadDemoData(sql, users, dubaiToday());

    console.log(`Uploading ${data.client_documents.length} placeholder documents...`);
    const paths = data.client_documents.map((d) => String(d.file_path));
    for (let i = 0; i < paths.length; i += 8) {
      await Promise.all(
        paths.slice(i, i + 8).map(async (p) => {
          const { error } = await admin.storage
            .from("client-documents")
            .upload(p, PLACEHOLDER_PDF, { contentType: "application/pdf", upsert: true });
          if (error) throw new Error(`Upload failed for ${p}: ${error.message}`);
        }),
      );
    }

    console.log("\nDemo data loaded:");
    console.table(summary);
    console.log("\nDemo logins (password for all: the DEMO_PASSWORD in .env.local, or FinApt-Demo-2026!):");
    console.table(DEMO_USERS.map((u) => ({ role: u.role, name: u.fullName, email: u.email })));
  } finally {
    await close();
  }
}

main().catch((error: unknown) => {
  console.error("\nSeeding failed. Nothing was changed in the database.\n", error instanceof Error ? error.message : error);
  process.exit(1);
});
