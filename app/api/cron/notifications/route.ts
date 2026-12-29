import { NextResponse } from "next/server";
import { isCronRequest } from "@/lib/auth/cron";
import { runTaskNoticesNow } from "@/lib/jobs/run";
import { logError } from "@/lib/log-error";
import { deliverNotificationEmails } from "@/lib/notifications/deliver";
import { adminClientForCron } from "@/lib/supabase/admin";
import { dubaiToday } from "@/lib/tax-rules/dates";

export const maxDuration = 300;

/**
 * Daily at 08:00 Dubai (04:00 UTC, see vercel.json): "Due soon" and "Overdue" notices for open
 * tasks. Only Vercel Cron, with CRON_SECRET. Safe to call twice: nothing is written twice.
 */
export async function GET(request: Request) {
  if (!isCronRequest(request)) return new NextResponse("Not allowed", { status: 401 });
  try {
    // as the limited finapt_jobs database role (JOBS_DB_URL), like the daily job
    const results = await runTaskNoticesNow(dubaiToday());
    // for people who switched on "Also email me my notifications": the demo sender, nothing is sent
    const emails = await deliverNotificationEmails(adminClientForCron(request)).catch((error: unknown) => {
      logError(error, { where: "cron notifications: emails" });
      return 0;
    });
    return NextResponse.json({ date: dubaiToday(), results, emails });
  } catch (error) {
    logError(error, { where: "cron notifications" });
    return NextResponse.json({ error: "The notifications job failed. See the logs." }, { status: 500 });
  }
}
