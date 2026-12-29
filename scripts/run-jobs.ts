/**
 * npm run jobs:run              runs today's daily job and the 08:00 notices (Dubai date)
 * npm run jobs:run -- 2027-01-01  runs it as if it were that date (for testing)
 *
 * Connects exactly like the live job: as the limited finapt_jobs role (JOBS_DB_URL).
 */
import { DAILY_JOBS, runDailyJobs } from "../lib/jobs/daily";
import { TASK_NOTICE_JOBS } from "../lib/jobs/task-notices";
import { assertJobsRole } from "../lib/jobs/role";
import { dubaiToday, isIsoDate, isoDate } from "../lib/tax-rules/dates";
import { connect } from "./lib/db";
import { loadEnv, requireEnv } from "./lib/env";

async function main(): Promise<void> {
  loadEnv();
  const env = requireEnv("JOBS_DB_URL");
  const arg = process.argv[2];
  if (arg && !isIsoDate(arg)) throw new Error("Give the date as YYYY-MM-DD.");
  const runDate = arg ? isoDate(arg) : dubaiToday();
  const { sql, close } = await connect(env.JOBS_DB_URL as string);
  try {
    await assertJobsRole(sql);
    const results = await runDailyJobs(sql, runDate, { emailLive: process.env.EMAIL_LIVE === "true" }, [...DAILY_JOBS, ...TASK_NOTICE_JOBS]);
    console.log(`Daily job for ${runDate}:`);
    console.table(results.map((r) => ({ job: r.job, status: r.status, ...r.details, error: r.error ?? "" })));
  } finally {
    await close();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
