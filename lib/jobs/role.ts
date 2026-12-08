/**
 * The daily job connects as the limited `finapt_jobs` database role
 * (migration 20261126000200_jobs_role.sql), never as the database owner.
 * This check stops it from running if someone puts the owner's connection
 * string in JOBS_DB_URL by mistake.
 */
import type { SqlClient } from "../db/sql";

export const JOBS_ROLE = "finapt_jobs";

export async function assertJobsRole(sql: SqlClient): Promise<void> {
  const res = await sql.query<{ who: string }>("select current_user as who");
  const who = res.rows[0]?.who;
  if (who !== JOBS_ROLE) {
    throw new Error(
      `The daily job must connect as the "${JOBS_ROLE}" database role, not as "${who ?? "unknown"}". ` +
        "Put the finapt_jobs connection string in JOBS_DB_URL (see README, Daily jobs).",
    );
  }
}
