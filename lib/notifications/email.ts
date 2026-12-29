/**
 * Notifications as emails, for people who switched on "Also email me my notifications".
 * Pure: no database, no sending.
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

/** One email to one person (lib/email/sender.ts delivers it: today only to the demo outbox). */
export interface NotificationEmail {
  to: string;
  recipientId: string;
  subject: string;
  text: string;
  html: string;
  /** the same entry never makes a second email for the same person */
  dedupeKey: string;
  notificationIds: string[];
}

/** An address inside the app, for a link in an email. Never an outside address. */
export function appLink(appUrl: string, link: string | null): string | null {
  return link && link.startsWith("/") && !link.startsWith("//") ? `${appUrl.replace(/\/$/, "")}${link}` : null;
}

const SWITCHED_ON = "You switched on “Also email me my notifications”.";

export function buildNotificationEmails(rows: readonly ClaimedNotification[], opts: { appUrl: string; companyName: string }): NotificationEmail[] {
  const people = new Map<string, ClaimedNotification[]>();
  for (const r of rows) people.set(r.user_id, [...(people.get(r.user_id) ?? []), r]);
  return [...people.entries()].map(([userId, list]) => {
    const first = list[0] as ClaimedNotification;
    const firstName = first.full_name.trim().split(/\s+/)[0] ?? "";
    const settings = appLink(opts.appUrl, "/account#notifications") as string;
    const items = list
      .map((r) => {
        const url = appLink(opts.appUrl, r.link);
        const title = url ? `<a href="${escapeHtml(url)}">${escapeHtml(r.title)}</a>` : escapeHtml(r.title);
        return `<li style="margin-bottom:8px"><strong>${title}</strong>${r.body ? `<br>${escapeHtml(r.body)}` : ""}</li>`;
      })
      .join("");
    const text = [
      `Hello ${firstName},`,
      "",
      ...list.flatMap((r) => {
        const url = appLink(opts.appUrl, r.link);
        return [`- ${r.title}`, ...(r.body ? [`  ${r.body}`] : []), ...(url ? [`  ${url}`] : [])];
      }),
      "",
      `${SWITCHED_ON} Change it in Your account: ${settings}`,
    ].join("\n");
    return {
      to: first.email,
      recipientId: userId,
      subject: (list.length === 1 ? first.title : `${list.length} updates in FinApt Tax`).replace(/[\r\n]+/g, " ").slice(0, 200),
      text,
      html: emailLayout(
        `<p>Hello ${escapeHtml(firstName)},</p><ul style="padding-left:18px">${items}</ul>` +
          `<p style="color:#6E6E73;font-size:12px">${escapeHtml(SWITCHED_ON)} <a href="${escapeHtml(settings)}">Change it in Your account</a>.</p>`,
        { name: opts.companyName },
      ),
      dedupeKey: `notification:${first.notification_id}:${userId}`,
      notificationIds: list.map((r) => r.notification_id),
    };
  });
}
