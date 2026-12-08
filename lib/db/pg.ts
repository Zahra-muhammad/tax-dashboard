/** A direct Postgres connection (SUPABASE_DB_URL) shaped as the seed's SqlClient. */
import { readFileSync } from "node:fs";
import pg from "pg";
import type { SqlClient } from "./sql";

// Keep `date` columns as plain "YYYY-MM-DD" text. Otherwise pg turns them into
// JavaScript dates at LOCAL midnight, which in Dubai (UTC+4) becomes the
// previous day in UTC: exactly the off-by-one bug we must never have.
pg.types.setTypeParser(1082, (value: string) => value);

export async function connect(databaseUrl: string): Promise<{ sql: SqlClient; close: () => Promise<void> }> {
  const ca = process.env.SUPABASE_DB_CA_CERT;
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(databaseUrl);
  const client = new pg.Client({
    connectionString: databaseUrl,
    // Local Supabase (CI) has no SSL. Hosted Supabase uses its own certificate
    // authority: download it (Project Settings > Database > SSL) and set
    // SUPABASE_DB_CA_CERT to its path to verify the server fully.
    ssl: local ? false : ca ? { ca: readFileSync(ca, "utf8"), rejectUnauthorized: true } : { rejectUnauthorized: false },
  });
  await client.connect();
  const sql: SqlClient = {
    async query<T>(text: string, params?: unknown[]) {
      const res = await client.query(text, params);
      return { rows: res.rows as T[] };
    },
  };
  return { sql, close: () => client.end() };
}
