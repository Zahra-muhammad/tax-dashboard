import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** One email to one person. */
export interface OutgoingEmail {
  to: string;
  recipientId: string | null;
  subject: string;
  text: string;
  html: string;
  /** an email with the same key is never sent twice */
  dedupeKey: string;
  notificationIds: string[];
}

export type SendResult = { ok: true; saved: boolean } | { ok: false; error: string };

/**
 * Something that delivers emails.
 *
 * Today there is ONE: the demo sender. It saves each email in the demo outbox (the Admin reads
 * it in Settings → Notification emails (demo)) and sends NOTHING, whatever the settings say.
 * The real sender will be Microsoft 365 (Microsoft Graph), added here once IT has set up the
 * mailbox: a second `kind`, and notificationEmailSender() below returns it. Notifications use no
 * other outside email service.
 */
export interface EmailSender {
  readonly kind: "demo";
  send(email: OutgoingEmail): Promise<SendResult>;
}

/** Saves the email in public.demo_email_outbox. Needs the service role client (only the server writes it). */
export function demoEmailSender(admin: SupabaseClient): EmailSender {
  return {
    kind: "demo",
    async send(email) {
      const { data, error } = await admin
        .from("demo_email_outbox")
        .upsert(
          {
            recipient_id: email.recipientId,
            to_address: email.to,
            subject: email.subject,
            body_text: email.text,
            body_html: email.html,
            notification_ids: email.notificationIds,
            dedupe_key: email.dedupeKey,
          },
          { onConflict: "dedupe_key", ignoreDuplicates: true },
        )
        .select("id");
      if (error) return { ok: false, error: error.message };
      return { ok: true, saved: (data ?? []).length > 0 };
    },
  };
}

/** The sender for notification emails: the demo one, always, for now. Nothing real is sent. */
export function notificationEmailSender(admin: SupabaseClient): EmailSender {
  return demoEmailSender(admin);
}
