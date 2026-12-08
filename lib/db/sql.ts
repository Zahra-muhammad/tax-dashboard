/**
 * The tiny database interface the seed needs. Both `pg` (real Supabase over a
 * direct connection) and PGlite (tests) fit it.
 */
export interface SqlClient {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

export type Row = Record<string, unknown>;

const BATCH = 200;

function quoteIdent(name: string): string {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`Unsafe identifier: ${name}`);
  return `"${name}"`;
}

/** Multi-row INSERT with parameters. Every row must have the same keys. */
export async function insertRows(sql: SqlClient, table: string, rows: readonly Row[]): Promise<void> {
  if (rows.length === 0) return;
  const columns = Object.keys(rows[0] as Row);
  for (const row of rows) {
    const keys = Object.keys(row);
    if (keys.length !== columns.length || keys.some((k, i) => k !== columns[i])) {
      throw new Error(`Rows for ${table} don't all have the same columns`);
    }
  }
  for (let start = 0; start < rows.length; start += BATCH) {
    const batch = rows.slice(start, start + BATCH);
    const params: unknown[] = [];
    const values = batch.map((row) => {
      const placeholders = columns.map((c) => {
        params.push(row[c] ?? null);
        return `$${params.length}`;
      });
      return `(${placeholders.join(", ")})`;
    });
    await sql.query(
      `insert into public.${quoteIdent(table)} (${columns.map(quoteIdent).join(", ")}) values ${values.join(", ")}`,
      params,
    );
  }
}
