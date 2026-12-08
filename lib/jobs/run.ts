import "server-only";
import { connect } from "@/lib/db/pg";
import { emailLive } from "@/lib/env";
import type { IsoDate } from "@/lib/tax-rules/dates";
import { runDailyJobs, type JobResult } from "./daily";
import { assertJobsRole } from "./role";

/**
 * Runs the daily jobs over a direct database connection as the limited
 * `finapt_jobs` role (JOBS_DB_URL). It refuses to run as any other role,
 * so the database owner's password is never needed on the server.
 */
export async function runJobsNow(runDate: IsoDate): Promise<JobResult[]> {
  const url = process.env.JOBS_DB_URL;
  if (!url) throw new Error("JOBS_DB_URL is not set, so the daily job can't reach the database (see README, Daily jobs).");
  const { sql, close } = await connect(url);
  try {
    await assertJobsRole(sql);
    return await runDailyJobs(sql, runDate, { emailLive: emailLive() });
  } finally {
    await close();
  }
}
