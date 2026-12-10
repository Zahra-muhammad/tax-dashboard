/**
 * Delivering the emails that wait to be sent. While EMAIL_LIVE is not "true" this
 * does nothing at all: emails stay saved as "held" and never go out.
 */

export interface QueuedEmail {
  id: string;
  to_addresses: string[];
  cc_addresses: string[];
  subject: string;
  html: string;
  attachments?: { filename: string; content: Buffer }[];
  /** set when an attachment (e.g. the invoice PDF) couldn't be read: the email is never sent without it */
  missingAttachment?: string;
}

export interface Transport {
  /** `id`: the email's row. Sent along so the same email can't go out twice if two servers send at once. */
  send(msg: { id: string; from: string; replyTo?: string; to: string[]; cc: string[]; subject: string; html: string; attachments?: { filename: string; content: Buffer }[] }): Promise<{ error?: string }>;
}

/**
 * The From line: the address from EMAIL_FROM, with the sender name from Settings
 * (email_sender_name) when one is set: "FinApt Tax" <tax@finapt.ae>.
 */
export function senderFrom(envFrom: string, senderName: string | null): string {
  const address = /<([^>]+)>/.exec(envFrom)?.[1]?.trim() ?? envFrom.trim();
  const name = (senderName ?? "").replace(/[<>"\r\n]/g, "").replace(/\s+/g, " ").trim();
  return name ? `"${name}" <${address}>` : envFrom.trim();
}

export interface EmailStore {
  queued(limit: number): Promise<QueuedEmail[]>;
  markSent(id: string): Promise<void>;
  markFailed(id: string, error: string): Promise<void>;
}

export async function deliverQueued(store: EmailStore, transport: Transport, opts: { live: boolean; from: string; replyTo?: string | null; limit?: number }): Promise<{ sent: number; failed: number }> {
  if (!opts.live) return { sent: 0, failed: 0 }; // the email safety switch
  let sent = 0;
  let failed = 0;
  for (const msg of await store.queued(opts.limit ?? 50)) {
    if (msg.missingAttachment) {
      failed += 1;
      await store.markFailed(msg.id, `Not sent: the attachment ${msg.missingAttachment} couldn't be read. Send it again once the file is there.`);
      continue;
    }
    const result = await transport.send({
      id: msg.id,
      from: opts.from,
      replyTo: opts.replyTo || undefined,
      to: msg.to_addresses,
      cc: msg.cc_addresses,
      subject: msg.subject,
      html: msg.html,
      attachments: msg.attachments,
    });
    if (result.error) {
      failed += 1;
      await store.markFailed(msg.id, result.error);
    } else {
      sent += 1;
      await store.markSent(msg.id);
    }
  }
  return { sent, failed };
}

/** Resend (https://resend.com) as the transport. */
export function resendTransport(apiKey: string): Transport {
  return {
    async send(msg) {
      const { Resend } = await import("resend");
      const resend = new Resend(apiKey);
      const { error } = await resend.emails.send(
        {
          from: msg.from,
          replyTo: msg.replyTo,
          to: msg.to,
          cc: msg.cc.length ? msg.cc : undefined,
          subject: msg.subject,
          html: msg.html,
          attachments: msg.attachments?.length ? msg.attachments : undefined,
        },
        { idempotencyKey: `outbox-${msg.id}` },
      );
      return error ? { error: error.message } : {};
    },
  };
}
