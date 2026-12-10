/**
 * The "email straight away" notifications, as emails. Pure: no database, no sending.
 * Things that happened at the same moment (a batch of tasks from one accepted proposal) go
 * in ONE email per person.
 */
import { z } from "zod";
import { emailLayout, escapeHtml } from "@/lib/email/render";

export const claimedSchema = z.array(
  z.object({
    notification_id: z.uuid(),
    user_id: z.uuid(),
    email: z.string().min(3),
    full_name: z.string(),
    title: z.string(),
    body: z.string().nullable(),
    link: z.string().nullable(),
    created_at: z.string(),
  }),
);
export type ClaimedNotification = z.infer<typeof claimedSchema>[number];

export interface NotificationEmail {
  to_addresses: string[];
  subject: string;
  html: string;
  template_key: "notification";
  status: "queued" | "held";
  dedupe_key: string;
}

/** An address inside the app, for a link in an email. Never an outside address. */
export function appLink(appUrl: string, link: string | null): string | null {
  return link && link.startsWith("/") && !link.startsWith("//") ? `${appUrl.replace(/\/$/, "")}${link}` : null;
}

export function buildNotificationEmails(rows: readonly ClaimedNotification[], opts: { appUrl: string; companyName: string; live: boolean }): NotificationEmail[] {
  const people = new Map<string, ClaimedNotification[]>();
  for (const r of rows) people.set(r.user_id, [...(people.get(r.user_id) ?? []), r]);
  return [...people.entries()].map(([userId, list]) => {
    const first = list[0] as ClaimedNotification;
    const items = list
      .map((r) => {
        const url = appLink(opts.appUrl, r.link);
        const title = url ? `<a href="${escapeHtml(url)}">${escapeHtml(r.title)}</a>` : escapeHtml(r.title);
        return `<li style="margin-bottom:8px"><strong>${title}</strong>${r.body ? `<br>${escapeHtml(r.body)}` : ""}</li>`;
      })
      .join("");
    const settings = appLink(opts.appUrl, "/account") as string;
    return {
      to_addresses: [first.email],
      subject: (list.length === 1 ? first.title : `${list.length} updates in FinApt Tax`).replace(/[\r\n]+/g, " ").slice(0, 200),
      html: emailLayout(
        `<p>Hello ${escapeHtml(first.full_name.trim().split(/\s+/)[0] ?? "")},</p><ul style="padding-left:18px">${items}</ul>` +
          `<p style="color:#6E6E73;font-size:12px">You asked for these by email straight away. <a href="${escapeHtml(settings)}">Change it in Your account</a>.</p>`,
        { name: opts.companyName },
      ),
      template_key: "notification",
      status: opts.live ? "queued" : "held",
      // the same entry never makes a second email for the same person
      dedupe_key: `notification:${first.notification_id}:${userId}`,
    };
  });
}
