/**
 * Test data for the browser tests: every record a test makes is marked "[TEST] …"
 * and archived when the run ends (global-teardown.ts). See scripts/lib/test-data.ts.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync } from "node:fs";
import { testName } from "../scripts/lib/test-data";

export { TEST_PREFIX, testName } from "../scripts/lib/test-data";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

/** Service-role client for test setup and cleanup only (runs on your computer, never in the app). */
export function testAdmin(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed in .env.local for the browser tests.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** A [TEST] client for a test to work on, so tests never change the demo clients. */
export async function createTestClient(base: string, fields: Record<string, unknown> = {}): Promise<{ id: string; name: string }> {
  const name = testName(base);
  const { data, error } = await testAdmin()
    .from("clients")
    .insert({ legal_name: name, status: "active", client_type: "mainland", legal_form: "juridical_person", financial_year_end_month: 12, financial_year_end_day: 31, ...fields })
    .select("id")
    .single();
  if (error || !data) throw new Error(`Couldn't create a test client: ${error?.message ?? "no row"}`);
  return { id: String(data.id), name };
}

/**
 * The details a proposal's document prints that the client record doesn't hold. Every proposal
 * needs them before "Send to client" (the PDF the client gets is made from them).
 */
export async function fillDocumentDetails(proposalId: string): Promise<void> {
  const { error } = await testAdmin()
    .from("proposals")
    .update({ licence_authority: "Test Licensing Authority", licence_no: "TEST-LICENCE", business_activities: "General Trading", signatory_name: "Test Signatory", signatory_title: "Partner" })
    .eq("id", proposalId);
  if (error) throw new Error(`Couldn't fill in the document details: ${error.message}`);
}
