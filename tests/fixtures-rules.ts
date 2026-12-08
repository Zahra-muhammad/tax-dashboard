/**
 * The tax rules exactly as the migrations seed them (read from a fresh
 * PGlite database), so tax-logic tests never use a hand-typed copy of a number.
 */
import { loadJobContext } from "../lib/jobs/context";
import type { TaxRule } from "../lib/tax-rules/rules";
import { createTestDb } from "./db/harness";

let cached: Promise<TaxRule[]> | null = null;

export function seededRules(): Promise<TaxRule[]> {
  cached ??= (async () => {
    const db = await createTestDb();
    const ctx = await loadJobContext(db);
    await db.close();
    return ctx.rules;
  })();
  return cached;
}
