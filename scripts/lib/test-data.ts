/**
 * Test data made by the browser tests (e2e/), kept apart from the demo seed.
 *
 *   - Every record a test creates is marked: clients are named "[TEST] …".
 *     Anything a test adds (tasks, documents, contacts, notes) hangs off a [TEST] client.
 *   - When a test run finishes, Playwright's global teardown archives it all
 *     (the app itself never hard-deletes anything).
 *   - `npm run test:cleanup` does the same by hand, e.g. after an interrupted run.
 *   - `npm run seed:reset` removes it for good together with the demo data: it is fake
 *     data too, and it usually belongs to demo logins.
 * So the client list only ever shows the demo seed (and real clients).
 *
 * Runs with the service role key from .env.local, on your own computer only.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export const TEST_PREFIX = "[TEST] ";

/** "[TEST] Task client 123456789" */
export function testName(base: string): string {
  return `${TEST_PREFIX}${base} ${String(Date.now()).slice(-9)}`;
}

export interface ArchivedCounts {
  clients: number;
  tasks: number;
  documents: number;
  contacts: number;
  communications: number;
  proposals: number;
  /** invoice records not issued yet (an issued tax invoice can never change: seed:reset removes it) */
  invoices: number;
  repeats: number;
}

/** Archives every [TEST] client and everything attached to it. Safe to run twice. */
export async function archiveTestData(admin: SupabaseClient): Promise<ArchivedCounts> {
  const now = new Date().toISOString();
  const { data: clients, error } = await admin.from("clients").select("id").like("legal_name", `${TEST_PREFIX}%`).is("archived_at", null);
  if (error) throw new Error(`Couldn't list test clients: ${error.message}`);
  const ids = (clients ?? []).map((c) => String(c.id));
  const counts: ArchivedCounts = { clients: 0, tasks: 0, documents: 0, contacts: 0, communications: 0, proposals: 0, invoices: 0, repeats: 0 };
  if (ids.length === 0) return counts;

  const archive = async (table: string, key: keyof ArchivedCounts, onlyUnissued = false) => {
    let q = admin.from(table).update({ archived_at: now }).in("client_id", ids).is("archived_at", null);
    if (onlyUnissued) q = q.is("issued_at", null);
    const { data, error: e } = await q.select("id");
    if (e) throw new Error(`Couldn't archive test ${table}: ${e.message}`);
    counts[key] = (data ?? []).length;
  };
  await archive("tasks", "tasks");
  await archive("client_documents", "documents");
  await archive("client_contacts", "contacts");
  await archive("communications", "communications");
  await archive("recurrences", "repeats");
  await archive("invoices", "invoices", true);
  await archive("proposals", "proposals");
  const { data: done, error: e } = await admin.from("clients").update({ archived_at: now }).in("id", ids).is("archived_at", null).select("id");
  if (e) throw new Error(`Couldn't archive test clients: ${e.message}`);
  counts.clients = (done ?? []).length;
  return counts;
}
