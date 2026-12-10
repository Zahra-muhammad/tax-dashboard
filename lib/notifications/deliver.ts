import "server-only";
import { after } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendQueuedNow } from "@/lib/email/queue";
import { appUrl, emailLive } from "@/lib/env";
import { logError } from "@/lib/log-error";
import { adminClientForRoles } from "@/lib/supabase/admin";
import { buildNotificationEmails, claimedSchema } from "./email";

/**
 * Turns the notifications people asked for "by email straight away" into emails in the outbox
 * (held while EMAIL_LIVE is off, like every other email). Returns how many were added.
 */
export async function queueInstantEmails(admin: SupabaseClient): Promise<number> {
  const { data, error } = await admin.rpc("claim_instant_notifications");
  if (error) throw error;
  const rows = claimedSchema.parse(data ?? []);
  if (rows.length === 0) return 0;
  const { data: company } = await admin.from("settings").select("value").eq("key", "company_name").maybeSingle();
  const emails = buildNotificationEmails(rows, { appUrl: appUrl(), companyName: typeof company?.value === "string" ? company.value : "FinApt Group", live: emailLive() });
  const saved = await admin.from("email_outbox").upsert(emails, { onConflict: "dedupe_key", ignoreDuplicates: true });
  if (saved.error) {
    // not in the outbox: let the next action or the daily job try these again
    await admin.from("notifications").update({ instant_email: "waiting" }).in("id", [...new Set(rows.map((r) => r.notification_id))]);
    throw saved.error;
  }
  return emails.length;
}

/**
 * Call it at the end of an action that may notify someone. It runs after the answer has gone to
 * the page, so nobody waits for an email. Anything missed goes with the next call or the daily job.
 */
export function emailNotificationsSoon(): void {
  after(async () => {
    try {
      // checks again, in the database, that the caller is staff
      const admin = await adminClientForRoles(["admin", "head", "staff"]);
      if ((await queueInstantEmails(admin)) > 0) await sendQueuedNow(admin);
    } catch (error) {
      logError(error, { where: "email notifications" });
    }
  });
}
