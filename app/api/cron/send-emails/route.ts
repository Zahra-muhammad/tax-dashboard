import { NextResponse } from "next/server";
import { isCronRequest } from "@/lib/auth/cron";
import { sendQueuedNow } from "@/lib/email/queue";
import { adminClientForCron } from "@/lib/supabase/admin";

/** Every 15 minutes: sends queued emails. Does nothing while EMAIL_LIVE is off. */
export async function GET(request: Request) {
  if (!isCronRequest(request)) return new NextResponse("Not allowed", { status: 401 });
  return NextResponse.json(await sendQueuedNow(adminClientForCron(request)));
}
