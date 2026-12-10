import "server-only";
import { randomUUID } from "node:crypto";
import { after } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DOCUMENT_BUCKET } from "@/lib/documents";
import { emailLive } from "@/lib/env";
import { adminClientForRoles } from "@/lib/supabase/admin";
import { logError } from "@/lib/log-error";
import { renderEmail, type TemplateVars } from "./render";
import { deliverQueued, resendTransport, senderFrom, type OutboxStore } from "./send";

export interface QueueInput {
  templateKey: string;
  clientId: string;
  vars: TemplateVars;
  taskId?: string | null;
  proposalId?: string | null;
  invoiceId?: string | null;
  /** the same key never produces a second email */
  dedupeKey?: string | null;
  /** files in the private bucket to attach, e.g. the proposal PDF */
  attachments?: { filename: string; path: string }[];
}

export type QueueResult = { queued: true; outboxId: string } | { queued: false; reason: string };

/**
 * Builds a client email from a template and puts it in the outbox (as the
 * logged-in person). While EMAIL_LIVE is off it is saved as "held" and never sent.
 */
export async function queueClientEmail(supabase: SupabaseClient, input: QueueInput): Promise<QueueResult> {
  const [tpl, client, contact, company] = await Promise.all([
    supabase.from("email_templates").select("subject, body_html").eq("key", input.templateKey).is("archived_at", null).maybeSingle(),
    supabase.from("clients").select("legal_name").eq("id", input.clientId).maybeSingle(),
    supabase
      .from("client_contacts")
      .select("name, email")
      .eq("client_id", input.clientId)
      .is("archived_at", null)
      .not("email", "is", null)
      .order("is_primary", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from("settings").select("value").eq("key", "company_name").maybeSingle(),
  ]);
  if (!tpl.data) return { queued: false, reason: `Email template "${input.templateKey}" is missing.` };
  if (!client.data) return { queued: false, reason: "Client not found." };
  if (!contact.data?.email) return { queued: false, reason: `${client.data.legal_name} has no contact with an email address.` };

  const companyName = typeof company.data?.value === "string" ? company.data.value : "FinApt Group";
  const rendered = renderEmail(
    { subject: String(tpl.data.subject), body_html: String(tpl.data.body_html) },
    { client_name: String(client.data.legal_name), contact_name: String(contact.data.name), company_name: companyName, ...input.vars },
    { name: companyName },
  );

  // the id is made here: Staff may add to the outbox but not read it back (Admin only)
  const id = randomUUID();
  const { error } = await supabase
    .from("email_outbox")
    .insert({
      id,
      to_addresses: [String(contact.data.email)],
      subject: rendered.subject,
      html: rendered.html,
      template_key: input.templateKey,
      client_id: input.clientId,
      task_id: input.taskId ?? null,
      proposal_id: input.proposalId ?? null,
      invoice_id: input.invoiceId ?? null,
      status: emailLive() ? "queued" : "held",
      dedupe_key: input.dedupeKey ?? null,
      attachments: input.attachments ?? [],
    });
  if (error) {
    if (error.code === "23505") return { queued: false, reason: "This email was already sent." };
    logError(error, { where: "queue email" });
    return { queued: false, reason: "The email couldn't be saved." };
  }
  if (emailLive()) {
    // Send straight away instead of waiting for the daily job. Getting the
    // sender's client checks again, in the database, that the caller is staff.
    // after(): the server stays up until it's done, and nobody waits for it.
    after(() =>
      adminClientForRoles(["admin", "head", "staff"])
        .then(sendQueuedNow)
        .catch((e: unknown) => logError(e, { where: "send queued emails now" })),
    );
  }
  return { queued: true, outboxId: id };
}

/**
 * Sends whatever is queued (only when EMAIL_LIVE is "true"). It needs the
 * service-role client to read the outbox and the attachments in the private
 * bucket; callers get one from lib/supabase/admin.ts, which checks who is asking.
 */
export async function sendQueuedNow(admin: SupabaseClient): Promise<{ sent: number; failed: number }> {
  if (!emailLive()) return { sent: 0, failed: 0 };
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!key || !from) {
    logError(new Error("EMAIL_LIVE is on but RESEND_API_KEY or EMAIL_FROM is missing"));
    return { sent: 0, failed: 0 };
  }
  // the sender name and reply-to address an Admin set in Settings → General
  const { data: sender } = await admin.from("settings").select("key, value").in("key", ["email_sender_name", "email_reply_to"]);
  const setting = (k: string) => {
    const v = sender?.find((s) => s.key === k)?.value;
    return typeof v === "string" && v.trim() ? v.trim() : null;
  };
  const store: OutboxStore = {
    async queued(limit) {
      const { data, error } = await admin.from("email_outbox").select("id, to_addresses, cc_addresses, subject, html, attachments").eq("status", "queued").order("created_at").limit(limit);
      if (error) logError(error, { where: "email outbox read" });
      const out = [];
      for (const r of data ?? []) {
        const files = [];
        let missing: string | undefined;
        for (const a of (r.attachments as { filename: string; path: string }[] | null) ?? []) {
          const { data: blob } = await admin.storage.from(DOCUMENT_BUCKET).download(a.path);
          if (blob) files.push({ filename: a.filename, content: Buffer.from(await blob.arrayBuffer()) });
          else missing ??= a.filename;
        }
        out.push({
          id: String(r.id),
          to_addresses: r.to_addresses as string[],
          cc_addresses: (r.cc_addresses as string[] | null) ?? [],
          subject: String(r.subject),
          html: String(r.html),
          attachments: files,
          missingAttachment: missing,
        });
      }
      return out;
    },
    async markSent(id) {
      await admin.from("email_outbox").update({ status: "sent", sent_at: new Date().toISOString() }).eq("id", id);
    },
    async markFailed(id, error) {
      await admin.from("email_outbox").update({ status: "failed", error }).eq("id", id);
    },
  };
  return deliverQueued(store, resendTransport(key), { live: true, from: senderFrom(from, setting("email_sender_name")), replyTo: setting("email_reply_to") });
}
