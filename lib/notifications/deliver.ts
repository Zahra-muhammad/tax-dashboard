import "server-only";
import { after } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { notificationEmailSender, type EmailSender } from "@/lib/email/sender";
import { appUrl } from "@/lib/env";
import { logError } from "@/lib/log-error";
import { adminClientForRoles } from "@/lib/supabase/admin";
import { buildNotificationEmails, claimedSchema } from "./email";

/**
 * Emails the notifications of the people who switched on "Also email me my notifications".
 * The sender is the demo one: the emails are saved in the demo outbox, never sent.
 * Returns how many emails were made.
 */
export async function deliverNotificationEmails(admin: SupabaseClient, sender: EmailSender = notificationEmailSender(admin)): Promise<number> {
  const { data, error } = await admin.rpc("claim_instant_notifications");
  if (error) throw error;
  const rows = claimedSchema.parse(data ?? []);
  if (rows.length === 0) return 0;
  const { data: company } = await admin.from("settings").select("value").eq("key", "company_name").maybeSingle();
  const emails = buildNotificationEmails(rows, { appUrl: appUrl(), companyName: typeof company?.value === "string" ? company.value : "FinApt Group" });
  const failed: string[] = [];
  for (const email of emails) {
    const result = await sender.send(email);
    if (!result.ok) failed.push(...email.notificationIds);
  }
  if (failed.length > 0) {
    // not delivered: the next action or the next job tries these again
    await admin.from("notifications").update({ instant_email: "waiting" }).in("id", [...new Set(failed)]);
    throw new Error(`${failed.length} notification email${failed.length === 1 ? "" : "s"} couldn't be saved`);
  }
  return emails.length;
}

/**
 * Call it at the end of an action that may notify someone. It runs after the answer has gone to
 * the page, so nobody waits. Anything missed goes with the next call or the next job.
 */
export function emailNotificationsSoon(): void {
  after(async () => {
    try {
      // checks again, in the database, that the caller is staff
      const admin = await adminClientForRoles(["admin", "head", "staff"]);
      await deliverNotificationEmails(admin);
    } catch (error) {
      logError(error, { where: "email notifications" });
    }
  });
}
