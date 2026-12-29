import { NextResponse } from "next/server";
import { isCronRequest } from "@/lib/auth/cron";
import { sendQueuedNow } from "@/lib/email/queue";
import { runJobsNow } from "@/lib/jobs/run";
import { logError } from "@/lib/log-error";
import { deliverNotificationEmails } from "@/lib/notifications/deliver";
import { adminClientForCron } from "@/lib/supabase/admin";
import { dubaiToday } from "@/lib/tax-rules/dates";

export const maxDuration = 300;

/** Daily at 06:00 Dubai (02:00 UTC, see vercel.json). Safe to call twice. */
export async function GET(request: Request) {
  if (!isCronRequest(request)) return new NextResponse("Not allowed", { status: 401 });
  try {
    // the jobs run as the limited finapt_jobs database role (JOBS_DB_URL)
    const results = await runJobsNow(dubaiToday());
    const admin = adminClientForCron(request);
    // notification emails (the demo sender: saved, never sent), then the client emails that are queued
    await deliverNotificationEmails(admin).catch((error: unknown) => logError(error, { where: "cron daily: notification emails" }));
    const emails = await sendQueuedNow(admin);
    return NextResponse.json({ date: dubaiToday(), results, emails });
  } catch (error) {
    logError(error, { where: "cron daily" });
    return NextResponse.json({ error: "The daily job failed. See the logs." }, { status: 500 });
  }
}
